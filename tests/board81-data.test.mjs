import test from 'node:test'
import assert from 'node:assert/strict'
import {setImmediate} from 'node:timers/promises'
import {readFileSync} from 'node:fs'
import {runInNewContext} from 'node:vm'
import {collect} from '../src/reader.ts'
import activate,{createPortfolioReader,reviewLink,commitReviewedLink} from '../src/worker.ts'
import {previewFixture} from './fixtures/board71.mjs'
import '../board-data.js'

const {load,build}=globalThis.BoardData
const now=+new Date(2026,11,29,12)
const old=+new Date(2026,11,20,9)
const project=id=>({id,name:'项目 '+id,kind:'git',path:'/PRIVATE/'+id,remote:''})
const row=(projectId,extra={})=>({projectId,projectName:'项目 '+projectId,
  snapshot:{project:{id:projectId},agents:[],bots:[],tasks:[],stages:[],alerts:[],...extra}})
const apiFor=reader=>async(method,payload)=>{
  assert.equal(method,'portfolio')
  const value=await reader.read(payload)
  const json=JSON.stringify(value)
  assert.ok(Buffer.byteLength(json)<1024*1024)
  const parsed=JSON.parse(json)
  assert.deepEqual(value,parsed)
  return parsed
}

// The only substitutes here are the metadata transport and the in-memory
// plugin store. Source selection, attribution, dates and summaries are real.
function model(){
  const peers=['p','q','r'].map(project)
  const bots=['A','B','C','out'].map(id=>({id,name:id==='C'?'成员丙':'同名',agent:'codex'}))
  const chats=[
    {id:'bot-group-member-b',botId:'B',repoId:'p',closed:true,title:'PRIVATE',lastActivityAt:old},
    {id:'bot-group-member-c',botId:'C',projectId:'r',title:'PRIVATE'}
  ]
  const items=[
    {uid:'PRIVATE-old',number:1,owner:{botId:'B'},chat:{id:chats[0].id},repoId:'p',title:'旧交付',status:'done',closedAt:old,updatedAt:now},
    {uid:'PRIVATE-new',number:2,owner:{botId:'A'},title:'手动保留',status:'done',closedAt:now,description:'PRIVATE'},
    {uid:'PRIVATE-foreign',number:2,owner:{botId:'out'},repoId:'hidden',title:'PRIVATE',status:'done',closedAt:now}
  ]
  const worktrees=['p','q'].map(id=>({repoId:id,worktreeId:id+'::workspace',path:'/PRIVATE/'+id,
    agents:[{paneKey:'pane-'+id,orcaSessionId:'PRIVATE-'+id,agentType:'codex',botId:'A',state:'working',
      updatedAt:now,taskId:'task-'+id,subagentObservation:'live',
      children:id==='p'?[{kind:'agent',id:'native',state:'working',membership:'live',observedAt:now,description:'PRIVATE'}]:[]}]}))
  const workers=['p','q','hidden'].map(id=>({taskId:'task-'+id,runId:'run',dispatchId:'dispatch-'+id,
    resource:{worktreeId:id+'::workspace'},paneKey:'pane-'+id}))
  const tasks=workers.map((w,i)=>({id:w.taskId,dispatch_id:w.dispatchId,run_id:w.runId,
    display_name:i===2?'PRIVATE':'派发 '+i,status:i===1?'working':'done',result:'PRIVATE'}))
  workers.push({...workers[0],dispatchId:'retry'})
  const gates=[{task_id:'task-q',state:'pending',question:'PRIVATE'},{task_id:'task-hidden',state:'pending',question:'PRIVATE'}]
  const prefs=new Map(),reads=[],calls=[]
  let active=0,peak=0,time=now
  const storage={
    async keys(){return [...prefs.keys()]},
    async get(k){reads.push(k);return prefs.get(k)},
    async set(k,v){prefs.set(k,v)},
    async delete(k){prefs.delete(k)}
  }
  const cliFn=async(...args)=>{
    const [cmd,sub]=args,bot=args[args.indexOf('--bot')+1]
    calls.push(args.join(' '))
    peak=Math.max(peak,++active)
    await setImmediate()
    active--
    if(cmd==='repo')return {repos:[...peers.map(p=>({...p,displayName:p.name})),{...project('hidden'),hidden:true},
      {...project('remote'),hostId:'server'},{...project('ssh'),sshConnectionId:'remote'}]}
    if(cmd==='worktree')return {worktrees}
    if(cmd==='project')return {projects:[]}
    if(cmd==='agent')return {agents:[]}
    if(cmd==='bot'&&sub==='list')return {bots}
    if(sub==='chats')return {chats:chats.filter(c=>c.botId===bot)}
    if(sub==='item')return {items:items.filter(i=>i.owner.botId===bot)}
    if(sub==='worker-list')return {workers}
    if(sub==='run-list')return {runs:[{id:'run',objective:'PRIVATE'}]}
    if(sub==='task-list')return {tasks}
    if(sub==='gate-list')return {gates}
    if(sub==='dispatch-show')return {}
    throw Error('unexpected call')
  }
  const reader=createPortfolioReader(storage,{cliFn,now:()=>time})
  const api=apiFor(reader)
  const link=async()=>{
    const q=peers[1],lookup='2'
    const b=await collect(q,{cliFn,lookupOnly:true,links:{keys:[],peers,lookup}})
    const edit={id:q.id,key:b.choices.find(c=>c.key.startsWith('item-')).key,remove:false,revision:0,lookup}
    const {review}=await reviewLink(storage,q,edit,peers,cliFn)
    await commitReviewedLink(storage,q,{...edit,review},peers,cliFn)
    reader.invalidate()
  }
  return {peers,bots,worktrees,chats,items,workers,tasks,gates,calls,reads,prefs,storage,cliFn,reader,api,link,
    peak:()=>peak,setTime:n=>time=n}
}

