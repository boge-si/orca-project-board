import {test} from 'node:test'
import assert from 'node:assert/strict'
import {linkBoard,makeStages,readLayout,usageFor,type Inputs,type Item,type Task,type Assignment,type Session} from './core.ts'

function fixture():Inputs {
  const sid='proj::C:/repo'
  const task=(id:string):Task=>({id,run:'run',name:id,status:'completed',deps:[],created:'',finished:'',parent:'',result:'',current:''})
  const attempt=(id:string,task:string,space:string):Assignment=>({id,task,run:'run',space,agent:'codex',model:'',state:'succeeded'})
  const item=(id:string,url:string,dispatches:string[]=[]):Item=>({id,number:1,owner:'bot',title:id,state:'in_progress',
    created:0,detail:'',urls:[url],dispatches})
  return {
    project:{id:'proj',name:'测试',kind:'git',path:'C:/repo',remote:'github.com/team/repo'},
    spaces:[{id:sid,path:'C:/repo',name:'main',main:true,state:'active',updated:0,branch:'main',terminals:0,bot:'',parent:'',
      agents:[{id:'kid',parent:'outer',workspace:sid,name:'child',provider:'codex',session:'s1',updated:0,state:'working',job:'t1'}]}],
    people:new Map([['outer','父会话']]),runs:new Map([['run','测试运行']]),
    tasks:[{...task('t1'),deps:['t2','other']},task('t2'),task('other')],
    assignments:[attempt('new','t1',sid),attempt('old','t1',sid),attempt('gone','t2','proj::C:/old'),
      attempt('other','other','proj2::C:/repo')],
    items:[item('dispatch','',['new','old','other']),item('remote','https://github.com/Team/repo/pull/2'),
      item('wrong','https://github.com/team/repo2/issues/1',['other']),item('foreign','https://elsewhere.test/team/repo')],
    gates:[{task:'other',title:'外部',state:'open'},{task:'t1',title:'决策',state:'open'}]
  }
}

test('按项目范围隔离任务、派发、依赖和决策，保留已清理工作树',()=>{
  const b=linkBoard(fixture())
  assert.equal(b.tasks.length,2)
  assert.equal(b.dispatchCount,3)
  assert.deepEqual(b.tasks[0].deps,['t2'])
  assert.equal(b.tasks[0].current,'new')
  assert.equal(b.tasks[0].attempts.length,2)
  assert.equal(b.tasks[1].historical,true)
  assert.deepEqual(b.gates.map(g=>g.task),['t1'])
})
test('父会话可在其他工作区，只带回匹配的协调者',()=>{
  const b=linkBoard(fixture())
  assert.deepEqual(b.parents,[{id:'outer',name:'父会话'}])
  assert.equal(b.tasks[0].agentId,'kid')
  assert.equal(b.tasks[0].coordinator,'父会话')
  assert.equal(b.tasks[1].agentId,'')
})
test('只采纳本项目派发或精确仓库链接，每个任务只归组一次',()=>{
  const {items}=linkBoard(fixture())
  assert.deepEqual(items.map(i=>i.id),['dispatch','remote'])
  assert.deepEqual(items[0].tasks,['t1'])
})
test('本地分组覆盖自动归属，重新排序和删除后恢复原归属',()=>{
  const {items,tasks}=linkBoard(fixture())
  const layout=readLayout({groups:[{id:'local-1',name:'  验收  ',tasks:['t1','t2'],due:'2026-12-25',accepted:false}],
    order:['local-1','remote','dispatch']})
  const groups=makeStages(items,tasks,layout)
  assert.deepEqual(groups.map(g=>g.id),layout.order)
  assert.equal(groups[0].name,'验收')
  assert.deepEqual(groups.map(g=>g.tasks),[['t1','t2'],[],[]])
  assert.deepEqual(makeStages(items,tasks,{groups:[],order:[]})[0].tasks,['t1'])
})
test('拒绝空名称和重复归属',()=>{
  const group={id:'local-1',name:'验收',accepted:false,due:'',tasks:['t1']}
  assert.throws(()=>readLayout({groups:[{...group,name:' '}],order:[]}))
  assert.throws(()=>readLayout({groups:[group,{...group,id:'local-2'}],order:[]}))
})
test('仅累计当前项目，按智能体和会话去重，缺少 Token 时保留未知',()=>{
  const one:Session={sessionId:'1',agent:'codex',workspaceId:'A',messageCount:3,totalTokens:45}
  const stats=usageFor([{id:'A'},{id:'B'}],[one,one,{...one,sessionId:'2',workspaceId:'B',totalTokens:0},
    {...one,sessionId:'3',workspaceId:'C'}])
  assert.equal(stats[0].messages,3)
  assert.equal(stats[0].tokens,45)
  assert.equal(stats[1].tokens,null)
  assert.equal(stats[1].recorded,0)
})
