import assert from 'node:assert/strict'
import test from 'node:test'
import {collect} from '../src/reader.ts'
import {createPortfolioReader} from '../src/worker.ts'
import '../board-data.js'
import '../board-report.js'

const date='2026-12-29',now=+new Date(date+'T12:00:00')
const storage={async keys(){return []},async get(){return undefined}}

// Only the CLI and plugin storage are synthetic. The collision exists in the
// worker list, both runs' original tasks and the corresponding decision.
function inputs({collision=true,repeat=false,reverse=false}={}){
  const peers=['a','b'].map((id,i)=>({id,displayName:i?'乙':'甲',name:i?'乙':'甲',kind:'folder',path:'/sample/'+id}))
  const worktrees=peers.map(p=>({repoId:p.id,worktreeId:p.id+'::local',agents:[],path:p.path}))
  const workers=[],tasks=[],gates=[]
  for(const [p,states] of [[peers[0],['success','success','success','success','pending']],[peers[1],['success','blocked']]]){
    for(const [i,status] of states.entries()){
      const id=collision&&status!=='success'?'same':p.id+'-t'+i
      const run=p.id+'-run',dispatch=p.id+'-d'+i
      workers.push({taskId:id,runId:run,dispatchId:dispatch,resource:{worktreeId:p.id+'::local'}})
      const task={id,run_id:run,dispatch_id:dispatch,display_name:p.name+'任务'+(i+1),status,
        created_at:date+'T08:00:00',completed_at:status==='success'?date+'T09:00:00':''}
      tasks.push(task)
      if(repeat&&(dispatch==='a-d0'||dispatch==='b-d1'))tasks.push({...task})
      if(status==='pending')gates.push({task_id:id,run_id:run,state:'pending',question:'仅在甲决定'})
    }
  }
  workers.unshift({...workers[0],dispatchId:'a-earlier',workerState:'failed'})
  if(reverse)for(const rows of [peers,worktrees,workers,tasks,gates])rows.reverse()
  async function cliFn(...args){
    const run=args[args.indexOf('--run')+1]
    switch(args.slice(0,2).join(' ')){
      case 'repo list':return {repos:peers}
      case 'worktree ps':return {worktrees}
      case 'agent list':return {agents:[]}
      case 'bot list':return {bots:[]}
      case 'orchestration worker-list':return {workers}
      case 'orchestration run-list':return {runs:peers.map(p=>({id:p.id+'-run'}))}
      case 'orchestration task-list':return {tasks:tasks.filter(t=>t.run_id===run)}
      case 'orchestration gate-list':return {gates:gates.filter(g=>g.run_id===run)}
      default:throw Error('unexpected CLI request')
    }
  }
  return {cliFn,peers,workers,worktrees,tasks,gates}
}

async function read({cliFn,peers}){
  const reader=createPortfolioReader(storage,{cliFn,now:()=>now})
  const batch=await BoardData.load(async(op,args)=>{
    assert.equal(op,'portfolio')
    return JSON.parse(JSON.stringify(await reader.read(args)))
  })
  const model=BoardData.build({...batch,now})
  const report=BoardReport.build({...batch,period:'day',date,now,partial:batch.partial||model.partial,activity:model.summary})
  const single=new Map()
  for(const p of peers)single.set(p.id,await collect(p,{cliFn,links:{keys:[],peers}}))
  return {batch,model,report,single}
}