test('普通 script 可加载，注册面板和构造读取器不触发汇总或写入',()=>{
  const context={}
  runInNewContext(readFileSync('board-data.js','utf8'),context)
  assert.equal(context.BoardData.build({projects:[]}).summary.projects,0)
  const methods=new Map()
  const unexpected=()=>assert.fail('unexpected read')
  activate({panels:{handle:(name,fn)=>methods.set(name,fn)},host:{call:unexpected},storage:{get:unexpected,set:unexpected,delete:unexpected}})
  assert.equal(typeof methods.get('portfolio'),'function')
  assert.equal(model().calls.length,0)
})

test('三项目示例 · 同名异 ID、跨项目同一人、历史参与、活动未知和手动补录',async()=>{
  const f=model()
  const before=build({...await load(f.api),now})
  assert.equal(before.summary.delivered,0)
  assert.deepEqual([before.summary.dispatchDone,before.summary.dispatchTotal],[1,2])
  await f.link()
  const saved=structuredClone([...f.prefs])
  const data=await load(f.api)
  assert.doesNotMatch(JSON.stringify(data),/PRIVATE|source[s]?-|dirtyFiles|workspaceId|resultTruncated/)
  assert.deepEqual([...f.prefs],saved)
  const result=build({...data,now})
  assert.equal(result.partial,true)
  assert.deepEqual(result.summary,{projects:3,bots:3,memberships:4,workingBots:1,main:2,children:1,
    mainRecords:2,childRecords:1,dispatchDone:1,dispatchTotal:2,review:2,delivered:1,decisions:1,blocked:0,overdue:0,risks:1})
  assert.deepEqual(result.projects.map(p=>p.summary.bots),[2,1,1])
  assert.deepEqual(result.projects.map(p=>p.partial),[false,false,true])
  const [a,b,c]=['A','B','C'].map(id=>result.bots.find(b=>b.botId===id))
  assert.equal(a.name,b.name)
  assert.deepEqual([a.activity,b.activity,c.activity],['working','history','unknown'])
  assert.deepEqual(a.projectIds,['p','q'])
  assert.deepEqual([a.summary.main,a.summary.children,a.summary.dispatchTotal,a.summary.delivered],[2,1,2,1])
  assert.equal(b.summary.delivered,0)
  assert.equal(c.partial,true)
  assert.equal(result.details.decisions[0].id,'task-q')
  assert.equal(result.details.delivered[0].projectId,'q')
  assert.match(result.details.delivered[0].id,/^link-item-/)
  assert.doesNotMatch(JSON.stringify(result),/recordKey|executionKey|PRIVATE/)
  for(const {summary,details} of [result,...result.projects,...result.bots]){
    for(const field of Object.keys(summary))assert.equal(details[field].length,summary[field],field)
  }
})

