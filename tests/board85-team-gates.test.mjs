import test from 'node:test'
import assert from 'node:assert/strict'
import {previewFixture} from './fixtures/board71.mjs'
import {registerPanels} from '../src/worker.ts'
import {present} from '../mcp/queries.ts'
import '../board-data.js'
import '../board-report.js'

// Only the transport is synthetic. Exercise the same JSON boundary, refresh,
// drill-down and report inputs as a single board and the portfolio.
async function acceptance(completed=4){
  const f=previewFixture({id:'acceptance',size:2,count:0,unlinked:0,tasks:5,completed})
  const {id,name}=f.project,handlers=new Map()
  const cli=async(...args)=>args[0]==='repo'?{repos:[{...f.project,displayName:name}]}:f.cliFn(...args)
  const host={call:async op=>{
    if(op==='workspace.readContext')return {workspaceId:f.tree.worktreeId}
    if(op==='workspace.list')return {workspaces:[{id:f.tree.worktreeId,path:f.tree.path}]}
    if(op==='agent.listSessions')return {sessions:[]}
    throw Error('unexpected host method '+op)
  }}
  registerPanels({panels:{handle:(op,fn)=>handlers.set(op,fn)},host,storage:f.storage},cli)
  const request=async(op,args)=>JSON.parse(JSON.stringify(await handlers.get(op)(args)))
  await request('projects')
  async function read(){
    const board=await request('board',{id})
    const batch=await BoardData.load(request,{force:true})
    assert.equal(board.dispatchCount,5)
    const single={projects:[{projectId:id,projectName:name,snapshot:board}]}
    return [single,batch].map(input=>{
      const data=input.projects[0].snapshot
      const model=BoardData.build(input)
      const {summary,details}=model
      assert.equal(summary.dispatchDone,completed)
      assert.equal(summary.dispatchTotal,5)
      assert.equal(details.decisions.length,summary.decisions)
      assert.deepEqual(model.projects[0].details.decisions,details.decisions)
      const reports=['day','week'].map(period=>BoardReport.build({...input,date:'2026-12-29',period,activity:summary}).text)
      for(const text of reports){
        assert.match(text,new RegExp('待决定 '+(summary.decisions?summary.decisions+' 项':'(0 项|待核实)')))
        assert.ok(text.includes('派发任务完成 '+completed+' / 5'))
      }
      assert.doesNotMatch(JSON.stringify([data,reports]),/PRIVATE|请确认上线时段|secret-pane/)
      return {data,summary,details,reports}
    })
  }
  return {...f,readPanels:read}
}

test('同一决策逐次刷新，只有明确待决的 gate 进入单板、汇总、详情和日周报',async()=>{
  const f=await acceptance()
  for(const state of ['pending','resolved','open','approved','closed','cancelled','canceled','rejected',
    'blocked','failed','done','success','error','accepted','completed','inactive','working','running','waiting',
    'waiting_on_worker','needs_bot','review_required','pending_review','permission','needs_you','approval_needed',
    'input_required','decision','unknown','future_state','',null]){
    f.state.gates[0].state=state
    const pending=['pending','open'].includes(state)
    for(const {data,summary,details,reports} of await f.readPanels()){
      assert.deepEqual(data.alerts.filter(a=>a.kind==='decision').map(a=>a.id),pending?['t4']:[],state)
      assert.deepEqual(data.gates,pending?[{task:'t4',state}]:[],state)
      assert.deepEqual(details.decisions.map(d=>d.id),pending?['t4']:[],state)
      assert.equal(summary.blocked,0,state)
      for(const text of reports)assert.equal(text.includes('确认上线时段 · 待拍板'),pending,state)
    }
  }
})

test('混合 gate、同目标多次决策与逐条处理，保留历史和同号任务的项目边界',async()=>{
  const f=await acceptance(3)
  const first={task_id:'t3',run_id:'r',state:'open',question:'PRIVATE-choice'}
  const second={taskId:'t4',runId:'r',status:'pending',title:'PRIVATE-review'}
  const another={task_id:'t4',state:'pending'}
  f.state.gates=[first,second,another,{task_id:'t3',state:'success'},{task_id:'t4',state:'blocked'},
    {task_id:'t3',run_id:'other',state:'pending'},{task_id:'unassigned',state:'pending'}]
  for(const ids of [['t3','t4'],['t4'],['t4'],[]]){
    for(const {data,details} of await f.readPanels()){
      assert.deepEqual(details.decisions.map(d=>d.id),ids)
      assert.deepEqual([...new Set(data.gates.map(g=>g.task))],ids)
      assert.deepEqual(data.alerts.filter(a=>a.kind==='decision').map(a=>a.id),ids)
    }
    if(first.state==='open')first.state='resolved'
    else if(second.status==='pending')second.status='approved'
    else another.state='closed'
  }
  const raw=await f.board()
  assert.deepEqual(raw.gates.map(g=>g.state),['resolved','approved','closed','success','blocked'])
  assert.equal(raw.gates[0].title,'PRIVATE-choice')
  assert.equal(raw.tasks.length,5)
})

