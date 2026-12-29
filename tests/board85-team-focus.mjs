// Real keyboard traversal on the anonymous inline preview. Once resizing starts
// there is no further input, element action, focus change or test-side scrolling.
import assert from 'node:assert/strict'
import {createRequire} from 'node:module'
import {mkdir,readFile,writeFile} from 'node:fs/promises'
import {join} from 'node:path'
import {pathToFileURL} from 'node:url'

const [file,out]=process.argv.slice(2)
if(!file||!out)throw Error('node tests/board85-team-focus.mjs <preview.html> <new-output-directory>')
const html=await readFile(file,'utf8')
assert.match(html,/离线模拟 · [0-9a-f]{10}/)
assert.doesNotMatch(html,/<script\b[^>]*\bsrc\s*=|<link\b[^>]*\bhref\s*=/i)
const {chromium}=createRequire(import.meta.url)(process.env.PLAYWRIGHT_CORE||'playwright-core')
const url=pathToFileURL(file).href,runs=[],errors=[]
await mkdir(out)
const browser=await chromium.launch({headless:true,executablePath:process.env.CHROME_BIN,args:['--disable-background-networking']})

function measure(){
  const buttons=[...document.querySelectorAll('.bt-graph .bt-node')]
  const node=document.activeElement,r=node.getBoundingClientRect(),s=getComputedStyle(node)
  const pad=Math.max(0,parseFloat(s.outlineWidth)+parseFloat(s.outlineOffset))
  const header=document.querySelector('body>header')
  const sticky=['fixed','sticky'].includes(getComputedStyle(header).position)
  const top=sticky&&!header.contains(node)?header.getBoundingClientRect().bottom:0
  const ring=[r.top-pad,r.bottom+pad],mid=(r.left+r.right)/2
  const hit=[r.top+3,(r.top+r.bottom)/2,r.bottom-3].every(y=>node.contains(document.elementFromPoint(mid,y)))
  const visible=ring[0]>=top-.5&&ring[1]<=innerHeight+.5&&r.left-pad>=-.5&&r.right+pad<=innerWidth+.5&&hit
  return {id:node.id||node.dataset.id,index:buttons.indexOf(node)+1,selected:buttons.find(b=>b.matches('[aria-pressed=true]')).dataset.id,
    filter:document.querySelector('.bt-filter [aria-pressed=true]').dataset.id,count:buttons.length,
    keyboard:node.matches(':focus-visible'),visible,ring,top,sticky,width:innerWidth,height:innerHeight,
    y:scrollY,max:document.documentElement.scrollHeight-innerHeight,events:window.events?.splice(0)||[]}
}

const tick=page=>page.evaluate(async()=>{
  await document.fonts.ready
  for(let i=0;i<4;i++)await new Promise(requestAnimationFrame)
})
async function walk(page,count,reverse=false,trace){
  const order=[]
  for(let i=0;i<count+10;i++){
    await page.keyboard.press(reverse?'Shift+Tab':'Tab')
    const n=await page.evaluate(()=>[...document.querySelectorAll('.bt-graph .bt-node')].indexOf(document.activeElement)+1)
    if(n){
      order.push(n)
      if(trace)trace.push(await page.evaluate(measure))
    }
    if(order.length===count)break
  }
  return order
}

