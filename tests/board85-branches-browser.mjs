// Standalone offline check, using the repository's existing Playwright Core + Chrome workflow.
import {createRequire} from 'node:module'
import {readFileSync,mkdirSync,writeFileSync} from 'node:fs'
import {join} from 'node:path'
import assert from 'node:assert/strict'
import {fixture} from './fixtures/board85-branches.mjs'

const {chromium}=createRequire(import.meta.url)(process.env.PLAYWRIGHT_CORE||'playwright-core')
const out=process.argv[2]
if(out)mkdirSync(out,{recursive:true})
const file=name=>readFileSync(new URL('../'+name,import.meta.url),'utf8')
const data=fixture()
const report=await data.read()
const browser=await chromium.launch({executablePath:process.env.CHROME_BIN,headless:true,args:['--disable-background-networking']})
const failures=[],rows=[]
function measure(){
  const canvas=document.createElement('canvas')
  canvas.width=canvas.height=1
  const ctx=canvas.getContext('2d',{willReadFrequently:true})
  function paint(color){
    ctx.fillStyle=color
    ctx.fillRect(0,0,1,1)
  }
  function luminance(){
    const [r,g,b]=ctx.getImageData(0,0,1,1).data.slice(0,3)
    const f=v=>v<=10?v/3294.6:((v/255+.055)/1.055)**2.4
    return .2126*f(r)+.7152*f(g)+.0722*f(b)
  }
  function contrast(el){
    const layers=[]
    for(let p=el;p;p=p.parentElement)layers.unshift(getComputedStyle(p).backgroundColor)
    paint('#fff')
    layers.forEach(paint)
    const bg=luminance()
    paint(getComputedStyle(el).color)
    const fg=luminance()
    return (Math.max(fg,bg)+.05)/(Math.min(fg,bg)+.05)
  }
  const invalid=[]
  let min=100,checked=0
  if(document.documentElement.scrollWidth>innerWidth)invalid.push('page overflow')
  for(const el of document.querySelectorAll('.board85-branches, .board85-branches *')){
    if(!el.getClientRects().length||!el.checkVisibility()||el.closest('svg'))continue
    const rect=el.getBoundingClientRect()
    if(rect.x<0||rect.right>innerWidth+1||el.scrollWidth>el.clientWidth+1&&el.clientWidth)
      invalid.push([el.className||el.tagName,'overflow',rect.x,rect.right,el.scrollWidth,el.clientWidth])
    if(el.matches('button,summary')&&(rect.width<44||rect.height<44))invalid.push([el.className,'target',rect.width,rect.height])
    if(![...el.childNodes].some(n=>n.nodeType===3&&n.textContent.trim()))continue
    const ratio=contrast(el)
    checked++
    if(ratio<4.5)invalid.push([el.className||el.tagName,'contrast',ratio])
    min=Math.min(min,ratio)
  }
  return {min,checked,invalid}
}

try{
  const page=await browser.newPage({offline:true,reducedMotion:'reduce'})
  page.setDefaultTimeout(4000)
  page.on('pageerror',e=>failures.push(e.message))
  page.on('request',()=>failures.push('unexpected network request'))
  await page.setContent('<!doctype html><html lang="zh-CN"><head></head><body><main><div id="branches"></div></main></body></html>')
  await page.addStyleTag({content:file('board.css')})
  await page.addStyleTag({content:file('board85-branches.css')})
  await page.addScriptTag({content:file('board85-branches.js')})
  for(const theme of ['light','dark'])for(const width of [320,390,420,1080,1440]){
    await page.setViewportSize({width,height:940})
    await page.emulateMedia({colorScheme:theme})
    await page.evaluate(({report,theme})=>{
      document.documentElement.classList.toggle('dark',theme==='dark')
      window.Board85Branches.mount(document.getElementById('branches'),report,{worktreeId:report.trees[1].id})
    },{report,theme})
    const card=page.locator('.bw-card')
    assert.equal(await card.count(),6)
    assert.equal(await page.locator('input').count(),0)
    assert.equal(await card.nth(1).getAttribute('aria-pressed'),'true')
    const split=await page.evaluate(()=>{
      const card=document.querySelector('.bw-card[aria-pressed=true]').getBoundingClientRect()
      const side=document.querySelector('aside').getBoundingClientRect()
      return {beside:side.left>=card.right,below:side.top>=card.bottom&&side.top<card.bottom+25}
    })
    assert.equal(width>=1080?split.beside:split.below,true)
    if(out&&[320,1080].includes(width)){
      await page.evaluate(()=>window.scrollTo(0,0))
      await page.screenshot({path:join(out,width+'-'+theme+'.png'),fullPage:true})
    }
    let minimum=100,samples=0
    async function check(){
      const result=await page.evaluate(measure)
      assert.deepEqual(result.invalid,[],theme+' '+width+' '+JSON.stringify(result.invalid.slice(0,8)))
      minimum=Math.min(minimum,result.min)
      samples+=result.checked
    }
    for(let i=0;i<6;i++){
      await card.nth(i).click()
      assert.equal(await card.nth(i).getAttribute('aria-pressed'),'true')
      await check()
    }
    await page.locator('.bw-remote summary').click()
    await check()
    await page.locator('.bw-filter').nth(4).focus()
    await page.keyboard.press('Enter')
    assert.equal(await card.count(),2)
    assert.equal(await page.locator('.bw-filter:focus-visible').count(),1)
    assert.notEqual(await page.locator('button:focus-visible').evaluate(b=>getComputedStyle(b).outlineStyle),'none')
    await card.filter({hasText:'项未提交改动'}).click()
    await page.locator('.bw-files summary').click()
    await check()
    await page.evaluate(report=>{
      const t=report.trees[1]
      t.branch='feat/'+('x'.repeat(150))
      t.folder='目录'.repeat(55)
      window.Board85Branches.mount(document.getElementById('branches'),report,{worktreeId:t.id})
    },report)
    await check()
    rows.push({theme,width,samples,minimum:+minimum.toFixed(3)})
  }
  assert.deepEqual(failures,[])
  console.table(rows)
  if(out)writeFileSync(join(out,'browser-results.json'),JSON.stringify(rows,null,2))
}finally{
  await browser.close()
}
