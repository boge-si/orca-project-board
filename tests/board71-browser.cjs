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
  await click('add-members')
  await page.waitForSelector('.source-summary b:text("群成员会话 6")')
  const after=await metrics()
  assert.deepEqual(after,{...before,members:'群成员会话 6',review:'16',sessions:'8'})
  await shot('linked')
  await page.click('#refresh')
  await page.waitForSelector('#refresh:enabled')
  assert.deepEqual(await metrics(),after)
  await page.click('nav [data-id=agent]')
  assert.match(await page.innerText('.agent-summary'),/3 运行中.*5 历史.*8 个会话/s)
  await click('agent-view','graph')
  await click('agent-view','cards')
  assert.equal(await page.locator('.agent-card').count(),8)
  await shot('agents')
  await click('agent-view','tree')
  await click('links')
  const member=page.locator('.link-option').filter({has:page.locator('[data-id^="member-"][data-op="remove-link"]')}).nth(1)
  const number=(await member.innerText()).match(/#(\d+)/)[1]
  await member.locator('button').click()
  await click('confirm-remove-link')
  await page.waitForSelector('.source-summary b:text("群成员会话 5")')
  await page.click('nav [data-id=home]')
  assert.equal((await metrics()).review,'15')
  await click('links')
  await page.fill('#item-number',number)
  await click('lookup','item')
  await page.locator('[data-op="add-link"][data-id^="item-"]').click()
  await page.waitForSelector('dialog',{state:'hidden'})
  assert.equal((await metrics()).review,'16')
  await page.selectOption('#project','studio')
  await page.waitForSelector('.source-summary b:text("群成员会话 1")')
  await click('links','pending')
  const room=page.locator('[data-op="add-link"][data-id^="room-"]')
  await room.waitFor()
  await shot('room')
  await room.click()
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
  await page.waitForSelector('dialog',{state:'hidden'})
  assert.equal((await metrics()).running,'3')
  return {name,before,after}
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

async function run(){
  const browser=await chromium.launch({headless:true,executablePath:process.env.CHROME_BIN,args:['--disable-background-networking']})
  const checks=[],errors=[]
  try{
    for(const colorScheme of ['light','dark'])for(const [width,height] of [[320,660],[390,844],[1180,950]]){
      const p=await browser.newPage({viewport:{width,height},colorScheme,locale:'zh-CN',offline:true,timezoneId:'Asia/Shanghai'})
      p.setDefaultTimeout(4500)
      p.on('pageerror',e=>errors.push(String(e)))
      p.on('request',r=>{if(/^https?:/.test(r.url()))errors.push(r.url())})
      const name=colorScheme+'-'+width+'x'+height
      try{
        const check=await exercise(p,name)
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
