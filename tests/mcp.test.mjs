import assert from 'node:assert/strict'
import {test} from 'node:test'
import {mkdtempSync,readdirSync,readFileSync,rmSync,writeFileSync,mkdirSync} from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {createHash} from 'node:crypto'
import {publishLayout,readSharedLayout,readSharedRaw,sharedLayout} from '../src/sharing.ts'
import {inspectSharedHealth,setProjectSharing} from '../src/worker.ts'
import {cachedCollect,clearQueryCache,label,present,tools} from '../mcp/queries.ts'
import {groupFixture} from './fixtures/group-chat.ts'

const p={id:'p',name:'demo',path:'C:/private',kind:'git',remote:'private'}
const board={
  bots:[{id:'private-bot',avatar:'data:image/png;base64,private'}],
  items:[{id:'i',owner:'bot',number:5,title:'Auto',state:'in_progress',detail:'private',tasks:['t']}],
  tasks:[{
    id:'t',status:'blocked',name:'Task C:/private',deps:[],ownerIds:['i'],agentId:'child',
    agentLinkInferred:true,
    attempts:[
      {id:'old',space:'p::C:/private',agent:'codex',model:'old-model',state:'failed'},
      {id:'cur',space:'p::C:/private',agent:'codex',model:'gpt-5-codex',state:'in_progress'}
    ],
    current:'cur',space:'p::C:/private',result:'private'
  }],
  trees:[{id:'p::C:/private',name:'main',branch:'topic/bug',main:true,state:'active',path:'C:/private',botId:'private-bot',
    git:{changes:1,base:'main',localAhead:null,dirtyFiles:['private']}}],
  agents:[{
    id:'child',parent:'external',provider:'codex',name:'private',state:'working',workspace:'p::C:/private',botId:'private-bot',
    session:'private',updated:1700000000000,stateStartedAt:1699999900000,liveness:'live',
    livenessObservedAt:1699999950000,livenessSource:'execution_host',stage:'working',
    toolName:'Bash',interrupted:false,mainOutcome:'success',
    attention:{requiresAction:true,categories:['approval_needed'],reason:'private'},nextAction:'approve'
  }],
  parents:[{id:'external',name:'private',botId:'private-bot'}],gates:[{task:'t',state:'open',title:'private'}],
  warnings:['private'],modules:{worktrees:{ok:true,updatedAt:15},bots:{ok:false,updatedAt:null,error:'private'}},
  degraded:true,partial:true,updated:15,dispatchCount:1
}
const layout={groups:[{id:'local-1',name:'Local',accepted:false,due:'2020-01-01',tasks:['t']}],order:['local-1']}

test('read models retain links, omit raw objects and mark partial reads',()=>{
  for(const name of Object.keys(tools).slice(1)){
    const view=present(name,{},p,board,null)
    assert.equal(view.partial,true)
    assert.equal(view.degraded,true)
    assert.equal(view.milestoneSource,'automatic')
    assert.ok(!JSON.stringify(view).includes('private'),'sentinel leaked in '+name)
    assert.doesNotMatch(JSON.stringify(view),/botId|avatar|data:image/,'panel-only avatar fields in '+name)
  }
  const tasks=present('list_tasks',{},p,board,null)
  const agents=present('list_agents',{},p,board,null)
  assert.equal(agents.items[0].id,tasks.items[0].agentId)
  assert.equal(agents.items[0].externalParent,true)
  assert.equal(agents.items[0].model,'gpt-5-codex')
  assert.equal(agents.items[0].liveness,'live')
  assert.equal(agents.items[0].livenessObservedAt,new Date(1699999950000).toISOString())
  assert.equal(agents.items[0].livenessSource,'execution_host')
  assert.equal(agents.items[0].stage,'working')
  assert.equal(agents.items[0].toolName,'Bash')
  assert.equal(agents.items[0].needsAttention,true)
  assert.deepEqual(agents.items[0].attentionCategories,['approval_needed'])
  assert.equal(agents.items[0].nextAction,'approve')
  assert.equal(agents.items[0].updatedAt,new Date(1700000000000).toISOString())
  assert.equal(agents.items[0].worktreeId,present('list_worktrees',{},p,board,null).items[0].id)
  assert.equal(tasks.items[0].milestoneId,present('list_milestones',{},p,board,null).items[0].id)
  assert.equal(tasks.items[0].agentLinkInferred,true)
  assert.equal(present('get_project_overview',{},p,{...board,tasks:[]},null).percent,null)
})

