import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtemp,writeFile,rm} from 'node:fs/promises'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {createHash} from 'node:crypto'
import {JSDOM} from 'jsdom'
import {createAvatarReader} from '../src/avatars.ts'
import {observedId} from '../src/sources.ts'
import {panelSnapshot,readStoredLayout} from '../src/worker.ts'
import {collect} from '../src/reader.ts'
import {branchKey,readBranches} from '../src/board85-branches.ts'
import {previewFixture} from './fixtures/board71.mjs'
import {teamFixture,appointedTeam,combined} from './fixtures/board85-team.mjs'
import '../board-data.js'
import '../board-report.js'
import '../board-team.js'

const {team,build,load}=globalThis.BoardData
const safe=value=>assert.doesNotMatch(JSON.stringify(value),/PRIVATE|[a-z]:[\\/]|bot-group-member-|agentTerminalHandle|resultTruncated|"result"|"detail"|"outcome"|"path"|"specialty"|"session"|"address"|"dirtyFiles"/i)

test('正式 projects、单板与汇总同一投影，短结果、窗口标题、提问和复合路径均不下发',async()=>{
  const f=teamFixture()
  f.tasks[1].status='done'
  f.tasks[1].completed_at=Date.now()
  f.tasks[1].result=JSON.stringify({subject:'PRIVATE',body:'PRIVATE'})
  f.tree.displayName=f.tree.path
  f.repos[0].displayName='匿名标题 C:/PRIVATE/profile'
  const all=await f.api('projects')
  assert.equal(all.focused,f.project)
  assert.deepEqual(Object.keys(all.projects[0]).sort(),['id','kind','name'])
  safe(all)
  const board=await f.board()
  const portfolio=await load(f.api)
  safe(board)
  safe(portfolio)
  const single=portfolio.projects.find(p=>p.projectId===f.project).snapshot
  assert.equal(board.project.name,all.projects[0].name)
  assert.equal(single.project.name,board.project.name)
  assert.deepEqual(single.gates,[{task:'t0',state:'pending'}])
  assert.deepEqual(single.gates,board.gates)
  assert.equal(board.alerts.find(a=>a.kind==='decision').summary,'开发页面')
  const key=observedId('worktree',f.project,f.space)
  assert.equal(board.trees[0].id,key)
  assert.equal(board.usage[0].id,key)
  assert.equal(board.tasks[0].attempts[0].space,key)
  assert.equal(board.tasks[0].space,key)
  assert.equal(team(board).task('t0').worktreeId,key)
  assert.equal(team(board).task('t0').branch,'')
  assert.equal(team(board).occupants(key).length,5)
  assert.deepEqual(board.agents.map(a=>a.id),single.agents.map(a=>a.id))
  for(const data of [single,board]){
    assert.deepEqual(data.bots.map(b=>b.id),['one','two','three','four'])
    assert.equal(team(data).task('t0').id,board.tasks[0].agentId)
    assert.equal(team(data).stage(board.stages[0].id).botId,'two')
    assert.equal(team(data).task('t1').botId,'three')
    assert.equal(team(data).nodes.find(n=>n.botId==='one').source,'自主执行')
    assert.ok(!data.tasks.some(t=>t.result))
  }
  const model=build(portfolio)
  assert.equal(model.summary.decisions,1)
  assert.equal(model.summary.dispatchDone,1)
  assert.equal(model.projects[0].summary.children,2)
  assert.equal(model.projects[0].summary.workingBots,3)
  assert.equal(team(portfolio.projects[1].snapshot).members[0].botId,'outside')
  const now=new Date(),date=[now.getFullYear(),String(now.getMonth()+1).padStart(2,'0'),String(now.getDate()).padStart(2,'0')].join('-')
  const report=BoardReport.build({...portfolio,date,period:'day',now})
  safe(report.text)
  assert.match(report.text,/独立复核/)
})

