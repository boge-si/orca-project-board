import {Client} from '@modelcontextprotocol/client'
import {StdioClientTransport} from '@modelcontextprotocol/client/stdio'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {unzipSync} from 'fflate'
import * as z from 'zod/v4'
import {catalog,collect} from '../src/reader.ts'
import {isCompletedStatus} from '../src/core.ts'
import activate from '../src/worker.ts'
import {tools} from '../mcp/queries.ts'

const {version}=JSON.parse(readFileSync('orca-plugin.json','utf8'))
const archive=unzipSync(readFileSync('dist/release/orca-project-board-mcp-'+version+'.mcpb'))
assert.ok(Buffer.from(archive['server.mjs']).equals(readFileSync('dist/mcp/server.mjs')))
const client=new Client({name:'board-smoke',version})
const args=process.argv.slice(2)
const transport=new StdioClientTransport({command:process.execPath,args:args.length?args:['dist/mcp/server.mjs']})
const call=(name,data)=>client.callTool({name,arguments:data})
async function read(name,input={}){
  const response=await call(name,input)
  assert.ok(!response.isError,name+' failed')
  const value=response.structuredContent
  assert.deepEqual(JSON.parse(response.content[0].text),value)
  const forbidden=['path','dirtyFiles','result','detail','session','prompt','remote','runName','summary','question']
  JSON.stringify(value,(key,val)=>{
    assert.ok(!forbidden.includes(key),'unexpected key: '+key)
    if(typeof val==='string')assert.ok(!/[a-z]:[\\/]|\\\\|file:\/\/|(?:^|[\s"'(=/\\])\.\.(?:[\\/]|$)|^\/(?:Users|home|etc|var|tmp|opt|root|proc|sys|mnt|srv|usr|bin|sbin|dev|lib|boot|run|media|Library|Volumes|Applications|System|private)(?:\/|$)/i.test(val),'path in '+key)
    return val
  })
  return value
}
try{
  await client.connect(transport)
  assert.equal(client.getServerVersion().version,version)
  const offered=(await client.listTools()).tools
  assert.deepEqual(offered.map(t=>t.name).sort(),Object.keys(tools).sort())
  for(const t of offered)assert.ok(t.annotations.readOnlyHint&&!t.annotations.destructiveHint&&!t.annotations.openWorldHint)
  const projects=await read('list_projects')
  const direct=await catalog()
  assert.equal(direct.length,projects.total)
  assert.ok(projects.items.length,'Open at least one local Orca project for this smoke test')
  console.log('Visible projects',projects.total)
  const target=process.env.BOARD_TEST_PROJECT?projects.items.find(p=>p.name===process.env.BOARD_TEST_PROJECT):projects.items[0]
  assert.ok(target,'Choose a visible project')
  const input={projectId:target.projectId}
  const data={}
  for(const name of Object.keys(tools).slice(1)){
    const part=await read(name,input)
    assert.equal(part.project.projectId,target.projectId)
    data[name]=part
    console.log(name,part.total??part.tasks,part.partial?'partial':'complete',part.milestoneSource)
  }
  const overview=data.get_project_overview
  for(const [metric,tool] of Object.entries({tasks:'list_tasks',milestones:'list_milestones',agents:'list_agents',
    worktrees:'list_worktrees',alerts:'get_project_alerts'})){
    assert.equal(overview[metric],data[tool].total)
  }
  const targetProject=direct.find(p=>p.name===target.name)
  const compare=await collect(targetProject)
  assert.equal(compare.tasks.length,overview.tasks)
  assert.equal(compare.dispatchCount,overview.dispatches)
  assert.equal(compare.trees.length,overview.worktrees)
  assert.equal(compare.agents.length,overview.agents)
  assert.equal(compare.tasks.filter(t=>isCompletedStatus(t.status)).length,overview.completed)
  // B7: Invoke real panel worker `board` handler (strictly read-only) and verify parity with MCP snapshot
  const handlers=new Map()
  activate({
    host:{has:()=>false,async call(){return {workspaces:[],truncated:false,sessions:[]}}},
    panels:{handle(name,fn){handlers.set(name,fn);return {dispose(){}}}},
    storage:{async get(){return undefined},async set(){},async delete(){}}
  })
  const panelSnap=await handlers.get('board')({id:targetProject.id})
  assert.ok(z.json().safeParse(panelSnap).success,'board handler must return a raw JSON value')
  assert.equal(panelSnap.tasks.length,overview.tasks,'panel board vs MCP tasks parity')
  assert.equal(panelSnap.tasks.filter(t=>isCompletedStatus(t.status)).length,overview.completed,'panel board vs MCP completed parity')
  assert.equal(panelSnap.dispatchCount,overview.dispatches,'panel board vs MCP dispatches parity')
  assert.equal(panelSnap.agents.length,overview.agents,'panel board vs MCP agents parity')
  assert.equal(panelSnap.trees.length,overview.worktrees,'panel board vs MCP worktrees parity')
  assert.ok(overview.collectedAt&&overview.evaluatedAt&&overview.updatedAt,'MCP freshness timestamps present')
  const other=projects.items.find(p=>p.projectId!==target.projectId)
  if(other){
    const list=await read('list_tasks',{projectId:other.projectId,limit:2})
    assert.equal(list.project.projectId,other.projectId)
    assert.ok(!list.items.some(t=>data.list_tasks.items.some(x=>x.id===t.id)))
  }
  for(const [name,input] of [['list_projects',{limit:0}],['list_tasks',{projectId:'0'.repeat(24)}],
    ['list_worktrees',{projectId:target.projectId,path:'../'}],['delete_task',{}]]){
    try{const answer=await call(name,input);assert.equal(answer.isError,true)}
    catch(e){if(![-32602,-32601].includes(e.code))throw e}
  }
  console.log('OK: MCP package, local data parity, project scope, privacy and invalid calls')
}finally{
  await client.close()
}