test('group conversations expose only project-local references, without invented worktrees or dispatches',async()=>{
  const {read,project}=groupFixture()
  const result=await read()
  for(const tool of Object.keys(tools).slice(1)){
    assert.doesNotMatch(JSON.stringify(present(tool,{},project,result,null)),/private|bot-group-member|observed-|botId|second-bot|description|prompt/)
  }
  const rows=present('list_agents',{},project,result,null).items
  assert.equal(rows.length,3)
  assert.ok(rows.every(a=>a.source==='group-chat'&&a.worktreeId===null&&!a.taskIds.length))
  assert.ok(rows.slice(1).every(a=>a.parentId===rows[0].id&&!a.missingParent&&!a.externalParent&&a.model==='gpt-test'))
  assert.equal(present('get_project_overview',{},project,result,null).subagents,2)
})

test('opt-in layout changes membership, overdue alerts and pagination',()=>{
  const page=present('list_milestones',{limit:1},p,board,layout)
  assert.equal(page.items[0].name,'Local')
  assert.equal(page.nextOffset,1)
  assert.equal(present('list_milestones',{offset:1},p,board,layout).items[0].tasks,0)
  assert.equal(present('list_tasks',{},p,board,layout).items[0].milestoneId,page.items[0].id)
  assert.deepEqual(present('get_project_alerts',{},p,board,layout).items.map(x=>x.kind),['overdue','decision','approval_needed','blocked','dirty'])
})

test('no files by default, sharing is per project, disabling drops the file',async()=>{
  const dir=mkdtempSync(join(tmpdir(),'board-share-'))
  const key=process.platform==='win32'?'USERPROFILE':'HOME'
  const previous=process.env[key]
  process.env[key]=dir
  try{
    assert.equal(await sharedLayout('p'),null)
    assert.deepEqual(readdirSync(dir),[])
    await publishLayout('p',{...layout,order:['link-item-private',...layout.order]})
    assert.deepEqual(await sharedLayout('p'),layout)
    // Shared file stores only layout + optional version fields
    const hash=createHash('sha256').update('p').digest('hex')+'.json'
    const raw=JSON.parse(readFileSync(join(dir,'.orca-project-board','shared',hash),'utf8'))
    assert.deepEqual(Object.keys(raw).sort(),['groups','order'])
    assert.equal(await sharedLayout('other'),null)
    await publishLayout('p',{groups:[],order:[]})
    assert.deepEqual((await sharedLayout('p')).groups,[])
    await publishLayout('p',null)
    assert.equal(await sharedLayout('p'),null)
    assert.deepEqual(readdirSync(join(dir,'.orca-project-board','shared')),[])
  }finally{
    if(previous==null)delete process.env[key]
    else process.env[key]=previous
    rmSync(dir,{recursive:true,force:true})
  }
})

test('v0.3 label() preserves /api-like titles and redacts ../ traversal and filesystem paths',()=>{
  assert.equal(label('Fix /api/v1/users timeout'),'Fix /api/v1/users timeout')
  assert.equal(label('/api/health'),'/api/health')
  assert.equal(label('GET /v2/orders/:id'),'GET /v2/orders/:id')
  assert.equal(label('topic/bug'),'topic/bug')
  assert.equal(label('v0.3..v0.4 release'),'v0.3..v0.4 release')
  assert.equal(label('See https://github.com/org/repo'),'See https://github.com/org/repo')

  for(const bad of [
    '../secret',
    'foo/../../etc/passwd',
    '..\\windows\\system32',
    '..',
    'Read ../config.json',
    '见：../secret',
    '请看../secret',
    'log_../secret',
    'Task C:/private/repo',
    'log_C:/qa/logs',
    'C:\\Users\\admin\\code',
    '\\\\server\\share\\file',
    '//server/share/qa',
    'file:///etc/hosts',
    '/Users/alice/project',
    '/etc/passwd',
    '/home/dev/app',
    '/var/log/syslog',
    '/workspace/qa/notes.txt',
    '/data/qa/notes',
    '定位：/home/alice/file',
    '日志在/home/qa/notes',
    '“/home/qa/notes”',
    'log_/home/qa/notes',
    '~/secrets/token',
    '请看~/secrets/token',
    'log_~/notes'
  ]){
    assert.equal(label(bad),'[path omitted]','expected redaction for: '+bad)
  }
})

