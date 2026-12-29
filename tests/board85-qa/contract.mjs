import test from 'node:test'
import assert from 'node:assert/strict'
import {join} from 'node:path'
import {pathToFileURL} from 'node:url'
import {bundle,host,input,dispatchInput,appointment,occupancyInput,now,manifest,pixels,sha256,canary,fingerprint,
  embeddedPaths,conflictInput,profile} from './host.mjs'
import {branch,chain,linked,only} from './observations.mjs'

for(const file of ['board-data.js','board-report.js'])await import(pathToFileURL(join(bundle,file)))
const red=h=>h.request('board',{id:'red'})
const all=async h=>BoardData.load(h.request,{force:true})
const metrics=batch=>BoardData.build({...batch,now})
const project=(batch,id)=>batch.projects.find(p=>p.projectId===id)
const secret=/SECRET85|bot-group-member-|\/home\/|[A-Z]:[\\/]+Users|sid85-|(?:red|blue)::/i

function sample(t,data){
  const h=host(data)
  t.after(()=>assert.deepEqual(h.unexpected,[]))
  return h
}

test('A1 权限、只读 MCP 七工具及汇总，两个项目均不泄露正文、路径或本地里程碑',async t=>{
  t.diagnostic('inputs '+fingerprint+' / '+manifest.version+' / git '+profile)
  assert.deepEqual(manifest.capabilities.map(c=>c.kind).sort(),['agent:read','history:read','storage:own','workspace:read'])
  const h=sample(t),{tools,query}=h.mcp()
  assert.deepEqual(Object.keys(tools).sort(),['get_project_alerts','get_project_overview','list_agents',
    'list_milestones','list_projects','list_tasks','list_worktrees'])
  const list=await query('list_projects',{})
  assert.equal(list.total,2)
  assert.doesNotMatch(JSON.stringify(list),canary)
  for(const {projectId} of list.items){
    assert.match(projectId,/^[0-9a-f]{24}$/)
    for(const op of Object.keys(tools).filter(n=>n!=='list_projects')){
      const row=await query(op,{projectId})
      assert.equal(row.milestoneSource,'automatic')
      const body=JSON.stringify(row)
      assert.doesNotMatch(body,canary)
      assert.doesNotMatch(body,/红杉里程碑|avatar|data:image|sid85-|bot85-/)
    }
  }
  assert.equal(await query('list_tasks',{projectId:'red'}),null)
  const portfolio=await all(h)
  assert.doesNotMatch(JSON.stringify(portfolio),secret)
  assert.deepEqual(h.writes,[])
})

function marks(row,path){
  if(typeof row==='string')return secret.test(row)?[path]:[]
  return row&&typeof row==='object'?Object.entries(row).flatMap(([k,v])=>marks(v,path+'.'+k)):[]
}

for(const op of ['projects','board','portfolio'])test('A2 '+op+' 面板传输不带私有路径、聊天和短结果全文，含嵌入绝对路径的工作树 ID',async t=>{
  const h=sample(t,embeddedPaths())
  const row=op==='portfolio'?await all(h):await h.request(op,{id:'red'})
  if(op==='board'){
    assert.equal(row.tasks.length,4)
    assert.equal(branch(row,'topic/dust').changes,1)
    assert.equal(row.branches.summary.total,null,'路径冲突不能推定清单完整')
    assert.ok(!row.branches.trees.some(w=>w.branch==='topic/layout'))
  }
  else assert.equal(row.projects.length,2)
  const json=JSON.stringify(row)
  const matches=[...new Set(json.match(/SECRET85_[A-Z]+/g)||[])]
  t.diagnostic('canaries '+JSON.stringify(matches)+' at '+JSON.stringify(marks(row,op)))
  if(op==='board')assert.ok(!secret.test(JSON.stringify(branch(row,'topic/dust'))),'topic/dust leaked '+matches.join(', '))
  assert.ok(!secret.test(json),op+' leaked '+matches.join(', '))
})

