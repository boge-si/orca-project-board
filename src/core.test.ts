import {test} from 'node:test'
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {mkdtemp,mkdir,writeFile,rm} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import * as z from 'zod/v4'
import {createAvatarReader} from './avatars.ts'
import {crc32,deflateSync} from 'node:zlib'
import {
  LAYOUT_SCHEMA_VERSION,
  parseTimestampMs,
  selectWinningTask,
  linkBoard,
  makeStages,
  readLayout,
  usageFor,
  type Inputs,
  type Item,
  type Task,
  type Assignment,
  type Session
} from './core.ts'
import {
  classifyCliError,
  collect,
  execOrcaCli,
  fetchRunList,
  parseStage,
  readGit,
  resolveOrcaCli
} from './reader.ts'
import {alerts,sanitizeAlertKind} from './alerts.ts'
import {changeLink, storedLinks, history, readStoredLayout, saveOrganizedLayout, setProjectSharing} from './worker.ts'
import {groupFixture} from '../tests/fixtures/group-chat.ts'

function fixture():Inputs {
  const sid='proj::C:/repo'
  const task=(id:string):Task=>({id,run:'run',name:id,status:'completed',deps:[],created:'',finished:'',parent:'',result:'',current:''})
  const attempt=(id:string,task:string,space:string):Assignment=>({id,task,run:'run',space,agent:'codex',model:'',state:'succeeded'})
  const item=(id:string,url:string,dispatches:string[]=[]):Item=>({id,number:1,owner:'bot',title:id,state:'in_progress',
    created:0,detail:'',urls:[url],dispatches})
  return {
    project:{id:'proj',name:'测试',kind:'git',path:'C:/repo',remote:'github.com/team/repo'},
    spaces:[{id:sid,path:'C:/repo',name:'main',main:true,state:'active',updated:0,branch:'main',terminals:0,bot:'',parent:'',
      agents:[{id:'kid',parent:'outer',workspace:sid,name:'child',provider:'codex',session:'s1',updated:0,state:'working',job:'t1'}]}],
    people:new Map([['outer','父会话']]),runs:new Map([['run','测试运行']]),
    tasks:[{...task('t1'),deps:['t2','other']},task('t2'),task('other')],
    assignments:[attempt('new','t1',sid),attempt('old','t1',sid),attempt('gone','t2','proj::C:/old'),
      attempt('other','other','proj2::C:/repo')],
    items:[item('dispatch','',['new','old','other']),item('remote','https://github.com/Team/repo/pull/2'),
      item('wrong','https://github.com/team/repo2/issues/1',['other']),item('foreign','https://elsewhere.test/team/repo')],
    gates:[{task:'other',title:'外部',state:'open'},{task:'t1',title:'决策',state:'open'}]
  }
}

test('本机头像只按配置中的 Bot ID 和上传摘要读取，换图、缺图和无效配置可恢复',async t=>{
  const dir=await mkdtemp(join(tmpdir(),'board-avatars-'))
  t.after(()=>rm(dir,{recursive:true,force:true}))
  assert.equal((await createAvatarReader([],join(dir,'absent'))({botId:'alpha'})).reason,'config')
  await mkdir(join(dir,'default'))
  await writeFile(join(dir,'default','bot.json'),JSON.stringify({id:'no-upload'}))
  assert.equal((await createAvatarReader([],dir)({botId:'no-upload'})).reason,'default')
  const red=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGP4z8AAAAMBAQDJ/pLvAAAAAElFTkSuQmCC','base64')
  const blue=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGNgYPgPAAEDAQAIicLsAAAAAElFTkSuQmCC','base64')
  const setup=async(folder:string,id:string,png:Buffer)=>{
    const target=join(dir,folder)
    await mkdir(target,{recursive:true})
    const avatar='upload:'+createHash('sha256').update(png).digest('hex').slice(0,16)
    await writeFile(join(target,'bot.json'),JSON.stringify({id,agent:'codex',avatar,secret:'not for panel'}))
    await writeFile(join(target,'avatar.png'),png)
  }
  const read=async(botId:string)=>{
    const result=await createAvatarReader([],dir)({botId})
    return result.data?'data:image/png;base64,'+result.data:null
  }
  await setup('renamed','alpha',red)
  await setup('alpha','beta',blue)
  await mkdir(join(dir,'broken'))
  await writeFile(join(dir,'broken','bot.json'),'{')
  assert.equal(await read('alpha'),'data:image/png;base64,'+red.toString('base64'))
  assert.equal(await read('beta'),'data:image/png;base64,'+blue.toString('base64'))
  assert.equal(await read('../alpha'),null)
  assert.equal(await read('codex'),null)
  await writeFile(join(dir,'renamed','avatar.png'),blue)
  assert.equal(await read('alpha'),null,'stale upload version')
  await setup('renamed','alpha',blue)
  assert.equal(await read('alpha'),await read('beta'))
  await rm(join(dir,'renamed','avatar.png'))
  assert.equal(await read('alpha'),null)
  await setup('renamed','alpha',Buffer.from('<svg/>'))
  assert.equal(await read('alpha'),null)
  await setup('renamed','alpha',red.subarray(0,-12))
  assert.equal(await read('alpha'),null,'truncated PNG')
  const note=Buffer.from('000000037445587461006200000000','hex')
  await setup('renamed','alpha',Buffer.concat([red.subarray(0,-12),note,red.subarray(-12)]))
  assert.equal(await read('alpha'),null,'PNG with embedded text')
  await setup('renamed','alpha',Buffer.concat([red,Buffer.alloc(800*1024)]))
  assert.equal(await read('alpha'),null)
  await setup('duplicate','beta',red)
  assert.equal(await read('beta'),null,'ambiguous ID')
})

test('非默认 Bot 目录与大头像分段读取，不串配置、不传私有数据、换图后重新核对',async t=>{
  const root=await mkdtemp(join(tmpdir(),'board-avatar-compat-'))
  t.after(()=>rm(root,{recursive:true,force:true}))
  const folder=join(root,'另一份配置'),other=join(root,'默认配置')
  await mkdir(folder)
  await mkdir(other)
  const botId='known'
  async function upload(dir:string,png:Buffer){
    const avatar='upload:'+createHash('sha256').update(png).digest('hex').slice(0,16)
    await writeFile(join(dir,'bot.json'),JSON.stringify({id:botId,avatar}))
    await writeFile(join(dir,'avatar.png'),png)
  }
  const uint=(n:number)=>{const bytes=Buffer.alloc(4);bytes.writeUInt32BE(n);return bytes}
  const chunk=(type:string,data:Buffer)=>{
    const bytes=Buffer.concat([Buffer.from(type),data])
    return Buffer.concat([uint(data.length),bytes,uint(crc32(bytes))])
  }
  const header=Buffer.concat([Buffer.from('89504e470d0a1a0a','hex'),
    chunk('IHDR',Buffer.concat([uint(512),uint(512),Buffer.from([8,2,0,0,0])]))])
  const rows=Buffer.alloc(512*(1+512*3))
  const idat=chunk('IDAT',deflateSync(rows,{level:0})),iend=chunk('IEND',Buffer.alloc(0))
  const small=Buffer.concat([header,chunk('IDAT',deflateSync(rows)),iend])
  const png=Buffer.concat([header,chunk('bKGD',Buffer.alloc(6)),chunk('tEXt',Buffer.from('Note\0private')),idat,iend])
  assert.ok(png.length>700*1024)
  await upload(other,small)
  await upload(folder,png)
  const reader=createAvatarReader([folder,folder],other)
  const first=await reader({botId,path:other})
  assert.ok(first.data&&first.version)
  assert.equal(first.parts,2)
  const next=await reader({botId,part:1,version:first.version})
  assert.ok(next.data)
  for(const reply of [first,next]){
    assert.ok(Buffer.byteLength(JSON.stringify(reply))<1024*1024)
    assert.doesNotMatch(JSON.stringify(reply),/private|配置|avatar.png/)
  }
  assert.deepEqual(Buffer.from(first.data+next.data,'base64'),Buffer.concat([header,idat,iend]))
  assert.equal((await reader({botId,known:first.version})).unchanged,true)
  assert.equal((await reader({botId,part:1,version:'old'})).reason,'changed')
  assert.equal((await reader({botId,part:1.2})).reason,'request')
  assert.equal((await reader({botId:'missing',dir:other})).reason,'home')
  assert.equal((await createAvatarReader([folder,other])({botId})).reason,'ambiguous')
  await upload(folder,small)
  assert.equal((await reader({botId,part:1,version:first.version})).reason,'changed')
  const refreshed=await createAvatarReader([folder])({botId,known:first.version})
  assert.equal(refreshed.parts,1)
  assert.equal(refreshed.data,small.toString('base64'))
  await upload(folder,Buffer.alloc(2*1024*1024+1))
  assert.equal((await createAvatarReader([folder])({botId})).reason,'size')
})

