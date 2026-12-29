// Playwright against the built panel, with an offline worker. Never connect to
// an installed plugin or the desktop clipboard. Keep the failure exit status.
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {mkdirSync,readFileSync,writeFileSync} from 'node:fs'
import {createHash} from 'node:crypto'
import {createRequire} from 'node:module'
import {join,resolve} from 'node:path'
import {pathToFileURL} from 'node:url'
import {bundle,fingerprint,host,manifest,now} from './board81-qa-fixture.mjs'
import {flows} from './board81-qa-flows.mjs'

const {chromium}=createRequire(import.meta.url)(process.env.PLAYWRIGHT_CORE||'playwright-core')
const [output,preview]=process.argv.slice(2)
if(!output||!preview)throw Error('node tests/board81-qa-browser.mjs dist/<new-dir> dist/<preview>/index.html')
const out=resolve(output), file=pathToFileURL(join(bundle,'panel.html')).href
const demo=pathToFileURL(resolve(preview)).href
mkdirSync(out)
const widths=[320,420,520,521,959,960,1180,1440]
const buttons=['home','agent','task','stage','tree']
const modes=['tree','graph','cards']
const nav=id=>'nav button[data-id="'+id+'"]'
const toggle=id=>'[data-op="agent-view"][data-id="'+id+'"]'
const row='.members [data-agent-id="qa-a-archive-7"]'
const hash=f=>createHash('sha256').update(readFileSync(f)).digest('hex')
const report={
  commit:execFileSync('git',['rev-parse','HEAD'],{encoding:'utf8'}).trim(),version:manifest.version,
  platform:process.platform,node:process.version,fixture:fingerprint,clock:new Date(now).toISOString(),
  inputs:Object.fromEntries(['panel.js','board.css','panel.html','src/worker.ts'].map(f=>[f,hash(join(bundle,f))])),
  preview:hash(resolve(preview)),timings:[],matrix:[],checks:[],errors:[]
}
for(const [path,digest] of Object.entries(report.inputs))assert.equal(digest,hash(path),'构建内容与工作树不一致 '+path)

// No mock of the UI or its reader. The gate holds a real response until a
// later project selection has rendered. Page clipboard writes remain in RAM.
function init(){
  const qa=window.qa={calls:[],pending:0,preferences:new Map(),copies:[],deny:true}
  Object.defineProperty(navigator,'clipboard',{value:{writeText:async text=>{
    if(qa.deny)throw new DOMException('QA_PRIVATE_CLIPBOARD','NotAllowedError')
    qa.copies.push(text)
  }}})
  document.execCommand=()=>false
  window.orca={
    storage:{get:async k=>qa.preferences.get(k),set:async(k,v)=>qa.preferences.set(k,v)},
    plugin:{request:async (op,args={})=>{
      qa.pending++
      qa.calls.push({op,id:args.id,force:args.force})
      try{
        if(qa.fail===op)throw Error('QA_PRIVATE_ERROR')
        const value=await window.qaRequest(op,args)
        const match=qa.hold===op||qa.hold==='portfolio'&&op.startsWith('portfolio')
        if(match&&(!qa.skip||!--qa.skip)){
          qa.hold=null
          await new Promise(resolve=>{qa.release=resolve})
        }
        if(op!=='avatar')return value
        const c=document.createElement('canvas')
        c.width=c.height=32
        const ctx=c.getContext('2d')
        ctx.fillStyle={'qa-bot-a':'#0a7064','qa-bot-b':'#9e3c0d','qa-bot-common':'#2166c2'}[args.botId]
        ctx.fillRect(0,0,32,32)
        return c.toDataURL()
      }finally{qa.pending--}
    }}
  }
  qa.tick=()=>new Promise(r=>requestAnimationFrame(r))
  qa.idle=async()=>{
    const start=performance.now()
    do{
      await qa.tick()
      if(performance.now()-start>8000)throw Error('Panel did not settle')
    }while(qa.pending||document.querySelector('#refresh:disabled'))
    await document.fonts.ready
    await Promise.all([...document.images].map(i=>i.decode()))
    await qa.tick()
  }
  document.addEventListener('DOMContentLoaded',()=>{
    document.documentElement.classList.toggle('dark',matchMedia('(prefers-color-scheme: dark)').matches)
  })
}

