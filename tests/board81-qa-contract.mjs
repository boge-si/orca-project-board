// Run after npm run build. The same tests run on both revisions, including
// the intentionally red v0.5 checks on unimplemented v0.4 features.
import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync,existsSync,readdirSync} from 'node:fs'
import {resolve} from 'node:path'
import {createContext,runInContext} from 'node:vm'
import {JSDOM} from 'jsdom'
import {bulkSize,bundle,date,frozen,host,manifest,midnight,now,projects} from './board81-qa-fixture.mjs'

const privateText=/QA_(?:UID|PRIVATE|SESSION|KEY)|qa-bot-|qa-[ab]-[dt]\d|record-[a-f0-9]{24}|link-item-|recordKey|data:image|[A-Z]:\\|\/home\//i
const safe=text=>assert.doesNotMatch(text,privateText)
const built=file=>readFileSync(resolve(bundle,file),'utf8')
const names=['board-data.js','board-report.js']
function modules(withReport=false,clipboard={}){
  const ctx=createContext({Date:frozen,TextEncoder,TextDecoder,URL,navigator:{clipboard},isSecureContext:true,setTimeout,clearTimeout})
  ctx.window=ctx
  for(const file of names.slice(0,withReport?2:1)){
    assert.ok(existsSync(resolve(bundle,file)),'缺少 '+file)
    runInContext(built(file),ctx,{filename:file})
  }
  return ctx
}
function expectFields(obj,fields){
  for(const [key,value] of Object.entries(fields))assert.equal(obj[key],value,key)
}
const metrics={projects:2,bots:3,memberships:4,workingBots:3,main:4,children:2,mainRecords:22,
  childRecords:4,decisions:1,blocked:1,dispatchDone:5,dispatchTotal:7,delivered:3}

test('P0 基线 · 安装清单权限、MCP 七工具和输出隔离',async()=>{
  assert.equal(manifest.id,'project-board')
  assert.deepEqual(manifest.capabilities.map(x=>x.kind).sort(),['agent:read','history:read','storage:own','workspace:read'])
  assert.deepEqual(manifest.contributes.mcpServers,[{name:'orca-project-board',command:'npx',
    args:['--yes','https://github.com/boge-si/orca-project-board/releases/download/v'+manifest.version+
      '/orca-project-board-mcp-'+manifest.version+'.tgz']}])
  assert.ok(!readdirSync(bundle,{recursive:true}).some(f=>/board81-qa|(?:^|[\\/])tests[\\/]/.test(f)))
  const h=host()
  const {query,tools}=h.mcp()
  assert.deepEqual(Object.keys(tools).sort(),['get_project_alerts','get_project_overview','list_agents',
    'list_milestones','list_projects','list_tasks','list_worktrees'])
  const catalog=await query('list_projects',{})
  assert.equal(catalog.total,2)
  safe(JSON.stringify(catalog))
  for(const {projectId} of catalog.items){
    assert.match(projectId,/^[a-f0-9]{24}$/)
    for(const op of Object.keys(tools).filter(n=>n!=='list_projects')){
      const result=await query(op,{projectId})
      assert.equal(result.milestoneSource,'automatic')
      safe(JSON.stringify(result))
      assert.doesNotMatch(JSON.stringify(result),/本地里程碑|agentItems|avatar|hiddenLinks|autoLinks/)
    }
  }
  assert.equal(await query('list_tasks',{projectId:'qa-a'}),null)
  assert.deepEqual(h.unexpected,[])
  assert.deepEqual(h.writes,[])
})

test('P0 基线 · 两个同名项目、旧分组、重复派发、父子与历史独立',async()=>{
  const h=host()
  const catalog=await h.request('projects')
  assert.deepEqual(catalog.projects.map(p=>[p.id,p.name]),[['qa-a','同名项目'],['qa-b','同名项目']])
  assert.equal(catalog.focused,'qa-a')
  for(const [id,label,total,done,attempts,count] of [['qa-a','甲',5,4,6,21],['qa-b','乙',2,1,2,5]]){
    const board=await h.request('board',{id})
    assert.equal(board.partial,false)
    assert.equal(board.project.id,id)
    assert.equal(board.tasks.length,total)
    assert.equal(board.tasks.filter(t=>t.status==='success').length,done)
    assert.equal(board.dispatchCount,attempts)
    assert.ok(board.tasks.every(t=>t.name.startsWith(label)))
    assert.equal(board.tasks[0].current,id+'-d0')
    assert.equal(board.tasks[0].attempts.length,id==='qa-a'?2:1)
    assert.equal(board.stages[0].name,label+'本地里程碑')
    assert.equal(board.stages[0].accepted,id==='qa-a')
    assert.equal(board.agents.length,count)
    assert.equal(board.agents.find(a=>a.id===id+'-child').parent,id+'-ended')
    assert.equal(board.agents.filter(a=>a.parent===id+'-live').length,1)
    assert.equal(board.usage[0].tokens,80)
    assert.doesNotMatch(JSON.stringify(board),/QA_UID|recordKey/)
  }
  assert.deepEqual(h.writes,[])
  assert.deepEqual(h.unexpected,[])
})

