import assert from 'node:assert/strict'
import {test} from 'node:test'
import {mkdtempSync,readdirSync,rmSync} from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {publishLayout,sharedLayout} from '../src/sharing.ts'
import {present,tools} from '../mcp/queries.ts'

const p={id:'p',name:'demo',path:'C:/private',kind:'git',remote:'private'}
const board={
  items:[{id:'i',owner:'bot',number:5,title:'Auto',state:'in_progress',detail:'private',tasks:['t']}],
  tasks:[{id:'t',status:'blocked',name:'Task C:/private',deps:[],ownerIds:['i'],agentId:'child',attempts:[],space:'p::C:/private',result:'private'}],
  trees:[{id:'p::C:/private',name:'main',branch:'topic/bug',main:true,state:'active',path:'C:/private',
    git:{changes:1,base:'main',localAhead:null,dirtyFiles:['private']}}],
  agents:[{id:'child',parent:'external',provider:'codex',name:'private',state:'working',workspace:'p::C:/private',session:'private'}],
  parents:[{id:'external',name:'private'}],gates:[{task:'t',state:'open',title:'private'}],warnings:['private'],updated:15,dispatchCount:1
}
const layout={groups:[{id:'local-1',name:'Local',accepted:false,due:'2020-01-01',tasks:['t']}],order:['local-1']}
test('read models retain links, omit raw objects and mark partial reads',()=>{
  for(const name of Object.keys(tools).slice(1)){
    const view=present(name,{},p,board,null)
    assert.equal(view.partial,true)
    assert.equal(view.milestoneSource,'automatic')
    assert.ok(!JSON.stringify(view).includes('private'))
  }
  const tasks=present('list_tasks',{},p,board,null)
  const agents=present('list_agents',{},p,board,null)
  assert.equal(agents.items[0].id,tasks.items[0].agentId)
  assert.equal(agents.items[0].externalParent,true)
  assert.equal(agents.items[0].worktreeId,present('list_worktrees',{},p,board,null).items[0].id)
  assert.equal(tasks.items[0].milestoneId,present('list_milestones',{},p,board,null).items[0].id)
  assert.equal(present('get_project_overview',{},p,{...board,tasks:[]},null).percent,null)
})
test('opt-in layout changes membership, overdue alerts and pagination',()=>{
  const page=present('list_milestones',{limit:1},p,board,layout)
  assert.equal(page.items[0].name,'Local')
  assert.equal(page.nextOffset,1)
  assert.equal(present('list_milestones',{offset:1},p,board,layout).items[0].tasks,0)
  assert.equal(present('list_tasks',{},p,board,layout).items[0].milestoneId,page.items[0].id)
  assert.deepEqual(present('get_project_alerts',{},p,board,layout).items.map(x=>x.kind),['overdue','decision','blocked','dirty'])
})
test('no files by default, sharing is per project, disabling drops the file',async()=>{
  const dir=mkdtempSync(join(tmpdir(),'board-share-'))
  const key=process.platform==='win32'?'USERPROFILE':'HOME'
  const previous=process.env[key]
  process.env[key]=dir
  try{
    assert.equal(await sharedLayout('p'),null)
    assert.deepEqual(readdirSync(dir),[])
    await publishLayout('p',layout)
    assert.deepEqual(await sharedLayout('p'),layout)
    assert.equal(await sharedLayout('other'),null)
    await publishLayout('p',{groups:[],order:[]})
    assert.deepEqual((await sharedLayout('p')).groups,[])
    await publishLayout('p',null)
    assert.equal(await sharedLayout('p'),null)
    assert.deepEqual(readdirSync(join(dir,'.orca-project-board','shared')),[])
  }finally{
    if(previous==null)delete process.env[key]
    else process.env[key]=previous
    rmSync(dir,{recursive:true,force:true})
  }
})
