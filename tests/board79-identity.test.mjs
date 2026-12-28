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
