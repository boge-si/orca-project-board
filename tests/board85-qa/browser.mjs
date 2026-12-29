// Run with the unpacked product panel. --baseline is explicit and used only to
// navigate the old five-tab UI. It never changes the expected cockpit checks.
import assert from 'node:assert/strict'
import {createRequire} from 'node:module'
import {mkdirSync,readFileSync,writeFileSync} from 'node:fs'
import {join,resolve} from 'node:path'
import {pathToFileURL} from 'node:url'
import {host,bundle,manifest,fingerprint,now,sha256} from './host.mjs'
import {inspect,focused,calibration} from './visual.mjs'

const {chromium}=createRequire(import.meta.url)(process.env.PLAYWRIGHT_CORE||'playwright-core')
const [target,flag]=process.argv.slice(2)
assert.ok(target&&(!flag||flag==='--baseline'),'node tests/board85-qa/browser.mjs <fresh output> [--baseline]')
const baseline=flag==='--baseline',out=resolve(target)
if(baseline)assert.equal(manifest.version,'0.5.0')
mkdirSync(out)
const file=pathToFileURL(join(bundle,'panel.html')).href
const browser=await chromium.launch({executablePath:process.env.CHROME_BIN,headless:true,args:['--disable-background-networking']})
const results={version:manifest.version,baseline,fixture:fingerprint,clock:now,browser:browser.version(),
  scripts:[],matrix:[],checks:[],errors:[]}
const save=()=>writeFileSync(join(out,'results.json'),JSON.stringify(results,null,2)+'\n')
const noise=/历史成员|工作区用量|待核对会话|管理关联|当前状态未知|无心跳数据|群成员会话|未归属事项|来源涉及多个项目|版本提示/
const privateText=/SECRET85|bot-group-member-|\/home\/|[a-z]:[\\/]+users|recordKey|executionKey|sid85-|(?:red|blue)::/i
const nav=(p,id)=>p.locator('nav button[data-id="'+id+'"]').first()
const mode=(p,id)=>p.locator('[data-op='+(baseline?'agent-view':'team-view')+'][data-id="'+id+'"]')
const homeOption={label:'全部项目'}
const body=p=>p.innerText('body')
const settle=p=>p.evaluate(async()=>{
  for(let i=0;i<180;i++){
    await new Promise(requestAnimationFrame)
    if(!qa.pending&&!document.querySelector('#refresh:disabled')){
      await document.fonts.ready
      await Promise.allSettled([...document.images].map(img=>img.decode()))
      await new Promise(requestAnimationFrame)
      if(!qa.pending)return
    }
  }
  throw Error('panel did not settle')
})

function bridge(legacy){
  const qa=window.qa={pending:0,calls:[],copies:[],prefs:new Map()}
  Object.defineProperty(navigator,'clipboard',{value:{writeText:async text=>{
    if(qa.deny)throw new DOMException('SECRET85_CLIPBOARD','NotAllowedError')
    qa.copies.push(text)
  }}})
  document.execCommand=()=>false
  window.orca={storage:{get:async k=>qa.prefs.get(k),set:async(k,v)=>qa.prefs.set(k,v)},plugin:{
    request:async(op,args={})=>{
      qa.pending++
      qa.calls.push([op,args.id,args.force])
      try{
        if(qa.fail===op)throw Error('SECRET85_READ_ERROR')
        const value=await window.read85(op,args)
        if(qa.hold===op&&(!qa.part||qa.part===args.part)){
          qa.hold=''
          await new Promise(done=>{qa.release=done})
        }
        return value
      }finally{qa.pending--}
    }
  }}
  // Old Orca surfaces supplied .dark. Measure that layout separately from the
  // pure media-query check, which never injects the class.
  if(legacy)document.addEventListener('DOMContentLoaded',()=>{
    document.documentElement.classList.toggle('dark',matchMedia('(prefers-color-scheme:dark)').matches)
  })
}

