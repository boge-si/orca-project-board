import test from 'node:test'
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {mkdtemp,readFile,readdir,rm} from 'node:fs/promises'
import {fixture} from './fixtures/board71.mjs'
import {collect} from '../src/reader.ts'
import {changeLink,sourceRequest,storedLinks} from '../src/worker.ts'
import {publishLayout} from '../src/sharing.ts'
import {tools,present} from '../mcp/queries.ts'

const keys=async(f,kind='member',lookup='members')=>(await f.find(lookup)).choices
  .map(o=>o.key).filter(k=>k.startsWith(kind+'-'))
const confirm=(f,key,lookup='members')=>f.edit({key,lookup,remove:false})
const revoke=(f,key)=>f.edit({key,remove:true})
const batch=(f,keys)=>f.edit({keys,remove:false,lookup:'members'})
const metric=b=>[b.coverage.members,b.agents.length,b.agents.filter(a=>a.state==='working').length,
  b.stages.filter(s=>s.state==='done'&&!s.accepted).length,b.tasks.filter(t=>t.status==='success').length,b.tasks.length]
const legacyKey=(type,...parts)=>type+'-'+createHash('sha256').update(JSON.stringify(parts)).digest('hex').slice(0,24)

test('单项与整群叠加时，总览、成员、群及自动来源仅预览本项目尚未覆盖的事项',async()=>{
  for(const n of [112,113,108,109]){
    const studio=n<110
    const f=fixture(studio?{id:'studio',room:true,size:4,count:9,unlinked:3,tasks:8,completed:4}:{})
    const initial=await f.board()
    const lookup=String(n)
    const [item]=await keys(f,'item',lookup)
    const [member]=await keys(f,'member',lookup)
    const [room]=await keys(f,'room')
    const remaining=studio?2:4
    async function check(gap){
      const b=await f.board(),{choices}=await f.find('members')
      assert.equal(b.coverage.gap,gap)
      assert.deepEqual(b.tasks,initial.tasks)
      assert.equal(b.items.filter(i=>i.number===n).length,1)
      const members=choices.filter(o=>o.key.startsWith('member-'))
      assert.equal(members.reduce((sum,m)=>sum+m.count,0),gap)
      for(const o of [...choices,...b.links,...b.autoLinks].filter(o=>o.examples)){
        assert.equal(o.count,o.examples.length)
        assert.ok(o.examples.every(number=>!b.items.some(i=>i.number===number)))
        if(o.key===room)assert.equal(o.count,gap)
      }
      if(gap)assert.equal(members.find(o=>o.key===member).count,0,'本次已覆盖，仍可跟进新事项')
    }
    await confirm(f,item,lookup)
    await check(remaining)
    if(room){
      await confirm(f,room)
      await check(0)
      await check(0)
      await revoke(f,room)
      await check(remaining)
    }
    await revoke(f,item)
    assert.equal((await f.board()).coverage.gap,initial.coverage.gap)
    assert.ok((await f.find('members')).choices.find(o=>o.key===member).examples.includes(n))
  }
})

test('成员和群按剩余事项取样，零项不回填自动事项，已覆盖的前四条不挤掉新样本',async()=>{
  const f=fixture({room:true,size:1,count:7,unlinked:6})
  for(const n of ['102','103','104','105'])await confirm(f,(await keys(f,'item',n))[0],n)
  for(const o of (await f.find('members')).choices)assert.deepEqual(o.examples,[106,107])
  const [member]=await keys(f)
  await confirm(f,member)
  const b=await f.board()
  assert.equal(b.coverage.gap,0)
  assert.deepEqual(b.links.find(o=>o.key===member).examples,[])
  assert.deepEqual(b.autoLinks.find(o=>o.key==='auto-'+member).examples,[])
  f.chats[0].groupProjectId=f.project.id
  await revoke(f,member)
  const inferred=await f.board()
  assert.equal(inferred.coverage.gap,0)
  assert.deepEqual(inferred.autoLinks.find(o=>o.key.startsWith('auto-room-')).examples,[])
})

test('按编号找回已停用自动事项，不推荐整个会话，不改变派发与其他单项',async()=>{
  const f=fixture()
  await confirm(f,(await keys(f,'item','113'))[0],'113')
  const before=await f.board()
  const auto=before.autoLinks.find(o=>o.label.endsWith('#101'))
  await revoke(f,auto.key)
  const lookup=await f.find('101')
  assert.deepEqual(lookup.choices,[])
  assert.deepEqual(lookup.restore.map(o=>o.key),[auto.key])
  assert.deepEqual((await f.find('112')).restore,[])
  const disabled=await f.board()
  await confirm(f,lookup.restore[0].key)
  const after=await f.board()
  for(const [b,free] of [[before,38],[disabled,39],[after,38]]){
    assert.deepEqual(metric(b).slice(-2),[45,49])
    assert.equal(b.tasks.length-b.stages.flatMap(s=>s.tasks).length,free)
    assert.ok(b.items.some(i=>i.number===113))
  }
  assert.deepEqual(after.items,before.items)
  assert.deepEqual(after.links,before.links)
  assert.deepEqual((await f.find('101')).restore,[])
})