test('工作区 Bot 与执行会话按各自的明确 ID 关联，快照不携带图片或配置',async()=>{
  const homes:string[]=[]
  const board=await collect({...fixture().project,kind:'folder'},{onBotHomes:dirs=>homes.push(...dirs),cliFn:async(cmd,sub)=>{
    if(cmd==='worktree')return {worktrees:[
      {botHome:true,hostId:'local',workspaceKind:'folder-workspace',path:'/private-local'},
      {botHome:true,hostId:'remote',workspaceKind:'folder-workspace',path:'/private-remote'},
      {botHome:false,hostId:'local',workspaceKind:'folder-workspace',path:'/private-project'},{
      worktreeId:'w',repoId:'proj',bot:'同名',botOwner:{botId:'owner',installationId:'private'},
      agents:[{paneKey:'root',agentType:'codex',displayName:'同名',children:[
        {paneKey:'child',agentType:'codex',botId:'runner'}
      ]}]
    }]}
    if(cmd==='bot'&&sub==='list')return {bots:[
      {id:'owner',name:'同名',agent:'codex',avatar:'private'},
      {id:'runner',name:'执行者',agent:'codex'},
      {name:'无标识',agent:'codex'}
    ]}
    return {agents:[],workers:[],runs:[],items:[]}
  }})
  assert.deepEqual(homes,['/private-local'])
  assert.equal(board.trees[0].botId,'owner')
  assert.ok(!('botId' in board.agents[0]))
  assert.equal(board.agents[1].botId,'runner')
  assert.equal(board.bots[2].id,'')
  assert.doesNotMatch(JSON.stringify(board),/private|avatar|data:image/)
  assert.ok(z.json().safeParse(board).success)
})

test('项目子级只记录自身 Bot ID，父级归属留给面板解析，其他项目和远程父节点不混入',async()=>{
  const board=await collect({...fixture().project,kind:'folder'},{cliFn:async(cmd,sub)=>{
    if(cmd==='worktree')return {worktrees:[
      {worktreeId:'other',repoId:'elsewhere'},
      {worktreeId:'w',repoId:'proj',agents:[
        {paneKey:'root',agentType:'codex',botId:'owner',state:'working',subagentObservation:'live',children:[
          {id:'native',kind:'agent',membership:'live',state:'working'},
          {paneKey:'pane',agentType:'codex'},
          {paneKey:'self',agentType:'codex',botId:'other-bot'}
        ]},
        {paneKey:'outside',agentType:'codex',parentPaneKey:'foreign'},
        {paneKey:'ssh',agentType:'codex',parentPaneKey:'remote'}
      ]}
    ]}
    if(cmd==='agent')return {agents:[
      {paneKey:'foreign',worktreeId:'other',botId:'owner',title:'foreign-parent'},
      {paneKey:'remote',hostId:'ssh',botId:'owner',title:'remote-parent'}
    ]}
    if(cmd==='bot'&&sub==='list')return {bots:[{id:'owner',name:'甲'},{id:'other-bot',name:'乙'}]}
    return {workers:[],runs:[],items:[]}
  }})
  const children=board.agents.filter(a=>a.parent==='root')
  assert.equal(children.length,3)
  for(const child of children){
    if(child.id==='self')assert.equal(child.botId,'other-bot')
    else assert.ok(!('botId' in child))
  }
  assert.deepEqual(board.parents,[])
  assert.ok(z.json().safeParse(board).success)
})

test('六棵树同一来源只算一个群聊主会话，子项按实际关系去重，派发和工作区不增加',async()=>{
  const {root,child,state,home,trees,read}=groupFixture()
  state.worktrees.push({...home,worktreeId:'another-home',agents:[{...root,paneKey:'other-pane'}]})
  root.children.push(child,{...child,id:'tool',kind:'tool'},{...child,id:'gone',membership:'left'},
    {...child,id:'stopped',state:'done'},{...child,id:'waiting',state:'permission',model:'C:/private'})
  trees[1].agents=[{paneKey:'shell',state:'working'}]
  const board=await read()
  assert.ok(z.json().safeParse(board).success)
  assert.doesNotMatch(JSON.stringify(board),/private|bot-group-member/)
  assert.equal(board.trees.length,6)
  assert.equal(board.dispatchCount,1)
  assert.equal(board.tasks.length,1)
  assert.equal(board.tasks[0].agentId,'')
  const [main,...children]=board.agents
  assert.equal(main.parent,'')
  assert.equal(children.length,3)
  assert.equal(new Set(board.agents.map(a=>a.id)).size,4)
  assert.ok(board.agents.every(a=>a.source==='group-chat'&&a.botId==='second-bot'&&!a.workspace&&!a.job))
  assert.ok(children.every(a=>a.parent===main.id&&a.provider==='codex'))
  assert.deepEqual(children.map(a=>a.state),['working','working','permission'])
  assert.equal(children[0].model,'gpt-test')
  assert.ok(!('model' in children[2]))
  assert.equal((await read('other')).agents.length,0)
  trees[1].agents=[{...root,children:[child]}]
  const direct=await read()
  assert.equal(direct.agents.length,2)
  assert.ok(direct.agents.every(a=>a.workspace===trees[1].worktreeId))
  assert.equal(direct.agents[0].id,main.id)
  assert.doesNotMatch(JSON.stringify(direct),/private/)
})

test('关联证据缺失、跨项目、Bot 冲突或工作区裁剪时不扩展群聊',async()=>{
  const changes:((f:ReturnType<typeof groupFixture>)=>void)[]=[
    ({state})=>{state.truncated=true},
    ({state})=>{state.totalCount=99},
    ({state,root,home})=>{state.worktrees.push({...home,agents:[{...root,state:'done'}]})},
    ({trees})=>{trees[1].repoId='elsewhere'},
    ({trees})=>{trees[1].repoId=''},
    ({trees})=>{trees[1].botOwner.botId='other'},
    ({trees})=>{trees[1].botOwner.botId=''},
    ({trees})=>{trees[1].botOwner.installationId='other'},
    ({home})=>{home.hostId='remote'},
    ({home})=>{home.botHome=false},
    ({root})=>{root.orcaSessionId='bot-group-member-other'},
    ({root})=>{root.botId='first-bot'},
    ({root})=>{root.state='done'},
    ({root})=>{root.state='unknown'},
    ({root})=>{root.interrupted=true}
  ]
  for(const change of changes){
    const f=groupFixture()
    change(f)
    assert.deepEqual((await f.read()).agents,[],String(change))
  }
})

