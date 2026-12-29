import test from 'node:test'
import assert from 'node:assert/strict'
import {teamFixture,combined} from './fixtures/board85-team.mjs'
import {registerPanels} from '../src/worker.ts'
import {readGit} from '../src/reader.ts'
import {branchKey} from '../src/board85-branches.ts'
import '../board-data.js'
import '../board-team.js'

const {load,team,build}=BoardData
const snapshot=async f=>(await load(f.api,{force:true})).projects.find(p=>p.projectId===f.project).snapshot
const privateFree=data=>assert.doesNotMatch(JSON.stringify(data),/PRIVATE|orca_session_id:|bot-group-member-|dirtyFiles|agentTerminalHandle|[a-z]:[\\/]|\/home\//i)

test('同一会话更换窗口，汇总、单板、精确派发、原生子级及提醒沿用同一匿名跳转键',async()=>{
  const f=teamFixture()
  f.first.state='blocked'
  const old=await snapshot(f),entry=team(old).task('t0'),next=team(old).task('t1')
  const keys=old.agents.map(a=>a.id)
  assert.equal(new Set(keys).size,keys.length)
  assert.equal(next.parent,entry.id)
  assert.equal(old.alerts.find(a=>a.op==='agent').id,entry.id)
  const alias={...f.first,paneKey:'PRIVATE-renamed'}
  f.tree.agents.splice(1,1,alias,f.first)
  for(const data of [await f.board(),await snapshot(f)]){
    privateFree(data)
    assert.deepEqual(data.agents.map(a=>a.id),keys)
    assert.equal(team(data).task('t0').id,entry.id)
    assert.equal(team(data).task('t1').parent,entry.id)
    assert.equal(data.agents.filter(a=>a.parent===entry.id).length,1)
    assert.equal(data.alerts.find(a=>a.op==='agent').id,entry.id)
  }
  f.first.botOwner={botId:'one'}
  const disputed=await f.board()
  const conflict=disputed.agents.find(a=>a.id===entry.id)
  assert.equal(conflict.ownerSource,'归属冲突')
  assert.ok(!conflict.botId)
  const state={teamSelected:entry.id}
  const html=BoardTeam.render({data:disputed,state,esc:String,avatar:()=>'<i>头像</i>'})
  assert.equal(state.teamSelected,entry.id)
  const detail=html.slice(html.indexOf('<aside'))
  assert.match(detail,/归属暂时无法核实/)
  assert.doesNotMatch(detail,/头像|甲|乙/)
  delete f.first.botOwner
  // The same window reused for a different session must not select the old executor.
  f.tree.agents.splice(1,2,{...f.first,orcaSessionId:'PRIVATE-new-execution'})
  const changed=await f.board()
  assert.ok(!changed.agents.some(a=>a.id===entry.id))
})

test('冲突保留观测与层级，不在投影、提醒、计数和团队中冒领某一方的姓名或头像',async()=>{
  const f=teamFixture()
  f.tree.agents.push(
    {paneKey:'PRIVATE-ambiguous',state:'blocked',botId:'one',botOwner:{botId:'two'},updatedAt:1},
    {paneKey:'PRIVATE-unowned',state:'working',agentType:'codex',parentPaneKey:'PRIVATE-ambiguous',updatedAt:2},
    {paneKey:'PRIVATE-nameless',state:'working',agentType:'codex',displayName:'甲',updatedAt:3})
  for(const data of [await f.board(),await snapshot(f)]){
    privateFree(data)
    const seen=data.agents.filter(a=>a.updated>0&&a.updated<=3)
    const roll=build({projects:[{projectId:f.project,snapshot:data}]})
    assert.equal(seen.length,3)
    assert.equal(seen[1].parent,seen[0].id)
    assert.equal(data.alerts.find(a=>a.id===seen[0].id).summary,'执行会话')
    assert.equal(roll.summary.workingBots,3)
    assert.ok(data.partial)
    for(const a of seen){
      assert.ok(!a.botId&&!a.ownerId)
      assert.equal(a.name,'执行会话')
      assert.equal(team(data).agent(a.id),null)
      const detail=[...roll.details.mainRecords,...roll.details.childRecords].find(d=>d.id===a.id)
      assert.equal(detail.botId,'')
      assert.equal(detail.title,'执行会话')
    }
  }
})

test('读取 Git 和历史前排除树路径冲突，原登记仓外目录校正后可定位到同一任务、占用与树',async()=>{
  const {input,f}=combined(),handlers={},calls=[]
  const {worktrees,cliFn,project}=input
  const desk=worktrees.find(w=>w.worktreeId===f.trees[3].id)
  const id=branchKey(project,desk.worktreeId),original=desk.path
  registerPanels({
    panels:{handle:(op,fn)=>handlers[op]=fn},
    storage:{keys:async()=>[],get:async()=>undefined},
    host:{call:async(op,args)=>{
      if(op==='workspace.list')return {workspaces:[
        ...worktrees.map(w=>({id:w.worktreeId,path:w.path})),
        {id:'elsewhere::base',path:f.project.path}
      ]}
      assert.equal(op,'agent.listSessions')
      calls.push([op,args.workspaceId])
      return {sessions:[]}
    }}
  },cliFn,{
    gitFn:(tree,base)=>readGit(tree,base,async op=>{
      calls.push([op,tree.path])
      return op==='status'?'# branch.oid '+'1'.repeat(40)+'\0? PRIVATE-file\0':'0\t1'
    }),
    branchRunner:async(exe,args)=>{
      calls.push([exe,args[args.indexOf('-C')+1]])
      return ''
    }
  })
  const api=async(op,args)=>JSON.parse(JSON.stringify(await handlers[op](args)))
  for(const match of [false,true]){
    desk.path=match?original:'C:/PRIVATE/wrong-target'
    const portfolio=await load(api,{force:true}),p=portfolio.projects.find(p=>p.projectId===project)
    assert.deepEqual(calls,[])
    assert.equal(p.branchSummary.total,match?6:null)
    assert.equal(Boolean(team(p.snapshot).task('t1')),match)
    const board=await api('board',{id:project})
    const actual=calls.splice(0)
    assert.ok(actual.some(([op,path])=>op==='status'&&path===f.project.path))
    assert.ok(actual.some(([op,key])=>op==='agent.listSessions'&&key===f.trees[0].id))
    assert.ok(!actual.some(([,key])=>key==='elsewhere::base'))
    assert.equal(actual.filter(([op])=>op==='status').length,match?6:5)
    assert.deepEqual(actual.filter(([,key])=>key===desk.path||key===desk.worktreeId).map(row=>row[0]).sort(),
      match?['agent.listSessions','rev-list','status']:[])
    assert.equal(board.modules.worktrees.partial,!match)
    assert.equal(board.trees.length,match?6:5)
    assert.deepEqual(board.trees.map(w=>w.id).sort(),board.branches.trees.map(w=>w.id).sort())
    assert.equal(board.tasks.length,2)
    const task=board.tasks.find(t=>t.id==='t1')
    assert.equal(task.space,match?id:'')
    assert.equal(task.attempts[0].space,task.space)
    assert.equal(task.historical,!match)
    assert.equal(team(board).task('t1')?.worktreeId,match?id:undefined)
    assert.equal(team(board).occupants(id).length,match?4:0)
    assert.equal(JSON.stringify(board).includes(id),match)
    assert.ok(board.trees.every(w=>!w.git))
    privateFree(portfolio)
  }
})

test('会话结果与嵌套遥测不作标题、状态或地址，任务、提醒和里程碑按各自的键定位',async()=>{
  const f=teamFixture()
  f.first.mainAgent={outcome:'PRIVATE-short'}
  f.tree.status='C:/PRIVATE/state'
  f.items[0].status='PRIVATE-item-state'
  f.root.state='PRIVATE-observation'
  const projection=f.workers[0].projection
  projection.attention={requiresAction:true,reason:'PRIVATE-explanation',categories:['approval_needed','PRIVATE-category']}
  projection.outcome='PRIVATE-summary'
  projection.liveness={verdict:'PRIVATE-verdict'}
  const id='local-repeat'
  f.prefs.set('layout-scope',{groups:[{id,name:'里程碑',accepted:false,due:'',tasks:[]}],order:[id]})
  Object.assign(f.tasks[1],{id,display_name:'任务标题',status:'blocked',created_at:'C:/PRIVATE/time'})
  f.workers[1].taskId=f.child.taskId=f.details[1].task_id=id
  f.items[0].title='关联材料 |/home/PRIVATE/draft'
  f.workers[0].projection.role='orca_session_id:PRIVATE-address'
  for(const data of [await f.board(),await snapshot(f)]){
    privateFree(data)
    assert.equal(data.alerts.find(a=>a.op==='task'&&a.kind==='blocked').summary,'任务标题')
    assert.equal(data.stages.find(s=>s.id===id).name,'里程碑')
    assert.ok(data.agents.find(a=>a.botId==='two').attention.categories.includes('approval_needed'))
  }
})

test('派发身份无效时汇总和单板均不认领，失配的树不能跳至其他工作区',async()=>{
  const {input:f}=combined()
  f.tasks[0].dispatch_id='previous-attempt'
  const batch=await load(f.api)
  assert.equal(build(batch).details.dispatchTotal.find(t=>t.id==='t0').botId,'')
  const data=await f.board()
  assert.equal(team(data).task('t0'),null)
  const current=team(data).task('t1'),tree=data.trees.find(w=>w.id===current.worktreeId)
  assert.ok(tree)
  assert.equal(current.branch,tree.branch)
  data.branches.trees=data.branches.trees.filter(w=>w.id!==tree.id)
  const missing=team(data).task('t1')
  assert.equal(missing.worktreeId,'')
  assert.equal(missing.branch,'')
  assert.equal(team(data).occupants(tree.id).length,0)
})

test('从总览点选另一来源或已结束记录时不静默跳给其他活跃成员，也不把历史加入运行数',async()=>{
  const f=teamFixture()
  const data=await f.board(),target=team(data).task('t1')
  const state={teamSelected:target.id,teamFilter:'子智能体'}
  const ctx={data,state,esc:String,avatar:()=>''}
  assert.match(BoardTeam.render(ctx),/独立复核/)
  assert.equal(state.teamSelected,target.id)
  f.child.state='done'
  f.tasks[1].status='success'
  ctx.data=await f.board()
  const before=team(ctx.data)
  assert.ok(!before.nodes.some(n=>n.id===target.id))
  assert.ok(before.agent(target.id))
  const body=BoardTeam.render(ctx)
  assert.equal(state.teamSelected,target.id)
  assert.match(body,/已结束/)
  assert.doesNotMatch(body,/PRIVATE/)
  assert.equal(team(ctx.data).nodes.filter(n=>n.active).length,4)
})