test('匿名预览与注册处理器使用同一单板裁剪入口，分支结果在本机内存合入',async()=>{
  const f=teamFixture(),actual=await f.board()
  const p={id:f.project,name:f.repos[0].displayName,path:f.repos[0].path,kind:'folder',remote:''}
  const board=await collect(p,{cliFn:f.cliFn,links:{keys:[]}})
  const stored=await readStoredLayout({get:async()=>undefined},p.id)
  board.branches=await readBranches(p,board,async()=>assert.fail('Folder project must not run Git'))
  const view=panelSnapshot(p,board,stored)
  safe(view)
  for(const k of ['project','agents','trees','gates','alerts','stages','tasks','parents','layout','itemOwners','agentItems']){
    assert.deepEqual(JSON.parse(JSON.stringify(view[k])),actual[k],k)
  }
  assert.deepEqual(view.branches,actual.branches)
  assert.equal(board.tasks[0].result,'PRIVATE-result')
  assert.equal(board.trees[0].id,f.space)
})

test('真实组合入口 · 汇总不启动 Git，单板复用六次状态和一批仓库查询，跨 Bot 头像与跳转对应同一树',async()=>{
  const {input,f,gitReads}=combined()
  const portfolio=await load(input.api)
  const summary=portfolio.projects[0].branchSummary
  assert.equal(summary.total,6)
  assert.equal(summary.active,1)
  assert.equal(summary.merge,null)
  assert.equal(summary.clean,null)
  assert.equal(summary.actionable,null)
  assert.equal(portfolio.projects[1].branchSummary.total,null)
  assert.deepEqual([gitReads.length,f.calls.length],[0,0])
  const data=await input.board(),report=data.branches
  safe(data)
  assert.deepEqual([gitReads.length,new Set(gitReads).size,f.calls.length],[6,6,4])
  assert.deepEqual(report.trees.map(t=>t.action),['main','merge','clean','active','review','review'])
  const id=branchKey(input.project,f.trees[3].id),branch=report.trees.find(t=>t.id===id)
  const m=team(data),review=m.task('t1')
  assert.equal(review.worktreeId,id)
  assert.equal(review.source,'二级分派')
  assert.equal(review.botId,'three')
  assert.equal(review.child,true)
  assert.equal(data.tasks[1].space,id)
  assert.equal(m.agent(review.parent).worktreeId,id)
  assert.notEqual(m.agent(m.agent(review.parent).parent).worktreeId,id)
  assert.equal(m.occupants(id).length,4)
  assert.deepEqual(branch.occupation.current.map(n=>[n.botId,n.sub]),m.occupants(id).map(n=>[n.botId,n.child]))
  assert.deepEqual(report.trees.map(t=>t.id).sort(),data.trees.map(t=>t.id).sort())
  assert.equal(team(portfolio.projects[0].snapshot).task('t1').id,review.id)
})

test('实际组合离线与不完整证据 · 保留本地分支，受影响数据不冒充零，不推断可整合或可清理',async()=>{
  const {input,f}=combined()
  f.options.offline=true
  let data=await input.board()
  safe(data)
  assert.equal(data.branches.openPrCount,null)
  assert.equal(data.branches.online,false)
  assert.equal(data.branches.trees.length,6)
  assert.equal(data.branches.trees.filter(t=>['merge','clean'].includes(t.action)).length,0)
  f.options.offline=false
  f.trees[2].git=null
  data=await input.board()
  safe(data)
  assert.equal(data.branches.trees.find(t=>t.branch==='done').changes,null)
  assert.equal(data.branches.trees.filter(t=>['merge','clean'].includes(t.action)).length,0)
  assert.equal(data.branches.trees.find(t=>t.branch==='doing').action,'active')
  input.worktrees.push({...input.worktrees[0],worktreeId:'other::/PRIVATE/conflict'})
  const [project]=(await load(input.api)).projects
  assert.equal(project.branchSummary.total,null)
  assert.equal(project.branchSummary.active,null)
})