test('空配置 · 同一份模拟记录，批量确认只增加缺失工作，重复确认不重计',async()=>{
  const f=fixture()
  const before=await f.board()
  assert.deepEqual(metric(before),[1,3,3,11,45,49])
  assert.equal(before.coverage.gap,5)
  assert.equal(before.coverage.pending,6)
  assert.equal(f.map.size,0)
  assert.deepEqual(await keys(f,'room'),[])
  const members=await keys(f)
  assert.equal(members.length,6)
  const result=await batch(f,[...members,members[0]])
  assert.deepEqual(result,{revision:1,count:6})
  await assert.rejects(batch(f,members),/重复/)
  const after=await f.board()
  assert.deepEqual(metric(after),[6,8,3,16,45,49])
  assert.deepEqual(after.tasks,before.tasks)
  assert.equal(after.coverage.gap,0)
  assert.equal(after.coverage.pending,0)
  assert.equal(after.agents.filter(a=>a.parent===after.agents.find(r=>r.state==='working'&&!r.parent).id).length,2)
  assert.ok(after.agents.filter(a=>a.historyOnly).every(a=>a.state==='unknown'&&!a.job&&!a.stateStartedAt))
  assert.ok(after.stages.every(s=>!s.finished&&!s.accepted))
  assert.doesNotMatch(JSON.stringify(after),/PRIVATE|secret-pane|bot-group-member|DO_NOT_USE|private-/)
  f.join('另一人')
  f.add(6)
  f.add(1)
  const later=await f.board()
  assert.deepEqual(metric(later),[6,8,3,17,45,49])
  assert.equal(later.coverage.pending,1)
  assert.equal(later.coverage.gap,1)
})

test('首装全空面板仍有核对入口，按工作区 ID 补充会话，拒绝同名标题猜测',async()=>{
  const f=fixture({id:'no-signals',size:2,count:2,unlinked:2,tasks:0,completed:0})
  delete f.tree.botOwner
  f.chats[0].title=f.project.name
  f.chats[1].title=f.project.name
  f.bots[0].name=f.project.name
  const blank=await f.board()
  assert.deepEqual(metric(blank),[0,0,0,0,0,0])
  assert.equal(blank.coverage.gap,2)
  assert.equal(blank.coverage.pending,2)
  const cliFn=(cmd,...rest)=>cmd==='agent'?{agents:[{worktreeId:f.tree.worktreeId,orcaSessionId:f.chats[1].id,
    botId:f.bots[1].id,state:'working',title:'TITLE_LEAK',lastAssistantMessage:'LAST_LEAK'}]}:f.cliFn(cmd,...rest)
  const direct=await collect(f.project,{cliFn,links:{keys:[]}})
  assert.equal(direct.agents.length,1)
  assert.equal(direct.agents[0].botId,f.bots[1].id)
  assert.equal(direct.items.length,0)
  assert.doesNotMatch(JSON.stringify(direct),/TITLE_LEAK|LAST_LEAK|bot-group-member/)
  const [member]=await keys(f)
  await confirm(f,member)
  assert.deepEqual(metric(await f.board()),[1,3,3,1,0,0])
})

test('升级 · 旧键、单事项、历史分组及排序保持，重命名同名和撤销后重读',async()=>{
  const f=fixture({id:'new-user',size:3,count:3,unlinked:3,tasks:2,completed:1})
  const {id}=f.project
  const member=legacyKey('member',id,f.bots[1].id,f.chats[1].id)
  const single=legacyKey('item',id,f.bots[1].id,f.items[0].uid)
  const layout={revision:7,order:['link-'+single,'local-old'],groups:[{id:'local-old',name:'旧计划',tasks:['t0'],due:'2026-12-31',accepted:true}]}
  f.map.set('layout-'+id,structuredClone(layout))
  f.map.set('sources-'+id,{revision:5,keys:[member,single]})
  f.bots[0].name=f.bots[1].name='同名'
  f.chats[1].title='已改名'
  const b=await f.board()
  assert.equal(b.items.length,1)
  assert.equal(b.links.length,2)
  assert.equal(b.stages[0].id,'link-'+single)
  assert.match(b.itemSources[b.stages[0].id],/成员.*事项/)
  assert.equal(b.stages[1].acceptedAt,undefined)
  assert.deepEqual(b.stages[1].tasks,['t0'])
  assert.deepEqual(f.map.get('layout-'+id),layout)
  await revoke(f,member)
  assert.equal((await f.board()).items.length,1)
  await revoke(f,single)
  const reopened=fixture({id,size:3,count:3,unlinked:3,tasks:2,completed:1})
  for(const [k,v] of f.map)reopened.map.set(k,structuredClone(v))
  const next=await reopened.board()
  assert.equal(next.items.length,0)
  assert.equal(next.layout.revision,7)
  assert.equal(next.linkRevision,7)
  assert.equal(next.stages[0].name,'旧计划')
})