async function run(theme,{name,width,sub=false,back=0,first=false,font='100%',changes}){
  const page=await browser.newPage({offline:true,serviceWorkers:'block',viewport:{width,height:960},
    reducedMotion:'reduce',locale:'zh-CN',colorScheme:theme})
  page.setDefaultTimeout(5000)
  page.on('pageerror',err=>errors.push(err.message))
  await page.route('**/*',route=>{
    if(route.request().url()===url||route.request().url().startsWith('data:'))return route.continue()
    errors.push('unexpected request')
    return route.abort()
  })
  const result={name,theme,font,steps:[],issues:[]}
  runs.push(result)
  try{
    await page.goto(url)
    await page.evaluate(size=>{document.documentElement.style.fontSize=size},font)
    await page.locator('.ck-project').filter({hasText:'并行联调'}).click()
    await page.locator('#nav [data-id=agent]').click()
    await page.locator('[data-op=team-view][data-id=graph]').click()
    if(sub)await page.locator('.bt-filter [data-id=子智能体]').click()
    await page.waitForFunction(()=>document.querySelector('.bt-graph .loaded')&&!document.querySelector('.bt-graph .ck-avatar:not(.loaded)'))
    const count=first?1:sub?20:24
    if(back)result.navigation=[]
    assert.deepEqual(await walk(page,count,false,result.navigation),Array.from({length:count},(_,i)=>i+1))
    await page.keyboard.press('Enter')
    await tick(page)
    if(back){
      assert.deepEqual(await walk(page,back,true,result.navigation),Array.from({length:back},(_,i)=>count-1-i))
      if(result.navigation.some(r=>!r.visible||!r.keyboard))result.issues.push('keyboard navigation')
    }
    const reports=name.startsWith('reports')
    if(reports){
      for(let i=0;i<32;i++){
        await page.keyboard.press('Tab')
        if(await page.evaluate(()=>document.activeElement.id==='reports'))break
      }
      if(name==='reports-away'){
        await page.keyboard.press('PageDown')
        await page.waitForTimeout(500)
      }
    }
    await tick(page)
    await page.evaluate(()=>{
      window.events=[]
      for(const type of ['scroll','resize','focusin'])addEventListener(type,()=>window.events.push({type,y:scrollY}))
    })
    const initial=result.initial=await page.evaluate(measure)
    assert.equal(initial.index,reports?0:count-back)
    if(reports)assert.equal(initial.id,'reports')
    if(name==='reports-away')assert.ok(initial.y>0)
    if(back)assert.notEqual(initial.id,initial.selected)
    if(!initial.keyboard||!initial.visible)result.issues.push('initial visibility')
    await page.screenshot({path:join(out,theme+'-'+name+'-start.png')})
    if(name==='browse'){
      // A normal page-up must be allowed to leave the focused row off screen.
      await page.keyboard.press('PageUp')
      await page.waitForTimeout(500)
      const moved=await page.evaluate(measure)
      await page.waitForTimeout(220)
      const idle=await page.evaluate(measure)
      result.steps.push({moved,idle})
      if(moved.y>=initial.y||idle.y!==moved.y||idle.id!==initial.id||idle.events.length)result.issues.push('scroll pulled back')
      return
    }
    for(const change of changes){
      if(typeof change==='string')await page.evaluate(size=>{document.documentElement.style.fontSize=size},change)
      else await page.setViewportSize({width:change[0],height:change[1]||960})
      await tick(page)
      const now=await page.evaluate(measure)
      await page.waitForTimeout(140)
      const idle=await page.evaluate(measure)
      result.steps.push({change,now,idle})
      for(const sample of [now,idle]){
        if(!sample.keyboard||!sample.visible)result.issues.push('clipped focus')
        if(['id','index','selected','count','filter'].some(k=>sample[k]!==initial[k]))result.issues.push('state changed')
        if(sample.events.some(e=>e.type==='focusin'))result.issues.push('refocused')
      }
      if(idle.y!==now.y||idle.events.length)result.issues.push('continued scrolling')
      if((reports||first)&&now.y!==initial.y)result.issues.push('unnecessary scroll')
      // Native scroll anchoring and clamping can precede the component's
      // adjustment. The closest fully visible edge is at most one pixel away.
      const origin=now.events.find(e=>e.type==='resize')?.y
      if(origin!=null&&origin!==now.y&&now.y!==now.max){
        const margin=now.y>origin?now.height-now.ring[1]:now.ring[0]-now.top
        if(Math.abs(margin)>1)result.issues.push('overscroll')
      }
      if(result.steps.length===1)await page.screenshot({path:join(out,theme+'-'+name+'-change.png')})
    }
  }finally{await page.close()}
}

try{
  for(const theme of ['light','dark'])for(const scenario of [
    {name:'children',width:1440,sub:true,changes:[[320],[390],[420],[1440]]},
    {name:'all',width:1080,changes:[[320],[390],[420],[1080]]},
    {name:'reverse',width:320,back:12,changes:[[1440],[320]]},
    {name:'large',width:1440,font:'200%',changes:[[320],[320,660],[390,660],[1440]]},
    {name:'font',width:1080,changes:['200%','100%']},
    {name:'height',width:1440,changes:[[1440,660],[1440,960]]},
    {name:'inside',width:1080,first:true,changes:[[320],[1080]]},
    {name:'reports',width:1080,changes:[[320],[390],[420],[1080]]},
    {name:'reports-away',width:1440,changes:[[1440,740],[1440]]},
    {name:'browse',width:1440}
  ])await run(theme,scenario)
  const failures=runs.filter(r=>r.issues.length).map(r=>[r.name,r.theme,...new Set(r.issues)])
  console.log(runs.length+' cases, '+runs.reduce((n,r)=>n+r.steps.length,0)+' steps, '+failures.length+' failures')
  assert.deepEqual(errors,[])
  assert.deepEqual(failures,[])
}finally{
  await writeFile(join(out,'focus.json'),JSON.stringify({runs,errors},null,2))
  await browser.close()
}
