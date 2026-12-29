// Synthetic inputs only. Execute the built worker with no access to the real CLI,
// user profile, shared files or host. Include the reader's JSON boundary in timings.
import {buildSync} from 'esbuild'
import {readFileSync} from 'node:fs'
import {runInNewContext} from 'node:vm'
import {createRequire} from 'node:module'
import {promisify} from 'node:util'
import {createHash} from 'node:crypto'
import {resolve} from 'node:path'

process.env.TZ='Asia/Shanghai'
export const bundle=resolve('dist/project-board')
export const manifest=JSON.parse(readFileSync(resolve(bundle,'orca-plugin.json'),'utf8'))
export const date='2027-01-03' // Sunday, the week straddles New Year.
export const now=Date.parse(date+'T12:00:00+08:00')
export const midnight=Date.parse(date+'T00:00:00+08:00')
export const frozen=class extends Date {
  constructor(...args){super(...(args.length?args:[now]))}
  static now(){return now}
}

const day=86400000
function project(code,size,done){
  const id='qa-'+code, shared='qa-bot-common', own='qa-bot-'+code
  const label=code==='a'?'甲':'乙'
  const path='/home/QA_PRIVATE/'+code, space=id+'::local'
  const tasks=Array.from({length:size},(_,i)=>({
    id:id+'-t'+i,run_id:id+'-run',dispatch_id:id+'-d'+i,display_name:label+'任务'+(i+1),
    status:i<done?'success':code==='a'?'pending':'blocked',created_at:'2026-12-26 09:00:00',
    completed_at:i<done?['2027-01-02 16:00:00','2027-01-02 15:59:59','2027-01-03T00:01:00','2026-12-28T00:00:00+0800'][i]:'',
    result:'QA_PRIVATE_RESULT'
  }))
  const workers=tasks.map(t=>({dispatchId:t.dispatch_id,taskId:t.id,runId:t.run_id,resource:{worktreeId:space}}))
  if(code==='a')workers.unshift({...workers[0],dispatchId:id+'-old',workerState:'failed'})
  const agent=(key,botId,state='working')=>({
    paneKey:id+'-'+key,orcaSessionId:'QA_SESSION_'+code+'-'+key,displayName:label+'会话 '+key,
    botId,state,agentType:'codex',updatedAt:now-60000
  })
  const parent=agent('live',shared)
  parent.subagentObservation='live'
  parent.children=[{kind:'agent',id:'same-child',membership:'live',state:'working',observedAt:now-1000}]
  const ended=agent('ended',own,'done')
  const child={...agent('child',own,'done'),parentPaneKey:ended.paneKey}
  const agents=[parent,agent('other',own),ended,child]
  if(code==='a')for(let i=1;i<=16;i++)agents.push(agent('archive-'+i,own,'done'))
  const item=(number,title,closedAt)=>({
    number,title,uid:'QA_UID_'+code+'-'+number,owner:{botId:own},status:'done',closedAt,
    createdAt:midnight-10*day,updatedAt:now,links:[{kind:'dispatch',ref:'dispatch:'+tasks[0].dispatch_id}],
    description:'QA_PRIVATE_DETAIL',closeNote:'QA_PRIVATE_OUTCOME'
  })
  return {
    repo:{id,path,displayName:'同名项目',kind:'git'},
    tree:{repoId:id,worktreeId:space,path,displayName:label+'工作区',isMainWorktree:true,branch:'main',agents},
    bot:{id:own,name:'同名成员',agent:'codex'},tasks,workers,
    gates:code==='a'?[{task_id:tasks.at(-1).id,state:'pending',question:'QA_PRIVATE_GATE'}]:[],
    items:[item(17,'同号交付',midnight),item(18,label+'旧交付',midnight-(code==='a'?1:7*day))],
    // Old layout, no schema/revision, with colliding local IDs in separate projects.
    layout:{order:['local-repeat'],groups:[{id:'local-repeat',name:label+'本地里程碑',due:'',tasks:[tasks[1].id],
      accepted:code==='a',...(code==='a'?{completed:true,finished:midnight+10,acceptedAt:midnight+20}:{})}]}
  }
}

const inputs=[project('a',5,4),project('b',2,1)]
export const fingerprint=createHash('sha256').update(JSON.stringify(inputs)).digest('hex')
const bots=[{id:'qa-bot-common',name:'共用成员',agent:'codex'},...inputs.map(p=>p.bot)]
const require=createRequire(import.meta.url)
const compiled=new Map()

export const bulkSize=1400
function manyItems(p){
  return Array.from({length:bulkSize},(_,i)=>({...p.items[0],number:i+100,
    title:p.repo.id.at(-1)+'第'+i+'项'+'甲乙丙丁'.repeat(40),
    uid:'QA_UID_'+p.repo.id+'-'+i+'-bulk'}))
}