async function open(width,theme,legacy=baseline,h=host()){
  const height=width===320?600:width<1080?844:960
  const p=await browser.newPage({viewport:{width,height},colorScheme:theme,reducedMotion:'reduce',locale:'zh-CN',
    timezoneId:'Asia/Shanghai',offline:true,serviceWorkers:'block'})
  p.setDefaultTimeout(2800)
  p.on('pageerror',e=>results.errors.push(e.message.split('\n')[0]))
  p.on('console',m=>{if(privateText.test(m.text()))results.errors.push('console canary')})
  await p.route('**/*',r=>{
    const url=r.request().url()
    if(url.startsWith(pathToFileURL(bundle).href+'/')||url.startsWith('data:'))return r.continue()
    results.errors.push('external or out-of-bundle request')
    return r.abort()
  })
  await p.clock.setFixedTime(new Date(h.data.now||now))
  await p.exposeFunction('read85',h.request)
  await p.addInitScript(bridge,legacy)
  await p.goto(file)
  await settle(p)
  if(!results.scripts.length){
    results.scripts=await p.evaluate(()=>[...document.scripts].map(s=>s.getAttribute('src')))
    results.hashes=Object.fromEntries([...results.scripts,'panel.html','board.css'].filter(Boolean)
      .map(name=>[name,sha256(readFileSync(join(bundle,name)))]))
  }
  return {p,h}
}

async function enter(p,project='红杉计划'){
  if(baseline)await p.selectOption('#project',project==='红杉计划'?'red':'blue')
  else await p.locator('.ck-project').filter({hasText:project}).first().click()
  await settle(p)
}

async function activate(p,button){
  await button.press('Enter')
  await settle(p)
  return p.evaluate(focused)
}

async function readPixels(){
  const rows=[]
  for(const img of document.querySelectorAll('img,svg image')){
    if(!img.checkVisibility({opacityProperty:true,visibilityProperty:true}))continue
    const row=img.closest('[data-agent-id],button,[role=button],aside,article')
    const source=img.getAttribute('src')||img.getAttribute('href')||''
    let pixel=''
    if(source.startsWith('data:image/')){
      const image=new Image()
      image.src=source
      await image.decode()
      const ctx=document.createElement('canvas').getContext('2d')
      ctx.drawImage(image,0,0,1,1)
      pixel=[...ctx.getImageData(0,0,1,1).data].slice(0,3).map(x=>x.toString(16).padStart(2,'0')).join('')
    }
    rows.push({id:row?.dataset.agentId||row?.dataset.id||row?.dataset.bwTree,role:row?.localName,
      node:!!img.closest('.bt-content'),detail:!!img.closest('aside'),chain:!!img.closest('.bt-hop'),
      title:row?.textContent.trim().slice(0,28),pixel,svg:img.localName==='image',
      inGraph:!!img.closest('.bt-graph svg')})
  }
  return rows
}