test('已结束的主、子会话保留执行记录，工作中只计实时会话',async()=>{
  const f=model()
  const [agent]=f.worktrees[0].agents
  agent.state='done'
  agent.children=[{paneKey:'past-child',orcaSessionId:'past-child-session',agentType:'codex',state:'done'}]
  const {summary}=build({...await load(f.api),now})
  assert.deepEqual([summary.mainRecords,summary.childRecords,summary.main,summary.children,summary.workingBots],[2,1,1,0,1])
  assert.deepEqual([summary.dispatchDone,summary.dispatchTotal],[1,2])
})

test('旧版真实读取器样例 · 独立派发、原生子级和失去归属的历史执行',async()=>{
  for(const [id,tasks,expected] of [['dispatch',16,[4,16,0,4]],['native',4,[4,4,16,4]],['ended',16,[4,0,0,0]],['disputed',16,[0,0,0,0]]]){
    const f=previewFixture({id,size:4,count:0,unlinked:0,tasks,completed:0})
    const cliFn=(...args)=>args[0]==='repo'?Promise.resolve({repos:[f.project]}):f.cliFn(...args)
    const result=await load(apiFor(createPortfolioReader(f.storage,{cliFn})))
    const {summary}=build({...result,now})
    assert.deepEqual([summary.bots,summary.main,summary.children,summary.workingBots],expected,id)
  }
})

test('按批复用项目无关 CLI、关联索引及同一运行，刷新并发、缓存、失效和跨日',async t=>{
  const f=model()
  for(let n=0;n<12;n++)f.peers.push(project('empty-'+n))
  const [first,other]=await Promise.all([load(f.api),load(f.api,{force:true})])
  assert.deepEqual(first,other)
  const count=f.calls.length
  assert.ok(f.peak()<=3&&f.peak()>1)
  assert.equal(new Set(f.calls).size,count)
  assert.equal(f.reads.length,f.peers.length)
  assert.equal(new Set(f.reads).size,f.reads.length)
  assert.ok(!f.calls.some(c=>/run-list|git|history|share|send|set|change/.test(c)))
  assert.equal(f.calls.filter(c=>c.startsWith('orchestration task-list')).length,1)
  assert.equal(f.calls.filter(c=>c.startsWith('bot item')).length,f.bots.length)
  f.setTime(now+30000)
  assert.deepEqual(await load(f.api),first)
  assert.equal(f.calls.length,count)
  f.setTime(now+61000)
  const next=await load(f.api)
  assert.equal(f.calls.length,2*count)
  assert.notEqual(first.projects[0].snapshot.stages[0].recordKey,next.projects[0].snapshot.stages[0].recordKey)
  f.setTime(+new Date(2026,11,29,23,59,59))
  await load(f.api,{force:true})
  f.setTime(+new Date(2026,11,30,0,0,1))
  await load(f.api)
  assert.equal(f.calls.length,4*count)
  f.reader.invalidate()
  await load(f.api)
  assert.equal(f.calls.length,5*count)
  t.diagnostic(f.peers.length+' projects, '+count+' CLI reads per batch, peak '+f.peak()+', 0 extra reads for 30 s refresh')
})

