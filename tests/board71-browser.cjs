// Run against the isolated preview only. No Orca connection.
const {chromium}=require(process.env.PLAYWRIGHT_CORE||'playwright-core')
const assert=require('node:assert/strict')
const {join}=require('node:path')
const {mkdirSync,writeFileSync}=require('node:fs')
const {pathToFileURL}=require('node:url')
const [file,out]=process.argv.slice(2)
if(!file||!out)throw Error('node tests/board71-browser.cjs <preview.html> <out>')
mkdirSync(out,{recursive:true})

async function exercise(page,name){
  const by=(op,id)=>'[data-op="'+op+'"]'+(id?'[data-id="'+id+'"]':'')
  const click=(op,id)=>page.locator(by(op,id)).first().click()
  const shot=async step=>{
    assert.deepEqual(await page.evaluate(()=>[document.documentElement,document.querySelector('dialog[open]')].filter(Boolean)
      .filter(el=>el.scrollWidth>el.clientWidth+1).map(el=>el.tagName)),[])
    await page.screenshot({path:join(out,name+'-'+step+'.png')})
  }
  async function metrics(){
    const value=selector=>page.locator(selector).first().textContent()
    return {
      members:await value('.source-summary b'),
      running:await value(by('overview','running')+' strong'),
      review:await value(by('overview','review')+' strong'),
      progress:await value('.dispatch-summary .progress-key b'),
      sessions:await value('.dispatch-summary [data-id="agent"] strong')
    }
  }
  await page.goto(pathToFileURL(file).href)
  await page.waitForSelector('.source-summary')
  const before=await metrics()
  assert.deepEqual(before,{members:'群成员会话 1',running:'3',review:'11',progress:'45 / 49 · 92%',sessions:'3'})
  await shot('before')
  await click('links','pending')
  const picks=page.locator('[data-member]')
  await picks.first().waitFor()
  assert.equal(await picks.count(),6)
  assert.match(await page.innerText('#sheet'),/新成员需另行确认/)
  assert.doesNotMatch(await page.innerText('#sheet'),/<time|PRIVATE|DO_NOT_USE|bot-group-member/)
  assert.equal(await page.locator('.member-pick time').count(),6)
  assert.equal(await page.locator('[data-id^="room-"]').count(),0)
  assert.ok(await page.locator(by('add-members')).isDisabled())
  for(const checkbox of await picks.all())await checkbox.check()
  assert.match(await page.innerText('#batch-count'),/已选 6/)
  await shot('select')
  const list=page.locator('#batch-review ol')
  await page.locator('#batch-review summary').press('Space')
  assert.deepEqual(await list.locator('li').allInnerTexts(),await page.locator('.member-pick b').allTextContents())
  await page.keyboard.press('Tab')
  assert.ok(await list.evaluate(el=>document.activeElement===el))
  await page.keyboard.press('End')
  await page.waitForFunction(()=>{const el=document.querySelector('#batch-review ol');return el.scrollTop+el.clientHeight>=el.scrollHeight-1})
  await shot('selected-list')
  await page.keyboard.press('Tab')
  assert.ok(await page.locator(by('add-members')).evaluate(el=>document.activeElement===el))
  await click('add-members')
  await page.click('[data-op=confirm-plan]')
  await page.waitForSelector('.source-summary b:text("群成员会话 6")')
  const after=await metrics()
  assert.deepEqual(after,{...before,members:'群成员会话 6',review:'16',sessions:'8'})
  await shot('linked')
  await page.click('#refresh')
  await page.waitForSelector('#refresh:enabled')
  assert.deepEqual(await metrics(),after)
  await page.click('nav [data-id=agent]')
  await page.click('.agent-options>summary')
  assert.match(await page.innerText('.agent-summary'),/3 运行中.*5 历史.*8 个会话/s)
  await page.click('.agent-options>summary')
  await click('agent-view','tree')
  await page.click('.past>summary')
  const row=page.locator('#agentBody .member-layout>div [data-agent-id]')
  for(const [kind,target] of [['main',row.filter({hasText:'统筹'}).first()],
    ['child',row.filter({hasText:'子智能体'}).first()],['history',row.filter({hasText:'历史会话'}).first()]]){
    if(kind==='history'&&!await target.isVisible())await page.click('.past>summary')
    assert.ok(await target.isVisible())
    await target.press('Enter')
    if(page.viewportSize().width>=941){
      assert.ok(await page.locator('#agent-preview').isVisible())
      await page.click('[data-op=agent-more]')
    }
    const text=await page.innerText('#sheet')
    assert.ok(await page.locator('#sheet [data-avatar-note]').isHidden())
    assert.ok(await page.locator('#sheet .dialog-top .stamp svg').isVisible())
    if(kind==='child')assert.match(text,/父会话\s+主会话/)
    if(kind==='main')assert.equal(await page.locator('#sheet [data-agent-id]').count(),2)
    if(kind==='history'){
      assert.match(text,/来源.*历史会话.*更新时间/s)
      assert.doesNotMatch(text,/未记录|智能体|当前工作|状态停留|父会话|未关联任务/)
    }
    await shot(kind)
    await page.keyboard.press('Escape')
  }
  await click('agent-view','graph')
  const narrow=page.viewportSize().width<=560
  const toggle=page.locator(by('full-graph'))
  assert.equal(await page.locator('.members.graph [data-agent-id],.past [data-agent-id]').count(),8)
  await toggle.press('Enter')
  assert.equal(await page.locator('.g-node[data-node-kind=agent]').count(),8)
  const scale=page.locator('.section-title '+by('graph-compact'))
  await scale.scrollIntoViewIfNeeded()
  assert.equal(await page.locator('.graph-legend span').count(),6)
  const graph=await page.evaluate(()=>{
    const title=document.querySelector('#agentBody .section-title')
    const rows=new Set([...document.querySelectorAll('.graph-legend span')].map(el=>Math.round(el.getBoundingClientRect().top)))
    const y=title.querySelector('h2').getBoundingClientRect().top
    return {lines:rows.size,aligned:[...title.querySelectorAll('button')].every(b=>Math.abs(b.getBoundingClientRect().top-y)<10),
      overflow:[title,document.querySelector('.graph-legend'),document.querySelector('.graph-wrap')].some(el=>el.scrollWidth>el.clientWidth+1)}
  })
  assert.deepEqual(graph,{lines:narrow?2:1,aligned:true,overflow:false})
  await shot('graph')
  await scale.press('Space')
  assert.ok(await scale.evaluate(el=>document.activeElement===el))
  await page.locator('.g-node').first().press('Enter')
  await page.locator('#sheet').waitFor()
  await page.keyboard.press('Escape')
  if(narrow){
    await toggle.press('Space')
    assert.ok(await toggle.evaluate(el=>document.activeElement===el))
    assert.equal(await page.locator('.members.graph [data-agent-id],.past [data-agent-id]').count(),8)
  }
  await click('agent-view','cards')
  assert.equal(await page.locator('.members.cards [data-agent-id],.past [data-agent-id]').count(),8)
  await shot('agents')
  await click('agent-view','tree')
  await click('links')
  const member=page.locator('.link-option').filter({has:page.locator('[data-id^="member-"][data-op="remove-link"]')}).nth(1)
  assert.match(await member.innerText(),/0 项未归属/)
  assert.doesNotMatch(await member.innerText(),/#\d+/)
  const label=await member.locator('b').textContent()
  await member.locator('button').click()
  await click('confirm-remove-link')
  await page.waitForSelector('.source-summary b:text("群成员会话 5")')
  await page.click('nav [data-id=home]')
  assert.equal((await metrics()).review,'15')
  await click('links','pending')
  const released=page.locator('.member-pick').filter({hasText:label})
  const number=(await released.innerText()).match(/#(\d+)/)[1]
  await page.fill('#item-number',number)
  await click('lookup','item')
  await page.locator('[data-op="add-link"][data-id^="item-"]').click()
  await page.click('[data-op=confirm-plan]')
  await page.waitForSelector('dialog',{state:'hidden'})
  assert.equal((await metrics()).review,'16')
  await page.selectOption('#project','studio')
  await page.waitForSelector('.source-summary b:text("群成员会话 1")')
  await click('links','pending')
  const room=page.locator('[data-op="add-link"][data-id^="room-"]')
  await room.waitFor()
  await shot('room')
  await room.click()
  await page.click('[data-op=confirm-plan]')
  await page.waitForSelector('.source-summary b:text("群成员会话 4")')
  assert.equal((await metrics()).review,'9')
  await click('links')
  await page.locator('[data-id^="room-"][data-op="remove-link"]').click()
  await click('confirm-remove-link')
  await page.waitForSelector('.source-summary b:text("群成员会话 1")')
  await click('links')
  await page.locator('summary').filter({hasText:'自动显示'}).click()
  await page.locator('[data-id^="auto-member-"]').click()
  await click('confirm-remove-link')
  await page.waitForSelector('dialog',{state:'hidden'})
  assert.equal((await metrics()).running,'0')
  await page.selectOption('#project','paper')
  await page.waitForSelector('.source-summary b:text("群成员会话 5")')
  assert.equal((await metrics()).review,'16')
  await page.selectOption('#project','studio')
  await page.waitForSelector('.source-summary b:text("群成员会话 1")')
  assert.equal((await metrics()).running,'0')
  await click('links')
  await click('restore-link')
  await page.click('[data-op=confirm-plan]')
  await page.waitForSelector('dialog',{state:'hidden'})
  assert.equal((await metrics()).running,'3')
  await page.click('nav [data-id=tree]')
  assert.doesNotMatch(await page.innerText('#rows'),/未知/)
  await shot('workspace')
  await page.locator('#rows [data-op=tree]').first().click()
  assert.doesNotMatch(await page.innerText('#sheet'),/工作区状态\s*.*未知/)
  await page.keyboard.press('Escape')
  return {name,before,after,graph}
}

async function failureStates(page){
  await page.reload()
  await page.waitForSelector('.source-summary')
  await page.evaluate(()=>{
    const request=window.orca.plugin.request
    window.orca.plugin.request=async(op,args)=>{
      if(op==='link')throw Error('来源已变化，本次全部未保存，请重新核实')
      if(op==='findLinks'&&args.lookup==='199')return {id:args.id,partial:true,choices:[]}
      if(op==='findLinks'&&args.lookup==='198')return {id:'studio',partial:false,choices:[{key:'bad',label:'WRONG_PROJECT'}]}
      return request(op,args)
    }
  })
  await page.click('[data-id=pending]')
  await page.locator('[data-member]').nth(0).check()
  await page.locator('[data-member]').nth(1).check()
  await page.click('[data-op=add-members]')
  await page.click('[data-op=confirm-plan]')
  assert.match(await page.innerText('#saveError'),/全部未保存/)
  assert.equal(await page.locator('[data-member]:checked').count(),2)
  assert.match(await page.innerText('.source-summary'),/群成员会话 1/)
  await page.click('[data-op=reload-conflict]')
  await page.waitForSelector('dialog',{state:'hidden'})
  await page.click('[data-op=links][data-id=""]')
  for(const [number,text] of [['199',/暂停新增/],['198',/项目已变化/]]){
    await page.fill('#item-number',number)
    await page.click('[data-op=lookup][data-id=item]')
    assert.match(await page.innerText('#link-results'),text)
    assert.doesNotMatch(await page.innerText('#sheet'),/WRONG_PROJECT/)
    assert.equal(await page.locator('[data-op=add-link]').count(),0)
  }
}

async function sourceChecks(page,name){
  const loc=s=>page.locator(s)
  const click=s=>loc(s).first().click()
  const manage=()=>click('[data-op=links][data-id=""]')
  const pending=()=>click('[data-op=links][data-id=pending]')
  const close=()=>click('#sheet [data-op=close]')
  const remove=async selector=>{
    await click(selector)
    await click('[data-op=confirm-remove-link]')
    await loc('#sheet').waitFor({state:'hidden'})
  }
  const shot=async suffix=>{
    assert.deepEqual(await page.evaluate(()=>[document.documentElement,...document.querySelectorAll('dialog[open],.link-scroll,.brand')]
      .filter(e=>e.scrollWidth>e.clientWidth+1).map(e=>e.className||e.tagName)),[])
    await page.screenshot({path:join(out,name+'-'+suffix+'.png')})
  }
  const input=loc('#item-number')
  const enter=async value=>{await input.fill(value);await input.press('Enter')}
  const results=loc('#link-results')
  const auto=()=>loc('summary').filter({hasText:'自动显示'}).click()
  await page.reload()
  await manage()
  await enter('#0')
  assert.match(await results.innerText(),/有效的事项编号/)
  await input.fill('113')
  for(const init of [{isComposing:true},{keyCode:229}]){
    const ignored=await input.evaluate((el,props)=>el.dispatchEvent(new KeyboardEvent('keydown',
      {bubbles:true,cancelable:true,key:'Enter',...props})),init)
    assert.ok(ignored)
    assert.equal(await results.innerText(),'')
  }
  await input.press('Enter')
  const keyboard=await results.innerText()
  assert.match(keyboard,/事项 #113/)
  await click('[data-op=lookup][data-id=item]')
  assert.equal(await results.innerText(),keyboard)
  await page.fill('#group-name','未匹配')
  assert.equal(await input.inputValue(),'')
  assert.equal(await results.innerText(),'')
  await close()
  const checks=[],unassigned=[]
  for(const n of [112,113,108,109]){
    const studio=n<110,id=studio?'studio':'paper'
    if(await page.inputValue('#project')!==id)await page.selectOption('#project',id)
    const progress=loc('.dispatch-summary .progress-key b')
    const before=await progress.textContent()
    const check=async gap=>{
      assert.equal(await progress.textContent(),before)
      const summary=await page.innerText('.source-summary')
      const actual=Number(summary.match(/另有 (\d+) 条未归属事项/)?.[1]||0)
      assert.equal(actual,gap,summary)
      await click('[data-op=overview][data-id=review]')
      assert.equal(await loc('#sheet .record-meta').filter({hasText:'#'+n}).count(),gap===(studio?3:5)?0:1)
      await close()
      return actual
    }
    const remaining=studio?2:4
    await manage()
    await enter(String(n))
    const who=await results.locator('.link-option:has([data-id^="member-"]) b').textContent()
    await click('[data-op=add-link][data-id^="item-"]')
    await page.click('[data-op=confirm-plan]')
    const steps=[await check(remaining)]
    await pending()
    const member=loc('.member-pick').filter({hasText:who})
    assert.match(await member.innerText(),/0 项未归属/)
    assert.ok(await member.locator('input').isEnabled())
    await auto()
    assert.doesNotMatch(await loc('#link-results').innerText(),new RegExp('#'+n))
    assert.doesNotMatch(await loc('.link-option:has([data-id^="auto-member-"])').innerText(),new RegExp('#'+n))
    assert.equal(await loc('#sheet .link-option').filter({hasText:'#'+n}).count(),1)
    if(studio){
      const room=loc('.link-option:has([data-id^="room-"])')
      assert.match(await room.innerText(),/2 项未归属/)
      await room.scrollIntoViewIfNeeded()
      await shot('room-after-'+n)
      await room.locator('button').click()
      await page.click('[data-op=confirm-plan]')
      steps.push(await check(0))
      await click('#refresh')
      steps.push(await check(0))
      await manage()
      assert.match(await room.innerText(),/0 项未归属/)
      assert.doesNotMatch(await room.innerText(),/#\d+/)
      await shot('overlap-'+n)
      await remove('[data-op=remove-link][data-id^="room-"]')
      steps.push(await check(remaining))
      await manage()
    }else{
      await member.scrollIntoViewIfNeeded()
      await shot('member-after-'+n)
      await close()
      if(n===113){
        const free=async (value,record=true)=>{
          assert.match(await progress.textContent(),/45 \/ 49/)
          const actual=Number((await page.innerText('.dispatch-summary')).match(/(\d+) 未归组/)[1])
          assert.equal(actual,value)
          if(record)unassigned.push(actual)
        }
        await free(38)
        await manage()
        await auto()
        await remove('.link-option:has-text("#101") [data-op=remove-link]')
        await free(39)
        assert.match(await page.innerText('#stamp'),/38→39/)
        assert.match(await page.innerText('.dispatch-summary'),/未归组.*派发完成率不受影响/s)
        await loc('.dispatch-summary').scrollIntoViewIfNeeded()
        await shot('disabled-101')
        await click('#refresh')
        await free(39,false)
        await manage()
        await enter('101')
        assert.match(await results.innerText(),/#101.*已停用/s)
        assert.doesNotMatch(await results.innerText(),/#112|关联成员|确认整群/)
        assert.equal(await results.locator('[data-op=add-link]').count(),0)
        await shot('restore-101')
        await results.locator('[data-op=restore-link]').click()
        await page.click('[data-op=confirm-plan]')
        await free(38)
        assert.match(await page.innerText('#stamp'),/39→38/)
        steps.push(await check(remaining))
      }
      await manage()
    }
    await remove('[data-op=remove-link][data-id^="item-"]')
    steps.push(await check(remaining+1))
    checks.push({id,n,gaps:steps,dispatch:before})
  }
  return {checks,unassigned,lookup:'Enter, click, IME flags, invalid, changed'}
}

async function run(){
  const browser=await chromium.launch({headless:true,executablePath:process.env.CHROME_BIN,args:['--disable-background-networking']})
  const checks=[],errors=[]
  try{
    for(const colorScheme of ['light','dark'])for(const [width,height] of [[320,520],[320,660],[390,844],[1180,950]]){
      const p=await browser.newPage({viewport:{width,height},colorScheme,locale:'zh-CN',offline:true,timezoneId:'Asia/Shanghai'})
      p.setDefaultTimeout(4500)
      p.on('pageerror',e=>errors.push(String(e)))
      p.on('request',r=>{if(/^https?:/.test(r.url()))errors.push(r.url())})
      const name=colorScheme+'-'+width+'x'+height
      try{
        const check=await exercise(p,name)
        if(height!==660)check.sources=await sourceChecks(p,name)
        if(width===390){
          await failureStates(p)
          check.failureStates='rejected batch, incomplete lookup, wrong project'
        }
        checks.push(check)
      }
      catch(error){
        await p.screenshot({path:join(out,'failure.png')})
        throw error
      }
      console.log('PASS',name)
      await p.close()
    }
    assert.deepEqual(errors,[])
  }finally{
    writeFileSync(join(out,'results.json'),JSON.stringify({chrome:browser.version(),checks,errors},null,2))
    await browser.close()
  }
}
run().catch(e=>{console.error(e);process.exitCode=1})
