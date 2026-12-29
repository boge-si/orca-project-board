// After the offline build: node --test tests/board85-qa/gates.mjs
// BOARD85_SOURCE selects the isolated product. Use the same browser env as browser.mjs.
// pending and open are evidenced by board71/board85-team and board59/board81-data.
// All other inputs below are synthetic counterexamples, not an Orca enum inventory.
import assert from 'node:assert/strict'
import {createRequire} from 'node:module'
import {join} from 'node:path'
import {test,after,before} from 'node:test'
import {pathToFileURL} from 'node:url'
import {bundle,root,host,input,now} from './host.mjs'

const load=name=>import(pathToFileURL(join(root,name)))
const {previewFixture}=await load('tests/fixtures/board71.mjs')
const {panelSnapshot,readStoredLayout}=await load('src/worker.ts')
await import(pathToFileURL(join(bundle,'board-data.js')))
const {chromium}=createRequire(import.meta.url)(process.env.PLAYWRIGHT_CORE||'playwright-core')
let browser
before(async()=>{
  browser=await chromium.launch({executablePath:process.env.CHROME_BIN,headless:true,args:['--disable-background-networking']})
})
after(()=>browser?.close())

const decisionIds=s=>s.alerts.filter(a=>a.kind==='decision').map(a=>a.op+'/'+a.id).sort()
const keys=s=>s.details.decisions.map(r=>[r.projectId,r.op,r.id,r.title].join('/')).sort()
const privateText=/SECRET85|请确认上线时段|bot-group-member-|sid85-|\/sample\/|\/home\/|[a-z]:[\\/]+users|DO_NOT_USE|PRIVATE|secret-pane|(?:red|blue)::/i
function checkProjection(board,snapshot){
  for(const s of [board,snapshot]){
    assert.doesNotMatch(JSON.stringify(s),privateText)
    for(const g of s.gates)assert.deepEqual(Object.keys(g).sort(),['state','task'])
  }
}

// Use the same anonymous folder and memory layout as preview85. Change only
// gate.state between runs. The ordinary task stays pending throughout.
async function acceptance(){
  const f=previewFixture({id:'acceptance',size:2,tasks:5,completed:4,count:0,unlinked:0})
  assert.equal(f.project.kind,'folder')
  f.project.name='版本验收'
  await f.organize({layout:f.state.layout,expectedRevision:0})
  const stored=await readStoredLayout(f.storage,f.project.id)
  const original=structuredClone(f.state.gates)
  return async state=>{
    f.state.gates=structuredClone(original)
    setState(f.state.gates,state)
    const raw=await f.board()
    const board=panelSnapshot(f.project,raw,stored,'',new Date(now))
    const snapshot=panelSnapshot(f.project,raw,stored,'preview',new Date(now))
    const row={projectId:f.project.id,projectName:f.project.name,snapshot,partial:snapshot.partial,error:''}
    const batch={projects:[row],updated:now,partial:row.partial}
    const request=async(op,args)=>{
      if(op==='projects')return {projects:[board.project],focused:''}
      if(op==='portfolio')return batch
      if(op==='board'&&args.id===f.project.id)return board
      if(op==='avatar')return {reason:'default'}
      throw Error('Unexpected preview action '+op)
    }
    return {raw,board,snapshot,batch,request}
  }
}

