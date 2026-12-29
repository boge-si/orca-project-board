// Run only against scripts/preview71.mjs output. No desktop bridge or real project is needed.
const {chromium}=require(process.env.PLAYWRIGHT_CORE||'playwright-core')
const assert=require('node:assert/strict')
const {mkdirSync,writeFileSync}=require('node:fs')
const {join}=require('node:path')
const {pathToFileURL}=require('node:url')
const [file,out]=process.argv.slice(2)
if(!file||!out)throw Error('node tests/board81-ui.cjs <index.html> <out>')
const url=pathToFileURL(file).href
mkdirSync(out,{recursive:true})
const results=[],errors=[]
const settle=p=>p.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(()=>done()))))
const snap=async(p,name)=>{
  await settle(p)
  await p.screenshot({path:join(out,name+'.png')})
}
async function select(p,id){
  await p.selectOption('#project',id)
  await p.waitForFunction(id=>data?.project?.id===id&&!refreshing,id)
}
const tab=(p,id)=>p.click('nav [data-id='+id+']')
const mode=(p,id)=>p.click('[data-op=agent-view][data-id='+id+']')
const refresh=async p=>{
  // Playwright's automatic scrollIntoView can move the document before a sticky button receives mousedown.
  const box=await p.locator('#refresh').boundingBox()
  await p.mouse.click(box.x+box.width/2,box.y+box.height/2)
  await p.waitForFunction(()=>!refreshing)
  await settle(p)
}