test('v0.3 B5/B6/B7 MCP 告警和阶段白名单、完成口径与去重、新鲜度时间戳与整组遥测',()=>{
  const dualBoard={
    ...board,
    tasks:[
      {id:'t-done',status:'completed',name:'已完成',deps:[],ownerIds:[],agentId:'child',created:'2026-12-20T01:00:00Z',finished:'2026-12-20T02:00:00Z',current:'d-old',space:'p::C:/private',
        attempts:[{id:'d-old',space:'p::C:/private',agent:'codex',model:'old-model',state:'succeeded',liveness:'exited',livenessSource:'resource_release'}]},
      {id:'t-succ',status:'success',name:'成功态',deps:[],ownerIds:[],agentId:'child',created:'2026-12-24T01:00:00Z',finished:'',current:'d-new',space:'p::C:/private',
        attempts:[{id:'d-new',space:'p::C:/private',agent:'codex',model:'new-model',state:'in_progress',liveness:'live',livenessObservedAt:1798090000000,livenessSource:'execution_host',stage:'free text /home/qa/leak',attention:{requiresAction:true,categories:['/home/qa/hidden-category']}}]}
    ],
    agents:[
      {id:'child',parent:'ghost-parent',provider:'codex',name:'private',state:'working',workspace:'p::C:/private',session:'private',updated:1700000000000},
      {id:'child',parent:'ghost-parent',provider:'codex',name:'private-dup',state:'working',workspace:'p::C:/private',session:'private',updated:1700000000000}
    ],
    parents:[],
    warnings:[]
  }
  const ov=present('get_project_overview',{},p,dualBoard,null,{layoutUpdatedAt:5000,now:9000})
  assert.equal(ov.completed,2,'both completed and success count as completed')
  assert.equal(ov.agents,1,'duplicate agents deduplicated in overview')
  assert.equal(ov.collectedAt,new Date(15).toISOString())
  assert.equal(ov.layoutUpdatedAt,new Date(5000).toISOString())
  assert.equal(ov.evaluatedAt,new Date(9000).toISOString())
  assert.equal(ov.updatedAt,new Date(5000).toISOString(),'updatedAt reflects newer layoutUpdatedAt')

  const ag=present('list_agents',{},p,dualBoard,null)
  assert.equal(ag.total,1)
  assert.equal(ag.items[0].model,'new-model','winning active dispatch chosen over older completed task')
  assert.equal(ag.items[0].stage,null,'arbitrary free-text stage.detail blocked from MCP')
  assert.deepEqual(ag.items[0].attentionCategories,['attention'],'path-like attention category sanitized')
  assert.equal(ag.items[0].externalParent,false)
  assert.equal(ag.items[0].missingParent,true)

  const al=present('get_project_alerts',{},p,dualBoard,null)
  assert.ok(!JSON.stringify(al).includes('/home/qa'),'no raw path in alerts kind')

  // R4: newer status:'live' task (no liveness) vs older status:'running' task (exited/1000) -> cohesive tuple
  const liveEdgeBoard={
    ...board,
    tasks:[
      {id:'t-old',status:'running',name:'旧',deps:[],ownerIds:[],agentId:'child',created:'2026-12-20T01:00:00Z',finished:'',current:'d-old',space:'p::C:/private',
        attempts:[{id:'d-old',space:'p::C:/private',agent:'codex',model:'old-model',state:'running',liveness:'exited',livenessObservedAt:1000,livenessSource:'resource_release'}]},
      {id:'t-live',status:'live',name:'新',deps:[],ownerIds:[],agentId:'child',created:'2026-12-24T01:00:00Z',finished:'',current:'d-live',space:'p::C:/private',
        attempts:[{id:'d-live',space:'p::C:/private',agent:'codex',model:'gpt-5-codex',state:'live'}]}
    ],
    agents:[{id:'child',parent:'',provider:'codex',name:'private',state:'live',workspace:'p::C:/private',session:'private',updated:1700000000000,primaryTaskId:'t-live'}],
    parents:[],warnings:[]
  }
  const agLive=present('list_agents',{},p,liveEdgeBoard,null)
  assert.equal(agLive.items[0].model,'gpt-5-codex')
  assert.equal(agLive.items[0].liveness,null)
  assert.equal(agLive.items[0].livenessObservedAt,null)
  assert.equal(agLive.items[0].livenessSource,null)
})