test('项目 B 直接登记的会话优先，项目 A 即使有唯一来源也不跨项目补显，结果与行顺序无关',async()=>{
  const {root,state,read}=groupFixture()
  root.children=root.children.slice(0,1)
  state.worktrees.push({repoId:'B',worktreeId:'B::tree',workspaceKind:'git',agents:[{...root,paneKey:'direct'}]})
  for(const reverse of [false,true]){
    if(reverse) state.worktrees.reverse()
    assert.deepEqual((await read()).agents,[])
    const {agents}=await read('B')
    assert.equal(agents.length,2)
    assert.ok(agents.every(a=>a.workspace==='B::tree'))
    assert.equal(agents[1].parent,agents[0].id)
  }
})

test('子项结束或失去观测时及时移除，等待中的主会话保留，工作区原生子项与普通会话兼容',async()=>{
  const {root,child,trees,read}=groupFixture()
  root.state='waiting'
  root.children=[child,{...child,state:'done',observedAt:120}]
  assert.deepEqual((await read()).agents.map(a=>a.state),['waiting'])
  root.children=[child]
  root.subagentObservation='unverifiable'
  assert.deepEqual((await read()).agents.map(a=>a.state),['waiting'])
  root.state='done'
  trees[0].agents=[{paneKey:'real',orcaSessionId:'direct',agentType:'codex',state:'working',subagentObservation:'live',
    children:[child,{paneKey:'pane',state:'done',agentType:'codex'}]}]
  const board=await read()
  assert.equal(board.agents.length,3)
  assert.ok(board.agents.slice(1).every(a=>a.parent==='real'&&!a.source&&a.workspace===trees[0].worktreeId))
  assert.equal(board.agents[2].model,'gpt-test')
  assert.doesNotMatch(JSON.stringify(board),/private/)
})

test('按项目范围隔离任务、派发、依赖和决策，保留已清理工作树',()=>{
  const b=linkBoard(fixture())
  assert.equal(b.tasks.length,2)
  assert.equal(b.dispatchCount,3)
  assert.deepEqual(b.tasks[0].deps,['t2'])
  assert.equal(b.tasks[0].current,'new')
  assert.equal(b.tasks[0].attempts.length,2)
  assert.equal(b.tasks[1].historical,true)
  assert.deepEqual(b.gates.map(g=>g.task),['t1'])
})
test('父会话可在其他工作区，只带回匹配的协调者',()=>{
  const b=linkBoard(fixture())
  assert.deepEqual(b.parents,[{id:'outer',name:'父会话'}])
  assert.equal(b.tasks[0].agentId,'kid')
  assert.equal(b.tasks[0].coordinator,'父会话')
  assert.equal(b.tasks[1].agentId,'')
})
test('只采纳本项目派发或精确仓库链接，每个任务只归组一次',()=>{
  const {items}=linkBoard(fixture())
  assert.deepEqual(items.map(i=>i.id),['dispatch','remote'])
  assert.deepEqual(items[0].tasks,['t1'])
})
test('本地分组覆盖自动归属，重新排序和删除后恢复原归属',()=>{
  const {items,tasks}=linkBoard(fixture())
  const layout=readLayout({groups:[{id:'local-1',name:'  验收  ',tasks:['t1','t2'],due:'2026-12-25',accepted:false}],
    order:['local-1','remote','dispatch']})
  const groups=makeStages(items,tasks,layout)
  assert.deepEqual(groups.map(g=>g.id),layout.order)
  assert.equal(groups[0].name,'验收')
  assert.deepEqual(groups.map(g=>g.tasks),[['t1','t2'],[],[]])
  assert.deepEqual(makeStages(items,tasks,{groups:[],order:[]})[0].tasks,['t1'])
})
test('拒绝空名称和重复归属',()=>{
  const group={id:'local-1',name:'验收',accepted:false,due:'',tasks:['t1']}
  assert.throws(()=>readLayout({groups:[{...group,name:' '}],order:[]}))
  assert.throws(()=>readLayout({groups:[group,{...group,id:'local-2'}],order:[]}))
})
test('仅累计当前项目，按智能体和会话去重，缺少 Token 时保留未知',()=>{
  const one:Session={sessionId:'1',agent:'codex',workspaceId:'A',messageCount:3,totalTokens:45}
  const stats=usageFor([{id:'A'},{id:'B'}],[one,one,{...one,sessionId:'2',workspaceId:'B',totalTokens:0},
    {...one,sessionId:'3',workspaceId:'C'}])
  assert.equal(stats[0].messages,3)
  assert.equal(stats[0].tokens,45)
  assert.equal(stats[1].tokens,null)
  assert.equal(stats[1].recorded,0)
})

// --- v0.3 Tests ---

test('v0.3 ID 优先关联任务与会话，唯一标题回退标记为推断，并透传遥测与机器人信息',()=>{
  const f=fixture()
  f.spaces[0].agents.push({
    id:'agent-by-id',parent:'outer',workspace:f.spaces[0].id,name:'精确匹配会话',
    provider:'claude',session:'sess-exact',updated:100,state:'working',job:'不同标题'
  })
  f.tasks.push({id:'t-exact',run:'run',name:'精确任务',status:'in_progress',deps:[],created:'2026-12-24',finished:'',parent:'',result:'',current:'disp-exact'})
  f.assignments.push({
    id:'disp-exact',task:'t-exact',run:'run',space:f.spaces[0].id,agent:'claude',model:'claude-sonnet',
    state:'in_progress',sessionId:'sess-exact',role:'worker',liveness:'live',stage:'working',
    attention:{requiresAction:true,categories:['approval_needed']},nextAction:'approve'
  })
  f.bots=[{id:'b1',name:'父会话',agent:'codex',kind:'codex',state:'paused',paused:true,specialty:'总控协调'}]
  assert.equal(linkBoard(f).parents[0].paused,undefined,'同名不能提供协调方身份')
  f.peopleMeta=new Map([['outer',{botId:'b1'}]])
  const b=linkBoard(f)
  const inferred=b.tasks.find(t=>t.id==='t1')!
  assert.equal(inferred.agentId,'kid')
  assert.equal(inferred.agentLinkSource,'title_inferred')
  assert.equal(inferred.agentLinkInferred,true)
  const exact=b.tasks.find(t=>t.id==='t-exact')!
  assert.equal(exact.agentId,'agent-by-id')
  assert.equal(exact.agentLinkSource,'id')
  assert.equal(exact.agentLinkInferred,false)
  const matchedAgent=b.agents.find(a=>a.id==='agent-by-id')!
  assert.equal(matchedAgent.liveness,'live')
  assert.equal(matchedAgent.stage,'working')
  assert.equal(matchedAgent.nextAction,'approve')
  assert.equal(matchedAgent.attention?.requiresAction,true)
  assert.equal(b.parents[0].paused,true)
  assert.equal(b.parents[0].specialty,'总控协调')
})

test('v0.3 当前派发缺失的遥测字段必须从原始看板中省略，不能沿用旧值',()=>{
  const input=fixture()
  const stale={
    model:'old',role:'worker',liveness:'exited',livenessObservedAt:1000,
    livenessSource:'resource_release',stage:'failed',
    attention:{requiresAction:true,categories:['failed']},nextAction:'retry'
  }
  Object.assign(input.spaces[0].agents[0],stale)
  Object.assign(input.assignments[1],stale)
  input.tasks[0].current='new'
  const board=linkBoard(input)
  const agent=board.agents[0]
  assert.equal(agent.primaryTaskId,'t1')
  assert.ok(z.json().safeParse(board).success,'Orca 校验原始对象，不能含有 undefined')
  for(const key of Object.keys(stale)) assert.equal(Object.hasOwn(agent,key),false,key)
  assert.equal(board.tasks[0].attempts[1].model,'old')
  assert.equal(input.spaces[0].agents[0].model,'old')
})