const totals=s=>[s.dispatchDone,s.dispatchTotal,s.decisions,s.blocked]
const targets=rows=>rows.map(d=>[d.projectId,d.op,d.id,d.title,d.kind]).sort()
for(const options of [
  {collision:false},{collision:false,repeat:true},{collision:true},{collision:true,repeat:true},
  {collision:true,reverse:true},{collision:true,repeat:true,reverse:true}
]){
  test('匿名 CLI → 单板、汇总、下钻和日报 · '+JSON.stringify(options),async t=>{
    const {batch,model,report,single}=await read(inputs(options))
    t.diagnostic('单板任务数 '+[single.get('a').tasks.length,single.get('b').tasks.length]+
      '，完成/总量/待决定/阻塞 '+totals(model.summary).join('/')+'，部分数据 '+batch.partial)
    assert.deepEqual(totals(model.summary),[5,7,1,1])
    assert.equal(model.details.dispatchTotal.length,7)
    assert.equal(model.details.dispatchDone.length,5)
    assert.deepEqual([batch.partial,model.partial,report.partial],[false,false,false])
    const decision=['a','task',options.collision?'same':'a-t4','甲任务5','decision']
    const blocked=['b','task',options.collision?'same':'b-t1','乙任务2','blocked']
    assert.deepEqual(targets(model.details.decisions),[decision])
    assert.deepEqual(targets(model.details.blocked),[blocked])
    assert.deepEqual(targets(model.details.risks),[decision,blocked])
    for(const [target,counts,attempts,dispatch] of [[decision,[4,5,1,0],6,'a-d4'],[blocked,[1,2,0,1],2,'b-d1']]){
      const [projectId,,taskId,title,kind]=target
      const {snapshot,partial}=batch.projects.find(p=>p.projectId===projectId)
      const row=model.projects.find(p=>p.projectId===projectId)
      const board=single.get(projectId)
      assert.deepEqual([partial,row.partial,board.partial,snapshot.modules.orchestration.partial],[false,false,false,false])
      assert.deepEqual(totals(row.summary),counts)
      assert.deepEqual(targets(row.details.risks),[target])
      for(const data of [snapshot,board]){
        assert.equal(data.dispatchCount,attempts)
        assert.equal(data.tasks.length,counts[1])
        assert.equal(data.tasks.filter(t=>t.status==='success').length,counts[0])
        const task=data.tasks.find(t=>t.id===taskId)
        assert.deepEqual([task.name,task.run,task.current,task.status],[title,projectId+'-run',dispatch,kind==='decision'?'pending':'blocked'])
        assert.deepEqual(data.gates.map(g=>g.task),kind==='decision'?[taskId]:[])
      }
      assert.equal(board.tasks.find(t=>t.id===taskId).space,projectId+'::local')
      assert.deepEqual(snapshot.alerts.map(a=>[a.op,a.id,a.kind]),[['task',taskId,kind]])
    }
    const retried=single.get('a').tasks.find(t=>t.id==='a-t0')
    assert.equal(retried.current,'a-d0')
    assert.deepEqual(retried.attempts.map(d=>d.id).sort(),['a-d0','a-earlier'])
    assert.match(report.text,/派发任务完成 5 \/ 7/)
    assert.match(report.text,/待决定 1 项 · 阻塞 1 项/)
    assert.match(report.text,/【项目 \d（甲）】派发任务 · 甲任务5 · 待拍板/)
    assert.match(report.text,/【项目 \d（乙）】派发任务 · 乙任务2 · 阻塞/)
    assert.doesNotMatch(report.text,/部分数据|读取不全|仅在甲决定|same|a-run|b-run/)
  })
}

test('当前工作区没有仓库前缀，另一已知项目工作树已删除，仍能分别核实同号任务',async()=>{
  const f=inputs()
  f.worktrees.find(w=>w.repoId==='a').worktreeId='local-a'
  for(const w of f.workers)w.resource.worktreeId=w.runId==='a-run'?'local-a':'b::removed'
  const {batch,model,report}=await read(f)
  assert.deepEqual([batch.partial,model.partial,report.partial],[false,false,false])
  assert.deepEqual(totals(model.summary),[5,7,1,1])
  assert.deepEqual(batch.projects.map(p=>p.snapshot.tasks.find(t=>t.id==='same').historical),[false,true])
})

