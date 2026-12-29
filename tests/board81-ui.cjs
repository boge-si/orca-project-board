// Run only against scripts/preview71.mjs output. No desktop bridge or real project is needed.
const {chromium}=require(process.env.PLAYWRIGHT_CORE||'playwright-core')
const assert=require('node:assert/strict')
const {mkdirSync,writeFileSync}=require('node:fs')
const {join,relative}=require('node:path')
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
  await p.keyboard.press('Enter')
  assert.ok(await p.locator('nav [data-id=agent]').evaluate(e=>e===document.activeElement))
  await p.keyboard.press('ArrowRight')
  assert.equal(await p.getAttribute('nav [data-id=task]','aria-current'),'page')
  assert.ok(await p.locator('nav [data-id=task]').evaluate(e=>e===document.activeElement))
  await p.keyboard.press('ArrowLeft')
  assert.ok(await p.locator('nav [data-id=agent]').evaluate(e=>e===document.activeElement))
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
    await reports(p,name)
    await aggregate(p,name)
    await select(p,'native')
    await tab(p,'agent')
    const scrolls=await p.evaluate(async()=>{
      scrollTo(0,600)
      const positions=[scrollY]
      for(const mode of ['graph','cards','tree']){
        document.querySelector('[data-op=agent-view][data-id='+mode+']').click()
        await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))
        positions.push(scrollY)
      }
      return positions
    })
    assert.ok(scrolls[0]>0&&scrolls[0]===scrolls.at(-1),JSON.stringify(scrolls))
    await p.focus('[data-id=tree][data-op=agent-view]')
    for(const id of ['graph','cards','tree']){
      await p.keyboard.press('ArrowRight')
      await settle(p)
      assert.ok(await p.evaluate(id=>{
        const b=document.activeElement,r=b.getBoundingClientRect()
        return b.dataset.id===id&&b.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2))
      },id))
    }
    const reading=await p.evaluate(()=>{
      scrollTo(0,700)
      document.querySelector('[data-id=tree][data-op=agent-view]').focus({preventScroll:true})
      return scrollY
    })
    for(const key of ['ArrowRight','End','Home']){
      await p.keyboard.press(key)
      await settle(p)
    }
    assert.equal(await p.evaluate(()=>scrollY),reading)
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
async function reports(p,name){
  await p.evaluate(()=>{
    window.written=[]
    Object.defineProperty(navigator,'clipboard',{value:{writeText:async text=>{
      if(window.denyCopy)throw Error('not for display')
      if(window.deferCopy)await new Promise(resolve=>window.finishCopy=resolve)
      window.written.push(text)
    }}})
  })
  await tab(p,'home')
  await p.click('[data-op=report]')
  const text=p.locator('#report-text'),status=p.locator('#report-status'),copy=p.locator('[data-op=copy-report]')
  assert.equal(await text.evaluate(e=>e.readOnly),true)
  const first=await text.inputValue()
  assert.match(first,/项目日报.*项目看板升级/s)
  assert.doesNotMatch(first,/发布协作|PRIVATE|DO_NOT_USE|bot-group-member/)
  assert.deepEqual(await p.evaluate(()=>written),[])
  await snap(p,name+'-report')
  await copy.click()
  assert.deepEqual(await p.evaluate(()=>written),[first])
  await p.selectOption('#report-period','week')
  assert.equal(await text.inputValue(),'')
  assert.ok(await copy.isDisabled())
  await p.click('[data-op=generate-report]')
  const week=await text.inputValue()
  assert.match(week,/项目周报/)
  await p.evaluate(()=>window.denyCopy=true)
  await copy.click()
  assert.equal(await text.inputValue(),week)
  assert.ok(await text.evaluate(e=>e.selectionStart===0&&e.selectionEnd===e.value.length))
  assert.match(await status.innerText(),/手动复制/)
  await p.evaluate(()=>{window.denyCopy=false;window.deferCopy=true})
  await copy.click()
  await p.fill('#report-date','2026-01-01')
  assert.equal(await text.inputValue(),'')
  await p.click('[data-op=generate-report]')
  await p.evaluate(()=>window.finishCopy())
  assert.doesNotMatch(await status.innerText(),/已复制/)
  assert.match(await text.inputValue(),/2025-12-29 至 2026-01-04/)
  await text.evaluate(e=>e.value='changed')
  await copy.click()
  assert.ok(await copy.isDisabled())
  await p.keyboard.press('Escape')
  await select(p,'acceptance')
  await p.click('[data-op=report]')
  assert.match(await text.inputValue(),/本地验收与撤回/)
  assert.doesNotMatch(await text.inputValue(),/项目看板升级/)
  await p.keyboard.press('Escape')
}
async function aggregate(p,name){
  await p.selectOption('#project',{label:'全部项目'})
  await p.waitForSelector('.portfolio-summary')
  assert.equal(await p.locator('#top-links:visible,#inbox:visible,[data-op=share]:visible,[data-op=edit]:visible').count(),0)
  assert.equal(await p.locator('nav button').count(),3)
  assert.equal(await p.locator('.portfolio-entry').count(),await p.locator('#project option').count()-1)
  await snap(p,name+'-projects')
  const entry=p.locator('.portfolio-entry').filter({hasText:'本地验收与撤回'}).first()
  await entry.locator('summary').click()
  const selected=entry.locator('.portfolio-records button').first()
  await selected.waitFor()
  await selected.evaluate(e=>{e.scrollIntoView({block:'center'});e.focus({preventScroll:true})})
  const before=await p.evaluate(()=>scrollY)
  const [project,op,id]=JSON.parse(await selected.getAttribute('data-id'))
  await p.keyboard.press('Enter')
  await p.waitForSelector('dialog[open]')
  assert.equal(await p.inputValue('#project'),project)
  assert.equal(await p.innerText('#heading'),await p.evaluate(([op,id])=>({stage:stageById,task:taskById,agent:agentById})[op](id).name,[op,id]))
  await p.keyboard.press('Escape')
  await p.click('[data-op=portfolio-back]')
  await selected.waitFor()
  assert.ok(await selected.evaluate(e=>document.activeElement===e))
  assert.ok(Math.abs(before-await p.evaluate(()=>scrollY))<2)
  await tab(p,'agent')
  await p.waitForSelector('.portfolio-entry')
  await snap(p,name+'-bots')
  await tab(p,'todo')
  await snap(p,name+'-risks')
  await p.click('[data-op=report]')
  const report=await p.inputValue('#report-text')
  assert.match(report,/已读取 14 个项目/)
  assert.match(report,/本地验收与撤回/)
  assert.match(report,/项目看板升级/)
  assert.match(report,/当前已知 · Bot/)
  assert.doesNotMatch(report,/recordKey|executionKey|record-[a-f0-9]{24}|data:image|PRIVATE/)
  await p.evaluate(()=>window.deferCopy=false)
  await p.click('[data-op=copy-report]')
  assert.equal(await p.evaluate(()=>written.at(-1)),report)
  await p.keyboard.press('Escape')
  assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth),await p.evaluate(()=>innerWidth))
}
async function fallback(p,width,height,name){
  // A real Permissions Policy denial exercises the WebView fallback without replacing browser APIs.
  await p.setViewportSize({width:1400,height:950})
  const wrapper=join(out,'restricted-'+width+'.html')
  const src=relative(out,file).replaceAll('\\','/')
  writeFileSync(wrapper,'<style>body{margin:0}iframe{border:0}</style><iframe allow="fullscreen \'none\'" width="'+width+'" height="'+height+'" src="'+src+'"></iframe>')
  await p.goto(pathToFileURL(wrapper).href)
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
      p.on('pageerror',e=>errors.push(e.stack))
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