test('状态列互相矛盾、未知、普通任务待处理均不构成明确请求',async()=>{
  const f=await acceptance()
  f.state.gates=[{task_id:'t4',status:'pending',state:'resolved'},
    {task_id:'t3',state:'open',status:'failed'},{task_id:'t4',state:'unknown'}]
  for(const {data,summary} of await f.readPanels()){
    assert.equal(data.tasks.find(t=>t.id==='t4').status,'pending')
    assert.equal(summary.decisions,0)
    assert.equal(data.gates.length,0)
  }
})

test('只读 MCP 同样保留有效决策及普通阻塞，隐藏未知、已处理请求与原始提问',async()=>{
  const f=await acceptance()
  const gate=f.state.gates[0]
  let target
  for(const state of ['pending','open','blocked','failed','done','success','error','accepted','working','waiting',
    'resolved','closed','approved','rejected','canceled','cancelled','unknown','future-gate-state','',null,'missing','absent']){
    if(state==='absent') f.state.gates=[]
    else if(state==='missing') delete gate.state
    else gate.state=state
    const raw=await f.board()
    const result=present('get_project_alerts',{},f.project,raw,null)
    const decisions=result.items.filter(a=>a.kind==='decision')
    assert.equal(raw.gates.length,state==='absent'?0:1)
    assert.equal(decisions.length,['pending','open'].includes(state)?1:0,state)
    if(decisions.length){
      target??=decisions[0].targetId
      assert.match(target,/^[0-9a-f]{24}$/)
      assert.deepEqual(decisions,[{target:'task',targetId:target,kind:'decision',needsAttention:true}])
    }
    assert.doesNotMatch(JSON.stringify(result),/PRIVATE|请确认上线时段|secret-pane/)
  }
  f.tree.agents[1].state='blocked'
  assert.deepEqual(present('get_project_alerts',{},f.project,await f.board(),null).items.map(a=>a.kind),['blocked'])
})

test('事项需要本人、会话授权及明确输入请求独立保留，普通等待与复核不顶替它们',async()=>{
  const f=await acceptance()
  f.state.gates[0].state='resolved'
  const item=f.add(0,true),agent=f.tree.agents[1]
  const attention={requiresAction:true,categories:['review_required','approval_needed'],reason:'PRIVATE-action'}
  f.workers[4].projection={attention}
  for(const status of ['needs-you','needs_you']){
    item.status=status
    for(const {details,data} of await f.readPanels()){
      assert.deepEqual(details.decisions.map(d=>[d.op,d.kind]),[['stage',status],['agent','approval_needed']])
      assert.equal(data.gates.length,0)
    }
  }
  item.status='waiting'
  agent.state='working'
  attention.categories=['input_required']
  for(const {details} of await f.readPanels())assert.deepEqual(details.decisions.map(d=>d.kind),['input_required'])
  attention.requiresAction=false
  agent.state='permission'
  for(const {details} of await f.readPanels())assert.deepEqual(details.decisions.map(d=>d.kind),['permission'])
  agent.state='blocked'
  for(const {summary} of await f.readPanels())assert.deepEqual([summary.decisions,summary.blocked],[0,1])
  agent.state='working'
  attention.requiresAction=true
  attention.categories=['review_required']
  for(const {summary} of await f.readPanels())assert.equal(summary.decisions,0)
})

test('无效或过期的授权提示不在消费端重新推断为拍板',async()=>{
  const f=await acceptance()
  f.state.gates=[]
  const agent=f.tree.agents[1],worker=f.workers[4]
  const attention={requiresAction:true,categories:['approval_needed']}
  worker.projection={attention}
  for(const state of ['done','failed','unknown','cancelled']){
    agent.state=state
    for(const {summary} of await f.readPanels())assert.equal(summary.decisions,0,state)
  }
  agent.state='working'
  for(const flag of [false,'false',null,0]){
    attention.requiresAction=flag
    for(const {summary} of await f.readPanels())assert.equal(summary.decisions,0)
  }
  attention.requiresAction=true
  worker.projection.liveness={verdict:'exited'}
  for(const {summary} of await f.readPanels())assert.equal(summary.decisions,0)
})

test('未收到可信提醒时汇总不会从原始 gate、状态或注意事项复活待决',()=>{
  const snapshot={bots:[],stages:[{id:'s',state:'needs_you'}],tasks:[{id:'t',status:'pending'}],
    agents:[{id:'a',state:'working',attention:{requiresAction:true,categories:['input_required']}}],
    gates:[{task:'t',state:'pending'}],alerts:[]}
  const model=BoardData.build({projects:[{projectId:'p',snapshot}]})
  assert.equal(model.summary.dispatchTotal,1)
  assert.deepEqual(model.details.decisions,[])
})
