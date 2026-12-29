import test from 'node:test'
import assert from 'node:assert/strict'
import {previewFixture} from './fixtures/board71.mjs'
import {collect} from '../src/reader.ts'
const fixture=()=>previewFixture({id:'dispatch',size:4,count:0,unlinked:0,tasks:16,completed:0})
const owner=a=>a.ownerSource==='归属冲突'?undefined:a.botId||a.ownerId

test('真实字段形态 · 四个 Bot 各四个执行会话，含被过滤父会话和仅派发可回查的执行会话',async()=>{
  const f=fixture()
  f.bots.forEach(b=>b.name='同名')
  f.tree.agents.push({...f.tree.agents[12],paneKey:'alias'})
  f.state.details.reverse()
  const b=await f.board()
  assert.equal(b.agents.length,16)
  assert.equal(b.tasks.length,16)
  assert.equal(new Set(b.agents.map(a=>a.session)).size,16)
  for(const d of f.state.details){
    const a=b.agents.find(a=>a.session===d.assignee_orca_session_id)
    assert.equal(owner(a),f.bots[f.chats.findIndex(c=>c.id===d.creator_orca_session_id)].id)
  }
  for(const bot of f.bots)assert.equal(b.agents.filter(a=>owner(a)===bot.id).length,4)
  assert.equal(b.agents.filter(a=>a.ownerSource==='派发来源').length,8)
  assert.equal(b.agents.filter(a=>a.ownerSource==='群聊父会话').length,4)
  assert.equal(b.coverage.members,0)
  assert.doesNotMatch(JSON.stringify(b),/bot-group-member-|host-pane-|seat-|PRIVATE|DO_NOT_USE/)
})

const historyFixture=(id='ended')=>previewFixture({id,size:4,count:0,unlinked:0,tasks:16,completed:16})
function checkHistory(f,b,active=false){
  assert.equal(b.agents.length,17)
  assert.equal(new Set(b.agents.map(a=>a.session)).size,17)
  assert.equal(b.agents.filter(a=>a.state==='working').length,active?16:0)
  assert.equal(b.agents.filter(a=>a.state==='done').length,active?1:17)
  assert.ok(b.agents.every(a=>!a.botId&&!a.parent&&!a.historyOnly))
  assert.deepEqual(b.parents,[])
  assert.equal(b.tasks.length,16)
  assert.equal(b.coverage.members,0)
  for(const [i,{session,bot}] of f.expected.entries()){
    const a=b.agents.find(a=>a.session===session)
    assert.equal(owner(a),f.bots[bot]?.id)
    if(bot===null)continue
    assert.equal(a.ownerSource,'派发来源')
    assert.equal(a.primaryTaskId,'t'+i)
  }
  assert.deepEqual(f.bots.map(x=>b.agents.filter(a=>owner(a)===x.id).length),[4,4,4,4])
  assert.doesNotMatch(JSON.stringify(b),/bot-group-member-|retired-pane-|PRIVATE|DO_NOT_USE|SECRET/)
}

test('匿名 17 行 · 运行到已结束、终端释放、跨工作区发起成员关闭、换窗格、再刷新与冷启动',async()=>{
  const f=historyFixture()
  for(const [i,c] of f.chats.entries()){
    c.closed=false
    f.state.worktrees[1].agents.push({paneKey:'seat-'+i,orcaSessionId:c.id,state:'working'})
  }
  for(const a of [...f.tree.agents,...f.state.agentRows])if(a.orcaSessionId!==f.expected.at(-1).session)a.state='working'
  for(const w of f.workers){w.terminalState='active';w.agentTerminalHandle='temporary-'+w.taskId}
  checkHistory(f,await f.board(),true)
  f.state.worktrees[1].agents=[]
  for(const c of f.chats)c.closed=true
  for(const a of [...f.tree.agents,...f.state.agentRows])a.state='done'
  for(const w of f.workers){w.terminalState='released';delete w.agentTerminalHandle}
  f.tree.agents.reverse()
  f.state.details.reverse()
  f.workers.reverse()
  for(const a of f.tree.agents)a.paneKey='changed-'+a.paneKey
  checkHistory(f,await f.board())
  checkHistory(f,await f.board())
  const fresh=historyFixture()
  checkHistory(fresh,await fresh.board())
})