test('v0.3 corrupt shared JSON degrades cleanly without overwrite and recovers on re-save',async()=>{
  const dir=mkdtempSync(join(tmpdir(),'board-corrupt-'))
  const key=process.platform==='win32'?'USERPROFILE':'HOME'
  const previous=process.env[key]
  process.env[key]=dir
  try{
    const sharedDir=join(dir,'.orca-project-board','shared')
    mkdirSync(sharedDir,{recursive:true})
    const hash=createHash('sha256').update('p').digest('hex')+'.json'
    const target=join(sharedDir,hash)
    writeFileSync(target,'{corrupt json!!!')

    const readRes=await readSharedLayout('p')
    assert.equal(readRes.layout,null)
    assert.equal(readRes.corrupt,true)
    assert.ok(readRes.warning)
    // Original corrupt file is NOT overwritten on read
    assert.equal(readFileSync(target,'utf8'),'{corrupt json!!!')

    // MCP presents degraded metadata instead of crashing
    const view=present('list_milestones',{},p,{...board,warnings:[],modules:{worktrees:{ok:true,updatedAt:15}},degraded:false,partial:false},readRes.layout,{sharingCorrupt:readRes.corrupt})
    assert.equal(view.milestoneSource,'automatic')
    assert.equal(view.degraded,true)
    assert.ok(view.degradedModules.includes('sharing'))

    // Re-save recovers cleanly with schemaVersion + revision
    const v03Layout={schemaVersion:1,revision:2,...layout}
    await publishLayout('p',v03Layout)
    const recovered=await readSharedLayout('p')
    assert.equal(recovered.corrupt,false)
    assert.deepEqual(recovered.layout,v03Layout)
  }finally{
    if(previous==null)delete process.env[key]
    else process.env[key]=previous
    rmSync(dir,{recursive:true,force:true})
  }
})

test('v0.3 atomic rename retries on transient EPERM and preserves original file with zero .tmp on failure',async()=>{
  const dir=mkdtempSync(join(tmpdir(),'board-atomic-'))
  const key=process.platform==='win32'?'USERPROFILE':'HOME'
  const previous=process.env[key]
  process.env[key]=dir
  try{
    const sharedDir=join(dir,'.orca-project-board','shared')
    await publishLayout('p',layout)

    // 1) Transient EPERM twice then succeeds
    let tries=0
    const {rename}=await import('node:fs/promises')
    const updated={...layout,schemaVersion:1,revision:3}
    await publishLayout('p',updated,{
      retryDelayMs:1,
      renameFn:async(from,to)=>{
        tries++
        if(tries<3) throw Object.assign(new Error('busy'),{code:'EPERM'})
        return rename(from,to)
      }
    })
    assert.equal(tries,3)
    assert.deepEqual(await sharedLayout('p'),updated)
    assert.equal(readdirSync(sharedDir).filter(f=>f.endsWith('.tmp')).length,0)

    // 2) Persistent EPERM failure preserves original file and leaves zero .tmp files
    await assert.rejects(()=>publishLayout('p',{groups:[],order:[]},{
      retryDelayMs:1,
      maxRetries:2,
      renameFn:async()=>{throw Object.assign(new Error('locked'),{code:'EPERM'})}
    }),/locked/)
    assert.deepEqual(await sharedLayout('p'),updated)
    assert.equal(readdirSync(sharedDir).filter(f=>f.endsWith('.tmp')).length,0)
  }finally{
    if(previous==null)delete process.env[key]
    else process.env[key]=previous
    rmSync(dir,{recursive:true,force:true})
  }
})