async function newPage(width,theme='light',options={}){
  const height=width===320?520:width<960?844:960
  const p=await browser.newPage({viewport:{width,height},colorScheme:theme,locale:'zh-CN',timezoneId:'Asia/Shanghai'})
  p.setDefaultTimeout(3200)
  p.on('pageerror',e=>report.errors.push(e.message.split('\n')[0]))
  await p.route('**/*',route=>{
    const url=route.request().url()
    if(url===demo||url.startsWith(pathToFileURL(bundle).href+'/')||url.startsWith('data:'))return route.continue()
    report.errors.push('Unexpected external request')
    return route.abort()
  })
  if(options.preview)return {p}
  const h=host(options)
  await p.clock.setFixedTime(new Date(now))
  await p.exposeFunction('qaRequest',(op,args)=>{
    if(op==='avatar'){h.calls.push('panel.avatar');return true}
    if(['share','organize','link'].includes(op))throw Error('Read-only flow requested '+op)
    return h.request(op,args)
  })
  await p.addInitScript(init)
  await p.goto(file)
  return {p,h}
}
const settle=p=>p.evaluate(()=>qa.idle())
function tally(calls){
  const counts={}
  for(const name of calls)counts[name]=(counts[name]||0)+1
  return Object.fromEntries(Object.entries(counts).sort())
}
function summary(samples){
  const values=[...samples].sort((a,b)=>a-b)
  return {median:values[Math.floor(values.length/2)],min:values[0],max:values.at(-1)}
}
async function benchmark(){
  for(let trial=0;trial<=7;trial++){
    const {p,h}=await newPage(1180)
    try{
      const record={}
      for(const phase of ['load','refresh']){
        const ms=await p.evaluate(async refresh=>{
          const start=refresh?performance.now():0
          if(refresh)document.getElementById('refresh').click()
          await qa.idle()
          return Math.round((performance.now()-start)*10)/10
        },phase==='refresh')
        const calls=h.calls.splice(0)
        record[phase]={ms,requests:tally(calls)}
        assert.equal(calls.filter(s=>s==='panel.board').length,1)
        assert.ok(!calls.includes('panel.portfolio'),'单项目提前读了汇总')
        assert.equal(await p.inputValue('#project'),'qa-a')
        assert.match(await p.innerText('#view'),/4\s*\/\s*5\b/)
        assert.deepEqual(h.unexpected,[])
      }
      if(trial)report.timings.push(record)
    }finally{await p.close()}
  }
  for(const phase of ['load','refresh']){
    const runs=report.timings.map(t=>t[phase])
    console.log(phase,summary(runs.map(x=>x.ms)),runs[0].requests)
  }
}

function landscape(){
  const select=s=>[...document.querySelectorAll(s)].filter(e=>e.checkVisibility()&&e.getClientRects().length)
  const nav=document.querySelector('nav').getBoundingClientRect()
  const main=document.getElementById('view').getBoundingClientRect()
  // The old vertical rail also touches the bottom edge. Use both axes.
  const side=nav.right<=main.left+1||nav.left>=main.right-1
  const position=side?'side':Math.abs(nav.bottom-innerHeight)<=1?'bottom':
    nav.top>=-1&&nav.bottom<=main.top+1?'top':'other'
  const clickable=e=>{
    const b=e.getBoundingClientRect()
    return e.contains(document.elementFromPoint(b.x+b.width/2,b.y+b.height/2))
  }
  const tabs=select('nav button')
  const overflow=[document.documentElement,...select('header,.toolbar,nav,main,.member-layout,.members,.member-line,.view-toggle,.quick-grid,.dashboard,.date-tools,.plan-scroll,dialog[open]')]
    .filter(e=>e.scrollWidth>e.clientWidth+1)
    .map(e=>e.id||e.className||e.tagName)
  const small=select('button,select,summary,input:not([type=checkbox])').filter(e=>e.offsetWidth<44||e.offsetHeight<44)
  return {
    font:parseFloat(getComputedStyle(document.documentElement).fontSize),
    background:getComputedStyle(document.documentElement).backgroundColor,
    tabs:tabs.map(t=>t.dataset.id),selected:tabs.filter(t=>t.getAttribute('aria-current')==='page').map(t=>t.dataset.id),
    position,
    clickable:tabs.every(clickable),overflow:[...new Set(overflow)],
    small:[...new Set(small.map(e=>e.id||e.className||e.tagName))]
  }
}