test('真实群标识模拟 · 整群一次确认，改名、增减员、同名异群和一项目多群',async()=>{
  const f=fixture({id:'desk',room:true,size:4,count:4,unlinked:4,tasks:3,completed:0})
  f.chats[3].groupId='second-room'
  const roomKeys=await keys(f,'room')
  assert.equal(roomKeys.length,2)
  await confirm(f,roomKeys[0])
  assert.deepEqual(metric(await f.board()),[3,5,3,3,0,3])
  f.join('新成员')
  f.add(4)
  f.chats[2].absent=true
  f.chats[1].title='另一个标题'
  f.bots[1].name=f.bots[3].name
  const changed=await f.board()
  assert.equal(changed.coverage.members,3)
  assert.deepEqual(changed.items.map(i=>i.number).sort(),[101,104,105])
  assert.ok(!changed.agents.some(a=>a.botId===f.bots[2].id))
  await confirm(f,roomKeys[1])
  assert.equal((await f.board()).items.length,4)
  await revoke(f,roomKeys[0])
  const rest=await f.board()
  assert.deepEqual(rest.items.map(i=>i.number),[103])
  assert.equal(rest.coverage.members,2)
  assert.deepEqual((await f.board()).links.map(l=>l.key),[roomKeys[1]])
})

test('明确的群项目与成员项目可自动显示，稳定项目别名须唯一，群名一致无效',async()=>{
  const f=fixture({room:true,size:3,count:3,unlinked:3})
  f.state.projects=[{id:'durable',sourceRepoIds:[f.project.id]}]
  f.chats[1].groupProjectId='durable'
  f.join('新成员')
  f.add(3)
  const b=await f.board()
  assert.equal(b.coverage.followed,4)
  assert.equal(b.items.length,4)
  assert.equal(b.links.length,0)
  assert.equal(f.map.size,0)
  const room=b.autoLinks.find(o=>o.key.startsWith('auto-room-'))
  await revoke(f,room.key)
  assert.equal((await f.board()).items.length,0)
  const reopened=fixture({room:true,size:3,count:3,unlinked:3})
  reopened.chats[1].groupProjectId=f.project.id
  reopened.map.set('sources-paper',structuredClone(f.map.get('sources-paper')))
  assert.equal((await reopened.board()).hiddenLinks.length,1)
  assert.equal((await reopened.board()).items.length,0)
  await confirm(reopened,room.key)
  assert.equal((await reopened.board()).items.length,3)
  f.state.projects[0].sourceRepoIds.push('different')
  await confirm(f,room.key)
  assert.equal((await f.board()).items.length,0)
  delete f.chats[1].groupProjectId
  f.chats[2].projectId=f.project.id
  assert.equal((await f.board()).items.length,1)
})

test('项目事项只证实该项和参与记录，工作树只证实主子会话，支持精确 UID 和仓库链接',async()=>{
  const f=fixture({count:4,unlinked:4,size:2})
  f.items[0].links=[{kind:'dispatch',ref:'dispatch:d0'}]
  f.items[1].links=[{kind:'pr',ref:'example/paper#1',pr:{url:'https://github.com/example/paper/pull/1'}}]
  f.tree.linkedItems=[{uid:f.items[3].uid}]
  f.items.push(structuredClone(f.items[0]))
  const b=await f.board()
  assert.deepEqual(b.items.map(i=>i.number),[102,104,101])
  assert.equal(b.coverage.followed,0)
  const evidence=b.agents.find(a=>a.botId===f.bots[1].id)
  assert.ok(evidence.historyOnly)
  assert.equal(evidence.updated,0)
  assert.equal(b.coverage.gap,1)
  delete f.tree.botOwner
  const noRoot=await f.board()
  assert.equal(noRoot.agents.filter(a=>!a.historyOnly).length,0)
  assert.equal(noRoot.items.length,3)
  assert.equal(noRoot.tasks.length,b.tasks.length)
})