test('单板关联与撤销按原项目存储，旧里程碑名称和任务键脱敏后可无损往返',async()=>{
  const f=teamFixture()
  const legacy={schemaVersion:1,revision:3,groups:[{id:'local-keep',name:'原分组 C:/PRIVATE/test',tasks:['t0','C:/PRIVATE/former'],accepted:false,due:''}],
    order:['local-keep','item-C:/PRIVATE/old-1']}
  f.prefs.set('layout-scope',legacy)
  const before=await f.board()
  safe(before)
  const layout=before.layout
  layout.groups[0].tasks.push('t1')
  const saved=await f.api('organize',{id:f.project,layout,expectedRevision:3})
  safe(saved)
  assert.equal(saved.revision,4)
  assert.deepEqual(f.prefs.get('layout-scope').groups[0].tasks,['t0','C:/PRIVATE/former','t1'])
  assert.equal(f.prefs.get('layout-scope').groups[0].name,legacy.groups[0].name)
  assert.deepEqual(f.prefs.get('layout-scope').order,legacy.order)
  assert.equal(f.prefs.has('layout-other'),false)
  const lookup=await f.api('findLinks',{id:f.project,lookup:'12'})
  const key=lookup.choices.find(o=>o.key.startsWith('item-')).key
  for(const remove of [false,true]){
    const req={id:f.project,lookup:'12',key,remove,revision:(await f.board()).linkRevision}
    const preview=await f.api('previewLink',req)
    safe(preview)
    assert.match(preview.review,/^observed-[a-f0-9]{24}$/)
    await f.api('link',{...req,review:preview.review})
    const current=await f.board()
    safe(current)
    assert.equal(current.links.some(l=>l.key===key),!remove)
    assert.equal(current.stages.some(s=>s.name==='可关联'),!remove)
    assert.deepEqual(current.stages.find(s=>s.id==='local-keep').tasks,['t0','t1'])
    assert.equal((await load(f.api)).projects[0].snapshot.stages.some(s=>s.name==='可关联'),!remove)
  }
})

test('分页每片和重组结果同样不泄露正文，项目跳转键跨批稳定',async()=>{
  const f=teamFixture()
  f.items[0].title='匿名记录'.repeat(90000)
  let parts=0
  const data=await load(async(method,payload)=>{
    const page=await f.api(method,payload)
    safe(page)
    parts++
    assert.ok(Buffer.byteLength(JSON.stringify(page))<1024*1024)
    return page
  })
  safe(data)
  assert.ok(parts>1)
  const first=data.projects[0].snapshot,second=(await load(f.api,{force:true})).projects[0].snapshot
  assert.equal(first.stages[0].name,f.items[0].title)
  assert.equal(first.tasks[0].agentId,second.tasks[0].agentId)
  assert.notEqual(first.agents[0].executionKey,second.agents[0].executionKey)
})

test('精确派发职责仅属本次，名字、长期职责、工作树负责人和派发数量不能证明总控',async()=>{
  const f=teamFixture()
  f.bots[0].name='总控'
  f.tree.botOwner={botId:'one'}
  f.workers[0].projection.role='项目总控'
  const b=await f.board(),m=team(b)
  assert.equal(m.lead,null)
  assert.equal(m.task('t0').role,'本次 · 项目总控')
  assert.ok(!m.nodes.some(n=>n.source==='总控派发'))
  assert.equal(m.members.find(n=>n.botId==='four').active,false)
  b.projectAppointments=[{botId:'one',projectId:'other',lead:true,role:'误匹配'}]
  assert.equal(team(b).lead,null)
  b.projectAppointments.push(...['one','two'].map(botId=>({botId,projectId:f.project,lead:true})))
  assert.equal(team(b).lead,null)
  assert.equal(team(b).partial,true)
  b.tasks[0].agentLinkSource='title_inferred'
  assert.equal(team(b).task('t0'),null)
})

