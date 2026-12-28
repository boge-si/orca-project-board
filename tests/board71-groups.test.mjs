import test from 'node:test'
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {mkdtemp,rm} from 'node:fs/promises'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {fixture,previewFixture} from './fixtures/board71.mjs'
import {collect} from '../src/reader.ts'
import {checkedChoices,storedLinks} from '../src/worker.ts'
import {publishLayout,readSharedRaw} from '../src/sharing.ts'
import {present,tools} from '../mcp/queries.ts'

const empty={size:2,count:0,unlinked:0,tasks:0,completed:0}
const practice=()=>previewFixture({id:'practice',...empty})
const spring='春季排期组', autumn='秋季排期组'
const find=async(f,name=spring)=>(await f.find('group',name)).choices.map(o=>o.key)
const save=(f,keys,groupName=spring)=>f.edit({keys,groupName,lookup:'group',remove:false})
const numbers=async f=>(await f.board()).items.map(i=>i.number).sort()

test('同 Bot 两群 · 零事项和同一更新时间不能作依据，未精确核对不能从普通列表或直接保存绕过',async()=>{
  const f=practice()
  const b=await f.board()
  assert.deepEqual([b.coverage.members,b.coverage.pending,b.agents.length,b.items.length],[0,4,0,0])
  const {choices}=await f.find('members')
  assert.equal(choices.length,4)
  assert.equal(new Set(choices.map(o=>o.updated)).size,1)
  assert.ok(choices.every(o=>o.disabled&&o.count===0&&!o.examples.length))
  const [key]=await find(f)
  for(const edit of [{key},{keys:[key]}])
    await assert.rejects(f.edit({...edit,lookup:'members',remove:false}),/全部未保存/)
  await assert.rejects(f.edit({key,lookup:'group',groupName:spring,remove:false}),/参数错误/)
  await assert.rejects(save(f,[key],'  '),/完整群名/)
  assert.equal(f.map.size,0)
})

test('完整名称逐字匹配，跨 Bot 一次找齐且只有成员键，无前缀、大小写、空格或相似字匹配',async()=>{
  const f=practice()
  const title='示例 X_1'
  f.chats[0].title=f.chats[1].title=title
  f.bots[1].name=f.bots[0].name
  for(const name of ['示例','示例 X_1 ','示例 x_1','示例 X_１',' '+title,f.bots[0].name])
    assert.deepEqual(await find(f,name),[])
  const hits=await find(f,title)
  assert.equal(hits.length,2)
  assert.ok(hits.every(k=>k.startsWith('member-')))
  assert.deepEqual(hits.sort(),f.bots.map((b,i)=>'member-'+createHash('sha256')
    .update(JSON.stringify([f.project.id,b.id,f.chats[i].id])).digest('hex').slice(0,24)).sort())
  const other=await find(f,autumn)
  assert.equal(other.length,2)
  await assert.rejects(save(f,[hits[0],other[0]],title),/全部未保存/)
  assert.equal(f.map.size,0)
})

test('重名、缺名、重复返回和不同稳定群标识 · 不按群名合群',async()=>{
  const f=previewFixture({id:'ambiguous',...empty})
  const members=await f.find('members')
  assert.equal(members.choices.length,3)
  assert.ok(members.choices.every(o=>o.disabled))
  const duplicate=await f.find('group','重名演练组')
  assert.equal(duplicate.ambiguous,true)
  assert.deepEqual(duplicate.choices,[])
  const same=practice()
  same.chats.push({...same.chats[0],botIndex:0})
  assert.equal((await find(same)).length,2)
  const g=fixture({...empty,room:true})
  g.chats[0].title=g.chats[1].title=spring
  assert.equal((await find(g)).length,2)
  assert.ok((await find(g)).every(k=>k.startsWith('member-')))
  g.chats[1].groupId='other-room'
  assert.equal((await g.find('group',spring)).ambiguous,true)
  assert.deepEqual(await find(g),[])
})

