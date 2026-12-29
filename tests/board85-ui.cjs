// 仅打开已内联的匿名离线页。浏览器和测试均不需要 Orca 或系统剪贴板。
const {chromium}=require(process.env.PLAYWRIGHT_CORE||'playwright-core')
const assert=require('node:assert/strict')
const {mkdirSync,readFileSync,writeFileSync}=require('node:fs')
const {join,resolve}=require('node:path')
const {pathToFileURL}=require('node:url')
const [file,out]=process.argv.slice(2)
if(!file||!out)throw Error('node tests/board85-ui.cjs <index.html> <output>')
const url=pathToFileURL(resolve(file)).href
const html=readFileSync(file,'utf8')
assert.doesNotMatch(html,/<script\b[^>]*\bsrc\s*=|<link\b[^>]*\bhref\s*=/i)
mkdirSync(out,{recursive:true})
const results=[],errors=[]

// 用浏览器解析 color-mix 与 light-dark，再逐层合成 alpha。只测当前显示的文本。
function inspect(){
  const canvas=document.createElement('canvas')
  canvas.width=canvas.height=1
  const ctx=canvas.getContext('2d',{willReadFrequently:true})
  const colors=new Map()
  function rgba(css){
    if(!colors.has(css)){
      ctx.clearRect(0,0,1,1)
      ctx.fillStyle=css
      ctx.fillRect(0,0,1,1)
      colors.set(css,Array.from(ctx.getImageData(0,0,1,1).data))
    }
    return colors.get(css)
  }
  const blend=(fg,bg,opacity=1)=>fg.slice(0,3).map((v,i)=>bg[i]+(v-bg[i])*opacity*fg[3]/255)
  function lum(rgb){
    return rgb.reduce((n,v,i)=>{
      const c=v/255
      return n+[.2126,.7152,.0722][i]*(c<=.04045?c/12.92:((c+.055)/1.055)**2.4)
    },0)
  }
  const backgrounds=[new Map(),new Map(),new Map()]
  function background(e,glass=0){
    if(!e)return [255,255,255]
    const cache=backgrounds[glass]
    if(!cache.has(e)){
      const below=glass&&e.localName==='header'?Array(3).fill(glass===1?0:255):background(e.parentElement,glass)
      cache.set(e,blend(rgba(getComputedStyle(e).backgroundColor),below))
    }
    return cache.get(e)
  }
  const root=document.documentElement,issues=[],pairs=new Map()
  const desc=e=>e.tagName+'#'+e.id+'.'+(e.getAttribute('class')||'')
  function contrast(e,pseudo,glass=0){
    // 磨砂顶栏滚动时可能经过任意表面，补测全黑与全白两端。
    if(!glass&&e.closest('header')){
      contrast(e,pseudo,1)
      contrast(e,pseudo,2)
    }
    const style=getComputedStyle(e,pseudo)
    const bg=background(e,glass)
    const fg=blend(rgba(style.color),bg,Number(style.opacity))
    const [lo,hi]=[lum(bg),lum(fg)].sort((a,b)=>a-b)
    const ratio=(hi+.05)/(lo+.05)
    const name=desc(e)+(pseudo||'')+['',' over black',' over white'][glass]
    const key=[fg.map(Math.round).join(','),bg.map(Math.round).join(',')].join(' / ')
    if(!pairs.has(key)||pseudo||e.matches('.ck-child'))pairs.set(key,{name,ratio,key})
    if(ratio<4.5)issues.push(['contrast',name,ratio,key])
  }
  if(root.scrollWidth>root.clientWidth)issues.push(['document',root.scrollWidth,root.clientWidth])
  const content=document.querySelector('dialog[open]')||document.body
  for(const node of content.querySelectorAll('*')){
    if(!node.checkVisibility({opacityProperty:true,visibilityProperty:true})||!node.getClientRects().length)continue
    const r=node.getBoundingClientRect()
    if(node.matches('button,select,summary,input:not([type=checkbox]),#nav,#view,header,section,.toolbar,.ck-member,.ck-metric,.ck-trees')){
      if(r.x< -1||r.right>root.clientWidth+1||(!node.matches('input,select')&&node.scrollWidth>node.clientWidth+1))
        issues.push(['overflow',desc(node),r.x,r.right,node.scrollWidth,node.clientWidth])
    }
    if(node.matches('button,select,summary,input:not([type=checkbox])')&&(r.width<43.99||r.height<43.99))
      issues.push(['control',desc(node),r.width,r.height])
    if(node.matches('input[placeholder]'))contrast(node,'::placeholder')
    if(node.matches('select,input,textarea')||[...node.childNodes].some(n=>n.nodeType===3&&n.data.trim()))contrast(node)
    if(node.matches('.ck-avatar.is-active.is-child')){
      const green=getComputedStyle(node,'::after')
      const sub=node.querySelector('.ck-child').getBoundingClientRect()
      if(r.top+parseFloat(green.top)+parseFloat(green.height)>sub.top)issues.push(['avatar overlap',r.height,sub.height])
    }
  }
  const toolbar=document.querySelector('.toolbar')
  const controls=[...toolbar.querySelectorAll('button,select,summary')].filter(e=>e.checkVisibility()&&!e.closest('#settings-content')).map(e=>e.getBoundingClientRect())
  for(const [i,a] of controls.entries())for(const b of controls.slice(i+1)){
    if(Math.min(a.right,b.right)-Math.max(a.left,b.left)>1&&Math.min(a.bottom,b.bottom)-Math.max(a.top,b.top)>1)issues.push(['toolbar overlap'])
  }
  if(!document.querySelector('#nav').hidden&&innerWidth>=1080&&parseFloat(getComputedStyle(root).fontSize)<=16){
    if(Math.max(...controls.map(r=>r.top))-Math.min(...controls.map(r=>r.top))>1)issues.push(['not one row'])
  }
  return {issues,pairs:[...pairs.values()],width:innerWidth,header:toolbar.clientHeight}
}