test('紧凑工作树缺已结束行 · 只补本项目 agent list 的明确会话，不复活原生子级或同路径外项目',async()=>{
  const f=historyFixture()
  f.tree.agents=[]
  f.state.agentRows.forEach(a=>{a.title='SECRET';a.agent='codex'})
  f.state.agentRows.push({...f.state.agentRows[0],paneKey:'previous-pane'})
  f.state.worktrees.push({worktreeId:'other',repoId:'different',agents:[],path:f.tree.path,displayName:f.tree.displayName})
  for(const extra of [{worktreeId:'other'},{worktreeId:''},{hostId:'remote'},{kind:'terminal'},{state:'idle'}]){
    const n=f.state.agentRows.length
    f.state.agentRows.push({...f.state.agentRows[0],paneKey:'extra-'+n,orcaSessionId:'elsewhere-'+n,...extra})
  }
  checkHistory(f,await f.board())
  f.tree.repoId=''
  const missing=await f.board()
  assert.equal(missing.agents.length,0)
  assert.equal(missing.coverage.members,0)
})

test('精确任务与派发别名只匹配一次，重试、只有旧窗格、重复任务归属都不猜配',async()=>{
  const f=historyFixture()
  for(const d of f.state.details){
    const row=f.state.agentRows.find(a=>a.orcaSessionId===d.assignee_orca_session_id)
    delete d.assignee_orca_session_id
    const i=Number(d.task_id.slice(1))
    if(i%2===0)row.dispatchId=d.id
    else row.taskId=d.task_id
  }
  checkHistory(f,await f.board())
  const at=i=>f.state.agentRows.find(a=>a.orcaSessionId===f.expected[i].session)
  const detail=i=>f.state.details.find(d=>d.id==='d'+i)
  delete at(0).dispatchId
  detail(0).assignee_pane_key=at(0).paneKey
  f.workers.push({...f.workers.find(w=>w.taskId==='t1'),dispatchId:'old-attempt'})
  f.workers.push({taskId:'t5',dispatchId:'prior-elsewhere',runId:'r',resource:{worktreeId:'other::work'}})
  at(16).taskId=at(3).taskId
  const calls=[]
  const b=await collect(f.project,{links:{keys:[]},cliFn:(...args)=>{
    if(args[1]==='dispatch-show')calls.push(args.at(-1))
    return f.cliFn(...args)
  }})
  assert.equal(calls.length,16)
  for(const i of [0,1,3,5,16])assert.equal(owner(b.agents.find(a=>a.session===f.expected[i].session)),undefined)
  assert.equal(b.agents.filter(owner).length,12)
})

test('已结束 · 丢失、冲突、工作区矛盾、同名、只有终端或同工作区单个 Bot 均不能补头像',async()=>{
  for(const mode of ['disputed','unproven']){
    const f=historyFixture(mode)
    f.tree.botId=f.bots[0].id
    f.bots.forEach(b=>b.name='同名')
    for(const a of f.tree.agents)a.taskTitle='工作包 1'
    f.workers[0].agentTerminalHandle=f.tree.agents[0].paneKey
    const b=await f.board()
    assert.equal(b.agents.length,17)
    assert.ok(!b.agents.some(owner))
  }
  const f=historyFixture()
  const worker=i=>f.workers.find(w=>w.dispatchId==='d'+i)
  const detail=i=>f.state.details.find(d=>d.id==='d'+i)
  worker(0).resource.worktreeId='elsewhere'
  worker(1).projection.workspace.id='elsewhere'
  f.workers.push({...worker(2),resource:{worktreeId:'other::x'},projection:{workspace:{id:'other::x'}}})
  f.workers.push({...worker(7),orcaSessionId:f.expected[8].session})
  worker(8).projection.taskId='contradiction'
  detail(3).run_id='mismatch'
  detail(4).id='unexpected-attempt'
  detail(5).creator_orca_session_id='bot-group-member-unknown'
  detail(6).creator_pane_key='closed-seat'
  f.state.worktrees[1].agents=[{paneKey:'closed-seat',orcaSessionId:f.chats[1].id}]
  delete detail(6).creator_orca_session_id
  f.chats[3].projectId='other'
  const b=await f.board()
  for(const [i,{session,bot}] of f.expected.entries()){
    const a=b.agents.find(a=>a.session===session)
    assert.equal(owner(a),i<=8||bot===3?undefined:f.bots[bot]?.id)
  }
})

test('缺失、截断与只读边界 · 共享读取和仅查候选不读历史派发，异常不进入板面',async()=>{
  const f=historyFixture()
  let calls=0
  const cliFn=async(...args)=>{
    if(args[1]==='dispatch-show'){calls++;throw Error('SECRET')}
    return f.cliFn(...args)
  }
  for(const extra of [{},{links:{keys:[],lookup:'members'},lookupOnly:true},{links:{keys:[],unavailable:true}}]){
    const b=await collect(f.project,{cliFn,...extra})
    assert.equal(calls,0)
    assert.ok(!b.agents.some(owner))
  }
  const b=await collect(f.project,{cliFn,links:{keys:[]}})
  assert.equal(calls,16)
  f.state.truncated=true
  const partial=await collect(f.project,{cliFn,links:{keys:[]}})
  assert.ok(partial.choicesPartial&&!partial.agents.some(owner))
  assert.equal(calls,16)
  assert.equal(b.agents.length,17)
  assert.ok(!b.agents.some(owner))
  assert.doesNotMatch(JSON.stringify(b),/SECRET/)
})