test('A3 汇总每段及真实 BoardData 重组都无标记，断段拒绝假成功',async t=>{
  const data=embeddedPaths(),count=1550
  const base=data.items[0]
  data.items=Array.from({length:count},(_,i)=>({...base,uid:'SECRET85_UID_'+i,number:i+1000,
    title:'批量'+i+'匿名材料'.repeat(45)}))
  const h=sample(t,data),sizes=[]
  const batch=await BoardData.load(async(op,args)=>{
    const packet=await h.request(op,args),json=JSON.stringify(packet)
    sizes.push(Buffer.byteLength(json))
    assert.ok(!secret.test(json),'分段 '+packet.part+' 含标记')
    assert.ok(sizes.at(-1)<=1048576)
    return packet
  },{force:true})
  t.diagnostic('packet bytes '+sizes.join('/'))
  assert.ok(sizes.length>1&&Buffer.byteLength(JSON.stringify(batch))>1048576)
  assert.ok(!secret.test(JSON.stringify(batch)))
  const items=project(batch,'red').snapshot.items
  assert.equal(new Set(items.map(i=>i.id)).size,count)
  assert.equal(project(batch,'blue').snapshot.items.length,0)
  await assert.rejects(BoardData.load((op,args)=>args.part===1?Promise.reject(Error('SECRET85_ERROR')):h.request(op,args)),/读取失败/)
  assert.equal(project(await all(h),'red').snapshot.items.length,count)
})

for(const reverse of [false,true])test('B1 同号任务跨项目隔离、重派、别名去重、三层父子与跨 Bot 身份。反序 '+reverse,async t=>{
  const data=input()
  data.tasks.push(structuredClone(data.tasks[2]))
  if(reverse)for(const k of ['trees','bots','workers','repos','tasks'])data[k].reverse()
  const h=sample(t,data),batch=await all(h),board=await red(h),m=metrics(batch)
  const a=project(m,'red'),b=project(m,'blue')
  assert.deepEqual([m.summary.projects,m.summary.workingBots,m.summary.dispatchDone,m.summary.dispatchTotal],[2,5,2,5])
  assert.deepEqual([board.dispatchCount,board.tasks.length,a.summary.dispatchTotal,b.summary.dispatchTotal],[5,4,4,1])
  assert.equal(board.tasks.find(x=>x.id==='same').current,'pass-1')
  assert.deepEqual(board.tasks.map(x=>x.name),['红杉昨夜','红杉零点','红杉布局','红杉复验'])
  assert.deepEqual(m.details.decisions.map(x=>[x.projectId,x.title]),[['red','红杉布局']])
  assert.deepEqual(m.details.blocked.map(x=>[x.projectId,x.title]),[['blue','海蓝阻塞']])
  const {root,first,last}=chain(board)
  assert.equal(first.parent,root.id)
  assert.equal(last.parent,first.id)
  assert.equal(board.agents.filter(x=>x.parent===first.id).length,2)
  assert.equal(board.agents.filter(x=>x.primaryTaskId==='same').length,1)
  assert.deepEqual(chain(project(batch,'red').snapshot).first.id,first.id)
  assert.deepEqual(chain(await red(h)),chain(board))
  const peer=project(batch,'blue').snapshot
  assert.notEqual(peer.tasks.find(x=>x.id==='same').agentId,first.id)
  assert.ok(!peer.agents.some(x=>[root.id,first.id,last.id].includes(x.id)))
  assert.deepEqual(a.details.children.map(x=>x.botId).sort(),['bot85-b','bot85-b','bot85-c'])
  assert.equal(a.details.workingBots.some(x=>['bot85-d','bot85-f'].includes(x.botId)),false)
  assert.deepEqual(h.writes,[])
})

test('B2 强刷消除已办决策，阻塞仍保留。失败后可重读，不以空结果替代失败',async t=>{
  const h=sample(t)
  assert.equal(metrics(await all(h)).summary.decisions,1)
  h.data.gates[0].state='resolved'
  const m=metrics(await all(h))
  assert.deepEqual([m.summary.decisions,m.summary.blocked],[0,1])
  h.fail.add('orchestration task-list')
  const broken=await all(h)
  assert.ok(broken.partial&&project(broken,'red').partial)
  assert.doesNotMatch(JSON.stringify(broken),secret)
  h.fail.clear()
  assert.equal(metrics(await all(h)).summary.dispatchTotal,5)
})