test('两个运行都包含甲乙的派发，单项目不借同号关联另一运行的任务或决策',async()=>{
  const f=inputs({repeat:true})
  for(const [dispatch,run] of [['a-d1','b-run'],['b-d0','a-run']]){
    f.workers.find(w=>w.dispatchId===dispatch).runId=run
    f.tasks.find(t=>t.dispatch_id===dispatch).run_id=run
  }
  const {batch,model,report,single}=await read(f)
  assert.deepEqual([batch.partial,model.partial,report.partial],[false,false,false])
  assert.deepEqual(totals(model.summary),[5,7,1,1])
  for(const [id,title,count] of [['a','甲任务5',5],['b','乙任务2',2]]){
    for(const board of [single.get(id),batch.projects.find(p=>p.projectId===id).snapshot]){
      assert.equal(board.tasks.length,count)
      assert.deepEqual(board.tasks.filter(t=>t.id==='same').map(t=>[t.run,t.name]),[[id+'-run',title]])
      assert.deepEqual(board.gates.map(g=>g.task),id==='a'?['same']:[])
    }
  }
})

test('同运行同任务只去完全重复行，保留其他派发、状态冲突和投影前的差异',async()=>{
  const f=inputs({repeat:true})
  const first=f.tasks.find(t=>t.id==='a-t0')
  for(const variant of [{...first,dispatch_id:'a-earlier'},{...first,status:'blocked'},{...first,extra:'original'}]){
    f.tasks.push(variant,{...variant})
  }
  const {batch,model,report,single}=await read(f)
  for(const board of [single.get('a'),batch.projects[0].snapshot]){
    assert.equal(board.dispatchCount,6)
    assert.deepEqual(board.tasks.filter(t=>t.id==='a-t0').map(t=>[t.current,t.status]),[
      ['a-d0','success'],['a-earlier','success'],['a-d0','blocked'],['a-d0','success']
    ])
  }
  assert.deepEqual(model.projects.map(p=>p.partial),[true,false])
  assert.equal(report.partial,true)
  assert.equal(model.summary.dispatchDone,4)
  assert.equal(model.summary.dispatchTotal,7)
})

test('同项目同号存在不同运行时只隔离该项目，另一项目保留阻塞',async()=>{
  const f=inputs()
  f.workers.push({taskId:'same',runId:'a-conflict',dispatchId:'a-other',resource:{worktreeId:'a::local'}})
  f.tasks.push({id:'same',run_id:'a-conflict',dispatch_id:'a-other',display_name:'冲突行',status:'success'})
  const {batch,model,report}=await read(f)
  assert.deepEqual(batch.projects.map(p=>p.partial),[true,false])
  assert.deepEqual(totals(model.summary),[5,6,0,1])
  assert.deepEqual(targets(model.details.risks),[['b','task','same','乙任务2','blocked']])
  assert.equal(report.partial,true)
  assert.doesNotMatch(report.text,/甲任务5|冲突行/)
  assert.match(report.text,/乙任务2 · 阻塞/)
})

test('相同派发 ID 的证据跨工作区矛盾，不能用项目隔离掩盖冲突',async()=>{
  const f=inputs()
  f.workers.find(w=>w.dispatchId==='b-d1').dispatchId='a-d4'
  const {batch,model,report}=await read(f)
  assert.deepEqual(batch.projects.map(p=>p.partial),[true,true])
  assert.deepEqual(totals(model.summary),[5,5,0,0])
  assert.equal(report.partial,true)
  assert.doesNotMatch(report.text,/甲任务5|乙任务2/)
})

test('另一次派发没有可靠的项目归属，不能凭运行不同把它当作其他项目',async()=>{
  const f=inputs({collision:false})
  f.workers.push({taskId:'a-t4',runId:'unknown',dispatchId:'unresolved',resource:{worktreeId:'missing'}})
  const {batch,model,report}=await read(f)
  assert.deepEqual(batch.projects.map(p=>p.partial),[true,false])
  assert.deepEqual(totals(model.summary),[5,6,0,1])
  assert.doesNotMatch(report.text,/甲任务5/)
})