test('项目仓库和手动关联读取失败相互隔离，删除、改名、空项目不沿用前次结果',async()=>{
  const f=model()
  f.prefs.set('sources-r',{revision:0,keys:['bad']})
  const first=await load(f.api)
  const third=first.projects[2]
  assert.equal(third.snapshot,null)
  assert.ok(third.partial&&third.error)
  assert.equal(first.projects[0].snapshot.tasks.length,1)
  assert.equal(first.projects[1].snapshot.stages.length,0)
  f.peers.splice(0,1)
  f.peers[0].name='改名'
  const second=await load(f.api,{force:true})
  assert.equal(second.projects[0].projectName,'改名')
  assert.equal(second.projects.length,2)
  assert.ok(!JSON.stringify(second).includes('旧交付'))
  f.peers.length=0
  assert.deepEqual(await load(f.api,{force:true}),{projects:[],updated:now,partial:false})
  const failing=createPortfolioReader(f.storage,{cliFn:async()=>{throw Error('PRIVATE')}})
  await assert.rejects(load(apiFor(failing)),{message:'全部项目读取失败，请刷新重试'})
})

test('失败和截断按能力降级，冲突的派发和跨运行任务、决策不冒充本项目',async()=>{
  const f=model()
  f.workers[0].projection={workspace:{id:'q::workspace'}}
  f.tasks.push({id:'task-q',run_id:'other',status:'done',display_name:'PRIVATE'})
  f.gates.push({task_id:'task-p',state:'pending',run_id:'other',title:'PRIVATE'})
  const cliFn=async(...args)=>{
    if(args[0]==='agent')return {agents:[],truncated:true}
    if(args[1]==='item'&&args.includes('B'))throw Error('PRIVATE')
    return f.cliFn(...args)
  }
  const result=await load(apiFor(createPortfolioReader(f.storage,{cliFn})))
  assert.doesNotMatch(JSON.stringify(result),/PRIVATE/)
  assert.equal(result.projects[0].snapshot.modules.agents.partial,true)
  assert.equal(result.projects[0].snapshot.modules.bots.ok,false)
  assert.equal(result.partial,true)
  assert.deepEqual(result.projects[0].snapshot.tasks,[])
  assert.deepEqual(result.projects[0].snapshot.gates,[])
  assert.deepEqual(result.projects[1].snapshot.tasks.map(t=>t.id),['task-q'])
  assert.equal(build({...result,now}).summary.decisions,1)
})

test('工作区所属仓库与前缀矛盾时，连同群成员关系一起隔离',async()=>{
  const f=model()
  f.worktrees.push({repoId:'p',worktreeId:'q::conflict',agents:[
    {paneKey:'foreign',orcaSessionId:'foreign',botId:'out',state:'working'},
    {orcaSessionId:'bot-group-member-out',botId:'out',state:'working'}
  ]})
  f.gates.push({task_id:'task-p',state:'unknown'})
  const data=await load(f.api)
  assert.equal(data.projects[0].partial,true)
  assert.ok(data.projects.every(p=>p.snapshot.agents.every(a=>a.botId!=='out')))
  assert.equal(build({...data,now}).summary.decisions,1)
})

test('无 keys 能力时每项目关联只读一次，单个运行失败保留其他项目派发',async()=>{
  const f=model()
  delete f.storage.keys
  f.workers[1].runId='run-q'
  f.tasks[1].run_id='run-q'
  const cliFn=async(...args)=>{
    if(args[1]==='task-list'){
      if(args.includes('run-q'))throw Error('PRIVATE')
      return {tasks:f.tasks.filter(t=>t.run_id==='run')}
    }
    return f.cliFn(...args)
  }
  const result=await load(apiFor(createPortfolioReader(f.storage,{cliFn})))
  assert.deepEqual(f.reads.filter(k=>k.startsWith('sources-')).sort(),['sources-p','sources-q','sources-r'])
  assert.deepEqual(result.projects.map(p=>p.snapshot.tasks.length),[1,0,0])
  assert.equal(result.projects[0].partial,false)
  assert.equal(result.projects[1].partial,true)
  assert.doesNotMatch(JSON.stringify(result),/PRIVATE/)
  const {summary}=build({...result,now})
  assert.deepEqual([summary.dispatchDone,summary.dispatchTotal],[1,1])
})