test('项目明确任命的组件契约，四类来源、跨 Bot 二级分派和嵌套原生子级逐跳核对',async()=>{
  const b=await appointedTeam(),m=team(b)
  assert.equal(m.lead.botId,'one')
  assert.equal(m.lead.role,'范围与验收')
  const first=m.task('t0'),child=m.task('t1')
  assert.equal(first.source,'总控派发')
  assert.equal(first.child,false)
  assert.equal(first.parent,m.lead.id)
  assert.equal(child.parent,first.id)
  assert.equal(child.botId,'three')
  assert.equal(child.inherited,false)
  assert.equal(child.source,'二级分派')
  assert.equal(child.child,true)
  const natives=m.nodes.filter(n=>n.source==='子智能体')
  assert.deepEqual(natives.map(n=>[n.parent,n.botId,n.inherited]),[[first.id,'two',true],[natives[0].id,'two',true]])
  assert.equal(m.nodes.filter(n=>n.active).length,5)
  assert.equal(m.members.length,4)
  assert.deepEqual(m.occupants('bad'),[])
})

test('当前成员与历史分离，缺证据、重复别名、跨项目、冲突、过期和中断均不冒充活动',async()=>{
  const f=teamFixture()
  f.first.children[0].botId='three'
  const b=await f.board()
  assert.ok(team(b).nodes.filter(n=>n.source==='子智能体').every(n=>n.botId==='three'))
  const a=b.agents[0]
  b.agents.push({...a,id:'alias'})
  assert.equal(team(b).nodes.filter(n=>n.botId==='one').length,1)
  b.agents.at(-1).botId='two'
  assert.equal(team(b).agent(a.id),null)
  for(const extra of [{historyOnly:true},{state:'done'},{activityUnknown:true},{liveness:'stale'},{interrupted:true},
    {liveness:'live',livenessObservedAt:Date.now()-1900000},{workspace:'elsewhere::space'},{ownerSource:'归属冲突'}]){
    const one=team({...b,agents:[{...a,...extra}],stages:[],tasks:[]})
    assert.equal(one.nodes.length,0,JSON.stringify(extra))
    assert.equal(one.occupants(a.workspace).length,0)
  }
  assert.equal(team({...b,projectId:'other'}).members.length,0)
  const ended=previewFixture({id:'ended',size:4,count:0,unlinked:0,tasks:16,completed:16})
  const old=await ended.board()
  assert.equal(old.agents.length,17)
  assert.equal(team({...old,project:ended.project}).nodes.length,0)
})

test('同名同 Bot 的不同群会话也不能互相补派发，精确来源只添加本次派发方',async()=>{
  const f=previewFixture({id:'executions',size:4,count:0,unlinked:0,tasks:16,completed:0})
  f.bots.forEach(b=>b.name='同名')
  const read=async()=>team({...await f.board(),project:f.project})
  const m=await read()
  assert.equal(m.members.length,4)
  assert.equal(m.nodes.filter(a=>a.active&&a.parent&&a.child).length,16)
  assert.equal(m.nodes.filter(n=>n.issuerOnly&&!n.active).length,4)
  const other={...f.chats[1],botIndex:1,id:'bot-group-member-elsewhere',groupId:'elsewhere'}
  f.chats[1].groupId='current'
  f.chats.push(other)
  f.state.details[0].creator_orca_session_id=other.id
  assert.equal((await read()).agent('executor-0'),null)
  f.chats[1].projectId='elsewhere'
  assert.equal((await read()).agent('executor-8'),null)
})

test('跨项目工作树矛盾在脱敏前拦截，单板和汇总都不按目录或名字还原',async()=>{
  const f=teamFixture()
  f.worktrees.push({...f.worktrees[1],repoId:f.project})
  f.worktrees.push({...f.worktrees[1],repoId:f.project,worktreeId:'unrelated::C:/PRIVATE/path'})
  for(const board of [await f.board(),(await load(f.api)).projects[0].snapshot]){
    assert.equal(board.modules.worktrees.partial,true)
    assert.equal(team(board).members.some(m=>m.botId==='outside'),false)
    safe(board)
  }
})