test('v0.3 schemaVersion 与 v0.2 向上升级及回滚兼容',()=>{
  const v02={groups:[{id:'local-1',name:'阶段一',accepted:false,due:'2026-12-30',tasks:['t1']}],order:['local-1']}
  const parsedV02=readLayout(v02)
  assert.deepEqual(parsedV02,v02)

  const v03={schemaVersion:LAYOUT_SCHEMA_VERSION,revision:4,groups:v02.groups,order:v02.order}
  const parsedV03=readLayout(v03)
  assert.equal(parsedV03.schemaVersion,1)
  assert.equal(parsedV03.revision,4)

  // 模拟回滚到 v0.2 规则（只解构 groups 和 order，忽略新增字段）
  const v02Compat=(raw:Record<string,unknown>)=>({groups:raw.groups,order:raw.order})
  const rolledBack=readLayout(v02Compat(JSON.parse(JSON.stringify(parsedV03))))
  assert.deepEqual(rolledBack,v02)

  assert.throws(()=>readLayout({...v02,schemaVersion:99}),/存储版本/)
  assert.throws(()=>readLayout({...v02,schemaVersion:0}),/存储版本/)
  assert.throws(()=>readLayout({...v02,revision:-1}),/修订号/)
})

test('v0.3 存储损坏回退且不静默覆盖、多窗口修订号冲突检测、发布失败回滚原记录',async()=>{
  const map=new Map<string,any>()
  const storage={
    async get(k:string){return map.get(k)},
    async set(k:string,v:any){map.set(k,v)},
    async delete(k:string){map.delete(k)}
  }
  const key='layout-p1'
  // 1) Corrupt record in storage: degrades without overwriting!
  map.set(key,{groups:'BROKEN_NOT_ARRAY',order:123})
  const degraded=await readStoredLayout(storage,'p1')
  assert.equal(degraded.corrupt,true)
  assert.ok(degraded.warning)
  assert.deepEqual(degraded.layout.groups,[])
  assert.deepEqual(map.get(key),{groups:'BROKEN_NOT_ARRAY',order:123})

  // 2) Explicit re-save recovers cleanly to revision 1 with schemaVersion 1
  const valid={groups:[{id:'local-1',name:'恢复组',accepted:false,due:'',tasks:['t1']}],order:['local-1']}
  const saved1=await saveOrganizedLayout(storage,'p1',valid,0,async()=>{})
  assert.equal(saved1.revision,1)
  assert.equal(map.get(key).schemaVersion,LAYOUT_SCHEMA_VERSION)

  // 3) Stale expectedRevision (multi-panel conflict) throws conflict and preserves revision 1
  await assert.rejects(
    ()=>saveOrganizedLayout(storage,'p1',{groups:[],order:[]},0,async()=>{}),
    (err:any)=>err?.code==='conflict'
  )
  assert.equal(map.get(key).revision,1)
  assert.equal(map.get(key).groups[0].name,'恢复组')

  // 4) Sharing publish failure rolls back storage to original record
  map.set('share-p1',true)
  await assert.rejects(
    ()=>saveOrganizedLayout(storage,'p1',{groups:[],order:[]},1,async()=>{throw Error('disk full')}),
    /disk full/
  )
  assert.equal(map.get(key).revision,1)
  assert.equal(map.get(key).groups[0].name,'恢复组')
})

test('v0.3 readGit 隔离 rev-list 失败并折叠超过 12 条脏文件',async()=>{
  const dirtyLines=Array.from({length:16},(_,i)=>`1 .M N... 100644 100644 100644 a b src/f${i}.ts`).join('\0')
  const porcelain=`# branch.upstream origin/feat\0# branch.ab +2 -1\0${dirtyLines}\0`
  const git=await readGit({path:'C:/repo',main:false},'main',async(...args)=>{
    if(args[0]==='status') return porcelain
    if(args[0]==='rev-list') throw Error('unknown revision refs/heads/main')
    return ''
  })
  assert.equal(git.upstream,'origin/feat')
  assert.equal(git.ahead,2)
  assert.equal(git.behind,1)
  assert.equal(git.changes,16)
  assert.equal(git.dirtyFiles.length,12)
  assert.equal(git.localAhead,null)
  assert.equal(git.localBehind,null)
  assert.equal(git.divergenceUnavailable,true)
})

test('v0.3 run-list 完整分页，并在截断、重复游标或超页上限时标记不完整',async()=>{
  // Complete 3-page pagination
  const pages:Record<string,any>={
    '':{runs:[{id:'r1',objective:'A'}],nextCursor:'c1'},
    'c1':{runs:[{id:'r2',objective:'B'}],nextCursor:'c2'},
    'c2':{runs:[{id:'r3',objective:'C'}]}
  }
  const full=await fetchRunList(async(...args)=>{
    const idx=args.indexOf('--cursor')
    return pages[idx>=0?args[idx+1]:'']
  })
  assert.equal(full.incomplete,false)
  assert.deepEqual(full.items.map(r=>r.id),['r1','r2','r3'])

  // Truncated flag marks incomplete
  const trunc=await fetchRunList(async()=>({runs:[{id:'r1',objective:'A'}],truncated:true}))
  assert.equal(trunc.incomplete,true)

  // Repeated cursor stops safely and marks incomplete
  const loop=await fetchRunList(async()=>({runs:[{id:'r1',objective:'A'}],nextCursor:'same'}))
  assert.equal(loop.incomplete,true)
  assert.equal(loop.items.length,2)

  // Page cap marks incomplete
  let n=0
  const capped=await fetchRunList(async()=>({runs:[{id:'r'+(++n),objective:'X'}],nextCursor:'c'+n}),3)
  assert.equal(capped.incomplete,true)
  assert.equal(capped.items.length,3)

  // B7: Mid-loop pagination error preserves already-fetched pages and marks incomplete
  let p=0
  const midErr=await fetchRunList(async()=>{
    p++
    if(p===1) return {runs:[{id:'r1',objective:'First'}],nextCursor:'c1'}
    throw Error('network glitch on page 2')
  })
  assert.equal(midErr.incomplete,true)
  assert.equal(midErr.partialError,true)
  assert.deepEqual(midErr.items.map(r=>r.id),['r1'])

  // Polish 1: Malformed later page ({runs: null}) ALSO preserves page 1 and marks incomplete
  let p2=0
  const malformedPage2=await fetchRunList(async()=>{
    p2++
    if(p2===1) return {runs:[{id:'r1',objective:'First'}],nextCursor:'c1'}
    return {runs:null}
  })
  assert.equal(malformedPage2.incomplete,true)
  assert.equal(malformedPage2.partialError,true)
  assert.deepEqual(malformedPage2.items.map(r=>r.id),['r1'])
})