test('查全来源后再过滤 · 已关闭、归属外部、已自动或手动关联的同名行不能消除歧义',async()=>{
  for(const mutate of [
    f=>f.chats[2].closed=true,
    f=>f.chats[2].projectId='other',
    f=>f.chats[2].projectId=f.project.id,
    async f=>save(f,await find(f,autumn),autumn)
  ]){
    const f=practice()
    const selected=await find(f)
    await mutate(f)
    f.chats[2].title=spring
    const prev=structuredClone([...f.map])
    const hits=await f.find('group',spring)
    assert.equal(hits.ambiguous,true)
    assert.equal(hits.choices.length,0)
    await assert.rejects(save(f,selected),/无法唯一区分/)
    assert.deepEqual([...f.map],prev)
    assert.ok((await f.find('members')).choices.every(o=>o.disabled))
  }
})

test('保存重查 · 改名、缺失、去向改变或同名新增使整批失败，另一项也不能写入',async()=>{
  for(const mutate of [
    f=>f.chats[0].title='名称已变化',
    f=>delete f.chats[0].title,
    f=>delete f.chats[2].title,
    f=>f.chats[0].projectId='other',
    f=>f.chats[0].absent=true,
    f=>f.chats.push({...f.chats[0],botIndex:0,id:'bot-group-member-new'})
  ]){
    const f=practice()
    const keys=await find(f)
    assert.equal(keys.length,2)
    mutate(f)
    await assert.rejects(save(f,keys),/全部未保存/)
    assert.equal(f.map.size,0)
  }
})

test('只勾选一个成员 · 群名和 Bot 名更改不影响绑定，另一群、未选成员和后来加入者隔离，解绑重开仍生效',async()=>{
  const f=practice()
  const [key]=await find(f)
  assert.deepEqual(await save(f,[key]),{revision:1,count:1})
  assert.deepEqual(await storedLinks(f.storage,f.project.id),{revision:1,keys:[key]})
  f.bots[0].name='新显示名'
  f.chats[0].title='改名后的群'
  f.arrive()
  f.join('新同事')
  f.chats.at(-1).title=f.chats[0].title
  f.add(2).chat.id=f.chats.at(-1).id
  const after=await f.board()
  assert.equal(after.coverage.followed,1)
  assert.equal(after.coverage.gap,4)
  assert.deepEqual(await numbers(f),[101])
  assert.deepEqual((await f.find('members')).choices.filter(o=>!o.disabled).map(o=>o.count),[1])
  assert.ok(after.links[0].label.includes('新显示名'))
  await f.edit({key,remove:true})
  assert.deepEqual(await numbers(f),[])
  const reopened=practice()
  reopened.arrive()
  for(const [k,v] of f.map)reopened.map.set(k,structuredClone(v))
  assert.deepEqual(await numbers(reopened),[])
  assert.equal((await reopened.board()).coverage.members,0)
})

test('关联前后已有工作与新增工作均只认已选会话，兼容早期键和工作树明确证据',async()=>{
  const f=practice()
  f.arrive()
  const keys=await find(f,autumn)
  assert.deepEqual(await save(f,keys,autumn),{revision:1,count:2})
  assert.deepEqual(await numbers(f),[103,104])
  f.chats[2].title=f.chats[0].title
  f.add(0)
  f.add(0).chat.id=f.chats[2].id
  assert.deepEqual(await numbers(f),[103,104,106])
  assert.equal((await f.find('group',spring)).ambiguous,true)
  const prior=fixture()
  prior.chats[0].title=spring
  const hits=await prior.find('group',spring)
  assert.match(hits.choices[0].scope,/已自动显示.*只补充/)
  await save(prior,[hits.choices[0].key])
  const b=await prior.board()
  assert.deepEqual([b.agents.length,b.items.length,b.tasks.length],[3,12,49])
  await prior.edit({key:hits.choices[0].key,remove:true})
  const restored=await prior.board()
  assert.deepEqual([restored.agents.length,restored.items.length,restored.tasks.length],[3,11,49])
})