test('缺失当前派发不能借用另一尝试的角色，原生子级随过期父会话退出实时视图',async()=>{
  const f=teamFixture()
  f.tasks[0].dispatch_id='other-attempt'
  const b=await f.board()
  const one=team(b)
  assert.equal(one.task('t0'),null)
  assert.equal(one.members.find(m=>m.botId==='two').role,'')
  const parent=b.agents.find(a=>a.botId==='two')
  parent.liveness='stale'
  assert.equal(team(b).nodes.filter(n=>n.botId==='two'&&n.active).length,0)
})

test('上传 PNG 仅按真实执行者，未配置、读取失败、未知来源和版本冲突严格区分',async t=>{
  const dir=await mkdtemp(join(tmpdir(),'team-'))
  t.after(()=>rm(dir,{recursive:true,force:true}))
  const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGP4z8AAAAMBAQDJ/pLvAAAAAElFTkSuQmCC','base64')
  const upload='upload:'+createHash('sha256').update(png).digest('hex').slice(0,16)
  const own=team(await appointedTeam()).task('t1')
  const read=async avatar=>{
    await writeFile(join(dir,'bot.json'),JSON.stringify({id:'three',avatar}))
    return createAvatarReader([dir])({botId:own.botId})
  }
  assert.deepEqual(await read(),{reason:'default'})
  assert.deepEqual(await read(false),{reason:'source'})
  assert.deepEqual(await read('https://invalid.example/avatar'),{reason:'source'})
  assert.deepEqual(await read(upload),{reason:'missing'})
  await writeFile(join(dir,'avatar.png'),png)
  assert.deepEqual(await read('upload:0000000000000000'),{reason:'changed'})
  assert.equal((await read(upload)).data,png.toString('base64'))
  assert.deepEqual(await createAvatarReader([dir])({botId:'two'}),{reason:'home'})
})

test('同一选择与筛选跨三视图，所有卡片子行、SVG 节点、指挥链和下级行都有正确头像',async()=>{
  const {window}=new JSDOM('<main></main>')
  const root=window.document.querySelector('main')
  const data=await appointedTeam(),target=team(data).task('t1')
  const state={teamSelected:target.id}
  const ctx={state,root,data,esc:v=>String(v).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('"','&quot;'),
    avatar:({botId,child,active,size})=>'<i data-owner="'+botId+'" data-child="'+child+'" data-size="'+size+'" data-active="'+active+'"></i>',
    render(){root.innerHTML=BoardTeam.render(ctx);BoardTeam.afterRender(ctx)}}
  const click=(op,id)=>BoardTeam.handle(root.querySelector('[data-op="team-'+op+'"][data-id="'+id+'"]'),ctx)
  ctx.render()
  for(const view of ['graph','cards','tree']){
    click('view',view)
    assert.equal(state.teamSelected,target.id)
    assert.equal(root.querySelectorAll('.bt-content .bt-node i').length,6)
    assert.equal(root.querySelectorAll('.bt-content [data-child=true]').length,3)
    assert.equal(root.querySelector('.bt-head i').dataset.owner,'three')
    assert.deepEqual([...root.querySelectorAll('.bt-hop i')].map(i=>i.dataset.owner),['one','two','three'])
    assert.doesNotMatch(root.textContent,/历史成员|工作区用量|待核对会话|管理关联|心跳数据|状态未知|PRIVATE/)
    if(view==='graph')assert.equal(root.querySelectorAll('foreignObject i').length,6)
    if(view==='cards')assert.equal(root.querySelectorAll('.bt-card-row [data-child=true]').length,3)
  }
  click('select',target.parent)
  assert.deepEqual([...root.querySelectorAll('.bt-next i')].map(i=>i.dataset.owner),['two','three'])
  click('filter','二级分派')
  for(const view of ['graph','tree','cards']){
    click('view',view)
    assert.equal(state.teamFilter,'二级分派')
    assert.equal(state.teamSelected,target.id)
    assert.equal(root.querySelectorAll('.bt-content .bt-node').length,1)
  }
  window.close()
})