test('B3 同名、无归属、直接 ID 冲突、子层冲突均不得借用同组头像或项目归属',async t=>{
  const h=sample(t,conflictInput()),batch=await all(h),a=project(metrics(batch),'red')
  const b=await red(h),team=BoardData.team(b,now)
  assert.equal(a.partial,true)
  const [twin,conflict,child]=[20,10,0].map(ms=>only(b.agents,n=>n.updated===now-ms,'唯一时间 '+ms))
  assert.equal(child.parent,conflict.id)
  assert.deepEqual([conflict.ownerSource,child.ownerSource],['归属冲突','归属冲突'])
  const lab=branch(b,'topic/check')
  for(const node of [twin,conflict,child]){
    assert.equal(node.workspace,lab.id)
    const evidence=only([...a.details.main,...a.details.children],n=>n.id===node.id,'保留未归属执行观测')
    assert.ok(!evidence.botId&&!team.agent(node.id)?.botId,'冲突或无归属误配 Bot')
    assert.ok(!team.nodes.some(n=>n.id===node.id&&n.botId))
  }
  assert.deepEqual(lab.occupation.current.map(n=>n.botId),['bot85-c'],'只显示有明确执行关系的复验')
  assert.equal(team.task('check').botId,'bot85-c')
  assert.equal(a.summary.workingBots,4)
  const ids=new Set([twin.id,conflict.id,child.id])
  const surfaces=[b.agents,project(batch,'red').snapshot.agents,[...a.details.main,...a.details.children]]
    .map(rows=>rows.filter(n=>ids.has(n.id)))
  for(const rows of surfaces)assert.equal(new Set(rows.map(n=>n.id)).size,3)
  const attribution=surfaces.map(rows=>rows.filter(n=>n.botId||n.ownerId||/白桦|文竹/.test(n.name||n.title))
    .map(n=>[n.botId||n.ownerId||'',n.name||n.title]))
  t.diagnostic('单板、汇总、详情中被错误指名的观测 '+JSON.stringify(attribution))
  assert.deepEqual(attribution,[[],[],[]])
})

test('B4 未配置、来源不支持、文件读取失败、上传成功与缓存命中分开验证',async t=>{
  const h=sample(t)
  await all(h)
  const read=(id,more)=>h.request('avatar',{botId:'bot85-'+id,...more})
  for(const id of ['a','b','c','d']){
    const got=await read(id)
    assert.equal(got.version,sha256(pixels[id]).slice(0,16))
    assert.equal(got.data,pixels[id].toString('base64'))
    assert.equal((await read(id,{known:got.version})).unchanged,true)
  }
  assert.equal((await read('e')).reason,'default')
  assert.equal((await read('g')).reason,'source')
  h.fail.add('avatar')
  assert.equal((await read('a')).reason,'missing')
  assert.equal((await read('unmapped')).reason,'home')
})

for(const roles of ['无角色','仅长期岗位','两人岗位同为总控'])test('B5 无项目级任命。不得推断总控或拉入旧成员 · '+roles,async t=>{
  const data=input()
  if(roles==='无角色')for(const b of data.bots)delete b.specialty
  if(roles==='两人岗位同为总控')for(const b of data.bots.slice(0,2))b.specialty='总控'
  const h=sample(t,data),b=await red(h)
  assert.equal(typeof BoardData.team,'function','缺 BoardData.team')
  const team=BoardData.team(b,now)
  assert.ok(!team.lead)
  assert.deepEqual(team.members.map(n=>n.botId).sort(),['bot85-a','bot85-b','bot85-c','bot85-e'])
  assert.ok(team.members.every(n=>!n.role))
  assert.ok(Array.isArray(team.members)&&team.members.length)
  assert.ok(Array.isArray(team.nodes)&&team.nodes.length)
  assert.doesNotMatch(JSON.stringify([team.members,team.nodes]),/bot85-f|旧成员|archived|bot85-d/)
  assert.equal(typeof team.occupants,'function')
})

test('B6 有派发无 parent，主子计数不随派发改变，原生子级保留',async t=>{
  const h=sample(t,dispatchInput()),batch=await all(h),a=project(metrics(batch),'red')
  assert.deepEqual([a.summary.main,a.summary.children,a.summary.workingBots],[4,1,4])
  const b=await red(h)
  for(const board of [b,project(batch,'red').snapshot]){
    const {agents}=board,first=linked(board,'same','bot85-b'),last=linked(board,'check','bot85-c')
    assert.ok(!first.parent&&!last.parent)
    assert.deepEqual([first.botId,last.botId],['bot85-b','bot85-c'])
    assert.equal(agents.filter(n=>n.parent===first.id).length,1)
  }
})