test('空首装和混用项目 · 入口、分项与项目隔离，来源变混用后禁止继续确认',async()=>{
  const blank=previewFixture({id:'blank',...empty})
  const b=await blank.board()
  assert.deepEqual([b.items.length,b.agents.length,b.links.length,b.tasks.length,b.stages.length,b.coverage.pending],[0,0,0,0,0,2])
  assert.equal((await find(blank,'入门练习组')).length,2)
  const mixed=previewFixture({id:'mixed',room:true,size:3,count:5,unlinked:4,tasks:4,completed:1})
  for(const chat of mixed.chats)chat.title=spring
  assert.deepEqual(await find(mixed),[])
  assert.deepEqual(await numbers(mixed),[101])
  for(const id of ['103','105'])assert.deepEqual((await mixed.find(id)).choices,[])
  const {choices}=await mixed.find('102')
  assert.equal(choices.length,1)
  assert.match(choices[0].key,/^item-/)
  await mixed.edit({key:choices[0].key,lookup:'102',remove:false})
  assert.deepEqual(await numbers(mixed),[101,102])
  const f=practice()
  const keys=await find(f)
  f.arrive()
  f.items[1].projectId='other'
  await assert.rejects(save(f,keys),/全部未保存/)
  assert.equal(f.map.size,0)
})

test('隐私 · 只在主动核对时读取群标题，绝不访问消息，CLI、存储、响应、异常和 MCP 不含输入或标题',async()=>{
  const f=practice()
  const secret='PRIVATE_GROUP_SENTINEL'
  let titles=0,messages=0
  for(const [i,c] of f.chats.entries()){
    Object.defineProperty(c,'title',{get(){titles++;return i<2?secret:'PRIVATE_OTHER'}})
    for(const key of ['lastAsked','lastSaid','messages','preview']){
      Object.defineProperty(c,key,{get(){messages++;throw Error(secret)}})
    }
  }
  const args=[]
  const cliFn=(...a)=>{args.push(a);return f.cliFn(...a)}
  const hidden=/PRIVATE|bot-group-member|titleMatch|groupName/
  for(const lookup of [undefined,'107']){
    const b=await collect(f.project,{cliFn,links:{keys:[],lookup}})
    assert.doesNotMatch(JSON.stringify(b),hidden)
  }
  const mcp=await collect(f.project,{cliFn})
  assert.equal(titles,0)
  const result=await collect(f.project,{cliFn,lookupOnly:true,groupName:secret,links:{keys:[],lookup:'group'}})
  assert.equal(titles,4)
  assert.equal(result.choices.length,2)
  assert.doesNotMatch(JSON.stringify([args,result]),hidden)
  const keys=result.choices.map(o=>o.key)
  await save(f,keys,secret)
  f.arrive()
  const board=await f.board()
  assert.equal(titles,8)
  assert.equal(messages,0)
  assert.doesNotMatch(JSON.stringify([[...f.map],board,await f.find('group',secret)]),hidden)
  const post=await collect(f.project,{cliFn})
  assert.equal(post.items.length,0)
  for(const tool of Object.keys(tools).slice(1))
    assert.doesNotMatch(JSON.stringify([present(tool,{},f.project,mcp,null),present(tool,{},f.project,post,null)]),hidden)
  const incomplete=await collect(f.project,{groupName:secret,links:{keys:[],lookup:'group'},
    cliFn:(...a)=>a[1]==='chats'?Promise.reject(Error(secret)):f.cliFn(...a)})
  assert.doesNotMatch(JSON.stringify(incomplete),hidden)
  assert.throws(()=>checkedChoices(incomplete),e=>/全部未保存/.test(e.message)&&!hidden.test(e.message))
  assert.equal(messages,0)
  const dir=await mkdtemp(join(tmpdir(),'board71-query-'))
  const home=process.platform==='win32'?'USERPROFILE':'HOME',previous=process.env[home]
  process.env[home]=dir
  try{
    await publishLayout(f.project.id,{groups:[],order:board.stages.map(s=>s.id)})
    const raw=await readSharedRaw(f.project.id)
    assert.doesNotMatch(raw,/PRIVATE|member-|link-|groupName|titleMatch/)
    assert.deepEqual(JSON.parse(raw).order,[])
  }finally{
    if(previous==null)delete process.env[home]
    else process.env[home]=previous
    await rm(dir,{recursive:true,force:true})
  }
})