test('v0.3 single-flight short-TTL snapshot cache deduplicates concurrent MCP bursts',async()=>{
  clearQueryCache()
  let calls=0
  let clock=1000
  const fetcher=async()=>{
    calls++
    await new Promise(r=>setTimeout(r,20))
    return board
  }
  const results=await Promise.all([
    cachedCollect(p,fetcher,()=>clock),
    cachedCollect(p,fetcher,()=>clock),
    cachedCollect(p,fetcher,()=>clock),
    cachedCollect(p,fetcher,()=>clock)
  ])
  assert.equal(calls,1)
  assert.equal(results.length,4)
  // Within 5s TTL hits cache
  clock=4000
  await cachedCollect(p,fetcher,()=>clock)
  assert.equal(calls,1)
  // After TTL expires, refreshes
  clock=7000
  await cachedCollect(p,fetcher,()=>clock)
  assert.equal(calls,2)
  clearQueryCache()
})

test('v0.3 F2/G1 unshare EIO safety across all 3 preconditions (a: already closed, b: missing file, c: existing file)',async()=>{
  const dir=mkdtempSync(join(tmpdir(),'board-g1-'))
  const key=process.platform==='win32'?'USERPROFILE':'HOME'
  const previous=process.env[key]
  process.env[key]=dir
  try{
    const store=new Map()
    const privateAfterOff={schemaVersion:1,revision:2,groups:[{id:'local-priv',name:'PRIVATE_AFTER_OFF',accepted:false,due:'',tasks:[]}],order:['local-priv']}
    let failUnshareFlag=false
    const storage={
      async get(k){return store.get(k)},
      async set(k,v){
        if(failUnshareFlag&&k==='share-p'&&v===false) throw Object.assign(new Error('EIO'),{code:'EIO'})
        store.set(k,v)
      },
      async delete(k){store.delete(k)}
    }

    // (a) Already closed (share-p=false) + no file + EIO after Panel A saved PRIVATE_AFTER_OFF:
    // stale Panel B repeat-off MUST return idempotently with ZERO file created and MCP list_milestones stays automatic/0 local groups!
    store.set('share-p',false)
    store.set('layout-p',privateAfterOff)
    failUnshareFlag=true
    const repeatRes=await setProjectSharing(storage,'p',false)
    assert.deepEqual(repeatRes,{shared:false})
    assert.equal(await readSharedRaw('p'),null,'(a) no shared file created on repeat-off')
    const msView=present('list_milestones',{},p,{...board,items:[]},await sharedLayout('p'))
    assert.equal(msView.milestoneSource,'automatic')
    assert.equal(msView.total,0)
    assert.ok(!JSON.stringify(msView).includes('PRIVATE_AFTER_OFF'),'(a) PRIVATE_AFTER_OFF never leaked to MCP')

    // (b) Flag true + shared file externally deleted + storage.set EIO -> MUST NOT publish private layout, stays degraded/missing!
    store.set('share-p',true)
    assert.equal(await readSharedRaw('p'),null)
    await assert.rejects(()=>setProjectSharing(storage,'p',false),/EIO/)
    assert.equal(store.get('share-p'),true)
    assert.equal(await readSharedRaw('p'),null,'(b) private layout NOT published when file was already missing')
    const missingHealth=await inspectSharedHealth('p',true,false)
    assert.equal(missingHealth.ok,false)
    assert.match(missingHealth.warning,/共享副本缺失/)

    // (c) Flag true + real file exists + storage.set EIO -> byte-identical prevRaw restored, flag/disk/MCP consistent at shared=true, retry closes cleanly!
    failUnshareFlag=false
    store.set('layout-p',{schemaVersion:1,revision:1,...layout})
    await setProjectSharing(storage,'p',true)
    const beforeBytes=await readSharedRaw('p')
    assert.ok(beforeBytes)
    // Even if private layout was later modified differently, EIO restore MUST restore exact beforeBytes (not private layout)
    store.set('layout-p',privateAfterOff)
    failUnshareFlag=true
    await assert.rejects(()=>setProjectSharing(storage,'p',false),/EIO/)
    assert.equal(store.get('share-p'),true)
    assert.equal(await readSharedRaw('p'),beforeBytes,'(c) byte-identical prevRaw restored after EIO')
    assert.ok(!(await readSharedRaw('p')).includes('PRIVATE_AFTER_OFF'))

    // Retry after EIO clears deletes file and sets share-p=false
    failUnshareFlag=false
    await setProjectSharing(storage,'p',false)
    assert.equal(store.get('share-p'),false)
    assert.equal(await readSharedRaw('p'),null)
    assert.equal((await readSharedLayout('p')).layout,null)
  }finally{
    if(previous==null)delete process.env[key]
    else process.env[key]=previous
    rmSync(dir,{recursive:true,force:true})
  }
})