test('同群多项目 · 精确事项保留，跨项目冲突和整群扩展隔离，单事项仍可选',async()=>{
  const f=fixture({room:true,count:5,unlinked:4,size:3})
  const [room]=await keys(f,'room')
  await confirm(f,room)
  f.workers.push({dispatchId:'foreign',taskId:'other-task',runId:'r',resource:{worktreeId:'other::gone'}})
  f.items[2].links=[{kind:'dispatch',ref:'foreign'}]
  f.items[4].links=[{kind:'dispatch',ref:'foreign'},{kind:'dispatch',ref:'d1'}]
  const mixed=await f.board()
  assert.equal(mixed.coverage.mixed,3)
  assert.equal(mixed.coverage.conflicts,1)
  assert.deepEqual(mixed.items.map(i=>i.number),[101])
  assert.deepEqual(await keys(f),[])
  assert.equal(mixed.links[0].unavailable,true)
  assert.equal((await f.find('103')).choices.length,0)
  assert.equal((await f.find('105')).choices.length,0)
  const [one]=await keys(f,'item','102')
  await confirm(f,one,'102')
  assert.deepEqual((await f.board()).items.map(i=>i.number),[101,102])
  await revoke(f,room)
  assert.deepEqual((await f.board()).items.map(i=>i.number),[101,102])
})

test('已确认的其他项目成员与单事项不能再批量加入本项目，跨项目设置不写回',async()=>{
  const f=fixture({size:3,count:3,unlinked:3})
  const other={...f.project,id:'other',remote:''}
  f.storage.keys=async()=>[...f.map.keys()]
  const store={revision:2,keys:[legacyKey('member','other',f.bots[1].id,f.chats[1].id),
    legacyKey('item','other',f.bots[2].id,f.items[1].uid)]}
  f.map.set('sources-other',structuredClone(store))
  const request=await sourceRequest(f.storage,f.project,[f.project],'members')
  const res=await f.read([],undefined,request)
  assert.equal(res.choices.length,1)
  assert.equal(res.coverage.mixed,2)
  for(const n of ['101','102'])assert.deepEqual((await f.read([],undefined,{...request,lookup:n})).choices,[])
  const req2=await sourceRequest(f.storage,other,[f.project,other])
  assert.equal(req2.keys.length,2)
  assert.deepEqual(f.map.get('sources-other'),store)
})

test('相同事项由自动与手动两路证实，撤销一路不会删除另一路或造成重复',async()=>{
  const f=fixture({count:1,unlinked:1,size:2})
  const [key]=await keys(f,'item','101')
  await confirm(f,key,'101')
  f.items[0].links=[{kind:'dispatch',ref:'dispatch:d1'}]
  let b=await f.board()
  assert.equal(b.items.length,1)
  assert.match(b.itemSources[b.items[0].id],/派发.*手动/)
  const auto=b.autoLinks.find(l=>l.key==='auto-'+key)
  await revoke(f,auto.key)
  assert.equal((await f.board()).items.length,1)
  await revoke(f,key)
  b=await f.board()
  assert.equal(b.items.length,0)
  assert.equal(b.hiddenLinks.length,1)
  await confirm(f,auto.key)
  assert.equal((await f.board()).items.length,1)
  assert.equal(f.items.length,1)
})

test('批量任一失效或写入失败不部分保存，旧版本和并发保存有明确反馈',async()=>{
  const f=fixture()
  const members=await keys(f)
  const add={id:f.project.id,lookup:'members',keys:members,remove:false,revision:0}
  f.chats[4].absent=true
  await assert.rejects(batch(f,members),/全部未保存/)
  assert.equal(f.map.size,0)
  f.chats[4].absent=false
  const discover=async lookup=>(await f.find(lookup)).choices
  await assert.rejects(changeLink({...f.storage,async set(){throw Error('unavailable')}},f.project,add,discover),/unavailable/)
  assert.equal(f.map.size,0)
  const results=await Promise.allSettled([f.edit(add),f.edit(add)])
  assert.deepEqual(results.map(r=>r.status),['fulfilled','rejected'])
  assert.match(results[1].reason.message,/已变更/)
  assert.equal((await storedLinks(f.storage,f.project.id)).keys.length,6)
  f.map.set('sources-paper',{revision:1,keys:members,hidden:['bad']})
  await assert.rejects(revoke(f,members[0]),/保留/)
  assert.deepEqual(f.map.get('sources-paper').hidden,['bad'])
})