async function run(){
  const browser=await chromium.launch({headless:true,executablePath:process.env.CHROME_BIN})
  try{
    const page=await browser.newPage({viewport:{width:1080,height:860},reducedMotion:'reduce'})
    page.setDefaultTimeout(6000)
    await page.route('**/*',route=>{
      if(route.request().url()===url)return route.continue()
      errors.push('unexpected network request')
      return route.abort()
    })
    page.on('pageerror',err=>errors.push(err.message))
    page.on('console',m=>{if(m.type()==='error')errors.push(m.text())})
    const click=sel=>page.locator(sel).first().click()
    const check=async (step,shot=false)=>{
      await page.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(()=>done()))))
      const row=await page.evaluate(inspect)
      results.push({...row,step})
      if(shot)await page.screenshot({path:join(out,step+'.png')})
    }
    for(const scheme of ['light','dark']){
      await page.emulateMedia({colorScheme:scheme})
      for(const width of [320,390,420,768,1080,1440]){
        const tag=scheme+'-'+width
        await page.setViewportSize({width,height:860})
        await page.goto(url)
        await page.locator('.ck-project').first().waitFor()
        assert.equal(await page.locator('.ck-metric').count(),4)
        assert.equal(await page.locator('#nav').isVisible(),false)
        assert.match(await page.locator('#reports').getAttribute('aria-label'),/全部项目/)
        await check(tag+'-home',true)
        await click('.ck-project')
        await page.locator('.ck-glance').waitFor()
        assert.deepEqual(await page.locator('#nav button>span').allTextContents(),['总览','智能体协作','任务与交付','分支与工作树'])
        await check(tag+'-overview',true)
        await page.locator('#nav button').first().focus()
        await page.keyboard.press('ArrowRight')
        assert.equal(await page.locator('#nav button:focus').getAttribute('data-id'),'agent')
        await page.keyboard.press('ArrowRight')
        assert.equal(await page.locator('#nav button:focus').getAttribute('data-id'),'task')
        assert.equal(await page.locator('#nav button:focus').evaluate(e=>getComputedStyle(e).outlineStyle),'solid')
        await check(tag+'-tasks',width===320)
        const reports=page.locator('#reports')
        const scope=await page.locator('#project option:checked').textContent()
        assert.equal(await reports.innerText(),'报表')
        assert.equal(await reports.getAttribute('aria-label'),'日报与周报 · '+scope)
        await reports.focus()
        assert.equal(await reports.evaluate(e=>e.matches(':focus-visible')),true)
        await page.keyboard.press('Enter')
        assert.equal(await page.locator('#heading').textContent(),scope+' · 日报与周报')
        await page.keyboard.press('Escape')
        assert.equal(await page.locator('#reports:focus').count(),1)
        await click('[data-id=stage]')
        await check(tag+'-stages')
        await click('[data-op=new]')
        await check(tag+'-editor')
        await click('[data-op=close]')
        await click('#settings summary')
        await check(tag+'-settings')
        await page.keyboard.press('Escape')
        assert.equal(await page.locator('#settings summary:focus').count(),1)
        await click('#settings summary')
        await click('#settings [data-op=links]')
        await check(tag+'-links')
        await click('[data-op=close]')
        assert.equal(await page.locator('#settings summary:focus').count(),1)
        await click('#reports')
        await check(tag+'-report')
        await click('[data-op=close]')
        await click('#back-home')
        await page.locator('.ck-project').first().waitFor()
        assert.ok(await page.locator('.ck-project:focus').count())
        assert.equal(await page.locator('button').first().evaluate(e=>getComputedStyle(e).transitionDuration),'0s')
      }
    }
    const problems=results.filter(r=>r.issues.length)
    const pairs=results.flatMap(r=>r.pairs)
    const summary={steps:results.length,errors,problems:problems.length,pairs:new Set(pairs.map(x=>x.key)).size,
      minContrast:Math.min(...pairs.map(x=>x.ratio))}
    console.log(summary)
    assert.deepEqual(errors,[])
    assert.equal(problems.length,0,JSON.stringify(problems.slice(0,3).map(r=>[r.step,r.issues])))
  }finally{
    await browser.close()
    writeFileSync(join(out,'geometry.json'),JSON.stringify({results,errors},null,2))
  }
}
run().catch(err=>{console.error(err);process.exitCode=1})