test('无效截止不产生催办，日期、闰日和时区与面板一致',()=>{
  const input={...layout,groups:[{...layout.groups[0],due:'2026-02-31'}]}
  const before=JSON.stringify(input)
  const row=present('list_milestones',{},p,board,input).items[0]
  assert.equal(row.due,null)
  assert.equal(row.tasks,1)
  assert.ok(!present('get_project_alerts',{},p,board,input).items.some(a=>a.kind==='overdue'))
  assert.equal(JSON.stringify(input),before)
  const leap={...layout,groups:[{...layout.groups[0],due:'2024-02-29'}]}
  assert.equal(present('list_milestones',{},p,board,leap).items[0].due,'2024-02-29')
  const fixture={...board,tasks:[{...board.tasks[0],created:'2026-02-31 12:00:00',
    updated:'2026-12-25 11:00:00+0800',finished:'2026-12-25 11:00:00+08:00'}]}
  const task=present('list_tasks',{},p,fixture,null).items[0]
  assert.equal(task.createdAt,null)
  assert.equal(task.completedAt,'2026-12-25T03:00:00.000Z')
  assert.equal(task.updatedAt,task.completedAt)
})

test('创建、关闭和验收独立，截止保持日期，结束事项不过期，失败会话提醒',()=>{
  const fixture={...board,items:[{...board.items[0],state:'done',created:1700000000000,finished:1700100000000,outcome:'private'}],
    tasks:[{...board.tasks[0],created:'2026-12-24 08:20:00',finished:'2026-12-25T01:10:00.000Z'}],
    gates:[],agents:[{...board.agents[0],state:'done',mainOutcome:'failure',attention:null}]}
  const closed=present('list_milestones',{},p,fixture,null).items[0]
  assert.equal(closed.createdAt,'2023-11-14T22:13:20.000Z')
  assert.equal(closed.closedAt,'2023-11-16T02:00:00.000Z')
  assert.equal(closed.accepted,false)
  assert.equal(closed.acceptedAt,null)
  assert.doesNotMatch(JSON.stringify(closed),/private/)
  const task=present('list_tasks',{},p,fixture,null).items[0]
  assert.equal(task.createdAt,'2026-12-24T08:20:00.000Z')
  assert.equal(task.completedAt,'2026-12-25T01:10:00.000Z')
  assert.equal(task.updatedAt,null)
  const accepted={...layout,groups:[{...layout.groups[0],accepted:true,acceptedAt:1700100000000}]}
  const row=present('list_milestones',{},p,fixture,accepted).items[0]
  assert.equal(row.due,'2020-01-01')
  assert.equal(row.acceptedAt,'2023-11-16T02:00:00.000Z')
  const warnings=present('get_project_alerts',{},p,fixture,accepted).items
  assert.ok(!warnings.some(a=>a.kind==='overdue'))
  assert.ok(warnings.some(a=>a.kind==='failure'))
})