async function matrix(width,theme){
  const key=width+'-'+theme
  const run={key,screens:[],fail:[]}
  results.matrix.push(run)
  const {p,h}=await open(width,theme)
  const check=(id,ok)=>{if(!ok)run.fail.push(id)}
  async function capture(id){
    await settle(p)
    await p.evaluate(()=>scrollTo(0,0))
    await p.screenshot({path:join(out,key+'-'+id+'.png'),fullPage:true})
    // Start in keyboard modality before inspecting every visible control.
    await p.keyboard.press('Tab')
    const tab=await p.evaluate(focused)
    const state=await p.evaluate(inspect)
    const pixels=await p.evaluate(readPixels)
    const raw=await p.evaluate(()=>document.body.outerHTML)
    const text=await body(p)
    const markers=[...new Set(raw.match(/SECRET85_[A-Z]+/g)||[])]
    run.screens.push({id,...state,tab,pixels,markers})
    check(id+'-privacy',!privateText.test(raw))
    check(id+'-noise',!noise.test(text))
    check(id+'-contrast',state.pairs.length&&!state.pairs.some(row=>row.low))
    for(const field of ['overflow','focus','motion','blur','unreachable'])check(id+'-'+field,!state[field].length)
    check(id+'-tab',tab.ring&&tab.hit)
    if(id==='all'){
      check('project-cards',await p.locator('.ck-project:visible').count()===2)
      check('metrics',await p.locator('.ck-metric:visible').count()===4)
      check('decision-strip',await p.locator('.ck-decision:visible').count()===1)
      for(const pattern of [/名下项目/,/工作中\s*Bot/,/运行中子智能体/,/待处置工作树/,/需你拍板/,/红杉计划/,/海蓝计划/])
        check(id+'-'+pattern,pattern.test(text))
    }
    if(['tree','graph','cards'].includes(id)){
      check(id+'-history',!/旧成员|archived/.test(text))
      check(id+'-agent-avatars',['2563aa','b34026','12603f'].every(c=>pixels.some(p=>p.pixel===c))&&!pixels.some(p=>p.pixel==='6144ba'))
      check(id+'-child-corner',await p.getByText('子',{exact:true}).count()>0)
      check(id+'-origins',['子智能体','自主执行','二级分派'].every(word=>text.includes(word)))
      check(id+'-detail',/执行详情|派发与指挥链路/.test(text))
      if(id==='graph'){
        const actual=pixels.filter(p=>p.node&&p.inGraph)
        run.screens.at(-1).nativeImages=actual.filter(p=>p.svg).length
        check(id+'-svg',actual.length>=4&&['2563aa','b34026','12603f'].every(c=>actual.some(p=>p.pixel===c)))
      }
    }
    if(id==='task'){
      const report=p.getByRole('button',{name:/日报|周报|报表/}).first()
      run.screens.at(-1).reportInPage=/日报|周报|报表/.test(await p.innerText('#view'))
      check('task-report',await report.isVisible()&&await report.isEnabled()&&await report.evaluate(el=>el.tabIndex>=0))
      check('stage-access',await p.locator('main [data-id=stage]:visible').count()>0)
    }
    if(id==='git'){
      check('branch-local',text.includes('仅本地 Git 状态'))
      check('branch-main',text.includes('主干基线'))
      check('branch-advice',/作业中/.test(text)&&/先核对/.test(text))
    }
  }
  try{
    const initial=await body(p)
    check('default',initial.includes('需你拍板')&&initial.includes('名下项目'))
    if(baseline)await p.selectOption('#project',homeOption)
    await capture('all')
    await enter(p)
    run.nav=await p.locator('nav button:visible').evaluateAll(list=>list.map(b=>{
      const r=b.getBoundingClientRect()
      return {id:b.dataset.id,title:b.innerText,top:r.top,bottom:r.bottom}
    }))
    check('four-tabs',run.nav.map(n=>n.id).join(',')==='home,agent,task,tree'&&
      ['总览','智能体协作','任务与交付','分支与工作树'].every((v,i)=>run.nav[i].title.includes(v)))
    check('top',run.nav.every(n=>n.bottom<260)&&(width<1080||Math.max(...run.nav.map(n=>n.top))<Math.min(...run.nav.map(n=>n.bottom))))
    for(const id of ['home','agent','task','tree']){
      const focus=await activate(p,nav(p,id))
      check('key-'+id,focus.ring&&focus.hit&&focus.key===id)
      if(id!=='agent'){await capture(id==='tree'?'git':id);continue}
      for(const view of ['tree','graph','cards']){
        const state=await activate(p,mode(p,view))
        check('key-view-'+view,state.ring&&state.hit)
        await capture(view)
      }
    }
  }catch(e){run.error=e.message.split('\n')[0];run.fail.push('interrupted')}
  finally{
    check('all-7-screens',run.screens.length===7)
    run.writes=h.writes
    run.unexpected=h.unexpected
    check('read-only',!h.writes.length&&!h.unexpected.length)
    await p.close()
    save()
    console.log(key,run.screens.length,run.fail.length,run.error||'')
  }
}

async function flow(name,fn,options={}){
  const row={name,ok:false}
  results.checks.push(row)
  const {p,h}=await open(options.width||1080,'light',options.legacy,options.h)
  try{
    await fn(p,h,row)
    assert.deepEqual(h.unexpected,[])
    if(!options.writes)assert.deepEqual(h.writes,[])
    row.ok=true
  }catch(e){
    row.reason=e.message.split('\n').slice(0,8).join(' ')
    row.line=e.stack?.match(/flows(?:-extra)?\.mjs:\d+:\d+/)?.[0]
    await p.screenshot({path:join(out,name+'.png'),fullPage:true})
  }finally{
    row.writes=h.writes
    row.unexpected=h.unexpected
    await p.close()
    save()
    console.log(name,row.ok?'OK':row.reason)
  }
}

try{
  results.calibration=await calibration(browser)
  const {flows}=await import('./flows.mjs')
  await flows({flow,enter,settle,body,nav,mode,activate,readPixels,baseline,privateText})
  for(const width of [320,390,420,1080,1440])for(const theme of ['light','dark'])await matrix(width,theme)
  if(results.matrix.some(s=>s.fail.length||s.screens.some(v=>v.pending.length))||
    results.errors.length||results.checks.some(c=>!c.ok))process.exitCode=1
}finally{
  await browser.close()
  save()
}