test('B7 精确派发来源和原生子级分离，跨 Bot 二次派发保留执行者',async t=>{
  const h=sample(t,dispatchInput()),batch=await all(h)
  for(const board of [await red(h),project(batch,'red').snapshot]){
    const {first,last,native}=chain(board),team=BoardData.team(board,now)
    assert.equal(team.task('same').id,first.id)
    assert.equal(team.task('check').id,last.id)
    assert.equal(team.task('check').parent,first.id)
    assert.equal(team.task('check').source,'二级分派')
    assert.equal(team.agent(native.id).botId,'bot85-b')
    assert.equal(team.agent(native.id).source,'子智能体')
    assert.match(team.task('check').role,/本次.*复验/)
    assert.ok(!first.parent&&!last.parent)
    assert.equal(last.botId,'bot85-c')
    assert.ok(!BoardData.team(board,now).lead,'本次岗位不能证明项目总控')
  }
})

test('B8 消费端任命契约。显式唯一任命、冲突、跨项目分别验',async t=>{
  const b=await red(sample(t,dispatchInput()))
  assert.equal(typeof BoardData.team,'function','缺 BoardData.team')
  const lead=projectAppointments=>BoardData.team({...b,projectAppointments},now).lead
  const chosen=lead([appointment])
  assert.equal(chosen?.botId||chosen?.id,'bot85-a')
  assert.equal(chosen.role,appointment.role)
  const team=BoardData.team({...b,projectAppointments:[appointment]},now)
  const {root,first,last,native}=chain(b)
  assert.deepEqual([root,first,last,native].map(n=>{
    const v=team.agent(n.id)
    return [v.botId,v.source,v.child]
  }),[['bot85-a','自主执行',false],['bot85-b','总控派发',false],['bot85-c','二级分派',true],['bot85-b','子智能体',true]])
  assert.ok(!lead([appointment,{...appointment,lead:false}]))
  assert.ok(!lead([{...appointment,projectId:'blue'}]))
  assert.ok(!lead([appointment,{...appointment,botId:'bot85-b'}]))
})

test('C1 报表上海零点前后、周报、阻塞与拍板区分、预览复制和失效',async t=>{
  const h=sample(t),batch=await all(h),activity=metrics(batch).summary
  const copies=[],session=BoardReport.createPreview(async text=>{copies.push(text)})
  const report=(date,period='day')=>session.generate({...batch,now,date,period,activity})
  const today=report('2026-12-29')
  assert.match(today.text,/红杉零点 · 2026-12-29 完成/)
  assert.match(today.text,/项目交付 1 项/)
  assert.match(today.text,/待决定 1 项 · 阻塞 1 项/)
  assert.match(today.text,/2 \/ 5/)
  assert.doesNotMatch(today.text,/红杉昨夜/)
  const yesterday=report('2026-12-28')
  assert.match(yesterday.text,/红杉昨夜.*2026-12-28 完成/)
  assert.ok((await session.copy(today)).stale)
  const week=report('2026-12-29','week')
  assert.match(week.text,/红杉昨夜/)
  assert.match(week.text,/红杉零点/)
  assert.ok((await session.copy(week)).ok)
  assert.deepEqual(copies,[week.text])
  for(const preview of [today,yesterday,week])assert.doesNotMatch(preview.text,canary)
})

test('C2 仅内存存储，预览关联、确认、解除，里程碑与任务号保留，蓝项目和 MCP 不受影响',async t=>{
  const h=sample(t),before=await red(h),catalog=await h.request('projects')
  assert.equal(catalog.projects.length,2)
  assert.equal(before.layout.groups[0].name,'红杉里程碑')
  const edit={id:'red',lookup:'91',revision:before.linkRevision,remove:false}
  const {choices}=await h.request('findLinks',edit)
  edit.key=choices.find(c=>c.key.startsWith('item-')).key
  const plan=await h.request('previewLink',edit)
  assert.equal(plan.impact.added.length,1)
  assert.deepEqual(h.writes,[])
  await h.request('link',{...edit,review:plan.review})
  const linked=await red(h)
  assert.equal(linked.stages.filter(s=>s.name==='补录样本').length,1)
  assert.doesNotMatch(JSON.stringify((await h.request('board',{id:'blue'})).stages),/补录样本/)
  const {query}=h.mcp()
  for(const p of (await query('list_projects',{})).items)
    assert.doesNotMatch(JSON.stringify(await query('list_milestones',{projectId:p.projectId})),/补录样本/)
  const undo={...edit,remove:true,revision:linked.linkRevision}
  const review=await h.request('previewLink',undo)
  await h.request('link',{...undo,review:review.review})
  const restored=await red(h)
  assert.deepEqual(restored.stages,before.stages)
  assert.deepEqual(restored.tasks,before.tasks)
  assert.deepEqual(h.writes,['sources-red','sources-red'])
})