function focusState(){
  const e=document.activeElement,r=e.getBoundingClientRect(),s=getComputedStyle(e)
  const nav=document.querySelector('nav').getBoundingClientRect()
  return {id:e.dataset.id||e.id||e.tagName,button:e.matches('button'),
    visible:e!==document.body&&r.top>=-1&&r.bottom<=innerHeight+1&&r.left>=-1&&r.right<=innerWidth+1&&
      e.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2))&&
      (e.closest('nav')!==null||r.bottom<=nav.top+1||r.top>=nav.bottom-1||r.left>=nav.right-1||r.right<=nav.left+1),
    ring:e.matches(':focus-visible')&&(parseFloat(s.outlineWidth)>0||s.boxShadow!=='none')}
}
async function bottom(p){
  return p.evaluate(async()=>{
    scrollTo({top:document.documentElement.scrollHeight,behavior:'instant'})
    await qa.tick()
    const nav=document.querySelector('nav').getBoundingClientRect()
    const main=document.getElementById('view')
    const last=[...main.children].filter(e=>e.getClientRects().length).at(-1)
    const r=last.getBoundingClientRect()
    const across=nav.right>r.left+1&&nav.left<r.right-1
    const limit=across&&Math.abs(nav.bottom-innerHeight)<=1?nav.top:innerHeight
    const gap=Math.round(limit-r.bottom)
    scrollTo({top:0,behavior:'instant'})
    return gap
  })
}
async function preserve(p,check){
  const picked=p.locator(row)
  await picked.evaluate(e=>{e.scrollIntoView({block:'center',behavior:'instant'});e.focus({preventScroll:true})})
  await p.keyboard.press('Enter')
  await settle(p)
  if(await p.locator('dialog[open]').count()){
    await p.keyboard.press('Escape')
    await settle(p)
    check('Esc-focus',await picked.evaluate(e=>document.activeElement===e))
  }
  const offsets=()=>picked.evaluate(e=>{
    const values=[scrollY]
    for(let a=e.parentElement;a&&a!==document.body;a=a.parentElement)
      if(a.scrollHeight>a.clientHeight&&/auto|scroll/.test(getComputedStyle(a).overflowY))values.push(a.scrollTop)
    return values
  })
  const before=await offsets()
  check('scroll-fixture',before.some(x=>x>0))
  await p.locator(toggle('tree')).evaluate(e=>e.focus({preventScroll:true}))
  for(const [i,key] of ['ArrowRight','End','Home'].entries()){
    const mode=modes[(i+1)%3]
    await p.keyboard.press(key)
    await settle(p)
    const focused=await p.evaluate(focusState)
    check('view-focus-'+mode,focused.id===mode&&focused.button)
    check('selected-'+mode,await picked.evaluate(e=>e.matches('.is-selected,[aria-selected=true],[aria-pressed=true],[aria-current=true]')))
  }
  const after=await offsets()
  check('scroll-roundtrip',before.length===after.length&&before.every((v,i)=>Math.abs(v-after[i])<=2),{before,after})
}