test('超 1 MiB 多字节分段可还原，分段失败或跨批次不会交付混合数据',async()=>{
  const f=model()
  const title='开发🙂\\多字节 "'.repeat(65000)
  f.items[0].title=title
  const page=await f.api('portfolio',{})
  assert.ok(page.parts>1)
  const loaded=await load(f.api)
  assert.equal(loaded.projects[0].snapshot.stages[0].name,title)
  const reads=f.calls.length
  await assert.rejects(load(async(_,req)=>req.part?Promise.reject(Error('PRIVATE')):page),/全部项目读取失败/)
  await assert.rejects(load(async(_,req)=>req.part?{...page,part:req.part,batch:'wrong'}:page),/全部项目读取失败/)
  assert.equal(f.calls.length,reads)
  const previous={batch:page.batch,part:1}
  f.items[0].title='新一批'
  await load(f.api,{force:true})
  await assert.rejects(f.reader.read(previous),/汇总已更新/)
  assert.equal((await load(f.api)).projects[0].snapshot.stages[0].name,'新一批')
})

test('排除错误项目和非法记录，已知空、未读、已读部分可区分，错误已脱敏',()=>{
  assert.equal(build({projects:[]}).partial,false)
  assert.equal(build({}).partial,true)
  const empty=row('empty')
  const result=build({now,projects:[
    empty,empty,null,{projectId:'failure',snapshot:null,error:'/PRIVATE/path'},
    {projectId:'missing',snapshot:{}},
    {projectId:'wrong',snapshot:row('foreign',{stages:[{id:'x',state:'done',finished:now}]}).snapshot},
    row('degraded',{agents:[null,{id:'a',workspace:'another::tree',botId:'A',state:'working'}],
      tasks:[{id:'b',space:'other::tree',status:'done'},{}],stages:[{id:'c',projectId:'other',state:'done',finished:now}],
      modules:{bots:{ok:false},orchestration:{ok:true,partial:true}}})
  ]})
  assert.equal(result.partial,true)
  assert.deepEqual(result.projects.map(p=>p.partial),[false,true,true,true,true])
  assert.equal(result.summary.projects,5)
  assert.equal(result.summary.delivered+result.summary.dispatchTotal+result.summary.bots,0)
  assert.doesNotMatch(JSON.stringify(result),/PRIVATE|foreign|another|other::/)
})

test('工作量不等于人数，稳定会话去别名，父子归属独立，不靠名称、模型、标题推断',()=>{
  const agent={id:'a',name:'A',model:'model',botId:'A',state:'working',session:'durable'}
  const projects=[row('p',{bots:[{id:'A',name:'A'},{id:'B',name:'A'},{id:'C',name:'A'}],
    agents:[agent,{...agent,id:'alias'},{...agent,id:'group-two',session:'another'},
      {id:'child',parent:'a',botId:'B',state:'working'},
      {id:'grandchild',parent:'child',state:'working'},
      {id:'conflict',botId:'C',ownerSource:'归属冲突',state:'waiting'},
      {id:'unowned',name:'A',model:'model',state:'waiting'}],
    tasks:[{id:'t',name:'A',agentId:'a',agentLinkSource:'title_inferred',status:'done'},
      {id:'t',name:'A',agentId:'a',agentLinkSource:'title_inferred',status:'done'}]
  })]
  const result=build({projects,now})
  assert.equal(result.partial,true)
  assert.deepEqual([result.summary.bots,result.summary.workingBots,result.summary.main,result.summary.children],[2,2,2,2])
  assert.deepEqual(result.bots.map(b=>[b.botId,b.summary.main,b.summary.children]),[['A',2,0],['B',0,2]])
  assert.equal(result.summary.dispatchTotal,1)
  assert.equal(result.bots[0].summary.dispatchTotal,0)
})