test('v0.3 R1/R2 关闭共享 rm EPERM 不改旗标、保存读共享 EIO 不推进本地版本且可原版本重试',async()=>{
  const map=new Map<string,any>()
  let published:any=null
  let failShareGet=false
  let failRm=false
  const storage={
    async get(k:string){
      if(failShareGet&&k.startsWith('share-')) throw Object.assign(new Error('EIO'),{code:'EIO'})
      return map.get(k)
    },
    async set(k:string,v:any){map.set(k,v)},
    async delete(k:string){map.delete(k)}
  }
  const publishFn=async(_id:string,layout:any)=>{
    if(layout===null&&failRm) throw Object.assign(new Error('EPERM'),{code:'EPERM'})
    published=layout
  }

  // Seed rev 1 + shared=true
  await saveOrganizedLayout(storage,'p-r12',{groups:[{id:'local-1',name:'orig',accepted:false,due:'',tasks:[]}],order:['local-1']},0,publishFn)
  await setProjectSharing(storage,'p-r12',true,publishFn)
  assert.equal(map.get('share-p-r12'),true)
  assert.equal(published.groups[0].name,'orig')

  // R2: storage.get('share-p-r12') throws EIO during save -> local rev MUST stay 1 & 'orig', retry with rev 1 succeeds!
  failShareGet=true
  await assert.rejects(
    ()=>saveOrganizedLayout(storage,'p-r12',{groups:[{id:'local-1',name:'write-failed',accepted:false,due:'',tasks:[]}],order:['local-1']},1,publishFn),
    /EIO/
  )
  assert.equal(map.get('layout-p-r12').revision,1,'local revision untouched on share-get EIO')
  assert.equal(map.get('layout-p-r12').groups[0].name,'orig','local name untouched on share-get EIO')
  failShareGet=false
  const retried=await saveOrganizedLayout(storage,'p-r12',{groups:[{id:'local-1',name:'retried-ok',accepted:false,due:'',tasks:[]}],order:['local-1']},1,publishFn)
  assert.equal(retried.revision,2,'retry with original revision 1 succeeds after EIO clears')
  assert.equal(published.groups[0].name,'retried-ok')

  // R1: rm throws EPERM on unshare -> share flag MUST stay true so panel matches disk/MCP; retry succeeds!
  failRm=true
  await assert.rejects(()=>setProjectSharing(storage,'p-r12',false,publishFn),/EPERM/)
  assert.equal(map.get('share-p-r12'),true,'share flag stays true when rm fails with EPERM')
  assert.ok(published,'shared copy still exists')
  failRm=false

  // F2/G1: storage.set('share-p-r12', false) throws EIO AFTER rm succeeded -> restores ONLY prevRaw (never private layout!)
  let failShareSet=true
  const storageEio={
    ...storage,
    async set(k:string,v:any){
      if(failShareSet&&k==='share-p-r12'&&v===false) throw Object.assign(new Error('EIO'),{code:'EIO'})
      return storage.set(k,v)
    }
  }
  const snapHooks={
    readRaw:async()=>published?JSON.stringify(published):null,
    restoreRaw:async(_id:string,raw:string)=>{published=JSON.parse(raw)}
  }
  await assert.rejects(()=>setProjectSharing(storageEio,'p-r12',false,publishFn,snapHooks),/EIO/)
  assert.equal(map.get('share-p-r12'),true,'F2/G1: share flag stays true on storage.set EIO')
  assert.ok(published,'F2/G1: deleted shared copy restored atomically from prevRaw after storage.set EIO')
  assert.equal(published.groups[0].name,'retried-ok')

  failShareSet=false
  await setProjectSharing(storageEio,'p-r12',false,publishFn,snapHooks)
  assert.equal(map.get('share-p-r12'),false)
  assert.equal(published,null,'retry unshare deletes shared file cleanly')
})

test('v0.3 B2/B3 并发双写同修订号严格单胜出，且保存与关闭共享串行化不复活已删副本',async()=>{
  const map=new Map<string,any>()
  let published:any=null
  const sleep=(ms:number)=>new Promise(r=>setTimeout(r,ms))
  const storage={
    async get(k:string){await sleep(5);return map.get(k)},
    async set(k:string,v:any){await sleep(10);map.set(k,v)},
    async delete(k:string){map.delete(k)}
  }
  const publishFn=async(_id:string,layout:any)=>{await sleep(8);published=layout}

  // Seed revision 1 + shared=true
  await saveOrganizedLayout(storage,'p-race',{groups:[{id:'local-1',name:'初始',accepted:false,due:'',tasks:[]}],order:['local-1']},0,publishFn)
  await setProjectSharing(storage,'p-race',true,publishFn)
  assert.ok(published)

  // B3: Two concurrent writes both passing expectedRevision=1 -> strictly ONE succeeds, ONE gets conflict!
  const [rA,rB]=await Promise.allSettled([
    saveOrganizedLayout(storage,'p-race',{groups:[{id:'local-a',name:'Alice',accepted:false,due:'',tasks:[]}],order:['local-a']},1,publishFn),
    saveOrganizedLayout(storage,'p-race',{groups:[{id:'local-b',name:'Bob',accepted:false,due:'',tasks:[]}],order:['local-b']},1,publishFn)
  ])
  const fulfilled=[rA,rB].filter(r=>r.status==='fulfilled')
  const rejected=[rA,rB].filter(r=>r.status==='rejected')
  assert.equal(fulfilled.length,1,'strictly one concurrent write wins')
  assert.equal(rejected.length,1,'the other concurrent write receives conflict')
  assert.equal((rejected[0] as PromiseRejectedResult).reason?.code,'conflict')
  assert.equal(map.get('layout-p-race').revision,2)
  assert.equal(map.get('layout-p-race').groups[0].name,'Alice')

  // B2: Interleaved save + unshare -> after unshare settles, shared file MUST remain deleted (null) and sharing false!
  await Promise.all([
    saveOrganizedLayout(storage,'p-race',{groups:[{id:'local-c',name:'Carol',accepted:false,due:'',tasks:[]}],order:['local-c']},2,publishFn),
    setProjectSharing(storage,'p-race',false,publishFn)
  ])
  assert.equal(map.get('share-p-race'),false)
  assert.equal(published,null,'in-flight save did not resurrect deleted shared file')
})

test('v0.3 B5/B6/R3/R4 确定性当前派发整组遥测、live 工作态一致、不伪造缺失父节点、告警和阶段白名单',()=>{
  assert.equal(sanitizeAlertKind('/home/qa/hidden-category'),'attention')
  assert.equal(sanitizeAlertKind('approval_needed'),'approval_needed')
  assert.equal(parseStage({activity:'unknown',detail:'free text /home/secret'}),'')
  assert.equal(parseStage({activity:'unknown',detail:'STAGE_DETAIL_SENTINEL'}),'')
  assert.equal(parseStage({activity:'working',detail:'anything'}),'working')

  // R4: newer task with status:'live' (no liveness) vs older task with status:'running' (exited/1000)
  // Both input orders must pick the newer 'live' task with clean undefined liveness (no cross-dispatch mixing).
  const makeLiveEdge=(reverse:boolean):Inputs=>{
    const sid='proj::C:/repo'
    const oldRun:Task={id:'t-old',run:'r1',name:'旧运行',status:'running',deps:[],created:'2026-12-20T01:00:00Z',finished:'',parent:'',result:'',current:'d-old'}
    const newLive:Task={id:'t-live',run:'r1',name:'新活跃',status:'live',deps:[],created:'2026-12-24T01:00:00Z',finished:'',parent:'',result:'',current:'d-live'}
    const dOld:Assignment={id:'d-old',task:'t-old',run:'r1',space:sid,agent:'codex',model:'old-model',state:'running',liveness:'exited',livenessObservedAt:1000,livenessSource:'resource_release',sessionId:'sess-live'}
    const dLive:Assignment={id:'d-live',task:'t-live',run:'r1',space:sid,agent:'codex',model:'gpt-5-codex',state:'live',sessionId:'sess-live'}
    return {
      project:{id:'proj',name:'测试',kind:'git',path:'C:/repo',remote:''},
      spaces:[{id:'proj::C:/repo',path:'C:/repo',name:'main',main:true,state:'active',updated:10,branch:'main',terminals:0,bot:'',parent:'',
        agents:[{id:'a-live',parent:'',workspace:sid,name:'主会话',provider:'codex',session:'sess-live',updated:10,state:'live',job:''}]}],
      people:new Map(),runs:new Map([['r1','run']]),
      tasks:reverse?[newLive,oldRun]:[oldRun,newLive],
      assignments:reverse?[dLive,dOld]:[dOld,dLive],
      items:[],gates:[]
    }
  }
  for(const rev of [false,true]){
    const bl=linkBoard(makeLiveEdge(rev))
    const a=bl.agents[0]
    assert.equal(a.primaryTaskId,'t-live')
    assert.equal(a.model,'gpt-5-codex')
    assert.equal(a.liveness,undefined,'does not inherit exited from old dispatch')
    assert.equal(a.livenessObservedAt,undefined,'does not inherit 1000ms from old dispatch')
    assert.equal(a.livenessSource,undefined,'does not inherit resource_release from old dispatch')
  }

  // Two tasks linked to same agent: old completed + new active. Swapping input order MUST yield identical winning tuple!
  const makeInput=(reverse:boolean):Inputs=>{
    const sid='proj::C:/repo'
    const oldTask:Task={id:'t-old',run:'r1',name:'旧任务',status:'completed',deps:[],created:'2026-12-20T01:00:00Z',finished:'2026-12-20T02:00:00Z',parent:'',result:'',current:'d-old'}
    const newTask:Task={id:'t-new',run:'r1',name:'新任务',status:'in_progress',deps:[],created:'2026-12-24T01:00:00Z',finished:'',parent:'',result:'',current:'d-new'}
    const dOld:Assignment={id:'d-old',task:'t-old',run:'r1',space:sid,agent:'codex',model:'old-model',state:'succeeded',liveness:'exited',livenessSource:'resource_release',sessionId:'sess-1'}
    const dNew:Assignment={id:'d-new',task:'t-new',run:'r1',space:sid,agent:'codex',model:'new-model',state:'in_progress',liveness:'live',livenessObservedAt:1798090000000,livenessSource:'execution_host',sessionId:'sess-1'}
    return {
      project:{id:'proj',name:'测试',kind:'git',path:'C:/repo',remote:''},
      spaces:[{id:sid,path:'C:/repo',name:'main',main:true,state:'active',updated:10,branch:'main',terminals:0,bot:'',parent:'',
        agents:[
          {id:'a1',parent:'ghost-parent',workspace:sid,name:'主会话',provider:'codex',session:'sess-1',updated:10,state:'working',job:''},
          {id:'a1',parent:'ghost-parent',workspace:sid,name:'主会话重复',provider:'codex',session:'sess-1',updated:10,state:'working',job:''}
        ]}],
      people:new Map(),runs:new Map([['r1','run']]),
      tasks:reverse?[newTask,oldTask]:[oldTask,newTask],
      assignments:reverse?[dNew,dOld]:[dOld,dNew],
      items:[],gates:[]
    }
  }
  const b1=linkBoard(makeInput(false))
  const b2=linkBoard(makeInput(true))
  assert.equal(b1.agents.length,1,'dedupes duplicate agent IDs in linkBoard')
  assert.equal(b1.parents.length,0,'does NOT fabricate external coordinator for unknown ghost-parent')
  for(const b of [b1,b2]){
    const a=b.agents[0]
    assert.equal(a.primaryTaskId,'t-new')
    assert.equal(a.model,'new-model')
    assert.equal(a.liveness,'live')
    assert.equal(a.livenessObservedAt,1798090000000)
    assert.equal(a.livenessSource,'execution_host')
  }
})