async function matrix(width,theme){
  const {p,h}=await newPage(width,theme)
  try{
    for(const scale of [100,200]){
      const label=width+'-'+theme+'-'+scale
      const sample={label,fail:{},bottomGap:{}}
      report.matrix.push(sample)
      const check=(key,pass,info=true)=>{if(!pass)sample.fail[key]=info}
      try{
        await settle(p)
        await p.evaluate(scale=>{document.documentElement.style.fontSize=scale+'%';scrollTo(0,0)},scale)
        for(const id of ['home','task','stage','tree','agent']){
          await p.locator(nav(id)).press('Enter')
          await settle(p)
          const state=await p.evaluate(landscape)
          if(id==='home'){
            sample.position=state.position
            sample.bg=state.background
            check('root-font',state.font===16*scale/100,state.font)
            check('five-tabs',state.tabs.length===5&&buttons.every(id=>state.tabs.includes(id)),state.tabs)
            check('nav-side',state.position===(width>=960?'top':'bottom'),state.position)
            await p.screenshot({path:join(out,label+'-home.png')})
          }
          check('nav-hit-'+id,state.clickable)
          check('nav-active-'+id,state.selected.length===1&&state.selected[0]===id,state.selected)
          const focus=await p.evaluate(focusState)
          check('nav-focus-'+id,focus.visible&&focus.ring,focus)
          check('overflow-'+id,!state.overflow.length,state.overflow)
          if(width<960)check('size-'+id,!state.small.length,state.small)
          const gap=await bottom(p)
          sample.bottomGap[id]=gap
          check('bottom-'+id,gap>=-1,gap)
        }
        for(const mode of ['graph','cards','tree']){
          await p.click(toggle(mode))
          await settle(p)
          const state=await p.evaluate(landscape)
          check('overflow-'+mode+'-members',!state.overflow.length,state.overflow)
          const list=p.locator('.members.'+mode)
          check('rows-'+mode,await list.locator('[data-agent-id]').count()===21)
          if(mode==='graph')check('edges',await list.locator('.member-edges path').count()===2)
          const gap=await bottom(p)
          sample.bottomGap[mode+'-members']=gap
          check('bottom-'+mode+'-members',gap>=-1,gap)
        }
        await p.focus(toggle('tree'))
        await p.keyboard.press('ArrowRight')
        await settle(p)
        const graph=await p.evaluate(focusState)
        check('arrow-ring',graph.visible&&graph.ring&&graph.id==='graph',graph)
        await p.focus('.agent-options>summary')
        for(let i=0;i<6;i++){
          await p.keyboard.press('Tab')
          await settle(p)
          const state=await p.evaluate(focusState)
          check('tab-'+i,state.visible&&state.ring&&state.button,state)
        }
        await p.screenshot({path:join(out,label+'-keyboard.png')})
        await p.click(toggle('tree'))
        await settle(p)
        await preserve(p,check)
      }catch(e){check('exception',false,e.message.split('\n')[0])}
      check('single-project-only',!h.calls.includes('panel.portfolio'))
      check('no-write',!h.writes.length)
      console.log(label,sample.position,Object.keys(sample.fail).join(',')||'OK')
    }
  }finally{await p.close()}
}

async function run(name,fn,options={}){
  const {p,h}=await newPage(options.width||1180,'light',options)
  const check={name,ok:false}
  report.checks.push(check)
  try{
    if(options.preview)await p.goto(demo)
    else await settle(p)
    await fn(p,h)
    if(h){
      assert.deepEqual(h.writes,[])
      assert.deepEqual(h.unexpected,[])
    }
    check.ok=true
  }catch(e){
    check.reason=e.message.split('\n')[0]
    await p.screenshot({path:join(out,name+'.png')})
  }finally{await p.close()}
  console.log(name,check.ok?'OK':check.reason)
}

const browser=await chromium.launch({headless:true,executablePath:process.env.CHROME_BIN})
report.browser=browser.version()
try{
  try{await benchmark()}catch(e){report.errors.push('Benchmark: '+e.message.split('\n')[0])}
  await flows({run,settle,nav,toggle})
  for(const width of widths){
    for(const theme of ['light','dark'])await matrix(width,theme)
    const pair=report.matrix.slice(-4)
    if(pair[0].bg===pair[2].bg||pair[1].bg===pair[3].bg)report.errors.push('Themes indistinguishable '+width)
  }
  if(report.errors.length||report.checks.some(c=>!c.ok)||report.matrix.some(m=>Object.keys(m.fail).length))process.exitCode=1
}finally{
  writeFileSync(join(out,'results.json'),JSON.stringify(report,null,2)+'\n')
  await browser.close()
}