const settle=p=>p.evaluate(async()=>{
  for(let i=0;i<180;i++){
    await new Promise(requestAnimationFrame)
    if(!window.inflight&&!document.querySelector('#refresh:disabled')){
      await new Promise(requestAnimationFrame)
      if(!window.inflight)return
    }
  }
  throw Error('Panel did not settle')
})
async function open(t,request){
  const p=await browser.newPage({viewport:{width:1080,height:960},offline:true,serviceWorkers:'block',
    locale:'zh-CN',timezoneId:'Asia/Shanghai',reducedMotion:'reduce'})
  const errors=[]
  t.after(async()=>{await p.close();assert.deepEqual(errors,[])})
  p.setDefaultTimeout(3000)
  p.on('pageerror',e=>errors.push(e.message))
  await p.route('**/*',route=>{
    const url=route.request().url()
    if(url.startsWith(pathToFileURL(bundle).href+'/')||url.startsWith('data:'))return route.continue()
    errors.push('Unexpected request outside panel')
    return route.abort()
  })
  await p.clock.setFixedTime(new Date(now))
  await p.exposeFunction('read85',async(op,args)=>{
    try{return await request(op,args)}catch(e){errors.push(e.message);throw e}
  })
  await p.addInitScript(()=>{
    const prefs=new Map()
    window.inflight=0
    window.orca={storage:{get:async k=>prefs.get(k),set:async(k,v)=>prefs.set(k,v)},plugin:{
      async request(op,args={}){
        window.inflight++
        try{return await window.read85(op,args)}finally{window.inflight--}
      }
    }}
  })
  await p.goto(pathToFileURL(join(bundle,'panel.html')).href)
  await settle(p)
  return p
}

async function home(p,name){
  const card=p.locator('.ck-project:visible').filter({hasText:name})
  const badge=await card.locator('.ck-project-head .ck-tag:visible').innerText()
  const foot=await card.locator('.ck-project-foot:visible').innerText()
  const buttons=p.locator('.ck-decision')
  const rows=await buttons.locator('.ck-decision-text>span:visible').allInnerTexts()
  const count=await buttons.count()
  assert.deepEqual(await buttons.locator('strong:visible').allInnerTexts(),Array(count).fill('需你拍板 · '+name))
  if(!count)assert.doesNotMatch(badge+foot,/拍板/)
  assert.doesNotMatch(await p.content(),privateText)
  return {region:await p.locator('.ck-decisions').count(),buttons:count,
    titles:rows.map(s=>s.split(' · ').at(-1).trim()).sort(),badge:badge==='待拍板',
    count:Number(foot.match(/(\d+)\s*项待拍板/)?.[1]||0)}
}
function expectedHome(titles){
  return {region:Number(titles.length>0),buttons:titles.length,titles:[...titles].sort(),badge:titles.length>0,count:titles.length}
}

function setState(gates,value){
  if(value==='absent')gates.length=0
  else if(value==='missing')delete gates[0].state
  else gates[0].state=value
}
function projection(board,snapshot,batch){
  checkProjection(board,snapshot)
  const model=BoardData.build({...batch,now})
  const row=model.projects.find(p=>p.projectId===board.project.id)
  return {board:decisionIds(board),portfolio:decisionIds(snapshot),project:keys(row),all:keys(model),
    counts:[row.summary.decisions,model.summary.decisions]}
}
function expectedProjection(projectId,tasks){
  const alerts=tasks.map(([id])=>'task/'+id).sort()
  const rows=tasks.map(([id,title])=>[projectId,'task',id,title].join('/')).sort()
  return {board:alerts,portfolio:alerts,project:rows,all:rows,counts:[tasks.length,tasks.length]}
}

const sample=await acceptance()
for(const state of ['pending','open','blocked','failed','done','success','error','accepted',
  'working','waiting','resolved','closed','approved','rejected','canceled','cancelled',
  'unknown','future-gate-state','',null,'missing','absent']){
  test('G1 acceptance gate.state = '+JSON.stringify(state),async t=>{
    const positive=state==='pending'||state==='open'
    const tasks=positive?[['t4','确认上线时段']]:[]
    const {raw,board,snapshot,batch,request}=await sample(state)
    assert.equal(raw.tasks.find(t=>t.id==='t4').status,'pending')
    assert.deepEqual(raw.gates.map(g=>g.task),state==='absent'?[]:['t4'])
    if(positive)for(const s of [board,snapshot])assert.deepEqual(s.gates,[{task:'t4',state}])
    const panel=projection(board,snapshot,batch)
    const view=await home(await open(t,request),'版本验收')
    // Also exercise the registered worker, including the separate shallow
    // portfolio read and an unrelated project with the same local task ID.
    const d=input()
    setState(d.gates,state)
    const h=host(d)
    const {single,red,all}=await readHost(h)
    if(positive)for(const s of [single,red])assert.deepEqual(s.gates,[{task:'same',state}])
    const worker=projection(single,red,all)
    const actual={raw:decisionIds(raw),panel,view,worker}
    t.diagnostic(JSON.stringify(actual))
    assert.deepEqual(actual,{raw:positive?['task/t4']:[],panel:expectedProjection('acceptance',tasks),
      view:expectedHome(tasks.map(t=>t[1])),worker:expectedProjection('red',positive?[['same','红杉布局']]:[])})
  })
}