test('读取不完整时停止整群推断，数据损坏时不恢复禁用来源，历史未知不算运行',async()=>{
  const f=fixture({room:true})
  const [room]=await keys(f,'room')
  const cliFn=(...args)=>args[1]==='chats'&&args.includes(f.bots[3].id)?Promise.reject(Error('PRIVATE')):f.cliFn(...args)
  const partial=await collect(f.project,{cliFn,links:{keys:[room],lookup:'members'}})
  assert.equal(partial.choicesPartial,true)
  assert.equal(partial.links[0].unavailable,true)
  assert.equal(partial.items.length,11)
  assert.doesNotMatch(JSON.stringify(partial),/PRIVATE/)
  const unavailable=await f.read([],undefined,{unavailable:true})
  assert.equal(unavailable.agents.length+unavailable.items.length,0)
  f.chats[0].closed=true
  const closed=await f.read([room])
  assert.ok(closed.agents.every(a=>a.historyOnly&&a.state==='unknown'&&!a.parent))
  assert.equal(closed.items.length,16)
})

test('自动事项兼容旧排序，再次保存后改名、重读仍按稳定 UID 排序',async()=>{
  const f=fixture()
  f.map.set('layout-paper',{revision:1,groups:[],order:['item-统筹-107','item-统筹-102']})
  const old=await f.board()
  assert.deepEqual(old.stages.slice(0,2).map(s=>s.origin),['统筹 #107','统筹 #102'])
  const order=old.stages.map(s=>s.id)
  await f.organize({layout:{groups:[],order},expectedRevision:1})
  f.bots[0].name='同名'
  f.bots[1].name='同名'
  const now=await f.board()
  assert.deepEqual(now.stages.map(s=>s.id),order)
  assert.match(now.stages[0].origin,/同名.*#107/)
})

test('成员标识冲突、伪群标识、其他项目损坏和迟到修订号',async()=>{
  const f=fixture({size:2,count:2,unlinked:2})
  f.chats[1].groupId=f.chats[1].id
  assert.equal((await keys(f,'room')).length,0)
  const [member]=await keys(f)
  const save={revision:0,id:f.project.id,lookup:'members',remove:false,keys:[member]}
  await assert.rejects(changeLink(f.storage,f.project,save,async lookup=>{
    const options=await f.find(lookup)
    f.map.set('sources-paper',{revision:9,keys:[]})
    return options.choices
  }),/其他窗口/)
  assert.deepEqual(f.map.get('sources-paper'),{revision:9,keys:[]})
  f.map.set('sources-other',{revision:1,keys:['bad']})
  const links=await sourceRequest(f.storage,f.project,[f.project,{id:'other'}])
  const b=await f.read([],undefined,links)
  assert.equal(b.choicesPartial,true)
  assert.equal(b.agents.length,3)
  f.chats[1].id=f.chats[0].id
  const ambiguous=await f.read([member],'members')
  assert.equal(ambiguous.agents.length,0)
  assert.equal(ambiguous.links[0].unavailable,true)
})

test('手动、待确认和禁用来源不进入 MCP 与共享副本，项目私有数据不外流',async()=>{
  const f=fixture({room:true,count:2,unlinked:2,size:3})
  f.items[0].title='SECRET_LOCAL'
  const [room]=await keys(f,'room')
  await confirm(f,room)
  const b=await f.board()
  assert.equal(b.items.length,2)
  let readChats=false
  const mcp=await collect(f.project,{cliFn:async(...args)=>{
    if(args[1]==='chats')readChats=true
    return f.cliFn(...args)
  }})
  assert.equal(readChats,false)
  assert.equal(mcp.items.length,0)
  for(const tool of Object.keys(tools).slice(1)){
    assert.doesNotMatch(JSON.stringify(present(tool,{},f.project,mcp,null)),/SECRET_LOCAL|private-|bot-group-member|room-|DO_NOT_USE|member-|autoLinks|choices|agentSources/)
  }
  const dir=await mkdtemp(join(tmpdir(),'board71-'))
  const home=process.platform==='win32'?'USERPROFILE':'HOME',previous=process.env[home]
  process.env[home]=dir
  try{
    await publishLayout(f.project.id,{groups:[],order:b.stages.map(s=>s.id)})
    const shared=join(dir,'.orca-project-board','shared')
    const json=await readFile(join(shared,(await readdir(shared))[0]),'utf8')
    assert.deepEqual(JSON.parse(json).order,[])
  }finally{
    if(previous==null)delete process.env[home]
    else process.env[home]=previous
    await rm(dir,{recursive:true,force:true})
  }
})
