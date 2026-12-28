import { readFileSync } from 'node:fs'
import assert from 'node:assert/strict'
import { JSDOM } from 'jsdom'
import { linkBoard, makeStages, readLayout } from '../src/core.ts'
import { normalizeAgents } from '../src/reader.ts'
import {demoSources} from './fixtures/links.mjs'
import { calendarFixture } from './fixtures/calendar.mjs'
import { alerts } from '../src/alerts.ts'
import { makeCyclicAgentsFixture, makeDegradedSnapshot, makeLargeGraphAgents } from './fixtures/degraded-states.mjs'
import {groupFixture} from './fixtures/group-chat.ts'

const html=readFileSync(new URL('../panel.html',import.meta.url),'utf8')
const js=readFileSync(new URL('../panel.js',import.meta.url),'utf8')
const css=readFileSync(new URL('../board.css',import.meta.url),'utf8')
const dom=new JSDOM(html,{runScripts:'outside-only',pretendToBeVisual:true})
const {window}=dom
const doc=window.document
const select=s=>doc.querySelector(s)
const selectAll=s=>Array.from(doc.querySelectorAll(s))
const click=s=>{const b=typeof s==='string'?select(s):s;assert.ok(b,String(s));b.click()}
const op=(action,id)=>'[data-op="'+action+'"]'+(id?'[data-id="'+id+'"]':'')
const settle=()=>new Promise(resolve=>setImmediate(resolve))
const project={id:'a',name:'项目甲',kind:'git'}, second={id:'b',name:'项目乙',kind:'folder'}, third={id:'deg',name:'降级测试项目',kind:'git'}
const tasks=[{id:'t',name:'任务 <img src=x>',space:'w',spaceName:'主分支',status:'dispatched',attempts:[{id:'d',space:'w',state:'in_progress',model:'示例模型'}],current:'d',ownerIds:['i'],deps:[],agentId:'agent1'}]
const items=[{id:'i',title:'自动分组',owner:'协调者',number:1,state:'in_progress',tasks:['t']}]
const empty={items:[],tasks:[],trees:[],agents:[],parents:[],bots:[],warnings:[],modules:{},degraded:false,partial:false,dispatchCount:0,usage:[],gates:[]}
const active={...empty,tasks,items,dispatchCount:1,agents:[{id:'agent1',name:'子会话',workspace:'w',parent:'p',state:'working',provider:'codex'}],
  parents:[{id:'p',name:'协调会话'}],trees:[{id:'w',name:'主分支',branch:'main',main:true,path:'C:/repo',state:'working',
  git:{changes:1,dirtyFiles:['README.md']}}],gates:[{task:'t',state:'open',title:'待答复'}]}
const settings=new Map(),layouts=new Map(),revisions=new Map()
let failing=false,projects=[project,second],boardOverride=null,delayBoardResolve=null,forceConflict=false,boardCalls=0
window.HTMLDialogElement.prototype.showModal=function(){this.open=true}
window.HTMLDialogElement.prototype.close=function(){this.open=false}
let confirmReturn=false,confirmCount=0
window.confirm=()=>{confirmCount++;return confirmReturn}