test('已结束 · 同项目另一工作区的已结束创建者与群成员来源一致才回溯，不能画出派发父子关系',async()=>{
  const f=historyFixture()
  const creator={paneKey:'initiator',orcaSessionId:'initiator-session',state:'done',botId:f.bots[0].id}
  f.state.worktrees.push({worktreeId:'another',repoId:f.project.id,agents:[creator]})
  const d=f.state.details.find(x=>x.id==='d1')
  d.creator_orca_session_id=creator.orcaSessionId
  const target=b=>b.agents.find(a=>a.session===d.assignee_orca_session_id)
  const ok=target(await f.board())
  assert.equal(owner(ok),creator.botId)
  assert.equal(ok.parent,'')
  f.state.worktrees.at(-1).repoId='foreign'
  assert.equal(owner(target(await f.board())),undefined)
  f.state.worktrees.pop()
  const [row]=f.state.details
  row.creator_orca_session_id=f.chats[0].id
  row.assignee_orca_session_id=d.assignee_orca_session_id
  d.creator_orca_session_id=f.chats[1].id
  assert.equal(owner(target(await f.board())),undefined)
})

test('同一父会话两个别名只保留一套子级，指向不同身份则阻断',async()=>{
  const f=previewFixture({id:'native',size:4,count:0,unlinked:0,tasks:4,completed:0})
  const first=f.tree.agents[0]
  f.tree.agents.push({...structuredClone(first),paneKey:'alternate'})
  for(const [i,parentPaneKey] of ['alternate',f.tree.agents[1].paneKey].entries()){
    const row={paneKey:'leaf-'+i,orcaSessionId:'session-'+i,state:'working',parentPaneKey:first.paneKey}
    f.tree.agents.push(row)
    f.state.agentRows.push({...row,parentPaneKey,worktreeId:f.tree.worktreeId})
  }
  const b=await f.board()
  assert.equal(b.agents.length,22)
  assert.equal(b.agents.filter(a=>!a.session&&a.parent===first.paneKey).length,4)
  assert.equal(b.agents.find(a=>a.id==='leaf-0').ownerSource,undefined)
  assert.equal(b.agents.find(a=>a.id==='leaf-0').parent,first.paneKey)
  assert.equal(b.agents.find(a=>a.id==='leaf-1').ownerSource,'归属冲突')
})

for(const native of [false,true])test(native?'16 个原生子级沿四个执行父级回溯，跨别名去重':'16 个无直接 Bot 的执行会话由群父链及同项目精确派发回溯',async()=>{
  const f=previewFixture({id:native?'native':'executions',size:4,count:0,unlinked:0,tasks:native?4:16,completed:0})
  f.bots.forEach(bot=>bot.name='同名')
  for(const a of f.tree.agents)assert.ok(!a.botId&&!a.botOwner)
  f.tree.agents.push({...structuredClone(f.tree.agents[0]),paneKey:'alternate'})
  const b=await f.board()
  const roots=b.agents.filter(a=>a.session)
  assert.equal(roots.length,native?4:16)
  const rows=b.agents.filter(a=>native?!a.session:a.session)
  assert.equal(rows.length,16)
  assert.equal(new Set(rows.map(a=>a.id)).size,16)
  assert.ok(rows.every(a=>!a.botId))
  for(const d of f.state.details){
    const parent=roots.find(a=>a.session===d.assignee_orca_session_id)
    assert.equal(owner(parent),f.bots[f.chats.findIndex(c=>c.id===d.creator_orca_session_id)].id)
    if(native)assert.equal(rows.filter(a=>a.parent===parent.id).length,4)
  }
  if(!native)for(const bot of f.bots)assert.equal(rows.filter(a=>owner(a)===bot.id).length,4)
  assert.equal(b.coverage.members,0)
  assert.doesNotMatch(JSON.stringify(b),/bot-group-member-|host-pane-|seat-|PRIVATE|DO_NOT_USE/)
})