function geometry(){
  const region=s=>document.querySelector(s).getBoundingClientRect()
  const nav=region('nav'),tasks=region('.tools'),project=region('#project')
  const problems=[]
  for(const node of document.querySelectorAll('html,header,.toolbar,#view,.members,.member-line,.member-heading,nav,.tools,.view-toggle,button,summary,select')){
    if(!node.checkVisibility()||!node.getClientRects().length)continue
    const r=node.getBoundingClientRect()
    if(r.x< -1||r.right>innerWidth+1||(!node.matches('select')&&node.scrollWidth>node.clientWidth+1))
      problems.push(['overflow',node.id||node.className,r.x,r.right,node.scrollWidth,node.clientWidth])
    if(node.matches('button,summary,select')&&(r.width<44||r.height<44))
      problems.push(['size',node.id||node.className,r.width,r.height])
    if(node.matches('header button,#project')){
      const hit=document.elementFromPoint(r.x+r.width/2,r.y+r.height/2)
      if(!node.contains(hit))problems.push(['covered',node.id||node.className])
    }
  }
  const y=rect=>Math.round(rect.top+rect.height/2)
  if(Math.abs(y(project)-y(tasks))>1||project.right>tasks.left)problems.push('project and actions')
  if(innerWidth>=960){
    if(Math.abs(y(nav)-y(tasks))>1||project.right>nav.left||nav.right>tasks.left)problems.push('one row')
  }else if(innerWidth>520){
    if(nav.top<tasks.bottom-1||nav.bottom>region('header').bottom)problems.push('two rows')
  }else if(Math.abs(nav.bottom-innerHeight)>1)problems.push('bottom navigation')
  if(document.querySelectorAll('nav button').length!==5)problems.push('tabs')
  return problems
}
async function layout(p,width,height,colorScheme){
  const name=width+'-'+colorScheme
  await p.goto(url)
  await select(p,'collaboration')
  if(width===1440||width===390)await snap(p,name+'-home')
  await tab(p,'agent')
  await p.locator('.members .stamp.loaded').first().waitFor()
  await snap(p,name+'-agents')
  assert.equal(await p.locator('#agent-preview').isVisible(),width>=960)
  for(const scaled of [false,true]){
    if(scaled){
      await p.evaluate(()=>{
        document.getElementById('project').selectedOptions[0].textContent='特别长的项目名称'.repeat(20)
        document.documentElement.style.fontSize='200%'
      })
    }
    await settle(p)
    const issues=await p.evaluate(geometry)
    if(issues.length||scaled&&[320,521,960].includes(width))await snap(p,name+'-zoom')
    assert.deepEqual(issues,[],name+' zoom='+scaled+' '+JSON.stringify(issues))
  }
  await p.evaluate(()=>document.documentElement.style.fontSize='')
  await p.focus('nav [data-id=agent]')
  await p.keyboard.press('ArrowRight')
  assert.equal(await p.getAttribute('nav [data-id=task]','aria-current'),'page')
  await p.keyboard.press('ArrowLeft')
  await p.click('#inbox')
  assert.equal(await p.getAttribute('#inbox','aria-current'),'page')
  assert.equal(await p.locator('nav [aria-current=page]').count(),0)
  await tab(p,'agent')
  if(width===390||width===1180){
    await mode(p,'graph')
    await snap(p,name+'-graph')
    await mode(p,'cards')
    await snap(p,name+'-cards')
    await mode(p,'tree')
    await detail(p,width)
    await state(p)
    await presentation(p,name)
    await fallback(p,width,height,name)
  }
  results.push({width,height,colorScheme})
}
async function detail(p,width){
  const row=p.locator('.members .work-button').last()
  await row.focus()
  const before=await p.evaluate(()=>scrollY)
  await row.press('Enter')
  if(width>=960){
    const toggle=p.locator('[data-op=toggle-preview]')
    await toggle.click()
    await refresh(p)
    assert.equal(await p.locator('#agent-preview').count(),0)
    assert.equal(await toggle.getAttribute('aria-expanded'),'false')
    await toggle.click()
    assert.ok(await p.locator('#agent-preview').isVisible())
    assert.ok(await row.evaluate(e=>e.classList.contains('is-selected')))
  }else{
    await p.click('#sheet [data-op=back]')
    assert.ok(await row.evaluate(e=>e===document.activeElement))
    assert.equal(await p.evaluate(()=>scrollY),before)
    await row.press('Space')
    await p.keyboard.press('Escape')
    assert.ok(await row.evaluate(e=>e===document.activeElement))
    assert.equal(await p.evaluate(()=>scrollY),before)
  }
}
async function state(p){
  await p.locator('[data-op=fold-agent]').first().click()
  await p.click('.agent-options>summary')
  await p.fill('#agentQuery','子')
  await p.evaluate(()=>document.getElementById('agentQuery').select())
  await refresh(p)
  assert.ok(await p.locator('#agentQuery').evaluate(e=>e===document.activeElement&&e.value==='子'&&e.selectionStart===0&&e.selectionEnd===1))
  await p.fill('#agentQuery','')
  await p.click('.agent-options>summary')
  await p.click('.past>summary')
  const row=p.locator('.past .work-button').last()
  await row.focus()
  const before=await p.evaluate(()=>scrollY)
  await refresh(p)
  assert.equal(await p.evaluate(()=>scrollY),before)
  assert.ok(await row.evaluate(e=>e===document.activeElement))
  assert.equal(await p.locator('.past[open]').count(),1)
  assert.equal(await p.locator('.agent-options[open]').count(),0)
  assert.equal(await p.locator('[data-op=fold-agent]').first().getAttribute('aria-expanded'),'false')
  await tab(p,'task')
  await p.click('[data-id=deliveries]')
  await p.selectOption('#range','week')
  await p.fill('#query','核对')
  await refresh(p)
  assert.equal(await p.inputValue('#range'),'week')
  assert.equal(await p.inputValue('#basis'),'finished')
  assert.equal(await p.inputValue('#query'),'核对')
  await tab(p,'agent')
}
async function presentation(p,name){
  const first=p.locator('.members .work-button').first()
  await first.click()
  if(await p.locator('#sheet').isVisible())await p.keyboard.press('Escape')
  const selected=await first.getAttribute('data-id')
  const enter=async()=>{
    await p.click('#fullscreen')
    await p.waitForSelector('body[data-presentation=fullscreen]')
    assert.ok(await p.evaluate(()=>document.fullscreenElement===document.documentElement))
  }
  await enter()
  await snap(p,name+'-fullscreen')
  await mode(p,'cards')
  await p.locator('.members .work-button').last().click()
  await p.keyboard.press('Escape')
  await p.click('#fullscreen')
  await p.waitForSelector('body:not([data-presentation])')
  assert.equal(await p.getAttribute('.members.tree .is-selected','data-id'),selected)
  await enter()
  await p.keyboard.press('Escape')
  await p.waitForSelector('body:not([data-presentation])')
  await enter()
  await p.evaluate(()=>document.exitFullscreen())
  await p.waitForSelector('body:not([data-presentation])')
  assert.equal(await p.getAttribute('.members.tree .is-selected','data-id'),selected)
}
async function fallback(p,width,height,name){
  // A real Permissions Policy denial exercises the WebView fallback without replacing browser APIs.
  await p.setViewportSize({width:1400,height:950})
  await p.setContent('<style>body{margin:0}iframe{border:0}</style><iframe allow="fullscreen \'none\'" width="'+width+'" height="'+height+'" src="'+url+'"></iframe>')
  const frame=p.frames().find(f=>f.parentFrame())
  await frame.waitForSelector('.source-summary')
  await tab(frame,'agent')
  assert.equal(await frame.evaluate(()=>document.fullscreenEnabled),false)
  for(const key of ['Escape','button']){
    await frame.click('#fullscreen')
    await frame.waitForSelector('body[data-presentation=panel]')
    assert.match(await frame.innerText('#presentation'),/面板内展开.*未开放全屏/)
    assert.equal(await frame.locator('nav').isVisible(),false)
    if(key==='Escape'){
      await settle(frame)
      await p.locator('iframe').screenshot({path:join(out,name+'-panel.png')})
      await p.keyboard.press('Escape')
    }else await frame.click('#fullscreen')
    await frame.waitForSelector('body:not([data-presentation])')
    assert.deepEqual(await frame.evaluate(geometry),[])
  }
}
async function run(){
  const browser=await chromium.launch({headless:true,executablePath:process.env.CHROME_BIN,args:['--disable-background-networking']})
  try{
    for(const width of [320,390,520,521,768,959,960,1180,1440]){
      const height=width===320?520:width<960?844:900,colorScheme=[320,520,768,960,1440].includes(width)?'dark':'light'
      const p=await browser.newPage({viewport:{width,height},locale:'zh-CN',timezoneId:'Asia/Shanghai',colorScheme,offline:true})
      p.setDefaultTimeout(4000)
      p.on('pageerror',e=>errors.push(e.message))
      p.on('request',r=>{if(/^https?:/.test(r.url()))errors.push('unexpected network request')})
      try{
        await layout(p,width,height,colorScheme)
        assert.deepEqual(errors,[])
        console.log('PASS',width)
      }catch(e){
        await p.screenshot({path:join(out,'failure.png')})
        console.error(width,errors)
        throw e
      }finally{await p.close()}
    }
    writeFileSync(join(out,'checks.json'),JSON.stringify({chrome:browser.version(),results,errors},null,2))
  }finally{await browser.close()}
}
run().catch(e=>{console.error(e);process.exitCode=1})