async function readHost(h){
  const single=await h.request('board',{id:'red'})
  const all=await BoardData.load(h.request,{force:true})
  const red=all.projects.find(p=>p.projectId==='red').snapshot
  const blue=all.projects.find(p=>p.projectId==='blue').snapshot
  assert.deepEqual(blue.gates,[])
  assert.deepEqual(blue.tasks.map(t=>[t.id,t.status]),[['same','blocked']])
  assert.ok(blue.alerts.some(a=>a.id==='same'&&a.kind==='blocked'))
  assert.doesNotMatch(JSON.stringify([single,all]),privateText)
  for(const s of [single,red]){
    assert.equal(s.dispatchCount,5)
    assert.deepEqual(s.agents.filter(a=>a.historyOnly).map(a=>a.botId),['bot85-f'])
  }
  const row=BoardData.build({...all,now}).projects.find(p=>p.projectId==='red')
  const {mainRecords,childRecords,dispatchDone,dispatchTotal}=row.summary
  assert.deepEqual([mainRecords,childRecords,dispatchDone,dispatchTotal],[3,3,2,4])
  assert.ok(h.calls.includes('orchestration gate-list'))
  assert.deepEqual([h.unexpected,h.writes],[[],[]])
  return {single,red,all}
}

async function refresh(p,h){
  const offset=h.calls.length
  await p.locator('#refresh').click()
  await settle(p)
  assert.ok(h.calls.slice(offset).includes('orchestration gate-list'),'refresh did not read gates')
}
async function follow(p,title,agentId){
  await p.locator('.ck-decision').filter({hasText:title}).click()
  await settle(p)
  assert.equal(await p.locator('#project').inputValue(),'red')
  if(agentId){
    const selected=p.locator('.bt-content [data-op=team-select][aria-pressed=true]')
    assert.equal(await selected.getAttribute('data-id'),agentId)
    assert.equal(await p.locator('.bt-detail dt').filter({hasText:'归属 Bot'}).locator('+ dd').innerText(),title)
  }else{
    assert.equal(await p.locator('#sheet[open] #heading').innerText(),title)
    await p.keyboard.press('Escape')
  }
  assert.doesNotMatch(await p.content(),privateText)
  await p.locator('#back-home').click()
  await settle(p)
}
async function observe(p,h){
  const view=await home(p,'红杉计划')
  const blue=p.locator('.ck-project').filter({hasText:'海蓝计划'})
  assert.doesNotMatch(await blue.innerText(),/拍板/)
  const {single,red,all}=await readHost(h)
  return {view,worker:projection(single,red,all)}
}
const expectedRed=tasks=>({view:expectedHome(tasks.map(t=>t[1])),worker:expectedProjection('red',tasks)})
const layout=['same','红杉布局'],review=['check','红杉复验']

for(const terminal of ['resolved','accepted']){
  test('G2 refresh pending → '+terminal+' with a second open request → none',async t=>{
    const d=input()
    d.gates.push({...d.gates[0],task_id:'check',state:'open'})
    const h=host(d)
    const p=await open(t,h.request)
    const before=await observe(p,h)
    await follow(p,layout[1])
    d.gates[0].state=terminal
    await refresh(p,h)
    const remaining=await observe(p,h)
    await follow(p,review[1])
    d.gates[1].state='closed'
    await refresh(p,h)
    const last=await observe(p,h)
    // Inspect the actual single-project task list even when the header is empty.
    await p.locator('.ck-project').filter({hasText:'红杉计划'}).click()
    await settle(p)
    await p.locator('#nav [data-id=task]').click()
    await settle(p)
    assert.equal(await p.locator('.task-notes').count(),1)
    const notes=await p.locator('.task-notes [data-op=task]').filter({hasText:'待拍板'}).allTextContents()
    assert.deepEqual([h.unexpected,h.writes],[[],[]])
    const actual={before,remaining,last,notes}
    t.diagnostic(JSON.stringify(actual))
    assert.deepEqual(actual,{before:expectedRed([layout,review]),remaining:expectedRed([review]),last:expectedRed([]),notes:[]})
  })
}