test('项目内和全局去重，跨项目只合并有可信键的上游事项，本地里程碑不合并',()=>{
  const upstream={id:'record-x',recordKey:'PRIVATE-batch-key',name:'同名',state:'done',finished:now}
  const local={...upstream,id:'local-1',editable:true,completed:true}
  const noKey={...upstream,id:'record-y',recordKey:''}
  const task={id:'shared',status:'done'}
  const p=row('p',{tasks:[task,task],stages:[upstream,{...upstream,id:'link-1'},local,noKey]})
  const q=row('q',{tasks:[{...task,status:'blocked'}],stages:[{...upstream,id:'record-z'},local,noKey]})
  const result=build({projects:[p,q],now})
  assert.deepEqual(result.projects.map(p=>p.summary.delivered),[3,3])
  assert.deepEqual([result.summary.delivered,result.summary.review,result.summary.dispatchDone,result.summary.dispatchTotal],[5,5,1,2])
  assert.deepEqual(result.projects.map(p=>[p.summary.dispatchDone,p.summary.dispatchTotal]),[[1,1],[0,1]])
  const targets=key=>result.details[key].map(({projectId,op,id,kind})=>[projectId,op,id,kind])
  const done=['p','task','shared','done'],blocked=['q','task','shared','blocked']
  assert.deepEqual(targets('dispatchTotal'),[done,blocked])
  assert.deepEqual(targets('dispatchDone'),[done])
  assert.deepEqual(targets('blocked'),[blocked])
  assert.doesNotMatch(JSON.stringify(result),/PRIVATE-batch-key/)
})

test('不同项目存有同一事项的冲突关联时两边都隔离，单项目及持久设置不带批次键',async()=>{
  const f=model()
  const p=f.peers[0],q=f.peers[1]
  const lookup='2'
  for(const peer of [p,q]){
    // Prepare two historical store entries independently. Current review would
    // reject the second claim. The reader must continue to reject both.
    const board=await collect(peer,{cliFn:f.cliFn,lookupOnly:true,links:{keys:[],lookup}})
    const item=board.choices.find(c=>c.key.startsWith('item-'))
    f.prefs.set('sources-'+peer.id,{revision:1,keys:[item.key]})
    assert.ok(!('recordKeys' in board))
  }
  const result=await load(f.api)
  assert.ok(result.projects.every(p=>!p.snapshot.stages.some(s=>s.name==='手动保留')))
  assert.ok(result.partial)
  assert.doesNotMatch(JSON.stringify([...f.prefs]),/recordKey|PRIVATE/)
})