test('P0 基线 · 编排读取失败与空任务区分，恢复后保持 4/5 和 6 次派发',async()=>{
  const h=host()
  h.failures.add('orchestration task-list')
  const failed=await h.request('board',{id:'qa-a'})
  assert.ok(failed.partial&&!failed.modules.orchestration.ok)
  assert.doesNotMatch(JSON.stringify(failed.warnings),/QA_PRIVATE_ERROR/)
  h.failures.clear()
  const fresh=await h.request('board',{id:'qa-a'})
  assert.equal(fresh.partial,false)
  assert.equal(fresh.dispatchCount,6)
  assert.equal(fresh.tasks.length,5)
  assert.equal(fresh.tasks.filter(t=>t.status==='success').length,4)
})

test('P0 基线 · 中文大包对照单板读取，来源分页完整并保持项目隔离',async()=>{
  const h=host({bulk:true})
  await h.request('projects')
  for(const id of ['qa-a','qa-b']){
    const board=await h.request('board',{id})
    assert.equal(board.partial,false)
    assert.equal(board.stages.length,bulkSize+1)
    assert.equal(new Set(board.stages.map(s=>s.id)).size,bulkSize+1)
    assert.ok(board.stages.filter(s=>!s.editable).every(s=>s.name.startsWith(id.at(-1)+'第')))
    assert.doesNotMatch(JSON.stringify(board),/QA_UID|recordKey/)
  }
  assert.deepEqual(h.unexpected,[])
  assert.deepEqual(h.writes,[])
})

test('P0 基线 · 仅在内存中预览、确认单项、撤销，不串到同名项目或 MCP，任务和派发不变',async()=>{
  const h=host({unclaimed:true})
  const id='qa-a'
  const before=await h.request('board',{id})
  const peer=await h.request('board',{id:'qa-b'})
  const {choices}=await h.request('findLinks',{id,lookup:'91'})
  const key=choices.find(o=>o.key.startsWith('item-')).key
  const edit={id,key,lookup:'91',revision:before.linkRevision,remove:false}
  const plan=await h.request('previewLink',edit)
  assert.equal(plan.impact.added.length,1)
  assert.deepEqual(h.writes,[])
  await h.request('link',{...edit,review:plan.review})
  const linked=await h.request('board',{id})
  assert.equal(linked.stages.filter(s=>s.name==='独立补录演练').length,1)
  assert.doesNotMatch(JSON.stringify(h.stored()),/QA_UID|recordKey|独立补录演练/)
  assert.deepEqual((await h.request('board',{id:'qa-b'})).stages,peer.stages)
  const {query}=h.mcp()
  const {items}=await query('list_projects',{})
  for(const {projectId} of items){
    const shared=await query('list_milestones',{projectId})
    assert.doesNotMatch(JSON.stringify(shared),/独立补录演练|recordKey|link-item-/)
  }
  const undo={id,key,remove:true,revision:linked.linkRevision}
  const removal=await h.request('previewLink',undo)
  assert.equal(removal.impact.removed.length,1)
  await h.request('link',{...undo,review:removal.review})
  const restored=await h.request('board',{id})
  assert.deepEqual(restored.stages,before.stages)
  for(const board of [linked,restored]){
    assert.deepEqual(board.tasks,before.tasks)
    assert.equal(board.dispatchCount,6)
  }
  assert.deepEqual(h.writes,['set','set'])
  assert.doesNotMatch(JSON.stringify(h.stored()),/QA_UID|recordKey|独立补录演练/)
  assert.deepEqual(h.unexpected,[])
})