test('G3 ordinary pending, needs-you item, authorisation and input retain independent targets',async t=>{
  const d=input()
  d.gates.length=0
  const task=d.tasks.find(x=>x.row.dispatch_id==='pass-1').row
  task.status='pending'
  const attention=(id,category)=>{
    const a={requiresAction:false,categories:[category],reason:'SECRET85_ACTION'}
    d.workers.find(w=>w.dispatchId===id).projection={attention:a}
    return a
  }
  const ask=attention('pass-1','input_required'),approve=attention('pass-2','approval_needed')
  const h=host(d)
  const p=await open(t,h.request)
  const rows=[]
  async function check(wanted){
    const view=await home(p,'红杉计划')
    const {single,red,all}=await readHost(h)
    checkProjection(single,red)
    const model=BoardData.build({...all,now})
    const project=model.projects.find(p=>p.projectId==='red')
    const expected=wanted.map(([op,kind,title])=>[op,kind,title].join('/')).sort()
    const names=s=>s.alerts.filter(a=>a.op!=='tree').map(a=>[a.op,a.kind,a.summary].join('/')).sort()
    const details=s=>s.details.decisions.map(r=>[r.op,r.kind,r.title].join('/')).sort()
    for(const s of [single,red]){
      assert.equal(s.tasks.find(x=>x.id==='same').status,'pending')
      assert.deepEqual(s.gates,[])
      assert.deepEqual(names(s),expected)
    }
    for(const s of [model,project]){
      assert.equal(s.summary.decisions,wanted.length)
      assert.deepEqual(details(s),expected)
    }
    assert.deepEqual(view,expectedHome(wanted.map(w=>w[2])))
    rows.push(view.titles)
    return single
  }
  const item=['stage','needs-you','红杉交付'],auth=['agent','approval_needed','白桦'],entry=['agent','input_required','文竹']
  await check([])
  d.items[0].status='needs-you'
  delete d.items[0].closedAt
  ask.requiresAction=approve.requiresAction=true
  await refresh(p,h)
  await check([item,entry,auth])
  await follow(p,item[2])
  d.items[0].status='done'
  d.items[0].closedAt=now
  await refresh(p,h)
  const both=await check([entry,auth])
  const owner=(board,kind,botId)=>{
    const id=board.alerts.find(a=>a.op==='agent'&&a.kind===kind)?.id
    assert.equal(board.agents.find(a=>a.id===id)?.botId,botId)
    return id
  }
  await follow(p,auth[2],owner(both,'approval_needed','bot85-c'))
  approve.requiresAction=false
  await refresh(p,h)
  const single=await check([entry])
  await follow(p,entry[2],owner(single,'input_required','bot85-b'))
  ask.requiresAction=false
  await refresh(p,h)
  await check([])
  t.diagnostic(JSON.stringify(rows))
})

test('G4 one task with a gate, its alert and needs_you counts once, even with unrelated failed gate',async t=>{
  const d=input()
  d.tasks.find(x=>x.row.dispatch_id==='pass-1').row.status='needs_you'
  d.gates.push({...d.gates[0],task_id:'check',state:'failed'})
  const h=host(d)
  const p=await open(t,h.request)
  const before=await observe(p,h)
  await follow(p,layout[1])
  d.gates[0].state='resolved'
  await refresh(p,h)
  const remaining=await observe(p,h)
  const {single,red}=await readHost(h)
  for(const s of [single,red])assert.ok(s.alerts.some(a=>a.kind==='needs_you'&&a.op==='task'&&a.id==='same'))
  const expected=expectedRed([layout])
  const actual={before,remaining}
  t.diagnostic(JSON.stringify(actual))
  assert.deepEqual(actual,{before:expected,remaining:{view:expected.view,
    worker:{...expected.worker,board:[],portfolio:[]}}})
})