test('D1 Git 原始状态与本地主干差异、未提交、差异未知和 Git 全失败',async t=>{
  const h=sample(t),b=await red(h)
  const git=name=>branch(b,'topic/'+name)
  assert.equal(b.trees.length,9)
  assert.equal(b.branches.trees.length,9)
  assert.equal(new Set(b.trees.map(t=>t.id)).size,9)
  assert.equal(git('dust').changes,1)
  assert.deepEqual([git('ahead').ahead,git('ahead').behind,git('behind').behind],[3,0,9])
  assert.deepEqual([git('blank').ahead,git('blank').behind],[null,null])
  t.diagnostic('topic/ahead 主干及上游 '+JSON.stringify(['ahead','behind','upstreamAhead','upstreamBehind']
    .map(k=>Object.hasOwn(git('ahead'),k)?git('ahead')[k]:'absent')))
  assert.ok(b.modules.git.partial)
  h.fail.add('git')
  const broken=await red(h)
  assert.ok(!broken.modules.git.ok)
  assert.equal(broken.trees.length,9)
  assert.ok(broken.trees.every(t=>!t.git))
  assert.deepEqual(broken.branches.trees.map(t=>t.id),b.branches.trees.map(t=>t.id))
  assert.ok(broken.branches.trees.every(t=>t.ahead===null&&t.behind===null&&t.changes===null))
  assert.equal(branch(broken,'topic/check').occupation.state,'active')
  assert.deepEqual(h.writes,[])
  assert.deepEqual([git('ahead').upstreamAhead,git('ahead').upstreamBehind],[0,0])
  assert.ok(broken.branches.trees.every(t=>t.upstreamAhead===null&&t.upstreamBehind===null))
})

test('D2 首页和单板分支摘要契约，未知远端不建议整合，不能将缺失误记为 0',async t=>{
  const h=sample(t),batch=await all(h),b=await red(h)
  const summary=project(batch,'red').branchSummary
  assert.ok(summary,'缺 portfolio.projects[].branchSummary')
  assert.ok(b.branches?.summary,'缺 board.branches.summary')
  for(const item of [summary,b.branches.summary]){
    for(const k of ['total','active','merge','clean','review','actionable']){
      assert.ok(item[k]===null||Number.isSafeInteger(item[k])&&item[k]>=0,k)
    }
    assert.equal(item.total,9)
    assert.ok(item.merge===null||item.merge===0)
    if(item.active!==null)assert.ok(item.active>=3)
  }
  for(const k of ['merge','clean','review','actionable'])assert.equal(summary[k],null)
  assert.ok(!h.calls.some(c=>c.startsWith('gh ')))
  h.fail.add('git')
  const broken=await red(h)
  assert.equal(broken.branches.summary.total,9)
  assert.equal(broken.branches.summary.active,b.branches.summary.active)
  t.diagnostic('git unavailable '+JSON.stringify(broken.branches.summary))
  assert.deepEqual(['merge','clean','review','actionable'].map(k=>broken.branches.summary[k]),[null,null,null,null])
})

test('D3 工作树状态未报占用，agent list 独立补齐当前项目执行，无归属执行仍有观测',async t=>{
  const h=sample(t,occupancyInput())
  const a=await red(h),b=await h.request('board',{id:'blue'})
  const behind=branch(a,'topic/behind'),gone=branch(a,'topic/gone')
  assert.ok(a.agents.some(v=>v.workspace===behind.id&&v.state==='working'&&v.botId==='bot85-b'))
  assert.ok(a.agents.some(v=>v.workspace===a.trees.find(w=>w.branch==='topic/gone').id&&v.state==='working'&&!v.botId))
  assert.deepEqual([behind.action,behind.occupation.state,gone.action,gone.occupation.state],Array(4).fill('active'))
  assert.deepEqual(behind.occupation.current.map(n=>n.botId),['bot85-b'])
  assert.deepEqual(gone.occupation.current,[])
  const blank=branch(a,'topic/blank')
  assert.deepEqual([blank.action,blank.occupation.state],['review','unknown'])
  const ids=a.agents.filter(n=>[behind.id,gone.id].includes(n.workspace)).map(n=>n.id)
  assert.ok(!b.agents.some(v=>ids.includes(v.id)||[behind.id,gone.id].includes(v.workspace)))
  assert.ok(!b.branches.trees.some(t=>[behind.id,gone.id].includes(t.id)))
  assert.deepEqual(h.writes,[])
})