test('逾期与阻塞按目标去重，待决定、待验收和当日交付可下钻，跨日重算旧告警',()=>{
  const p=row('p',{bots:[{id:'A',name:'同名'}],agents:[{id:'a',botId:'A',state:'blocked'}],
    tasks:[{id:'t',name:'决定',agentId:'a',agentLinkSource:'id',status:'needs_you'}],
    gates:[{task:'t',state:'pending'},{task:'t',state:'open'}],alerts:[
      {op:'stage',id:'local-today',kind:'overdue'},{op:'task',id:'t',kind:'decision'},
      {op:'agent',id:'a',kind:'blocked'},{op:'tree',id:'w',kind:'dirty'},{op:'task',id:'foreign',kind:'decision'}],
    stages:[
      {id:'local-late',state:'blocked',editable:true,due:'2026-12-28'},
      {id:'local-today',state:'local',editable:true,due:'2026-12-29'},
      {id:'local-bad',state:'local',editable:true,due:'2026-02-29'},
      {id:'local-cancelled',state:'cancelled',editable:true,due:'2026-12-28'},
      {id:'local-done',state:'done',editable:true,completed:true,due:'2026-12-28',finished:now,accepted:true,acceptedAt:now},
      {id:'local-accept',state:'done',editable:true,accepted:true,finished:old,acceptedAt:now},
      {id:'automatic',state:'done',name:'今日',finished:'2026-12-29T00:00:01'},
      {id:'closed',state:'closed',finished:now},
      {id:'missing',state:'done',finished:'2026-02-30',updated:now},
      {id:'link-item-old',state:'done',finished:old,updated:now},
      {id:'attempt',state:'cancelled',finished:now}
    ],agentItems:{a:['automatic','link-item-old']}})
  const snapshot=structuredClone(p)
  const first=build({projects:[p],now})
  assert.equal(first.partial,true)
  assert.deepEqual(first.details.delivered.map(d=>d.id),['local-done','local-accept','automatic','closed'])
  assert.deepEqual(first.details.review.map(d=>d.id),['automatic','missing','link-item-old'])
  assert.deepEqual(first.details.decisions.map(d=>d.id),['t'])
  assert.deepEqual(first.details.blocked.map(d=>d.id),['a','local-late'])
  assert.deepEqual([first.summary.overdue,first.summary.risks],[1,3])
  assert.deepEqual([first.bots[0].summary.blocked,first.bots[0].summary.decisions,first.bots[0].summary.delivered],[1,1,1])
  const next=build({projects:[p],now:+new Date(2026,11,30,0,0,1)})
  assert.deepEqual([next.summary.overdue,next.summary.delivered,next.summary.review],[2,0,3])
  assert.deepEqual(p,snapshot)
})

test('SQLite 空格按 UTC、无时区 ISO 按本地、偏移等价，不用更新时间替代交付时间',()=>{
  const instant=+new Date(2026,11,29,0,0,1)
  const sqlite=ms=>new Date(ms).toISOString().replace('T',' ').replace('Z','')
  const stamps=[sqlite(instant),sqlite(instant-2000),'2026-12-29T00:00:01','2026-12-28T23:59:59',
    '2026-12-29T12:00:01+0800','2026-12-29T12:00:01+08:00','2026-02-29T12:00:00','',undefined]
  const stages=stamps.map((finished,i)=>({id:'id'+i,state:'done',updated:now,finished}))
  const {details}=build({projects:[row('p',{stages})],now})
  const expected=['id0','id2']
  if(new Date('2026-12-29T12:00:01+08:00').getDate()===29)expected.push('id4','id5')
  assert.deepEqual(details.delivered.map(d=>d.id),expected)
})

test('历史活跃、失联和超时不能冒充工作中，冲突身份不计人数',()=>{
  const bots=['A','B','C','D','E'].map(id=>({id,name:'同名'}))
  const agents=[
    {id:'a',botId:'A',historyOnly:true,state:'working'},
    {id:'b',botId:'B',state:'working',liveness:'stale'},
    {id:'c',botId:'C',state:'working',liveness:'live',livenessObservedAt:now-1800001},
    {id:'d',botId:'D',state:'unknown'},
    {id:'alias-a',session:'shared',botId:'D',state:'working'},
    {id:'alias-b',session:'shared',botId:'E',state:'working'},
    {id:'e',botId:'E',state:'waiting'},{id:'e',botId:'B',state:'waiting'}
  ]
  const result=build({projects:[row('p',{bots,agents})],now})
  assert.deepEqual(result.bots.map(b=>b.activity),['history','unknown','unknown','unknown'])
  assert.equal(result.partial,true)
  assert.equal(result.summary.workingBots+result.summary.children,0)
  assert.equal(result.summary.main,1)
  assert.equal(result.details.main[0].botId,'')
})

test('取消调用和失效前的迟到回复不能覆盖新一批',async()=>{
  const f=model()
  const controller=new AbortController()
  controller.abort()
  await assert.rejects(f.reader.read({},controller),{code:'cancelled'})
  assert.equal(f.calls.length,0)
  const late=f.reader.read()
  f.reader.invalidate()
  const current=f.reader.read()
  await assert.rejects(late,/汇总已更新/)
  assert.deepEqual(await f.reader.read(),await current)
  assert.ok(f.peak()<=3)
})