test('原生子级有独立身份时不继承，同一父会话的矛盾、缺证据与异项目不误认',async()=>{
  const f=previewFixture({id:'native',size:4,count:0,unlinked:0,tasks:4,completed:0})
  const [a,b,c,d]=f.tree.agents
  a.children[0].botId=f.bots[3].id
  b.children[0].botId=f.bots[1].id
  b.children[0].botOwner={botId:f.bots[2].id}
  delete f.state.details[2].creator_orca_session_id
  f.chats[2].projectId='elsewhere'
  const snapshot=await f.board()
  const byId=id=>snapshot.agents.find(row=>row.id===id)
  assert.equal(owner(byId(a.paneKey)),f.bots[1].id)
  assert.equal(owner(snapshot.agents.find(row=>row.parent===a.paneKey)),f.bots[3].id)
  assert.equal(snapshot.agents.find(row=>row.parent===b.paneKey).ownerSource,'归属冲突')
  for(const row of [c,d])assert.equal(owner(byId(row.paneKey)),undefined)
})

test('嵌套派发来源不受返回顺序影响，循环、同会话多个归属和执行 ID 不一致时退回通用图标',async()=>{
  const f=fixture(),d=f.state.details
  d[8].creator_orca_session_id='exec-9'
  d[9].creator_orca_session_id='exec-10'
  d[11].creator_orca_session_id='exec-12'
  d[12].creator_orca_session_id='exec-11'
  f.workers[13].orcaSessionId='another'
  f.tree.agents[14].parentPaneKey='executor-8'
  d[14].creator_orca_session_id=f.chats[2].id
  const b=await f.board()
  for(const i of [8,9,10])assert.equal(owner(b.agents[i]),f.bots[3].id)
  for(const i of [11,12,13,14])assert.equal(owner(b.agents[i]),undefined)
  assert.equal(b.tasks.length,16)
  assert.equal(b.tasks.find(t=>t.id==='t8').agentId,'executor-8')
  assert.equal(b.tasks.find(t=>t.id==='t8').agentLinkSource,'id')
})


test('紧凑工作树缺行时精确合并活动会话，排除外项目和非活动行，不引入聊天标题',async()=>{
  const f=fixture()
  f.tree.agents=f.tree.agents.slice(0,13)
  f.state.agentRows[13].title='REDACTED'
  f.state.agentRows[14].state='idle'
  f.state.agentRows[15].worktreeId='elsewhere'
  const b=await f.board()
  assert.equal(b.agents.length,14)
  assert.equal(owner(b.agents.find(a=>a.session==='exec-13')),f.bots[0].id)
  assert.doesNotMatch(JSON.stringify(b),/REDACTED/)
})

test('自身优先于父会话，不同身份、同名跨群、缺失、错误执行 ID、派发矛盾、跨项目与重复行',async()=>{
  const f=fixture()
  const {agents}=f.tree
  agents[0].botId=f.bots[3].id
  f.state.agentRows[0].botId=agents[0].botId
  f.state.details[4].creator_orca_session_id=f.chats[0].id
  delete f.state.details[8].creator_orca_session_id
  f.state.details[9].assignee_orca_session_id='gone'
  f.state.details[10].run_id='different'
  f.state.details[11].assignee_pane_key=agents[12].paneKey
  f.state.agentRows[13].botId=f.bots[2].id
  f.tree.agents.push({...agents[14],botId:f.bots[1].id},{...agents[14],botId:f.bots[2].id})
  f.state.worktrees.push({repoId:'elsewhere',worktreeId:'foreign',agents:[{paneKey:'another',orcaSessionId:agents[15].orcaSessionId}]})
  const b=await f.board()
  assert.equal(owner(b.agents[0]),f.bots[3].id)
  assert.equal(owner(b.agents[13]),f.bots[2].id)
  for(const i of [4,8,9,10,11,12,14,15])assert.equal(owner(b.agents[i]),undefined,String(i))
})

test('跨项目群与原生子级 · 冲突只影响该身份，独立子级优先，缺字段不按标题或模型补归属',async()=>{
  const f=fixture()
  f.chats[1].projectId='foreign'
  f.tree.agents[5].subagentObservation='live'
  f.tree.agents[5].children=[{id:'child',kind:'agent',membership:'live',state:'working',botId:f.bots[3].id}]
  f.tree.agents[5].children.push({id:'conflict',kind:'agent',membership:'live',state:'working',
    botId:f.bots[0].id,botOwner:{botId:f.bots[3].id}})
  const b=await f.board()
  assert.equal(b.agents.filter(a=>a.parent==='executor-5'&&a.ownerSource==='归属冲突').length,1)
  assert.equal(owner(b.agents.find(a=>a.id==='executor-8')),undefined)
  assert.equal(owner(b.agents.find(a=>a.parent==='executor-5')),f.bots[3].id)
  const calls=[]
  await collect(f.project,{cliFn:(...args)=>{calls.push(args[1]);return f.cliFn(...args)}})
  assert.ok(!calls.includes('dispatch-show')&&!calls.includes('chats'))
})
