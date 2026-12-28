import test from 'node:test'
import assert from 'node:assert/strict'
import {collect} from '../src/reader.ts'
import {previewFixture} from './fixtures/board71.mjs'

const sample=()=>previewFixture({id:'collaboration',size:6,count:0,unlinked:0,tasks:0,completed:0})
const numbers=items=>items.map(row=>row.number).sort((a,b)=>a-b)
async function select(f,name){
  if(name==='207'){
    const {choices}=await f.find(name)
    return {lookup:name,key:choices.find(c=>c.key.startsWith('item-')).key,remove:false}
  }
  const {choices}=await f.find('group',name)
  return {lookup:'group',groupName:name,keys:choices.map(c=>c.key),remove:false}
}
async function plan(f,change){
  const revision=(await f.board()).linkRevision
  const {review,impact}=await f.review(change)
  return {impact,save:()=>f.edit({...change,revision,review})}
}
async function check(f,expected,records,revision){
  const b=await f.board()
  assert.equal(new Set(b.agents.map(a=>a.botId)).size,expected)
  assert.equal(b.agents.filter(a=>a.parent).length,3)
  assert.equal(b.agents.filter(a=>!a.historyOnly&&!a.parent&&a.state==='working').length,3)
  assert.equal(b.linkRevision,revision)
  assert.equal(b.items.length,records)
  assert.equal(b.stages.length,records)
  assert.equal(new Set(b.stages.map(s=>s.id)).size,records)
  assert.equal(b.tasks.length,0)
  assert.doesNotMatch(JSON.stringify([...f.map]),/协作组|文档|编写快速入门|bot-group-member/)
  return b
}

for(const first of [true,false])test(first?'先保留单项，再确认两个群':'确认两个群后保留单项',async()=>{
  const f=sample()
  const a=await select(f,'设计协作组'),b=await select(f,'发布协作组'),single=await select(f,'207')
  const canceled=await plan(f,a)
  assert.deepEqual(numbers(canceled.impact.added),[207,208])
  assert.equal(canceled.impact.bots,1)
  await check(f,5,6,0)
  let rev=0
  async function keep(){
    const {impact,save}=await plan(f,single)
    assert.equal(impact.bots,0)
    assert.equal(impact.sessions,0)
    assert.deepEqual(numbers(impact.added),first?[207]:[])
    assert.deepEqual(numbers(impact.kept),first?[]:[207])
    await save()
    await assert.rejects(plan(f,single),/重复/)
    await check(f,first?5:6,first?7:9,++rev)
  }
  if(first)await keep()
  const design=await plan(f,a)
  assert.deepEqual(numbers(design.impact.added),first?[208]:[207,208])
  assert.equal(design.impact.bots,1)
  await design.save()
  await assert.rejects(plan(f,a),/重复/)
  const covered=await check(f,6,8,++rev)
  assert.deepEqual(covered.links.find(o=>o.key===a.keys[0]).records,['编写快速入门','补充常见问题'])
  const release=await plan(f,b)
  assert.deepEqual(numbers(release.impact.added),[209])
  assert.equal(release.impact.bots,0)
  await release.save()
  await check(f,6,9,++rev)
  if(!first)await keep()
  const history=(await f.board()).stages.find(s=>s.name==='补充常见问题')
  assert.equal(history.finished,f.items[7].closedAt)
  assert.ok(history.finished<=Date.now()-8*86400000)
  f.chats[5].title='已改名'
  const remove=await plan(f,{remove:true,key:a.keys[0]})
  assert.deepEqual(numbers(remove.impact.removed),[208])
  assert.deepEqual(numbers(remove.impact.kept),[207,209])
  assert.equal(remove.impact.bots,0)
  assert.equal(remove.impact.sessions,-1)
  await check(f,6,9,rev)
  await remove.save()
  const current=await check(f,6,8,++rev)
  assert.deepEqual(current.stages.map(s=>s.name).filter(n=>/快速入门|常见问题|发版说明/.test(n)).sort(),['整理发版说明','编写快速入门'])
  const reopen=sample()
  for(const [k,v] of f.map)reopen.map.set(k,structuredClone(v))
  await check(reopen,6,8,rev)
  const last=await plan(reopen,{remove:true,key:b.keys[0]})
  assert.equal(last.impact.bots,-1)
  await last.save()
  await check(reopen,5,7,++rev)
})

test('确认前底层记录或归属改变时重新核对，不写旧计划',async()=>{
  const f=sample(),a=await select(f,'设计协作组')
  const old=await plan(f,a)
  f.add(5)
  await assert.rejects(old.save(),/影响范围已变化/)
  await check(f,5,6,0)
  const fresh=await plan(f,a)
  assert.equal(fresh.impact.added.length,3)
  f.chats[5].projectId='another'
  await assert.rejects(fresh.save(),/变化|核对|不完整/)
  await check(f,5,6,0)
})

test('两个窗口相同修订的确认只有一次生效，来源不完整和重复提交均无部分写入',async()=>{
  const f=sample(),a=await select(f,'设计协作组')
  const stale=await plan(f,a)
  const results=await Promise.allSettled([stale.save(),stale.save()])
  assert.equal(results.filter(r=>r.status==='fulfilled').length,1)
  assert.match(results.find(r=>r.status==='rejected').reason.message,/已变更/)
  await check(f,6,8,1)
  const release=await plan(f,await select(f,'发布协作组'))
  f.chats[6].absent=true
  await assert.rejects(release.save(),/已变化/)
  await check(f,6,8,1)
})

test('成员详情只引用此会话的已显示记录，单项不生成人，改名、停用与非本机读取各自隔离',async()=>{
  const f=sample(),a=await select(f,'设计协作组'),b=await select(f,'发布协作组')
  const single=await select(f,'207')
  await (await plan(f,single)).save()
  const pending=await f.board()
  assert.equal(pending.agents.filter(r=>r.botId===f.bots[5].id).length,0)
  const records=board=>board.agents.filter(r=>r.botId===f.bots[5].id)
    .map(r=>board.agentItems[r.id].map(id=>board.items.find(i=>i.id===id).number).sort()).sort()
  await (await plan(f,b)).save()
  assert.deepEqual(records(await f.board()),[[209]])
  await (await plan(f,a)).save()
  f.chats[5].title=f.chats[6].title='改名后同名'
  const snapshot=await f.board()
  assert.deepEqual(records(snapshot),[[207,208],[209]])
  assert.doesNotMatch(JSON.stringify(snapshot.agentItems),/改名|协作组|bot-group-member|private|文档/)
  await (await plan(f,{remove:true,key:a.keys[0]})).save()
  assert.deepEqual(records(await f.board()),[[209]])
  const shared=await collect(f.project,{cliFn:f.cliFn})
  assert.ok(!('agentItems' in shared))
  assert.doesNotMatch(JSON.stringify(shared),/编写快速入门|整理发版说明|补充常见问题|改名后同名/)
})
