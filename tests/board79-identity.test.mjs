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