test('v0.3 B7 collect 独立槽位与完成顺序无关，且 history 单工作树失败不拖垮整批',async()=>{
  const runCollect=async(workerDelay:number,runDelay:number)=>{
    const cliFn=async(...args:string[])=>{
      const cmd=args.slice(0,2).join(' ')
      if(cmd==='worktree ps') return {worktrees:[{worktreeId:'p::C:/r',repoId:'p',displayName:'main',path:'C:/r',isMainWorktree:true,status:'active',agents:[]}]}
      if(cmd==='agent list') return {agents:[]}
      if(cmd==='bot list') return {bots:[{id:'b-unk',name:'MysteryBot',agent:'codex'}]}
      if(cmd==='orchestration worker-list'){
        await new Promise(r=>setTimeout(r,workerDelay))
        return {workers:[{dispatchId:'d1',taskId:'t1',runId:'r1',workerState:'succeeded',projection:{workspace:{id:'p::C:/r'},provider:{id:'codex',model:'m1'},outcome:'succeeded'}}]}
      }
      if(cmd==='orchestration run-list'){
        await new Promise(r=>setTimeout(r,runDelay))
        throw Error('run-list failed')
      }
      if(cmd==='orchestration task-list') return {tasks:[{id:'t1',run_id:'r1',display_name:'任务1',status:'success',dispatch_id:'d1',created_at:'2026-12-24'}]}
      if(cmd==='orchestration gate-list') return {gates:[]}
      return {}
    }
    return collect({id:'p',name:'demo',path:'C:/r',kind:'folder',remote:''},{cliFn})
  }
  const fastWorker=await runCollect(5,25)
  const fastRunFail=await runCollect(25,5)
  // Polish 3 & Cleanup (1): bot missing state & paused -> state:'unknown' and paused:null (never false or active)
  assert.equal(fastWorker.bots[0].state,'unknown')
  assert.equal(fastWorker.bots[0].paused,null)
  assert.equal(fastWorker.modules.orchestration?.ok,false)
  assert.equal(fastWorker.modules.orchestration?.partial,true)
  assert.ok(fastWorker.modules.orchestration?.updatedAt)
  assert.equal(fastRunFail.modules.orchestration?.ok,false)
  assert.equal(fastRunFail.modules.orchestration?.partial,true)
  assert.ok(fastRunFail.modules.orchestration?.updatedAt)

  // Single worktree listSessions failure preserves other worktrees AND does NOT misreport 100-session truncation!
  const fakeOrca={
    host:{
      has:()=>true,
      async call(method:string,params:any){
        if(method==='workspace.list') return {workspaces:[{id:'w1',path:'C:/r1',hostId:'local'},{id:'w2',path:'C:/r2',hostId:'local'}],truncated:false}
        if(params.workspaceId==='w2') throw Error('w2 boom')
        return {sessions:[{sessionId:'s1',agent:'codex',workspaceId:'w1',messageCount:5,totalTokens:200}],truncated:false}
      }
    }
  } as any
  const b={trees:[{id:'t1',path:'C:/r1'},{id:'t2',path:'C:/r2'}],warnings:[],modules:{}} as any
  const h=await history(fakeOrca,b)
  assert.equal(h.usage[0].tokens,200,'healthy worktree tokens survived sibling failure')
  assert.equal(h.usage[1].tokens,null)
  assert.equal(h.truncated,false,'Polish 2: single-tree failure does NOT falsely claim 100-session truncation')
  assert.equal(b.modules.history.ok,false)
  assert.equal(b.modules.history.partial,true)
  assert.ok(b.modules.history.updatedAt)

  // Cleanup (2): workspace.list truncated separated from per-worktree 100-session truncation
  const wsTruncOrca={
    host:{
      has:()=>true,
      async call(method:string,params:any){
        if(method==='workspace.list') return {workspaces:[{id:'w1',path:'C:/r1',hostId:'local'}],truncated:true}
        return {sessions:[{sessionId:'s1',agent:'codex',workspaceId:params.workspaceId,messageCount:2,totalTokens:50}],truncated:false}
      }
    }
  } as any
  const bWs={trees:[{id:'t1',path:'C:/r1'}],warnings:[],modules:{}} as any
  const hWs=await history(wsTruncOrca,bWs)
  assert.equal(hWs.truncated,false,'workspace.list truncation does NOT claim 100-session cap')
  assert.equal(hWs.workspaceListTruncated,true)
  assert.ok(bWs.warnings.some((w:string)=>w.includes('工作区索引列表不完整')))
  assert.ok(!bWs.warnings.some((w:string)=>w.includes('100 条')))

  // Polish: when BOTH workspace.list AND per-worktree sessions are truncated, BOTH warnings are surfaced
  const bothTruncOrca={
    host:{
      has:()=>true,
      async call(method:string,params:any){
        if(method==='workspace.list') return {workspaces:[{id:'w1',path:'C:/r1',hostId:'local'}],truncated:true}
        return {sessions:[{sessionId:'s1',agent:'codex',workspaceId:params.workspaceId,messageCount:2,totalTokens:50}],truncated:true}
      }
    }
  } as any
  const bBoth={trees:[{id:'t1',path:'C:/r1'}],warnings:[],modules:{}} as any
  const hBoth=await history(bothTruncOrca,bBoth)
  assert.equal(hBoth.truncated,true)
  assert.equal(hBoth.workspaceListTruncated,true)
  assert.ok(bBoth.warnings.some((w:string)=>w.includes('100 条')),'100-session cap warning present')
  assert.ok(bBoth.warnings.some((w:string)=>w.includes('工作区索引列表不完整')),'workspace-list truncation warning ALSO present')
})