export function host({bulk=false,unclaimed=false}={}){
  const actions={}, calls=[], writes=[], unexpected=[]
  const items=new Map(inputs.map(p=>[p.bot.id,bulk?manyItems(p):p.items]))
  if(unclaimed)items.set('qa-bot-common',[{...inputs[0].items[0],number:91,uid:'QA_UID_UNSCOPED',
    owner:{botId:'qa-bot-common'},title:'独立补录演练',links:[]}])
  const storage=new Map(inputs.map(p=>['layout-'+p.repo.id,structuredClone(p.layout)]))
  const failures=new Set()
  function block(name){
    unexpected.push(name)
    throw Error('Unexpected offline operation: '+name)
  }
  function source(op,args){
    const arg=key=>args[args.indexOf(key)+1]
    const p=inputs.find(p=>p.tasks[0].run_id===arg('--run'))
    switch(op){
      case 'repo list':return {repos:[...inputs.map(p=>p.repo),
        {id:'hidden',path:'/hidden',hidden:true},{id:'remote',path:'/remote',hostId:'away'}]}
      case 'worktree ps':return {worktrees:inputs.map(p=>p.tree)}
      case 'agent list':return {agents:[]}
      case 'bot list':return {bots}
      case 'bot chats':return {chats:[]}
      case 'bot item':{
        const rows=items.get(arg('--bot'))||[]
        const start=args.includes('--cursor')?Number(arg('--cursor')):0
        const end=start+Number(arg('--limit'))
        return {items:rows.slice(start,end),nextCursor:end<rows.length?String(end):''}
      }
      case 'orchestration worker-list':return {workers:inputs.flatMap(p=>p.workers)}
      case 'orchestration run-list':return {runs:inputs.map(p=>({id:p.tasks[0].run_id,objective:'模拟'}))}
      case 'orchestration gate-list':return {gates:p.gates}
      case 'orchestration task-list':
        return {tasks:[...p.tasks,{...p.tasks[0],id:'unassigned',display_name:'无派发依据'}]}
      case 'orchestration dispatch-show':return {dispatch:null}
      default:return block(op)
    }
  }
  const execFile=()=>block('non-promisified execFile')
  execFile[promisify.custom]=async (exe,args)=>{
    if(exe==='git'&&args.includes('status')){
      calls.push('git.status')
      return {stdout:'? QA_PRIVATE_FILE\0'}
    }
    if(exe!=='qa-stub'||args.slice(-3).join(' ')!=='--environment local --json')block('exec')
    const op=args.slice(0,2).join(' ')
    calls.push('cli.'+op)
    if(failures.has(op))throw Error('QA_PRIVATE_ERROR')
    return {stdout:JSON.stringify({ok:true,result:source(op,args)})}
  }
  const absent=async ()=>{
    calls.push('fs.absent')
    throw Object.assign(Error('No synthetic file'),{code:'ENOENT'})
  }
  function offlineRequire(id){
    switch(id){
      case 'node:crypto':case 'node:path':case 'node:zlib':case 'node:util':return require(id)
      case 'node:child_process':return {execFile}
      case 'node:os':return {homedir:()=>'/empty'}
      case 'node:fs':return {existsSync:()=>false}
      case 'node:fs/promises':return {readFile:absent,stat:absent,lstat:absent,readdir:absent}
      default:return block('import '+id)
    }
  }
  function load(entry){
    if(!compiled.has(entry)){
      const build=buildSync({entryPoints:[entry],bundle:true,write:false,platform:'node',format:'cjs'})
      compiled.set(entry,build.outputFiles[0].text)
    }
    const module={exports:{}}
    runInNewContext(compiled.get(entry),{module,require:offlineRequire,
      process:{env:{ORCA_CLI_COMMAND:'qa-stub'},platform:process.platform},Date:frozen,
      AbortController,URL,Buffer,structuredClone,setTimeout,clearTimeout},{filename:entry})
    return module.exports
  }
  const api={
    panels:{handle:(op,fn)=>{actions[op]=fn}},
    storage:{
      keys:async()=>{calls.push('storage.keys');return [...storage.keys()]},
      get:async k=>{calls.push('storage.get');return structuredClone(storage.get(k))},
      set:async(k,v)=>{writes.push('set');storage.set(k,structuredClone(v))},
      delete:async k=>{writes.push('delete');storage.delete(k)}
    },
    host:{call:async(op,args)=>{
      calls.push('host.'+op)
      if(op==='workspace.readContext')return {workspaceId:'qa-a::local'}
      if(op==='workspace.list')return {workspaces:inputs.map(p=>({id:p.tree.worktreeId,path:p.tree.path}))}
      if(op==='agent.listSessions')return {sessions:[{sessionId:'QA_SESSION_OLD',workspaceId:args.workspaceId,
        agent:'codex',messageCount:4,totalTokens:80}]}
      return block(op)
    }}
  }
  load(resolve(bundle,manifest.main)).default(api)
  async function request(op,args={}){
    calls.push('panel.'+op)
    if(!actions[op])return block('missing panel method '+op)
    return structuredClone(await actions[op](structuredClone(args),{signal:new AbortController().signal}))
  }
  return {request,calls,failures,writes,unexpected,stored:()=>structuredClone([...storage]),mcp:()=>load('mcp/queries.ts')}
}

export async function projects(){
  const h=host()
  const {projects}=await h.request('projects')
  return Promise.all(projects.map(async ({id,name})=>({
    projectId:id,projectName:name,snapshot:await h.request('board',{id}),partial:false,error:''
  })))
}
