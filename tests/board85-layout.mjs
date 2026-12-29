// Run the same checks on the previous and revised offline files. Keep all
// screenshots and failures even if the first case reproduces the original bug.
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {createRequire} from 'node:module'
import {mkdirSync,readFileSync,writeFileSync} from 'node:fs'
import {join,resolve} from 'node:path'
import {pathToFileURL} from 'node:url'
import {inspect} from './board85-qa/visual.mjs'

const {chromium}=createRequire(import.meta.url)(process.env.PLAYWRIGHT_CORE||'playwright-core')
const [file,out]=process.argv.slice(2)
if(!file||!out)throw Error('node tests/board85-layout.mjs <preview85.html> <new output folder>')
mkdirSync(out)
const url=pathToFileURL(resolve(file)).href
const sha256=createHash('sha256').update(readFileSync(file)).digest('hex')
const browser=await chromium.launch({headless:true,executablePath:process.env.CHROME_BIN,args:['--disable-background-networking']})
const log={sha256,browser:browser.version(),cases:[],errors:[]}
const dimensions=[[320,520],[320,640],[390,844],[420,880],[1080,800]]
try{
  for(const colorScheme of ['light','dark']){
    const page=await browser.newPage({colorScheme,reducedMotion:'reduce',offline:true,serviceWorkers:'block',
      locale:'zh-CN',timezoneId:'Asia/Shanghai'})
    page.setDefaultTimeout(5000)
    page.on('pageerror',e=>log.errors.push(e.message))
    await page.route('**/*',route=>{
      const href=route.request().url()
      if(href===url||href.startsWith('data:'))return route.continue()
      log.errors.push('external request')
      return route.abort()
    })
    await page.addInitScript(()=>{
      window.copies=[]
      Object.defineProperty(navigator,'clipboard',{value:{writeText:async text=>{window.copies.push(text)}}})
    })
    for(const [width,height] of dimensions)for(const font of [100,150,200]){
      const id=[width+'x'+height,colorScheme,font].join('-')
      const row={id,width,height,colorScheme,font,shots:{},errors:[]}
      log.cases.push(row)
      await page.setViewportSize({width,height})
      await page.goto(url)
      await page.evaluate(percent=>{document.documentElement.style.fontSize=percent+'%'},font)
      await page.locator('.ck-decision .loaded').waitFor()
      await exercise(page,row)
      for(const problem of row.errors)log.errors.push([id,problem])
    }
    await page.close()
  }
}finally{
  await browser.close()
  writeFileSync(join(out,'layout.json'),JSON.stringify(log,null,2)+'\n',{flag:'wx'})
  console.log('cases',log.cases.length,'screens',log.cases.reduce((n,r)=>n+Object.keys(r.shots).length,0),'errors',log.errors.length)
}
assert.deepEqual(log.errors,[])