test('v0.3 Windows orca.cmd shim 回退与错误分类',async()=>{
  assert.deepEqual(resolveOrcaCli({LOCALAPPDATA:'C:\\Local'},'win32',p=>p.endsWith('orca.cmd')),['C:\\Local\\Programs\\orca\\resources\\bin\\orca.cmd'])
  assert.deepEqual(resolveOrcaCli({LOCALAPPDATA:'C:\\Local'},'win32',()=>false),['orca','orca.cmd'])
  assert.deepEqual(resolveOrcaCli({ORCA_CLI_COMMAND:'custom-orca.cmd'},'win32',()=>false),['custom-orca.cmd'])

  const calls:string[]=[]
  const res=await execOrcaCli(['repo','list'],{
    candidates:['orca','orca.cmd'],
    platform:'win32',
    env:{ComSpec:'cmd.exe'},
    runner:async(file,args)=>{
      calls.push(file+' '+args.join(' '))
      if(file==='orca') throw Object.assign(new Error('not found'),{code:'ENOENT'})
      return {stdout:JSON.stringify({ok:true,result:{repos:[]}})}
    }
  })
  assert.deepEqual(res,{repos:[]})
  assert.equal(calls.length,2)
  assert.ok(calls[1].startsWith('cmd.exe /d /s /c orca.cmd'))

  assert.match(classifyCliError({code:'ENOENT'}),/未找到 Orca CLI/)
  assert.match(classifyCliError({code:'ETIMEDOUT'}),/超时/)
  assert.match(classifyCliError({message:'unknown command foo'}),/版本或输出格式不兼容/)
})

test('v0.3 worker history() 并发限流且保留 >100 截断与缺失 Token 未知语义',async()=>{
  let active=0, peak=0
  const fakeOrca={
    host:{
      has:()=>true,
      async call(method:string,params:any){
        if(method==='workspace.list'){
          return {
            workspaces:Array.from({length:6},(_,i)=>({id:'ws-'+i,kind:'worktree',name:'w'+i,path:'C:/r'+i,branch:'b'+i,hostId:'local'})),
            truncated:false
          }
        }
        active++
        peak=Math.max(peak,active)
        await new Promise(r=>setTimeout(r,15))
        active--
        const idx=Number(params.workspaceId.slice(3))
        return {
          sessions:[{sessionId:'s-'+idx,agent:'codex',title:'t',workspaceId:params.workspaceId,hostId:'local',branch:null,createdAt:null,updatedAt:1,messageCount:4,totalTokens:idx%2===0?100:0,running:false}],
          truncated:idx===0
        }
      }
    },
    panels:{handle:()=>({dispose(){}})},
    storage:{get:async()=>undefined,set:async()=>{},delete:async()=>{}}
  } as any
  const board={
    trees:Array.from({length:6},(_,i)=>({id:'t-'+i,path:'C:/r'+i})),
    warnings:[],
    modules:{}
  } as any
  const res=await history(fakeOrca,board)
  assert.ok(peak<=3,'concurrency capped at 3, got '+peak)
  assert.equal(res.truncated,true)
  assert.equal(res.usage[0].tokens,100)
  assert.equal(res.usage[1].tokens,null)
  assert.equal(board.modules.history.partial,true)
})

test('日期解析拒绝日历溢出，偏移格式等价，保留本地 T 与 SQLite UTC',()=>{
  for(const sample of ['2026-02-31 12:00:00','2025-02-29T12:00:00+0800','2026-04-31','2026-13-01','2026-02-28T24:10:00Z']){
    assert.equal(parseTimestampMs(sample),0)
  }
  assert.equal(parseTimestampMs('2024-02-29 11:05:00'),Date.UTC(2024,1,29,11,5))
  assert.equal(parseTimestampMs('2026-12-25T11:00:00'),new Date(2026,11,25,11).getTime())
  for(const offset of ['+0800','+08:00']){
    assert.equal(parseTimestampMs('2026-12-25 11:00:00'+offset),Date.UTC(2026,11,25,3))
    assert.equal(parseTimestampMs('2026-12-25T11:00:00'+offset),Date.UTC(2026,11,25,3))
  }
  const common={status:'working',attempts:[],current:'',finished:'2026-03-05T00:00:00Z'}
  const chosen=selectWinningTask([{...common,id:'a',created:'2026-02-31 12:00:00'},{...common,id:'b',created:'2026-02-28 12:00:00'}])
  assert.equal(chosen?.task.id,'b')
})

test('旧分组缺失或无效截止只在读取视图省略，不丢分组、任务或回写历史',async()=>{
  const raw={revision:8,order:['local-old'],groups:[
    {id:'local-old',name:'旧组',tasks:['t'],accepted:false,due:'2026-02-31'},
    {id:'local-blank',name:'未填',tasks:[],accepted:false},
    {id:'local-leap',name:'闰日',tasks:[],accepted:false,due:'2024-02-29'}
  ]}
  const before=JSON.stringify(raw)
  const stored=await readStoredLayout({async get(){return raw},async set(){assert.fail()},async delete(){assert.fail()}} as any,'fixture')
  assert.equal(stored.corrupt,false)
  assert.equal(stored.layout.revision,8)
  assert.deepEqual(stored.layout.groups.map(g=>g.due),['','','2024-02-29'])
  assert.deepEqual(stored.layout.groups[0].tasks,['t'])
  assert.deepEqual(stored.layout.order,raw.order)
  assert.equal(JSON.stringify(raw),before)
})

test('本地分组保存记录创建和验收，编辑、重排和旧记录不冒充新建',async()=>{
  const values=new Map<string,any>()
  const storage={async get(k:string){return values.get(k)},async set(k:string,v:any){values.set(k,v)},async delete(k:string){values.delete(k)}}
  const old={id:'local-legacy',name:'旧组',due:'',accepted:false,tasks:[]}
  values.set('layout-fixture',{groups:[old],order:[],revision:3})
  const next={...old,id:'local-next',name:'新组',created:123,updated:123,acceptedAt:123}
  const first=await saveOrganizedLayout(storage,'fixture',{groups:[old,next],order:[]},3)
  const [legacy,created]=first.layout.groups
  assert.equal(legacy.created,undefined)
  assert.equal(legacy.updated,undefined)
  assert.ok(created.created && created.created>123)
  assert.equal(created.acceptedAt,undefined)
  const second=await saveOrganizedLayout(storage,'fixture',{groups:[{...old,name:'改名'},next],order:[next.id]},4)
  const [changed,reordered]=second.layout.groups
  assert.ok(changed.updated)
  assert.equal(changed.created,undefined)
  assert.equal(reordered.created,created.created)
  assert.equal(reordered.updated,undefined)
  const third=await saveOrganizedLayout(storage,'fixture',{groups:[{...next,accepted:true}],order:[]},5)
  const approved=readLayout(third.layout).groups[0]
  assert.equal(approved.created,created.created)
  assert.ok(approved.acceptedAt&&approved.updated)
  const fourth=await saveOrganizedLayout(storage,'fixture',{groups:[next],order:[]},6)
  assert.equal(fourth.layout.groups[0].acceptedAt,undefined)
  assert.equal(fourth.layout.groups[0].created,created.created)
})