test('P0 0.5 · 两个普通脚本随包并在 panel.js 之前执行',()=>{
  const doc=new JSDOM(built('panel.html')).window.document
  const scripts=[...doc.scripts].map(s=>s.getAttribute('src')?.replace(/^\.\//,''))
  for(const file of names){
    assert.ok(existsSync(resolve(bundle,file)),file)
    assert.ok(scripts.indexOf(file)>=0&&scripts.indexOf(file)<scripts.indexOf('panel.js'),file)
  }
  const {BoardData,BoardReport}=modules(true)
  for(const fn of [BoardData.load,BoardData.build,BoardReport.build,BoardReport.createPreview])assert.equal(typeof fn,'function')
})

test('P0 0.5 · 真实 worker 的轻量汇总与普通板一致，不调 Git、历史、共享或写入',async()=>{
  const h=host()
  await h.request('projects')
  const offset=h.calls.length
  const batch=await h.request('portfolio',{force:false})
  assert.equal(batch.partial,false)
  assert.ok(batch.updated)
  const expected=await projects()
  assert.equal(batch.projects.length,2)
  for(const {projectId,snapshot:b} of expected){
    const row=batch.projects.find(p=>p.projectId===projectId)
    assert.equal(row.partial,false)
    assert.equal(row.projectName,b.project.name)
    const s=row.snapshot
    assert.equal(s.project.id,projectId)
    for(const key of ['stages','agents','tasks']){
      assert.deepEqual(s[key].map(x=>x.id).sort(),b[key].map(x=>x.id).sort())
    }
    assert.equal(s.dispatchCount,b.dispatchCount)
    assert.ok(!s.usage?.length&&!s.choices?.length&&!s.links?.length&&!s.hiddenLinks?.length&&!s.autoLinks?.length)
    assert.ok(!s.trees?.some(t=>t.git))
    assert.doesNotMatch(JSON.stringify(s),/QA_UID|QA_PRIVATE_FILE/)
    for(const stage of s.stages)if(stage.editable)assert.ok(!('recordKey' in stage))
  }
  assert.ok(!h.calls.slice(offset).some(x=>/^(git|host|fs)\./.test(x)))
  assert.deepEqual(h.writes,[])
  assert.deepEqual(h.unexpected,[])
  expectFields(modules().BoardData.build({...batch,now}).summary,metrics)
})

test('P0 0.5 · 汇总强制重读编排故障可见，恢复后与普通板一致且未持久化批次键',async()=>{
  const h=host()
  const {BoardData}=modules()
  const stored=h.stored()
  await h.request('projects')
  h.failures.add('orchestration task-list')
  const failed=await BoardData.load(h.request,{force:true})
  assert.ok(failed.partial)
  assert.ok(failed.projects.length===2&&failed.projects.every(p=>p.partial))
  assert.doesNotMatch(JSON.stringify(failed),/QA_PRIVATE_ERROR/)
  h.failures.clear()
  const retry=await BoardData.load(h.request,{force:true})
  assert.equal(retry.partial,false)
  expectFields(BoardData.build({...retry,now}).summary,metrics)
  assert.doesNotMatch(JSON.stringify(await h.request('board',{id:'qa-a'})),/recordKey|QA_UID/)
  assert.deepEqual(h.stored(),stored)
  assert.deepEqual(h.writes,[])
  assert.deepEqual(h.unexpected,[])
})

test('P0 0.5 · 同一 Bot 跨项目去重，同名异 ID 分列，重复任务 ID 和详情不串项目',async()=>{
  const rows=await projects()
  const [a,b]=rows.map(p=>p.snapshot)
  const oldId=b.tasks[1].id
  b.tasks[1].id=a.tasks[4].id
  for(const d of b.tasks[1].attempts)d.task=b.tasks[1].id
  for(const stage of [...b.stages,...b.layout.groups]){
    stage.tasks=stage.tasks.map(id=>id===oldId?b.tasks[1].id:id)
  }
  b.alerts.find(x=>x.kind==='blocked').id=a.tasks[4].id
  assert.notEqual(a.tasks[4].run,b.tasks[1].run)
  assert.notEqual(a.tasks[4].space,b.tasks[1].space)
  assert.notEqual(a.tasks[4].current,b.tasks[1].current)
  const {BoardData}=modules()
  const result=BoardData.build({projects:rows,now})
  expectFields(result.summary,metrics)
  // Repeat both a completed and a blocked row in their own projects. The
  // cross-project number collision above must still contribute two tasks.
  const repeated=structuredClone(rows)
  repeated[0].snapshot.tasks.push(structuredClone(a.tasks[0]))
  repeated[1].snapshot.tasks.push(structuredClone(b.tasks[1]))
  const deduped=BoardData.build({projects:repeated,now})
  expectFields(deduped.summary,{dispatchDone:5,dispatchTotal:7})
  expectFields(deduped.projects.find(p=>p.projectId==='qa-a').summary,{dispatchDone:4,dispatchTotal:5})
  expectFields(deduped.projects.find(p=>p.projectId==='qa-b').summary,{dispatchDone:1,dispatchTotal:2})
  const shared=result.bots.find(b=>b.botId==='qa-bot-common')
  assert.deepEqual([...shared.projectIds].sort(),['qa-a','qa-b'])
  assert.equal(shared.activity,'working')
  assert.equal(result.bots.filter(b=>b.name==='同名成员').length,2)
  for(const [category,project] of [['decisions','qa-a'],['blocked','qa-b']]){
    assert.equal(result.details[category].length,1)
    expectFields(result.details[category][0],{projectId:project,id:a.tasks[4].id,op:'task'})
  }
})

test('P0 0.5 · 甲一主一子均结束，乙一主运行，运行数已包含在记录总数内',async()=>{
  const {BoardData}=modules()
  const rows=await projects()
  const [a,b]=rows.map(p=>p.snapshot)
  a.agents=a.agents.filter(x=>['qa-a-ended','qa-a-child'].includes(x.id))
  b.agents=b.agents.filter(x=>x.id==='qa-b-live')
  const result=BoardData.build({projects:rows,now})
  expectFields(result.summary,{mainRecords:2,childRecords:1,main:1,children:0})
  for(const [i,counts] of [[0,[1,1,0,0]],[1,[1,0,1,0]]]){
    const single=BoardData.build({projects:[rows[i]],now})
    const {mainRecords,childRecords,main,children}=single.summary
    assert.deepEqual([mainRecords,childRecords,main,children],counts)
    for(const key of ['mainRecords','childRecords']){
      const refs=single.details[key]
      assert.equal(refs.length,single.summary[key])
      for(const ref of refs){
        assert.equal(ref.projectId,rows[i].projectId)
        assert.equal(ref.op,'agent')
        assert.ok(rows[i].snapshot.agents.some(a=>a.id===ref.id))
      }
    }
  }
})

function deliveries(rows){
  for(const {snapshot:s} of rows){
    const row=s.stages.find(r=>r.name==='同号交付')
    row.origin='同名成员 #17'
    delete row.recordKey
    s.stages=[row]
    s.stages.push({...row,id:'record-'+s.project.id,name:'同源交付',recordKey:'QA_KEY_OPAQUE'})
  }
}
test('P0 0.5 · 项目各两项，全局三项，只有可靠同源的非本地事项合并',async()=>{
  const rows=await projects()
  deliveries(rows)
  const {BoardData}=modules()
  const r=BoardData.build({projects:rows,now})
  assert.deepEqual([...r.projects].map(p=>p.summary.delivered),[2,2])
  expectFields(r.summary,{delivered:3,review:3})
  assert.equal(r.details.delivered.length,3)
  assert.doesNotMatch(JSON.stringify(r.details),/QA_KEY_OPAQUE|recordKey/)
  for(const {snapshot:s} of rows)s.stages=[{...s.stages[0],editable:true,id:'local-repeat',completed:true}]
  assert.equal(BoardData.build({projects:rows,now}).summary.delivered,2)
})

test('P0 0.5 · 旧预览直接响应、小包读取、失败项目保留且已知范围不作全量',async()=>{
  const rows=await projects()
  const {BoardData,BoardReport}=modules(true)
  const calls=[]
  const result=await BoardData.load(async (op,args)=>{
    calls.push([op,args.force])
    return {projects:rows,partial:false,updated:now}
  },{force:false})
  assert.deepEqual(calls,[['portfolio',false]])
  expectFields(BoardData.build({...result,now}).summary,metrics)
  const partial=[rows[0],{...rows[1],snapshot:null,partial:true,error:'读取失败'}]
  const board=BoardData.build({projects:partial,now})
  assert.ok(board.partial)
  assert.equal(board.projects.length,2)
  assert.ok(board.projects.find(p=>p.projectId==='qa-b').partial)
  expectFields(board.summary,{dispatchDone:4,dispatchTotal:5,main:2,children:1})
  for(const input of [{projects:partial},{projects:[rows[0]],partial:true}]){
    const report=BoardReport.build({...input,date,period:'day',now})
    assert.ok(report.partial)
    assert.match(report.text,/已读|已知|不完整|部分|未能|不可用|未读取/)
    safe(report.text)
  }
})

test('P0 0.5 · 中文大包每段 ≤ 1 MiB，续读故障不冒充完整，强制重读无丢失或重复',async()=>{
  const h=host({bulk:true})
  const {BoardData}=modules()
  await h.request('projects')
  const sizes=[]
  let cut=true,interrupted=false
  const api=async (op,args)=>{
    const chunk=await h.request(op,args)
    sizes.push(Buffer.byteLength(JSON.stringify(chunk),'utf8'))
    if(cut&&sizes.length>=2){interrupted=true;throw Error('QA_PRIVATE_ERROR')}
    return chunk
  }
  const first=await BoardData.load(api,{force:false}).catch(()=>null)
  assert.ok(interrupted)
  assert.ok(!first||first.partial,'续读失败未标记')
  cut=false
  const offset=sizes.length
  const retry=await BoardData.load(api,{force:true})
  assert.ok(sizes.length-offset>=2)
  assert.ok(sizes.every(n=>n<=1024*1024),JSON.stringify(sizes))
  assert.ok(Buffer.byteLength(JSON.stringify(retry),'utf8')>1024*1024)
  assert.equal(retry.partial,false)
  assert.equal(retry.projects.map(p=>p.projectId).sort().join(','),'qa-a,qa-b')
  for(const {snapshot:s,projectId} of retry.projects){
    const stages=s.stages.filter(r=>!r.editable)
    assert.equal(stages.length,bulkSize)
    assert.equal(new Set(stages.map(r=>r.id)).size,bulkSize)
    const names=new Set(stages.map(r=>r.name))
    for(let i=0;i<bulkSize;i++)assert.ok(names.has(projectId.at(-1)+'第'+i+'项'+'甲乙丙丁'.repeat(40)))
    assert.doesNotMatch(JSON.stringify(s),/QA_UID|\uFFFD/)
  }
  const result=BoardData.build({...retry,now})
  assert.equal(result.summary.delivered,2*bulkSize+1)
  // An explicit, verified same-origin pair is a consumer-side input. Never
  // relabel ambiguous CLI rows to force that join in the production reader.
  for(const {snapshot:s} of retry.projects)s.stages.find(r=>!r.editable).recordKey='QA_KEY_OPAQUE'
  const merged=BoardData.build({...retry,now})
  assert.equal(merged.summary.delivered,2*bulkSize)
  assert.deepEqual(merged.projects.map(p=>p.summary.delivered).sort().join(','),[bulkSize,bulkSize+1].join(','))
  assert.doesNotMatch(JSON.stringify(merged.details),/recordKey|QA_KEY_OPAQUE/)
  const report=modules(true).BoardReport.build({...retry,now,period:'day',date})
  deliveryCount(report.text,2*bulkSize)
  assert.deepEqual(h.writes,[])
  assert.deepEqual(h.unexpected,[])
})

function deliveryCount(text,n){
  const total=text.match(/(?:交付|成果)[^\d\n]{0,12}(\d+)/)
  assert.ok(total,'需核对报表全局交付数字')
  assert.equal(Number(total[1]),n)
  safe(text)
}
test('P0 0.5 · 日周报跨年、上海零点前后、重复完成验收、缺时间与跨项目同源',async()=>{
  const {BoardReport}=modules(true)
  const rows=await projects()
  const report=(period,day=date)=>BoardReport.build({projects:rows,date:day,period,now,partial:false})
  deliveryCount(report('day').text,3)
  deliveryCount(report('week').text,4)
  deliveryCount(report('day','2027-01-02').text,1)
  deliveries(rows)
  const extra=rows[0].snapshot.stages
  extra.push({...extra[0],id:'missing',finished:0,updated:now},{...extra[0],id:'old',finished:midnight-1})
  deliveryCount(report('day').text,3)
  deliveryCount(report('week').text,4)
})

test('P0 0.5 · 预览复制失败可知，切日期或项目后拒绝旧对象，成功只写当前文本',async()=>{
  const writes=[]
  let deny=true
  const {BoardReport}=modules(true,{writeText:async text=>{
    if(deny)throw Error('QA_PRIVATE_CLIPBOARD')
    writes.push(text)
  }})
  const rows=await projects()
  const preview=BoardReport.createPreview()
  const input={projects:rows,date,period:'day',now,partial:false}
  const day=preview.generate(input)
  assert.ok(Object.isFrozen(day))
  const failure=await preview.copy(day)
  assert.equal(failure.ok,false)
  assert.ok(failure.message)
  safe(failure.message)
  deny=false
  const prev=preview.generate({...input,date:'2027-01-02'})
  expectFields(await preview.copy(day),{ok:false,stale:true})
  preview.invalidate()
  expectFields(await preview.copy(prev),{ok:false,stale:true})
  const next=preview.generate({...input,projects:[rows[1]]})
  expectFields(await preview.copy(prev),{ok:false,stale:true})
  assert.deepEqual(writes,[])
  assert.equal((await preview.copy(next)).ok,true)
  assert.deepEqual(writes,[next.text])
  safe(next.text)
})