async function exercise(p,row){
  const check=(key,ok)=>{if(!ok)row.errors.push(key)}
  const shot=async name=>{
    const filename=row.id+'-'+name+'.png'
    await p.screenshot({path:join(out,filename)})
    const {pairs,pending,overflow,motion}=await p.evaluate(inspect)
    row.shots[name]={filename,overflow,pending,minRatio:Math.min(...pairs.map(pair=>pair.ratio)),
      paints:pairs.filter(v=>/bw-clean|report|ck-decision|primary/.test(v.element)||v.example==='查看 ›')}
    check(name+'-bounds',!overflow.length)
    check(name+'-contrast',pairs.length&&!pairs.some(pair=>pair.low)&&!pending.length)
    check(name+'-motion',!motion.length)
  }

  const decision=p.locator('.ck-decision')
  row.decision=await decision.evaluate(e=>{
    const texts=[...e.querySelectorAll('.ck-decision-text>*,b')]
    const rects=texts.map(t=>t.getBoundingClientRect()),target=rects.at(-1)
    const centers=rects.map(r=>r.y+r.height/2)
    return {height:e.offsetHeight,fonts:texts.map(t=>parseFloat(getComputedStyle(t).fontSize)),
      aligned:Math.max(...centers)-Math.min(...centers)<1,
      fits:texts.every(t=>t.scrollWidth<=t.clientWidth+1&&t.clientHeight<=parseFloat(getComputedStyle(t).lineHeight)+1),
      hit:e.contains(document.elementFromPoint(target.x+target.width/2,target.y+target.height/2))}
  })
  check('one-line',row.font>100||row.decision.aligned&&row.decision.fits)
  check('decision-target',row.decision.height>=44&&row.decision.hit&&row.decision.fonts.every(n=>n>=14*row.font/100))
  check('decision-name',await p.getByRole('button',{name:/需你拍板 · 协作工作台.*关联执行 晴川.*开发页面.*查看/}).count()===1)
  await shot('decision')
  await decision.locator('b').click()
  await p.locator('#sheet[open]').waitFor()
  check('detail',await p.innerText('#heading')==='开发页面')
  await p.keyboard.press('Escape')
  await p.locator('#reports').press('Enter')
  await p.locator('#report-text').waitFor()
  // Measure before any focus, scroll, or locator action can bring the button into view.
  row.report=await p.evaluate(reportBounds)
  const state=row.report
  check('report-initial',state.buttonVisible&&state.scroll===0&&state.extra===0)
  check('report-open-focus',state.initialFocus)
  check('report-scope',await p.innerText('#heading')==='协作工作台 · 日报与周报')
  await shot('report')
  const copy=p.locator('[data-op=copy-report]'),text=p.locator('#report-text')
  await text.press('Control+End')
  const scrolled=await text.evaluate(e=>e.clientHeight>=e.scrollHeight||e.scrollTop>0)
  check('report-scroll',scrolled&&state.textLines>=1)
  await p.keyboard.press('Tab')
  check('copy-focus',await copy.evaluate(e=>e===document.activeElement&&e.matches(':focus-visible')&&parseFloat(getComputedStyle(e).outlineWidth)>=2))
  await p.keyboard.press('Enter')
  check('copy-current',await p.evaluate(()=>window.copies.length===1&&window.copies[0]===document.querySelector('#report-text').value))
  for(const field of ['date','period']){
    if(field==='date'){
      const date=p.locator('#report-date')
      await date.fill(await date.inputValue()==='2026-02-01'?'2026-02-02':'2026-02-01')
    }else await p.selectOption('#report-period','week')
    check('stale-'+field,await copy.isDisabled()&&!await text.inputValue()&&await p.evaluate(()=>window.copies.length===1))
    await p.locator('[data-op=generate-report]').click()
    check('regenerate-'+field,await copy.isEnabled()&&Boolean(await text.inputValue()))
  }
  await p.keyboard.press('Escape')
  check('return-focus',await p.evaluate(()=>document.activeElement.id==='reports'))
  await p.locator('#nav [data-id=tree]').click()
  await p.locator('.bw-filter[data-bw-filter=clean]').click()
  const badge=p.locator('.bw-clean').first()
  await badge.evaluate(e=>e.scrollIntoView({block:'center'}))
  row.badge=await badge.evaluate(e=>({color:getComputedStyle(e).color,background:getComputedStyle(e).backgroundColor}))
  check('teal',row.badge.color===(row.colorScheme==='light'?'rgb(8, 92, 98)':'rgb(106, 223, 230)'))
  await shot('clean')
  check('clean-paint',row.shots.clean.paints.some(pair=>pair.element.includes('bw-clean')&&pair.ratio>=4.5))
}

function reportBounds(){
  const sheet=document.querySelector('#sheet'),frame=sheet.getBoundingClientRect()
  const copy=sheet.querySelector('[data-op=copy-report]'),b=copy.getBoundingClientRect()
  const text=sheet.querySelector('#report-text'),s=getComputedStyle(text)
  const limit=Math.min(innerHeight,frame.y+sheet.clientTop+sheet.clientHeight)
  const hit=(x,y)=>copy.contains(document.elementFromPoint(x,y))
  return {extra:sheet.scrollHeight-sheet.clientHeight,scroll:sheet.scrollTop,bottomSpace:limit-b.bottom,
    buttonHeight:b.height,textHeight:text.clientHeight,
    textLines:(text.clientHeight-parseFloat(s.paddingTop)-parseFloat(s.paddingBottom))/parseFloat(s.lineHeight),
    initialFocus:document.activeElement.matches('#sheet [data-op=close]:focus-visible'),
    buttonVisible:b.top>=frame.top&&b.bottom<=limit&&b.height>=44&&hit(b.left+8,b.top+8)&&hit(b.right-8,b.bottom-8)}
}