window.orca={
  storage:{async get(key){return settings.get(key)},async set(key,value){settings.set(key,value)}},
  plugin:{async request(method,body){
    if(method==='projects')return {projects,focused:'a'}
    const {id}=body
    if(method==='share'){settings.set('share-'+id,body.enabled);return {shared:body.enabled}}
    if(method==='organize'){
      const curRev=revisions.get(id)||0
      if(forceConflict||(body.expectedRevision!==undefined&&body.expectedRevision!==curRev)){
        const err=new Error('本地分组已在其他窗口更新，原数据未覆盖')
        err.code='conflict'
        throw err
      }
      const next=readLayout(body.layout)
      const nextRev=curRev+1
      revisions.set(id,nextRev)
      layouts.set(id,{...next,schemaVersion:1,revision:nextRev})
      return {saved:true,revision:nextRev}
    }
    assert.equal(method,'board')
    boardCalls++
    if(delayBoardResolve){
      const p=new Promise(resolve=>{delayBoardResolve=resolve})
      return p
    }
    if(failing)throw Error('offline')
    if(boardOverride&&boardOverride.project.id===id) return boardOverride
    const snap=id==='a'?active:empty
    const layout=layouts.get(id)||{schemaVersion:1,revision:revisions.get(id)||0,groups:[],order:[]}
    const stages=makeStages(snap.items,snap.tasks,layout)
    return {...snap,project:id==='a'?project:second,updated:Date.now(),updatedAt:new Date().toISOString(),layout,stages,shared:settings.get('share-'+id),alerts:alerts(snap,stages)}
  }}
}
function switchTo(id){
  select('#project').value=id
  select('#project').dispatchEvent(new window.Event('change'))
}
try{
  window.eval(js)
  await settle()
  assert.equal(select('#project').value,'a')
  assert.ok(select('#view').textContent.includes('自动分组'))
  assert.equal(select('#view img'),null)
  click(op('goto','stage'))
  assert.equal(select(op('share')).textContent,'开启共享')
  click(op('share'))
  await settle()
  assert.equal(select(op('share')).textContent,'关闭共享')
  click(op('share'))
  await settle()
  assert.equal(settings.get('share-a'),false)
  click(op('new'))
  select('#name').value='验收'
  select('#due').value='2026-12-25'
  click('input[name=task]')
  click(op('save'))
  await settle()
  const local=layouts.get('a').groups[0]
  assert.equal(local.name,'验收')
  assert.equal(local.tasks[0],'t')
  assert.ok(select('.milestone b').textContent.includes('验收'))
  click(op('sort-stages'))
  click(op('down',local.id))
  await settle()
  assert.equal(select('.milestone b').textContent,'自动分组')
  click(op('stage',local.id))
  click('#sheet '+op('edit'))
  click('#accepted')
  click(op('save'))
  await settle()
  assert.equal(layouts.get('a').groups[0].accepted,true)
  click(op('stage',local.id))
  click('#sheet '+op('edit'))
  click(op('delete'))
  click(op('confirm'))
  await settle()
  assert.equal(layouts.get('a').groups.length,0)
  click(op('stage','i'))
  click('#sheet '+op('task','t'))
  assert.ok(select('#sheet').textContent.includes('示例模型'))
  click('#sheet '+op('agent','agent1'))
  assert.ok(select('#sheet').textContent.includes('协调会话'))
  click('#sheet '+op('tree','w'))
  assert.ok(select('#sheet').textContent.includes('README.md'))
  click('#sheet '+op('back'))
  assert.equal(select('#heading').textContent,'子会话')
  click(op('close'))
  console.log('通过 · 归组、排序、编辑、验收、删除还原、详情跳转和安全显示')
  click(op('goto','agent'))
  assert.ok(select('.sub').textContent.includes('子会话'))
  click(op('goto','tree'))
  click(op('filter','dirty'))
  assert.equal(select('#amount').textContent,'1 条')
  click(op('goto','todo'))
  assert.ok(select('#view').textContent.includes('待答复'))
  click(op('goto','task'))
  click(op('filter','free'))
  assert.equal(select('#amount').textContent,'命中 0 / 1 项')
  click(op('filter','live'))
  assert.equal(select('#amount').textContent,'命中 1 / 1 项')
  select('#query').value='找不到'
  select('#query').dispatchEvent(new window.Event('input',{bubbles:true}))
  assert.equal(select('#amount').textContent,'命中 0 / 1 项')
  console.log('通过 · 六个视图、筛选和搜索')
  failing=true
  switchTo('b')
  await settle()
  assert.ok(!select('#view').textContent.includes('任务 <img'))
  assert.ok(select('#view .error-state'),'first failure renders distinct error-state')
  assert.ok(select('#notice').textContent.includes('无法读取'))
  failing=false
  click(op('retry'))
  await settle()
  assert.ok(select('#view').textContent.includes('暂无任务'))
  assert.equal(select('#view .error-state'),null)
  assert.equal(select('#project').value,'b')
  switchTo('a')
  await settle()
  assert.ok(select('#view').textContent.includes('自动分组'))
  failing=true
  click('#refresh')
  await settle()
  assert.ok(select('#notice').textContent.includes('上次结果'))
  assert.ok(select('#notice').textContent.includes('上次成功'))
  assert.ok(select('#view').textContent.includes('自动分组'))
  failing=false
  projects=[]
  click('#refresh')
  await settle()
  assert.ok(select('#view').textContent.includes('打开一个本机项目'))
  assert.equal(select('#project').disabled,true)
  console.log('通过 · 跨项目切换、失败重试、同项目缓存、空项目和无项目状态')

  // === v0.3 Tests: Refresh Trust, Unsaved Edit Warning, Revision Conflict, Degraded State ===
  const degSnap=makeDegradedSnapshot()
  for(const [id,changes,localAhead,localBehind] of [
    ['same',0,0,0],['dirty',1,0,0],['review',0,1,0],['older',0,0,1],['both',1,1,0]
  ]){
    degSnap.trees.push({id,name:id,branch:id,state:'active',main:false,
      git:{base:'main',changes,localAhead,localBehind,dirtyFiles:changes?['note.md']:[]}})
  }
  degSnap.trees.push({id:'silent',name:'无上报',state:'unknown'},
    {id:'warning',name:'差异读取失败',state:'unknown',git:{changes:0,dirtyFiles:[],divergenceUnavailable:true}})
  degSnap.stages=makeStages(degSnap.items,degSnap.tasks,degSnap.layout)
  degSnap.alerts=alerts(degSnap,degSnap.stages)
  degSnap.project=third
  projects=[project,second,third]
  boardOverride=degSnap
  click('#refresh')
  await settle()
  switchTo('deg')
  await settle()

  // 1) Per-module degraded strip + dirtyFiles >12 folding + missing token unknown + history truncation
  assert.ok(select('#notice .module-strip'),'degraded modules strip rendered')
  assert.ok(select('#notice').textContent.includes('机器人：不可用'))
  assert.ok(select('#notice').textContent.includes('从未成功'))
  assert.ok(select('#view').textContent.includes('100 条/工作区上限'))
  click(op('goto','tree'))
  const treeBadge=id=>select(op('tree',id)+' .badge').textContent
  assert.equal(treeBadge('same'),'与主干一致')
  assert.equal(treeBadge('dirty'),'未提交')
  assert.equal(treeBadge('review'),'未合并')
  assert.equal(treeBadge('older'),'落后主干')
  assert.equal(treeBadge('both'),'未合并')
  assert.equal(treeBadge('warning'),'差异不可用')
  assert.equal(select(op('tree','silent')+' .badge'),null)
  click(op('tree','silent'))
  assert.doesNotMatch(select('#sheet').textContent,/工作区状态/)
  click(op('close'))
  assert.ok(select(op('tree','both')).textContent.includes('1 项改动'))
  click(op('filter','dirty'))
  assert.ok(select(op('tree','dirty')) && select(op('tree','both')))
  assert.equal(select(op('tree','review')),null)
  click(op('filter','ahead'))
  assert.ok(select(op('tree','review')) && select(op('tree','both')))
  assert.equal(select(op('tree','dirty')),null)
  click(op('filter','all'))
  click(op('tree',degSnap.trees[0].id))
  assert.ok(select('#sheet').textContent.includes('其余 4 项已折叠'))
  click(op('close'))
  click(op('tree',degSnap.trees[1].id))
  assert.ok(select('#sheet').textContent.includes('不可用（已保留改动列表）'))
  assert.ok(select('#sheet').textContent.includes('未记录（—）'))
  click(op('close'))

  // 2) Preserve search filter + focus across same-project refresh
  click(op('goto','task'))
  select('#query').value='/api/v1/users'
  select('#query').dispatchEvent(new window.Event('input',{bubbles:true}))
  select('#query').focus()
  assert.equal(select('#amount').textContent,'命中 1 / 2 项')
  click('#refresh')
  await settle()
  assert.equal(select('#query').value,'/api/v1/users')
  assert.equal(doc.activeElement,select('#query'))

  // 3) Unsaved edit warning before switching project + queued refresh after editing + revision conflict + form input preservation
  click(op('goto','stage'))
  click(op('new'))
  select('#name').value='未保存分组'
  select('#name').dispatchEvent(new window.Event('input',{bubbles:true}))
  select('#due').value='2026-12-31'
  select('#due').dispatchEvent(new window.Event('input',{bubbles:true}))
  click('#accepted')
  // Trigger a refresh while modal is open -> should queue, NOT wipe modal
  click('#refresh')
  await settle()
  assert.equal(select('#sheet').open,true)
  assert.ok(select('#stamp').textContent.includes('待更新'))

  // Attempt project switch while dirty -> confirm returns false -> stays on 'deg'
  confirmReturn=false
  confirmCount=0
  switchTo('a')
  assert.equal(confirmCount,1)
  assert.equal(select('#project').value,'deg')
  assert.equal(select('#sheet').open,true)

  // Save with revision conflict -> displays conflict warning AND keeps user form inputs intact!
  forceConflict=true
  click(op('save'))
  await settle()
  assert.ok(select('#saveError').textContent.includes('其他窗口更新'))
  assert.equal(select('#name').value,'未保存分组','form name preserved after revision conflict')
  assert.equal(select('#due').value,'2026-12-31','form due preserved after revision conflict')
  assert.equal(select('#accepted').checked,true,'form accepted preserved after revision conflict')
  forceConflict=false

  // Closing modal flushes queued refresh!
  const callsBeforeClose=boardCalls
  click(op('close'))
  await settle()
  assert.ok(boardCalls>callsBeforeClose,'queued refresh flushed after closing modal')
  console.log('通过 · v0.3 模块降级、脏文件折叠、搜索焦点保留、排队刷新、未保存警告与修订号冲突保留表单')

  // Monotonic seq & projectsSeq: late out-of-order projects AND board responses must NOT hijack #project or cause cross-project share!
  let resolveSlowBoard=null, resolveSlowProjects=null
  const origReq=window.orca.plugin.request
  const shareTargets=[]
  window.orca.plugin.request=async(method,body)=>{
    if(method==='projects'&&resolveSlowProjects===null){
      return new Promise(r=>{resolveSlowProjects=r})
    }
    if(method==='board'&&body.id==='a'&&resolveSlowBoard===null){
      return new Promise(r=>{resolveSlowBoard=r})
    }
    if(method==='share'){
      shareTargets.push(body.id)
      return origReq(method,body)
    }
    return origReq(method,body)
  }
  // Start a reload while on 'deg', which leaves a slow `projects` request in flight
  click('#refresh')
  await settle()
  assert.ok(resolveSlowProjects,'slow projects request captured')
  // Now switch cleanly to 'a' (bumping projectsSeq & seq), then switch to 'b'
  switchTo('a')
  await settle()
  switchTo('b')
  await settle()
  assert.equal(select('#project').value,'b')
  // Resolve the stale `projects` response (returning only Project A) AND stale board A late -> MUST NOT mutate #project or view!
  resolveSlowProjects({projects:[project],focused:'a'})
  if(resolveSlowBoard){
    resolveSlowBoard({...active,project,updated:Date.now(),layout:{groups:[],order:[]},stages:makeStages(active.items,active.tasks,{groups:[],order:[]}),shared:false,alerts:[]})
  }
  await settle()
  assert.equal(select('#project').value,'b','late stale projects response did NOT hijack #project select')
  assert.ok(!select('#view').textContent.includes('自动分组'),'late out-of-order response from project A was dropped')
  window.orca.plugin.request=origReq

  // Switch back to 'deg' for Agents & Graph tests
  switchTo('deg')
  await settle()

  // === v0.3 Tests: Agents Telemetry, Unified Model, 3 Views, Honest Liveness, Filters, Pinning, Pure-SVG Graph ===
  click(op('goto','agent'))
  assert.ok(select('.agent-filter-bar'),'sticky agent filter bar rendered')
  // Unified current-attempt model on row & modal (gpt-5-codex, NOT old-model)
  const agentRowHtml=select('#agentBody').innerHTML
  assert.ok(agentRowHtml.includes('gpt-5-codex'),'row uses current attempt model')
  assert.ok(!agentRowHtml.includes('old-model'),'row does not use stale attempt[0] model')
  assert.ok(agentRowHtml.includes('工具 Bash'),'telemetry toolName rendered')
  assert.ok(agentRowHtml.includes('在线'),'telemetry liveness rendered')
  assert.ok(!agentRowHtml.includes('无心跳数据'),'no heartbeat placeholder')
  assert.ok(!agentRowHtml.includes('离线'),'never hard-codes 离线 without signal')
  assert.ok(agentRowHtml.includes('等待批准'),'telemetry attention rendered')
  assert.ok(agentRowHtml.includes('已暂停'),'bot paused metadata rendered')
  assert.ok(agentRowHtml.includes('未知(mysterious_future_state)'),'unknown state fallback rendered')
  assert.ok(agentRowHtml.includes('按标题推断')||agentRowHtml.includes('（推断）'),'inferred task link marked')

  // Strict idle vs unknown separation: unknown state NOT counted under idle, IS counted under unknown
  click(op('agent-filter','idle'))
  assert.ok(select('#agentCount').textContent.startsWith('1 /'),'only explicit done/idle agent matches idle')
  assert.ok(!select('#agentBody').textContent.includes('孤立未知态会话'))
  // Auxiliary ancestor (agent-main) shown for context in hierarchy, marked auxiliary, NOT counted in hit count
  assert.ok(select('#agentBody [data-auxiliary="true"]'),'non-matching ancestor marked auxiliary in hierarchy')
  const treeMatchedIds=selectAll('#agentBody [data-matched="true"]').map(n=>n.getAttribute('data-agent-id')).sort()

  // Switch to Cards view and Graph view -> exact same matched ID set & hit count across all 3 views!
  click(op('agent-view','cards'))
  assert.equal(select('#agentCount').textContent,'1 / 3 个会话')
  const cardMatchedIds=selectAll('#agentBody [data-matched="true"]').map(n=>n.getAttribute('data-agent-id')).sort()
  assert.deepEqual(cardMatchedIds,treeMatchedIds,'cards view has identical matched ID set')
  assert.equal(selectAll('#agentBody [data-auxiliary="true"]').length,0,'flat cards view has no auxiliary ancestors')
  assert.ok(select('#agentBody').textContent.includes('（推断）'),'B6: card view shows inferred task label')

  // B8: Esc focus restoration in Card view even after re-render
  const subCardBtn=select('.agent-card[data-agent-id="agent-sub"] .agent-card-main')
  assert.ok(subCardBtn)
  subCardBtn.focus()
  subCardBtn.click()
  assert.equal(select('#sheet').open,true)
  select('#sheet').dispatchEvent(new window.Event('cancel',{cancelable:true}))
  assert.equal(select('#sheet').open,false)
  assert.equal(doc.activeElement,select('.agent-card[data-agent-id="agent-sub"] .agent-card-main'),'B8: Esc restored focus in Card view')

  // B8: Esc focus restoration in Hierarchy view even after re-render
  click(op('agent-view','tree'))
  const subRowBtn=select('button.row[data-agent-id="agent-sub"]')
  assert.ok(subRowBtn)
  subRowBtn.focus()
  subRowBtn.click()
  assert.equal(select('#sheet').open,true)
  select('#sheet').dispatchEvent(new window.Event('cancel',{cancelable:true}))
  assert.equal(select('#sheet').open,false)
  assert.equal(doc.activeElement,select('button.row[data-agent-id="agent-sub"]'),'B8: Esc restored focus in Hierarchy view')

  click(op('agent-view','graph'))
  assert.equal(select('#agentCount').textContent,'1 / 3 个会话')
  assert.equal(selectAll('#agentBody .g-node[data-matched="true"]').length,treeMatchedIds.length,'graph view has identical matched count')
  assert.ok(select('#agentBody .g-node[data-auxiliary="true"]'),'graph marks context ancestor auxiliary')
  // B8: Filtered graph view must NOT pull unrelated tasks onto non-matching ancestor node!
  assert.equal(selectAll('#agentBody .g-node[data-node-kind="task"]').length,1,'only matched agent task shown, not ancestor unrelated tasks')
  assert.ok(select('#agentBody').textContent.includes('方向：父 → 子'),'visible parent->child direction legend')

  // Pinning never bypasses active filter! Pin agent-sub, then switch filter to 'failed' -> pinned agent-sub MUST disappear
  click(op('agent-view','cards'))
  click(op('agent-pin','agent-sub'))
  click(op('agent-filter','failed'))
  assert.equal(select('#agentCount').textContent,'1 / 3 个会话')
  assert.ok(!select('#agentBody').textContent.includes('子任务助手'),'pinned agent does not bypass active state filter')

  // Search AND state intersect + distinct no-match UI with clear-filters button
  select('#agentQuery').value='不存在的关键字'
  select('#agentQuery').dispatchEvent(new window.Event('input',{bubbles:true}))
  assert.ok(select('[data-empty-kind="no-match"]'),'distinct no-match state shown')
  assert.ok(select('[data-empty-kind="no-match"] '+op('agent-clear-filters')),'no-match offers clear-filters action')
  click('[data-empty-kind="no-match"] '+op('agent-clear-filters'))
  assert.equal(select('#agentCount').textContent,'3 / 3 个会话','clear-filters restores all agents')

  // Unknown filter matches only unknown-state agent
  click(op('agent-filter','unknown'))
  assert.equal(select('#agentCount').textContent,'1 / 3 个会话')
  click(op('agent-clear-filters'))

  // Provider filter
  select('#agentProvider').value='claude'
  select('#agentProvider').dispatchEvent(new window.Event('change',{bubbles:true}))
  assert.ok(select('#agentCount').textContent.startsWith('1 /'))
  select('#agentProvider').value=''
  select('#agentProvider').dispatchEvent(new window.Event('change',{bubbles:true}))

  // Selected agent ID preserved across view switches AND refreshes
  click(op('agent-view','cards'))
  click('.agent-card[data-agent-id="agent-main"] .agent-card-main')
  click(op('close'))
  click(op('agent-view','tree'))
  assert.ok(select('.row.is-selected[data-agent-id="agent-main"]'),'selected agent preserved in tree view')
  click(op('agent-view','graph'))
  assert.ok(select('.g-node.selected[data-node-kind="agent"]'),'selected agent preserved in graph view')
  click('#refresh')
  await settle()
  assert.ok(select('.g-node.selected[data-node-kind="agent"]'),'selected agent preserved across refresh')

  // Switch to Pure-SVG Relationship Graph checks
  const svg=select('.rel-graph')
  assert.ok(svg,'pure inline SVG relationship graph rendered')
  const graphNodes=selectAll('.g-node[data-graph-node]')
  assert.ok(graphNodes.length>=5,'coordinator + main + sub + orphan + tasks rendered')
  assert.ok(selectAll('.g-edge[data-inferred="true"]').length>=1,'inferred task edge marked dashed')
  // B8: Bypass edge (main col 1 -> task col 3 across subagent col 2) is routed via bypass lane
  assert.ok(selectAll('.g-edge[data-bypass="true"]').length>=1,'B8: bypass edge routed around intermediate child column')

  // B5: Privacy sentinel check on graph DOM (no private paths, raw session IDs, or task results in text OR attributes!)
  const graphText=select('#agentBody').innerHTML
  for(const sentinel of ['PRIVATE_SESSION','SENSITIVE_RESULT_BODY','C:/private','agent-main','agent-sub']){
    assert.ok(!graphText.includes(sentinel),'B5: graph leaked sentinel or raw ID into SVG DOM: '+sentinel)
  }

  // Click node highlights connected edges and opens detail sheet; Esc closes & restores focus
  const mainNode=select('.g-node.selected[data-node-kind="agent"]')
  assert.ok(mainNode)
  assert.equal(mainNode.getAttribute('tabindex'),'0')
  mainNode.focus()
  mainNode.dispatchEvent(new window.KeyboardEvent('keydown',{key:'Enter',bubbles:true}))
  assert.equal(select('#sheet').open,true)
  assert.equal(select('#heading').textContent,'主执行会话')
  assert.ok(select('#sheet').textContent.includes('gpt-5-codex'))
  assert.ok(selectAll('.g-edge.active').length>=2,'connected edges highlighted')
  select('#sheet').dispatchEvent(new window.Event('cancel',{cancelable:true}))
  assert.equal(select('#sheet').open,false)
  assert.equal(doc.activeElement,mainNode,'Esc restored focus to triggering graph node')

  // Space opens coordinator node detail sheet
  const coordNode=select('.g-node[data-node-kind="coordinator"]')
  assert.ok(coordNode)
  coordNode.dispatchEvent(new window.KeyboardEvent('keydown',{key:' ',bubbles:true}))
  assert.equal(select('#sheet').open,true)
  assert.equal(select('#heading').textContent,'ChatGpt')
  assert.ok(select('#sheet').textContent.includes('通用工作助手'))
  click(op('close'))

  // Compact scaling toggle
  click(op('graph-compact'))
  assert.ok(select(op('graph-compact')).textContent.includes('标准'))
  click(op('graph-compact'))

  // Cycle safety (self-loop, 2-node cycle, 3-node deep cycle, duplicate parent pointers, same-name different-ID) + geometric non-overlap check
  const cyclicAgents=makeCyclicAgentsFixture()
  // Inject duplicate ID (must dedup), two agents with SAME name/DIFFERENT IDs, a long CJK title, a wide-Latin title,
  // path-bearing state/source/reason/single-word stage sentinel, and stale liveness
  cyclicAgents.push({...cyclicAgents[0]})
  cyclicAgents.push({id:'same-name-1',parent:'',name:'同名会话',provider:'codex',state:'idle',session:'s-sn1',workspace:'w1',updated:Date.now()-9000,job:''})
  cyclicAgents.push({id:'same-name-2',parent:'',name:'同名会话',provider:'codex',state:'idle',session:'s-sn2',workspace:'w1',updated:Date.now()-9500,job:''})
  cyclicAgents.push({
    id:'stale-and-path',parent:'ext-leak-parent',name:'超长中文智能体会话标题验证截断宽度不会溢出节点边界',provider:'codex',
    state:'working',session:'raw_sess_secret_999',workspace:'w1',updated:Date.now()-4000,
    liveness:'live',livenessObservedAt:Date.now()-3600000,livenessSource:'C:/qa/SOURCE_LEAK',
    stage:'STAGE_DETAIL_SENTINEL',
    attention:{requiresAction:true,categories:['attention'],reason:'日志在/home/qa/notes 与 “/home/qa/notes” 与 请看../secret 与 log_C:/qa/logs 与 log_/home/qa/notes 与 log_../secret 与 log_~/notes'},job:''
  })
  cyclicAgents.push({
    id:'wide-latin-leak',parent:'',name:'WWWWWWWWWWWWWWWWWWWWWWWW',provider:'codex',
    state:'/home/qa/STATE_LEAK',session:'raw_sess_secret_888',workspace:'w1',updated:Date.now()-4500,job:''
  })
  const cycSnap=makeDegradedSnapshot({
    project:third,
    agents:cyclicAgents,
    parents:[{id:'ext-leak-parent',name:'外部泄漏父节点',kind:'codex',state:'/home/qa/STATE_LEAK',paused:null}],
    bots:[{id:'bot-leak',name:'LeakBot',agent:'codex',kind:'codex',state:'/home/qa/STATE_LEAK',paused:null,specialty:''}],
    tasks:[{
      id:'task-leak',run:'r1',runName:'run',name:'log_/home/qa/notes',status:'/home/qa/STATE_LEAK',
      deps:[],ownerIds:[],agentId:'wide-latin-leak',space:'w1',spaceName:'main',historical:false,
      current:'d1',created:'2026-12-24',finished:'',result:'',coordinator:'',attempts:[{id:'d1',space:'w1',agent:'codex',model:'',state:'working'}]
    }],
    items:[],
    historyTruncated:false,
    workspaceListTruncated:true,
    modules:{orchestration:{ok:false,partial:true,updatedAt:Date.now()},history:{ok:true,partial:true,updatedAt:Date.now()}},
    trees:[{id:'w1',name:'main',branch:'main',main:true,path:'C:/r',state:'active',updated:Date.now(),terminals:0,bot:'LeakBot',git:null}]
  })
  cycSnap.stages=[]
  cycSnap.alerts=[]
  boardOverride=cycSnap
  const t0=Date.now()
  click('#refresh')
  await settle()
  assert.ok(Date.now()-t0<2000,'cyclic graph rendered within bounded time')
  // B7 + Cleanup (2): workspaceListTruncated does NOT claim 100-session cap!
  assert.ok(select('#notice').textContent.includes('编排：部分不可用'))
  assert.ok(!select('#view').textContent.includes('已触发 100 条/工作区上限'),'Cleanup 2: workspaceListTruncated does not falsely claim 100-session cap')
  assert.ok(select('#view').textContent.includes('工作区索引列表不完整'),'Cleanup 2: distinct workspace-list truncation notice shown')
  const cycNodes=selectAll('.g-node[data-graph-node]')
  const cycKeys=cycNodes.map(n=>n.getAttribute('data-graph-node'))
  assert.equal(new Set(cycKeys).size,cycKeys.length,'zero duplicate graph nodes')
  assert.equal(selectAll('.g-node[data-node-kind="agent"]').length,12,'all 12 unique agents present (including 2 same-name/different-ID nodes)')
  const sameNameTitles=cycNodes.filter(n=>n.querySelector('.g-node-title')?.textContent==='同名会话')
  assert.equal(sameNameTitles.length,2,'same-name different-ID never merged')
  assert.ok(selectAll('.g-edge[data-cycle="true"]').length>=3,'self-loop, 2-cycle, deep-cycle broken as dashed cycle edges')
  assert.ok(select('#agentBody').textContent.includes('父节点缺失'),'missing-parent warning badge shown')
  // F1a + F1b: ALL 4 node kinds (external coordinator, bot, agent, task) scrub /home/qa/STATE_LEAK and underscore Unix/traversal/home paths!
  const cycSvgHtml=select('#agentBody').innerHTML
  for(const leak of ['/home/qa/notes','../secret','log_C:/qa/logs','log_/home/qa/notes','log_../secret','log_~/notes','C:/qa/SOURCE_LEAK','/home/qa/STATE_LEAK','STAGE_DETAIL_SENTINEL','raw_sess_secret_999','raw_sess_secret_888']){
    assert.ok(!cycSvgHtml.includes(leak),'F1: graph SVG leaked across 4 node kinds: '+leak)
  }
  // Cleanup (1): coordinator/bot modal with paused:null renders 未知 (not 否!)
  const leakCoordNode=select('.g-node[data-node-kind="coordinator"]')
  assert.ok(leakCoordNode)
  leakCoordNode.dispatchEvent(new window.KeyboardEvent('keydown',{key:'Enter',bubbles:true}))
  assert.equal(select('#sheet').open,true)
  assert.ok(select('#sheet').textContent.includes('暂停未知'),'Cleanup 1: paused=null renders 未知 instead of 否')
  click(op('close'))
  // B8 + Polish 4: CJK and wide-Latin titles truncated cleanly inside 192px node box
  const cjkTitleEl=cycNodes.map(n=>n.querySelector('.g-node-title')?.textContent||'').find(t=>t.startsWith('超长中文'))
  assert.ok(cjkTitleEl&&cjkTitleEl.length<=12&&cjkTitleEl.endsWith('…'),'B8: long CJK title truncated cleanly: '+cjkTitleEl)
  const wideLatinEl=cycNodes.map(n=>n.querySelector('.g-node-title')?.textContent||'').find(t=>t.startsWith('WWW'))
  assert.ok(wideLatinEl&&wideLatinEl.length<=14&&wideLatinEl.endsWith('…'),'Polish 4: wide Latin W title truncated cleanly: '+wideLatinEl)

  // B6: Stale liveness=live does NOT match 运行中 filter, and missing stateStartedAt does NOT fabricate 停留
  click(op('agent-filter','live'))
  assert.ok(!select('#agentBody').textContent.includes('超长中文'),'B6: stale liveness=live excluded from 运行中')
  click(op('agent-clear-filters'))

  // Verify zero bounding-box overlap between every pair of graph nodes
  const rects=cycNodes.map(n=>{
    const m=n.getAttribute('transform').match(/translate\(([\d.]+),([\d.]+)\)/)
    const box=n.querySelector('.g-node-box')
    return {key:n.getAttribute('data-graph-node'),x:Number(m[1]),y:Number(m[2]),w:Number(box.getAttribute('width')),h:Number(box.getAttribute('height'))}
  })
  for(let i=0;i<rects.length;i++){
    for(let j=i+1;j<rects.length;j++){
      const a=rects[i], b=rects[j]
      const overlap=a.x<b.x+b.w && a.x+a.w>b.x && a.y<b.y+b.h && a.y+a.h>b.y
      assert.equal(overlap,false,`nodes overlap: ${a.key} and ${b.key}`)
    }
  }

  // Also test tree view with cycles (must not stack overflow, truncates back-edges, badges missing parent!)
  click(op('agent-view','tree'))
  assert.ok(select('#agentBody').textContent.includes('自环会话'))
  assert.ok(select('#agentBody').textContent.includes('双环甲'))
  assert.ok(select('#agentBody').textContent.includes('孤立会话'))
  assert.ok(select('#agentBody [data-cycle-truncated="true"]'),'hierarchy view truncates cycle back-edges')
  assert.ok(select('#agentBody').textContent.includes('父节点缺失'),'hierarchy view badges missing parent')

  // Polish: when BOTH historyTruncated AND workspaceListTruncated are true, panel shows BOTH warnings
  const bothTruncSnap=makeDegradedSnapshot({
    project:third,
    historyTruncated:true,
    workspaceListTruncated:true,
    agents:makeLargeGraphAgents(75),
    parents:[{id:'ext-coord',name:'大项目协调者'}],
    tasks:[],items:[],
    trees:[{id:'w1',name:'main',branch:'main',main:true,path:'C:/r',state:'active',updated:Date.now(),terminals:0,git:null}]
  })
  bothTruncSnap.stages=[]
  bothTruncSnap.alerts=[]
  boardOverride=bothTruncSnap
  click('#refresh')
  await settle()
  assert.ok(select('#view').textContent.includes('100 条/工作区上限'),'both-truncated shows 100-session cap warning')
  assert.ok(select('#view').textContent.includes('工作区索引列表不完整'),'both-truncated ALSO shows workspace-list truncation warning')
  click(op('agent-view','graph'))
  assert.ok(select('.graph-cap'),'large graph cap banner shown')
  assert.equal(selectAll('.g-node[data-node-kind="agent"]').length,48,'capped to 48 agents')
  click(op('graph-expand'))
  assert.equal(selectAll('.g-node[data-node-kind="agent"]').length,75,'expand all shows all 75 agents')

  // B8: Responsive, contrast, sticky offset & accessibility CSS contract checks
  assert.ok(css.includes('overflow-x:hidden')&&css.includes('overflow-x:clip')&&css.includes('max-width:min(1140px,100%)'),'320px page wrapper no horizontal overflow')
  assert.ok(css.includes('top:var(--header-h,136px)'),'B8: dynamic sticky header offset')
  assert.ok(!css.includes('.auxiliary {opacity:')&&!css.includes('.g-node.dimmed {opacity:'),'B8: no low-opacity washout on text contrast')
  assert.ok(css.includes('@media (max-width:420px)')&&css.includes('white-space:normal'),'B8: 320px badge wrapping prevents title crush')
  assert.ok(css.includes('.graph-scroll')&&css.includes('overflow-x:auto'),'graph horizontal scroll container')
  assert.ok(css.includes('.g-node:focus-visible'),'visible keyboard focus ring on graph nodes')
  assert.ok(css.includes('.sub.capped')&&css.includes('@media (max-width:500px)'),'narrow viewport indent cap')
  assert.ok(css.includes('@media (max-width:350px)')&&css.includes('@media (min-width:680px)'),'responsive breakpoints cover 320-1440px')
  console.log('通过 · v0.3 B4-B8 全部回归（防错位、图脱敏、诚实连接、三视图一致性、焦点恢复、无遮挡绕线、对比度与 320px）')

  const sampleSession={source:'group-chat',provider:'codex',workspace:'',updated:Date.now(),state:'working'}
  boardOverride={...empty,project:third,updated:Date.now(),stages:[],alerts:[],agents:[
    {...sampleSession,id:'hist',name:'过去的会话',historyOnly:true,state:'unknown'},
    {...sampleSession,id:'none',name:'没有观测',liveness:'unknown'},
    {...sampleSession,id:'stale',name:'状态甲',liveness:'stale'},
    {...sampleSession,id:'exit',name:'状态乙',state:'done',liveness:'exited'},
    {...sampleSession,id:'old',name:'状态丙',updated:Date.now()-3600000}
  ]}
  click('#refresh')
  await settle()
  for(const mode of ['cards','graph','tree']){
    click(op('agent-view',mode))
    const body=select('#agentBody')
    assert.match(body.textContent,/历史会话/)
    assert.doesNotMatch(body.innerHTML,/当前状态未知|无心跳数据|连接: 未知|工作状态: 未知|[?？] 未知|连接: 在线/)
    for(const signal of ['待确认（失联）','待确认（久未更新）','已退出'])assert.ok(body.innerHTML.includes(signal),mode+' retains '+signal)
  }
  click(op('agent','hist'))
  assert.match(select('#sheet').textContent,/历史会话/)
  assert.match(select('#sheet').textContent,/智能体codex/)
  assert.doesNotMatch(select('#sheet').textContent,/当前状态未知|无心跳数据|工作状态|连接\/活跃观测|当前工作|状态停留|父会话|未记录|未关联任务/)
  click(op('close'))
  click(op('agent','stale'))
  assert.match(select('#sheet').textContent,/连接\/活跃观测待确认（失联）/)
  click(op('close'))
  console.log('通过 · 三视图和详情隐藏空状态，保留历史会话、失联、久未更新与退出提示')

  const png='data:image/png;base64,'
  const red=png+'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGP4z8AAAAMBAQDJ/pLvAAAAAElFTkSuQmCC'
  const blue=png+'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGNgYPgPAAEDAQAIicLsAAAAAElFTkSuQmCC'
  const avatars=new Map([['first-bot',red],['second-bot',blue]])
  const avatarCalls=[]
  window.orca.plugin.request=async(method,body)=>{
    if(method!=='avatar') return origReq(method,body)
    avatarCalls.push(body.botId)
    return avatars.get(body.botId)??{reason:'missing'}
  }
  const session={name:'同名会话',state:'done',provider:'codex',model:'same-model',parent:''}
  boardOverride={...empty,project:third,updated:Date.now(),stages:[],alerts:[],
    bots:[{id:'first-bot',name:'甲',agent:'codex'},{id:'second-bot',name:'乙',agent:'codex'},{id:'missing-bot',name:'丙',agent:'codex'}],
    trees:[{id:'w1',name:'main',bot:'乙',botId:'first-bot'},{id:'w2',name:'other',bot:'甲'}],
    parents:[{id:'external-id',name:'甲'}],
    agents:[
      {...session,id:'a1',workspace:'w1'},
      {...session,id:'a2',workspace:'w1',botId:'second-bot'},
      {...session,id:'a3',workspace:'w2',name:'甲'},
      {...session,id:'a4',workspace:'w2',botId:'missing-bot'},
      {...session,id:'a5',workspace:'w2',parent:'external-id'}
    ]}
  click(op('agent-view','tree'))
  click('#refresh')
  await settle()
  const agentEl=id=>select('#agentBody [data-agent-id="'+id+'"]')
  for(const mode of ['tree','cards']){
    click(op('agent-view',mode))
    await settle()
    assert.equal(agentEl('a1').querySelector('img').src,red)
    assert.match(agentEl('a1').textContent,/工作区负责人 · 甲.*codex/)
    assert.equal(agentEl('a2').querySelector('img').src,blue)
    assert.match(agentEl('a2').textContent,/所属机器人 · 乙.*codex/)
    for(const id of ['a3','a4','a5']){
      assert.equal(agentEl(id).querySelector('img'),null)
      assert.ok(agentEl(id).querySelector('.stamp svg'))
    }
    const badImage=agentEl('a2').querySelector('img')
    badImage.dispatchEvent(new window.Event('error'))
    assert.equal(agentEl('a2').querySelector('img'),null)
    assert.ok(agentEl('a2').querySelector('.stamp:not(.loaded) svg'))
  }
  click(agentEl('a1').querySelector('.agent-card-main'))
  await settle()
  assert.equal(select('#sheet .dialog-top img').src,red)
  assert.ok(select('#sheet [data-avatar-note]').hidden)
  assert.match(select('#sheet').textContent,/工作区负责人甲.*codex/)
  click(op('close'))
  click(agentEl('a4').querySelector('.agent-card-main'))
  await settle()
  assert.match(select('#sheet [data-avatar-note]').textContent,/未找到头像文件/)
  assert.equal(select('#sheet [data-avatar-note]').hidden,false)
  click(op('close'))
  click(op('agent-view','graph'))
  await settle()
  const coord=select('.g-node[data-node-kind="coordinator"]:has(image)')
  assert.equal(coord.querySelector('image').getAttribute('href'),red)
  const graphAvatar=role=>selectAll('.g-node[data-node-kind="agent"]').find(n=>n.dataset.tip.includes(role))?.querySelector('image')
  assert.equal(graphAvatar('工作区负责人: 甲').getAttribute('href'),red)
  assert.equal(graphAvatar('所属机器人: 乙').getAttribute('href'),blue)
  assert.equal(selectAll('.g-node image').length,3)
  assert.doesNotMatch(select('.rel-graph').outerHTML,/first-bot|second-bot|missing-bot/)
  assert.ok(select('.g-edge[data-from="'+coord.dataset.graphNode+'"]'))
  coord.dispatchEvent(new window.KeyboardEvent('keydown',{key:'Enter',bubbles:true}))
  await settle()
  assert.equal(select('#heading').textContent,'甲')
  assert.equal(select('#sheet .dialog-top img').src,red)
  select('#sheet').dispatchEvent(new window.Event('cancel',{cancelable:true}))
  assert.equal(doc.activeElement,coord)
  assert.deepEqual(avatarCalls.sort(),['first-bot','missing-bot','second-bot'])
  avatars.set('first-bot',blue)
  avatars.delete('second-bot')
  click('#refresh')
  await settle()
  assert.equal(select('.g-node[data-node-kind="coordinator"] image').getAttribute('href'),blue)
  assert.equal(graphAvatar('工作区负责人: 甲').getAttribute('href'),blue)
  assert.equal(graphAvatar('所属机器人: 乙'),null)
  let finishLate
  avatars.set('first-bot',new Promise(r=>{finishLate=r}))
  click('#refresh')
  await settle()
  switchTo('a')
  await settle()
  finishLate(red)
  await settle()
  assert.equal(select('img, image'),null)
  console.log('通过 · 按 Bot ID 加载头像，区分协调方与执行器，三视图、详情、缺图、换图及跨项目迟到响应')

  const group=groupFixture()
  avatars.set('second-bot',blue)
  group.root.children.push({...group.child,id:'awaiting',state:'waiting'})
  boardOverride={...empty,...await group.read(),project:third,stages:[],alerts:[]}
  const [main,sub]=boardOverride.agents
  switchTo(third.id)
  await settle()
  click(op('goto','agent'))
  click(op('agent-filter','live'))
  for(const mode of ['cards','tree','graph']){
    click(op('agent-view',mode))
    await settle()
    const hits=selectAll('#agentBody [data-matched="true"]')
    assert.equal(hits.length,3)
    assert.equal(select('#agentCount').textContent,'3 / 4 个会话')
    assert.ok(hits.every(row=>row.textContent.includes('群聊关联 · 乙')))
    assert.doesNotMatch(select('#agentBody').innerHTML,/private|bot-group-member/)
    if(mode==='graph'){
      assert.ok(hits.every(row=>row.querySelector('image').getAttribute('href')===blue))
      const gRoot=hits.find(row=>row.dataset.tip.startsWith('乙 ·'))
      assert.ok(gRoot)
      assert.doesNotMatch(select('#agentBody').innerHTML,/主会话 [a-f0-9]{6}|子智能体 [a-f0-9]{6}/)
      assert.equal(selectAll('.g-edge[data-from="'+gRoot.dataset.graphNode+'"]').length,2)
      assert.equal(select('.g-node[data-node-kind="coordinator"]'),null)
    }else{
      assert.ok(hits.every(row=>row.querySelector('img').src===blue))
      if(mode==='tree') assert.ok(agentEl(sub.id).closest('.sub'))
    }
  }
  click(op('agent-view','tree'))
  click(agentEl(sub.id))
  assert.match(select('#sheet').textContent,/群聊关联 · 乙/)
  assert.ok(select('#sheet '+op('agent',main.id)))
  assert.equal(select('#sheet [data-op="tree"]'),null)
  click(op('close'))
  click(op('agent-filter','attention'))
  assert.equal(selectAll('#agentBody [data-matched="true"]').length,1)
  assert.equal(selectAll('#agentBody [data-auxiliary="true"]').length,1)
  click(op('agent-filter','live'))
  group.root.children=[]
  boardOverride={...boardOverride,...await group.read()}
  click('#refresh')
  await settle()
  assert.equal(select('#agentCount').textContent,'1 / 1 个会话')
  switchTo('a')
  await settle()
  click(op('goto','agent'))
  assert.doesNotMatch(select('#agentBody').textContent,/群聊关联/)
  console.log('通过 · 关联群聊的三视图、运行中/需关注筛选、父子链接、头像、结束刷新与切项目')
  avatars.set('first-bot',red)
  const native={kind:'agent',id:'n',membership:'live',state:'working',observedAt:Date.now()}
  const root={paneKey:'root',agentType:'codex',state:'working',subagentObservation:'live',displayName:'项目主会话',
    children:[native,{paneKey:'pane',displayName:'项目子会话',children:[{paneKey:'nested',displayName:'二级子会话'}]},
      {paneKey:'own',botId:'second-bot',displayName:'有归属'},{paneKey:'invalid',botId:'missing',displayName:'未登记'}]}
  const snapshot=(kind)=>{
    const tree={id:'w',name:'工作区',...(kind==='workspace'?{botId:'first-bot'}:{})}
    const parent={...root,...(kind==='owner'?{botId:'first-bot'}:{}),...(kind==='coordinator'?{parentPaneKey:'p'}:{})}
    const agents=normalizeAgents([parent,{paneKey:'cycle',agentType:'codex',parentPaneKey:'loop'},
      {paneKey:'loop',agentType:'codex',parentPaneKey:'cycle'}],tree.id)
    const peopleMeta=new Map()
    if(kind==='owner-late')peopleMeta.set('root',{botId:'first-bot'})
    if(kind==='coordinator')peopleMeta.set('p',{botId:'first-bot'})
    const linked=linkBoard({project:third,spaces:[{...tree,agents}],assignments:[],tasks:[],gates:[],items:[],people:new Map(),peopleMeta,
      runs:new Map(),bots:[{id:'first-bot',name:'同名'},{id:'second-bot',name:'同名'}]})
    return {...empty,...linked,trees:[tree],project:third,stages:[],alerts:[]}
  }
  boardOverride=snapshot('workspace')
  switchTo(third.id)
  await settle()
  click(op('goto','agent'))
  for(const [kind,label] of [['workspace','工作区负责人'],['owner','来自主会话'],['coordinator','协调方'],['owner-late','来自主会话'],['none','']]){
    boardOverride=snapshot(kind)
    const observed=boardOverride.agents.find(a=>a.name.startsWith('子智能体 '))
    click('#refresh')
    await settle()
    for(const mode of ['tree','cards','graph']){
      click(op('agent-view',mode))
      await settle()
      if(mode==='graph'){
        for(const a of [observed,...boardOverride.agents.filter(a=>['pane','nested','own'].includes(a.id))]){
          const node=selectAll('.g-node[data-node-kind="agent"]').find(n=>n.dataset.tip.startsWith(a.name+' ·'))
          assert.equal(node.querySelector('image')?.getAttribute('href'),a.id==='own'?blue:label?red:undefined)
        }
        continue
      }
      for(const id of [observed.id,'pane','nested']){
        assert.equal(agentEl(id).querySelector('img')?.src,label?red:undefined)
        if(label)assert.ok(agentEl(id).textContent.includes(label+' · 同名'))
      }
      assert.equal(agentEl('own').querySelector('img').src,blue)
      for(const id of ['invalid','loop','cycle'])assert.equal(agentEl(id).querySelector('img'),null)
      click(mode==='cards'?agentEl('pane').querySelector('.agent-card-main'):agentEl('pane'))
      await settle()
      assert.equal(select('#sheet .dialog-top img')?.src,label?red:undefined)
      if(label)assert.ok(select('#sheet').textContent.includes(label))
      click(op('close'))
    }
  }
  switchTo('a')
  await settle()
  click(op('goto','agent'))
  assert.equal(select('#agentBody .stamp img, #agentBody .g-avatar image'),null)
  console.log('通过 · 项目原生子智能体与嵌套子会话按父链显示头像，同名、独立身份、缺失、循环、换项目不串图')
  const NativeDate=window.Date
  let instant=new NativeDate(2026,2,8,23,59,58).getTime()
  window.Date=class extends NativeDate{
    constructor(...args){super(...(args.length?args:[instant]))}
    static now(){return instant}
  }
  const demo=calendarFixture(new NativeDate(instant))
  // UTC SQL + offset-bearing ISO may describe different local days, independent of host time zone.
  const overnight=demo.tasks.find(t=>t.id==='overnight')
  overnight.created=new NativeDate(overnight.created).toISOString().slice(0,19).replace('T',' ')
  demo.tasks.unshift({...overnight,id:'bad',created:'2026-02-31 12:00:00',finished:'',ownerIds:[]})
  for(const [id,created] of [['short-zone','2025-12-25 11:00:00+0800'],['long-zone','2025-12-25 11:00:00+08:00'],
    ['unlocal','2026-03-08T11:00:00'],['leap','2024-02-29T12:00:00Z']]){
    demo.tasks.unshift({...overnight,id,created,finished:'',ownerIds:[]})
  }
  demo.layout.groups.push({...demo.layout.groups[0],id:'local-invalid',due:'2026-02-31'})
  demo.stages=makeStages(demo.items,demo.tasks,demo.layout)
  // Only the browser clock is stubbed. Supply the single past-due record for this snapshot.
  demo.alerts=alerts(demo,[]).concat([
    {op:'stage',kind:'overdue',id:'local-late',tone:'warn',summary:'跟进未完成的复核'},
    {op:'task',kind:'blocked',id:'work',tone:'warn',summary:'整理验收记录'},
    {op:'tree',kind:'dirty',id:'demo-main',tone:'neutral',summary:'未提交修改'},
    {op:'tree',kind:'dirty',id:'demo-main',tone:'neutral',summary:'未提交修改'},
    {op:'tree',kind:'ahead',id:'demo-main',tone:'neutral',summary:'独有提交'}
  ])
  demo.stages.find(s=>s.id==='closed').due='2026-01-02'
  boardOverride={...demo,project}
  projects=[project,second]
  click('#refresh')
  await settle()
  click('nav '+op('goto','home'))
  const inView=(kind,id)=>select('#view .dated'+op(kind,id))
  const when=(kind,id)=>inView(kind,id).querySelector('.event-line').textContent
  assert.equal(select('.focus-band h2').textContent,'全部待办 3')
  assert.equal(select('.focus-split').textContent,'其中待拍板 1、其余待跟进 2')
  click('.focus-go')
  assert.equal(selectAll('.todo-row').length,3)
  assert.equal(selectAll('.todo-row'+op('task','work')).length,1)
  assert.match(select('.todo-row'+op('task','work')).textContent,/整理验收记录/)
  assert.equal(select('.todo-row'+op('tree','demo-main')),null)
  click('nav '+op('goto','home'))
  assert.ok(select('.focus-box').textContent.includes('确认本轮验收范围'))
  assert.ok(select('.dispatch-summary').textContent.includes('发布'))
  assert.equal(when('stage','closed'),'昨天 16:20 创建·今天 09:10 完成')
  assert.equal(when('task','overnight'),'昨天 16:20 创建·今天 09:10 完成')
  assert.equal(when('stage','active'),'昨天 14:31 创建·今天 10:05 更新')
  assert.equal(when('stage','legacy'),'创建时间未记录·昨天 18:10 更新')
  assert.equal(when('stage','local-due'),'2025/12/18 09:15 创建')
  assert.equal(inView('stage','local-due').querySelector('.due-line').textContent,'截止 2026-03-09')
  const dueCue=id=>inView('stage',id).querySelector('.due-badge')?.textContent
  const cueTone=id=>inView('stage',id).querySelector('.due-badge')?.dataset.tone
  assert.equal(cueTone('local-due'),'soon')
  assert.equal(cueTone('local-today'),'soon')
  assert.equal(cueTone('local-late'),'late')
  assert.equal(dueCue('local-due'),'明天截止')
  assert.equal(dueCue('local-today'),'今天截止')
  assert.equal(dueCue('local-late'),'已逾期')
  assert.equal(dueCue('local-done'),undefined)
  assert.equal(dueCue('closed'),undefined)
  assert.match(inView('stage','closed').textContent,/截止 2026-01-02/)
  assert.equal(inView('stage','local-invalid').querySelector('.due-line'),null)
  assert.doesNotMatch(inView('stage','closed').textContent,/已验收/)
  click(inView('stage','local-due'))
  assert.equal(select('#sheet .due-badge').textContent,'明天截止')
  const original=instant
  instant=new NativeDate(2026,2,9,0,0,3).getTime()
  doc.dispatchEvent(new window.Event('visibilitychange'))
  assert.equal(select('#sheet .due-badge').textContent,'今天截止')
  assert.equal(dueCue('local-today'),'已逾期')
  assert.equal(cueTone('local-today'),'late')
  instant=original
  click('#sheet '+op('close'))
  click(inView('stage','closed'))
  assert.match(select('#sheet').textContent,/2026\/03\/07 16:20:00/)
  assert.match(select('#sheet').textContent,/2026\/03\/08 09:10:00/)
  click('#sheet '+op('close'))
  click(inView('task','overnight'))
  const resultText=select('#sheet').textContent
  assert.doesNotMatch(resultText,/任务状态/)
  assert.equal(selectAll('#sheet .badge').length,1)
  assert.ok(resultText.indexOf('示例结论')>=0&&resultText.indexOf('示例结论')<resultText.indexOf('任务 ID'))
  assert.ok(select('#sheet '+op('stage','closed')))
  click('#sheet '+op('close'))
  click('nav '+op('goto','stage'))
  const fold=select('details.completed-group')
  click(fold.querySelector('summary'))
  await new Promise(r=>setTimeout(r,0))
  click('#refresh')
  await settle()
  assert.equal(select('details.completed-group').open,false)
  click('nav '+op('goto','task'))
  assert.equal(when('task','overnight'),'昨天 16:20 创建·今天 09:10 完成')
  assert.equal(when('task','same'),'今天 09:15 创建·09:35 完成')
  assert.equal(when('task','unknown'),'创建时间未记录·昨天 18:10 更新')
  assert.equal(when('task','bad'),'创建时间未记录·完成时间未记录')
  for(const id of ['short-zone','long-zone']){
    assert.equal(inView('task',id).querySelector('time').dateTime,'2025-12-25T03:00:00.000Z')
  }
  assert.match(when('task','unlocal'),/今天 11:00 创建/)
  assert.equal(inView('task','leap').querySelector('time').dateTime,'2024-02-29T12:00:00.000Z')
  assert.match(when('task','previous'),/2025\/12\/18/)
  instant=new NativeDate(2026,2,9,0,0,3).getTime()
  doc.dispatchEvent(new window.Event('visibilitychange'))
  assert.equal(when('task','overnight'),'03/07 16:20 创建·昨天 09:10 完成')
  instant=original
  click('nav '+op('goto','agent'))
  click(op('agent-filter','all'))
  for(const mode of ['tree','cards','graph']){
    click(op('agent-view',mode))
    const body=select('#agentBody').textContent
    assert.match(body,/更新 今天 10:10/)
    assert.match(body,/更新 昨天 16:20/)
    assert.match(body,/更新 2025\/12\/18 09:15/)
  }
  assert.equal(select('#agentBody').textContent.split('方向：父 → 子').length-1,1)
  instant=new NativeDate(2026,2,9,0,0,3).getTime()
  doc.dispatchEvent(new window.Event('visibilitychange'))
  assert.match(select('.rel-graph').textContent,/更新 昨天 10:10/)
  instant=original
  click('nav '+op('goto','task'))
  const setValue=(id,value,evt='change')=>{
    select('#'+id).value=value
    select('#'+id).dispatchEvent(new window.Event(evt,{bubbles:true}))
  }
  const shown=()=>selectAll('#rows [data-op=task]').map(b=>b.dataset.id).sort()
  setValue('query','今天','input')
  assert.deepEqual(shown(),['same','unlocal','work'])
  setValue('basis','finished')
  assert.deepEqual(shown(),['overnight','same'])
  setValue('query','今天 跨日','input')
  assert.equal(shown().length,0)
  setValue('query','今天 归属','input')
  assert.deepEqual(shown(),['overnight'])
  click(op('filter','live'))
  assert.equal(shown().length,0)
  click(op('clear-search'))
  assert.equal(select('#basis').value,'created')
  setValue('range','yesterday')
  assert.deepEqual(shown(),['overnight'])
  setValue('range','week')
  assert.deepEqual(shown(),['overnight','same','unlocal','work'])
  setValue('range','custom')
  setValue('date-start','2026-03-08')
  setValue('date-end','2026-03-07')
  assert.match(select('#date-note').textContent,/晚于/)
  assert.equal(shown().length,0)
  setValue('date-start','2026-03-07')
  assert.deepEqual(shown(),['overnight'])
  setValue('date-end','2026-03-08')
  assert.deepEqual(shown(),['overnight','same','unlocal','work'])
  setValue('range','today')
  instant=+new NativeDate(2026,2,9,0,0,1)
  doc.dispatchEvent(new window.Event('visibilitychange'))
  assert.deepEqual(shown(),[])
  setValue('query','昨天','input')
  setValue('range','all')
  assert.deepEqual(shown(),['same','unlocal','work'])
  console.log('通过 · 创建和完成日期、今天昨天搜索、本地近七日、跨日重算、状态交集、自定义、清空')

  instant=original
  const sample=calendarFixture(new NativeDate(original))
  const adapter=demoSources(sample)
  let delayedLookup
  const previousApi=window.orca.plugin.request
  window.orca.plugin.request=async(method,body)=>{
    if(method==='findLinks'){
      if(body.lookup==='301')return new Promise(resolve=>{delayedLookup=resolve})
      return {choices:adapter.options(body.lookup)}
    }
    if(method==='link'){assert.equal(body.id,'a');return adapter.change(body)}
    if(method==='board'&&body.id==='a'){
      const row=adapter.read(),stages=makeStages(row.items,row.tasks,row.layout)
      return {...row,project,stages,alerts:alerts(row,stages)}
    }
    return previousApi(method,body)
  }
  click('#refresh')
  await settle()
  click('nav '+op('goto','home'))
  assert.match(select('.version-notes').textContent,/领先上游 3/)
  assert.doesNotMatch(select('.focus-box').textContent,/领先上游/)
  assert.match(inView('stage','local-shifted').textContent,/已延期.*距截止 2 天/)
  assert.equal(cueTone('local-shifted'),'later')
  instant=+new NativeDate(2026,2,9,0,0,1)
  doc.dispatchEvent(new window.Event('visibilitychange'))
  assert.equal(cueTone('local-shifted'),'soon')
  assert.equal(dueCue('local-shifted'),'明天截止')
  instant=original
  doc.dispatchEvent(new window.Event('visibilitychange'))
  click('.quick-grid '+op('overview','delivered'))
  assert.match(select('#sheet').textContent,/智能体协作视图/)
  click('#sheet '+op('close'))
  click(op('links'))
  setValue('item-number','301','input')
  click(op('lookup','item'))
  switchTo('b')
  await settle()
  delayedLookup({choices:[{label:'过期结果',key:'item-7'}]})
  await settle()
  assert.equal(select('#sheet').open,false)
  assert.doesNotMatch(doc.body.textContent,/过期结果/)
  switchTo('a')
  await settle()
  click(op('links'))
  setValue('item-number','207','input')
  click(op('lookup','item'))
  await settle()
  click(op('add-link'))
  await settle()
  assert.match(select('#view').textContent,/补录示例/)
  click(op('links'))
  click(op('remove-link'))
  assert.match(select('#sheet').textContent,/不删除原群聊或原事项/)
  assert.equal(adapter.read().links.length,1)
  click(op('confirm-remove-link'))
  await settle()
  assert.doesNotMatch(select('#view').textContent,/补录示例/)
  click('nav '+op('goto','task'))
  click(inView('task','long'))
  assert.match(select('.body .audit-note').textContent,/34acf92.*bc42fe91.*版本不同.*待复核/)
  assert.equal(select('.body .original').open,false)
  assert.equal(select('.body em'),null)
  assert.match(select('.body .original').textContent,/<em>/)
  click(op('close'))
  console.log('通过 · 技术提示分流、顺延、项目交付、来源查询迟到、关联及二次解绑、巡检差异和纯文本原文')
  window.Date=NativeDate
  console.log('通过 · 日期合法性、时区偏移、截止语义、待办去重、会话节点与详情状态')
  console.log('通过 · 本地自然日、跨午夜、跨年、缺时间、结果优先、完成折叠与截止日')
}finally{
  window.close()
}