function sourceFixture(){
  const {root,home,project}=groupFixture()
  root.orcaSessionId='bot-group-member-aaaa1111-not-public'
  const other='bot-group-member-bbbb1111-not-public'
  const bots=[{id:'bot-a',name:'成员甲'},{id:'bot-b',name:'成员乙'}]
  const worktrees=[home]
  const row={uid:'private-uid',number:204,title:'核查示例',status:'in_progress',updatedAt:100,
    owner:{botId:bots[0].id},chat:{id:root.orcaSessionId,title:'private'},description:'private'}
  const cliFn=async(...args:string[])=>{
    const [cmd,sub]=args, selector=args[args.indexOf('--bot')+1]
    if(cmd==='worktree')return {worktrees}
    if(sub==='list')return cmd==='bot'?{bots}:{agents:[]}
    if(sub==='chats')return {chats:[{id:selector===bots[0].id?root.orcaSessionId:other,title:'private',
      lastActivityAt:300,lastAsked:'private',lastSaid:'private'}]}
    if(sub==='item')return {items:selector===bots[0].id?[row,row,
      {...row,uid:'',number:205,title:'无标识'},
      {...row,uid:'other-repo',number:206,title:'外部项目',links:[{kind:'dispatch',ref:'foreign'}]},
      {...row,uid:'other-url',number:208,title:'外部链接',links:[{kind:'url',ref:'https://example.invalid/o/r'}]}]:
      [{...row,number:207,uid:'other',owner:{botId:bots[1].id},chat:{id:other,title:'private'},title:'无关项目'}]}
    return {workers:[],runs:[]}
  }
  const read=(keys:string[]=[],lookup?:string,id=project.id)=>collect({...project,id,kind:'folder'},{cliFn,links:{keys,lookup}})
  return {read,root,home,row,other,project,bots,worktrees,cliFn}
}

test('按项目、UID、Bot ID 与成员会话隔离，手动项去重且不读取标题作为归属',async()=>{
  const {read,home,row,project,bots,worktrees,cliFn}=sourceFixture()
  const find=await read([],'204')
  assert.equal(find.choices.length,2)
  const [item,member]=find.choices
  assert.match(item.key,/^item-/)
  assert.equal(member.count,1)
  assert.notEqual(member.key,(await read([],'207')).choices[1].key)
  for(const n of ['205','206','208'])assert.deepEqual((await read([],n)).choices,[])
  assert.equal((await read([item.key])).agents.length,0)
  const keys=[member.key,item.key,member.key]
  const linked=await read(keys)
  assert.equal(linked.links.length,2)
  assert.deepEqual(linked.items.map(i=>i.number),[204])
  assert.equal(linked.tasks.length,0)
  assert.equal(linked.agents.length,3)
  assert.ok(linked.agents[0].job.includes('#204'))
  assert.equal(linked.agents[1].parent,linked.agents[0].id)
  assert.doesNotMatch(JSON.stringify(linked),/private|not-public|无关项目|外部项目|外部链接|无标识/)
  assert.deepEqual(JSON.parse(JSON.stringify(linked)),linked)
  assert.equal((await read(keys,undefined,'another')).items.length,0)
  assert.equal((await read(keys,undefined,'another')).agents.length,0)
  const mcp=await collect({...project,kind:'folder'},{cliFn})
  assert.equal(mcp.items.length+mcp.agents.length+mcp.links.length,0)
  bots[0].name='改名'
  assert.equal((await read([item.key])).items[0].owner,'改名')
  row.uid='replaced'
  assert.equal((await read([item.key])).items.length,0)
  home.agents=[]
  const history=await read(keys)
  assert.equal(history.agents.length,1)
  assert.equal(history.agents[0].historyOnly,true)
  assert.equal(history.agents[0].state,'unknown')
  worktrees.push({repoId:'other',worktreeId:'other::tree',botOwner:{originChatSessionId:row.chat.id,botId:'bot-a'}})
  const conflict=await read(keys)
  assert.equal(conflict.items.length+conflict.agents.length,0)
  assert.ok(conflict.warnings.some(s=>s.includes('暂不可核实')))
})

test('手动关联反查候选，修订号冲突拒绝，撤销无需重新读取失效源且不改变共享分组',async()=>{
  const {read,project}=sourceFixture()
  const values=new Map<string,any>()
  const storage={async get(k:string){return values.get(k)},async set(k:string,v:any){values.set(k,v)},async delete(k:string){values.delete(k)}}
  const discover=async(lookup:string)=>(await read([],lookup)).choices
  const [item,member]=await discover('204')
  const add={id:project.id,key:item.key,remove:false,lookup:'204',revision:0}
  await assert.rejects(changeLink(storage,project,{...add,id:'other'},discover),/参数/)
  await assert.rejects(changeLink(storage,project,{...add,lookup:'207'},discover),/来源/)
  await assert.rejects(changeLink(storage,project,{...add,lookup:'204foo'},discover),/编号/)
  const save=await Promise.allSettled([changeLink(storage,project,add,discover),changeLink(storage,project,{...add,key:member.key},discover)])
  assert.equal(save[0].status,'fulfilled')
  assert.equal(save[1].status,'rejected')
  assert.deepEqual(await storedLinks(storage,project.id),{revision:1,keys:[item.key]})
  assert.deepEqual(await storedLinks(storage,'other'),{revision:0,keys:[]})
  assert.deepEqual([...values.keys()],['sources-'+project.id])
  await assert.rejects(changeLink(storage,project,{...add,revision:1},discover),/重复/)
  const remove={...add,remove:true,revision:1}
  await assert.rejects(changeLink({...storage,async set(){throw Error('failed')}},project,remove),/failed/)
  assert.equal((await storedLinks(storage,project.id)).revision,1)
  await changeLink(storage,project,remove,async()=>{throw Error('unavailable')})
  assert.deepEqual(await storedLinks(storage,project.id),{revision:2,keys:[]})
  values.set('sources-'+project.id,{revision:2,keys:['bad']})
  await assert.rejects(changeLink(storage,project,{...add,revision:2},discover),/保留/)
  assert.deepEqual(values.get('sources-'+project.id).keys,['bad'])
})

test('里程碑只按生效截止日提醒，实际完成与验收时间分开，保留本地关联排序',async()=>{
  const values=new Map<string,any>()
  const storage={async get(k:string){return values.get(k)},async set(k:string,v:any){values.set(k,v)},async delete(k:string){values.delete(k)}}
  const group={id:'local-plan',name:'验收',originalDue:'2000-01-01',due:'2099-01-02',accepted:false,tasks:[]}
  const save=(g:typeof group&{completed?:boolean},revision:number)=>saveOrganizedLayout(storage,'proj',{groups:[g],order:['link-item-private',g.id]},revision)
  const initial=await save(group,0)
  assert.deepEqual(initial.layout.order,['link-item-private',group.id])
  const board={trees:[],agents:[],tasks:[],gates:[]}
  const due=(layout:typeof initial.layout)=>alerts(board,makeStages([],[],layout)).filter(a=>a.kind==='overdue')
  assert.equal(due(initial.layout).length,0)
  const late={...group,due:group.originalDue}
  const second=await save(late,1)
  assert.equal(due(second.layout).length,1)
  const done=await save({...late,completed:true},2)
  assert.equal(due(done.layout).length,0)
  assert.ok(done.layout.groups[0].finished)
  assert.equal(done.layout.groups[0].acceptedAt,undefined)
  const accepted=await save({...late,completed:true,accepted:true},3)
  assert.ok(accepted.layout.groups[0].acceptedAt)
  assert.equal(accepted.layout.groups[0].finished,done.layout.groups[0].finished)
  const legacy=await save({...late,accepted:true},4)
  assert.equal(legacy.layout.groups[0].finished,undefined)
  assert.equal(due(legacy.layout).length,0)
})
