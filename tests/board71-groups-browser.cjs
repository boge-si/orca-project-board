// Drive the real production panel with the isolated preview. No host or external requests.
const {chromium}=require(process.env.PLAYWRIGHT_CORE||'playwright-core')
const assert=require('node:assert/strict')
const {mkdirSync,writeFileSync}=require('node:fs')
const {join}=require('node:path')
const {pathToFileURL}=require('node:url')
const [file,out]=process.argv.slice(2)
if(!file||!out)throw Error('node tests/board71-groups-browser.cjs <index.html> <out>')
mkdirSync(out,{recursive:true})

async function exercise(page,name){
  const loc=s=>page.locator(s)
  const click=s=>loc(s).first().click()
  const pending='[data-op=links][data-id=pending]',manage='[data-op=links][data-id=""]'
  const close='[data-op=close]',confirm='[data-op=add-members]'
  const picks=loc('[data-member]'), checked=loc('[data-member]:checked')
  const group=loc('#group-name')
  const review=loc('#batch-review')
  const lookup=async title=>{
    await group.fill(title)
    await click('[data-op=lookup][data-id=group]')
  }
  const item=async n=>{
    await page.fill('#item-number',n)
    await click('[data-op=lookup][data-id=item]')
  }
  const select=async id=>{
    await page.selectOption('#project',id)
    await page.waitForSelector('.source-summary')
    assert.equal(await page.inputValue('#project'),id)
  }
  const count=async (members,review)=>{
    assert.equal(await page.textContent('.source-summary b'),'群成员会话 '+members)
    assert.equal(await page.textContent('[data-op=overview][data-id=review] strong'),String(review))
  }
  const shot=async suffix=>{
    assert.deepEqual(await page.evaluate(()=>[document.documentElement,...document.querySelectorAll('dialog[open],.link-scroll,.batch-bar')]
      .filter(e=>e.scrollWidth>e.clientWidth+1).map(e=>e.className||e.tagName)),[])
    await page.screenshot({path:join(out,name+'-'+suffix+'.png')})
  }
  async function checkLayout(atFocus=false){
    const r=await page.evaluate(()=>{
      const rect=s=>document.querySelector(s).getBoundingClientRect()
      const list=rect('.link-scroll'),bar=rect('.batch-bar'),top=rect('.dialog-top'),button=rect('[data-op=add-members]')
      const focused=document.activeElement.closest('.member-pick')
      const label=focused?.getBoundingClientRect()
      const center=document.elementFromPoint(button.x+button.width/2,button.y+button.height/2)
      return {listTop:list.top,listEnd:list.bottom,barTop:bar.top,barEnd:bar.bottom,headerEnd:top.bottom,
        reachable:center?.dataset.op==='add-members',inWindow:bar.bottom<=innerHeight&&top.top>=0,
        wholeFocus:!!label&&label.top>=list.top-1&&label.bottom<=list.bottom+1}
    })
    assert.ok(r.listTop>=r.headerEnd-1&&r.listEnd<=r.barTop+1&&r.barEnd>r.barTop)
    assert.ok(r.reachable&&r.inWindow)
    if(atFocus)assert.ok(r.wholeFocus,'The complete focused member must fit between header and actions')
    return r
  }

  await page.goto(pathToFileURL(file).href)
  await page.waitForSelector('.source-summary')
  assert.doesNotMatch(await page.innerText('#view'),/当前状态未知|无心跳数据/)
  assert.match(await page.innerText('#view'),/运行数仅统计可观测的主子会话，历史会话单列/)
  assert.ok(await page.locator('.source-summary span').first().evaluate(el=>parseFloat(getComputedStyle(el).borderLeftWidth)>0))
  await click(pending)
  await picks.first().waitFor()
  assert.match(await loc('.member-pick').first().innerText(),/主子会话已自动显示.*只补充/)
  const initial=await checkLayout()
  assert.equal(await loc('.link-scroll').evaluate(el=>el.scrollTop),0)
  await shot('01-initial')
  const focused=[]
  let confirmed=false
  for(let i=0;i<22;i++){
    await page.keyboard.press('Tab')
    const state=await page.evaluate(()=>({member:[...document.querySelectorAll('[data-member]')].indexOf(document.activeElement),
      op:document.activeElement.dataset.op,id:document.activeElement.id}))
    if(state.id==='group-name')assert.ok(await group.isVisible())
    if(state.member>=0){
      await checkLayout(true)
      focused.push(state.member)
      if(state.member===5){
        await page.keyboard.press('Space')
        assert.equal(await checked.count(),1)
        assert.ok((await review.innerText()).includes(await loc('.member-pick b').last().innerText()))
        await checkLayout(true)
        if(page.viewportSize().width===320)assert.ok(await loc('.link-scroll').evaluate(el=>el.scrollTop>0))
        await shot('02-last-focus')
      }
    }
    if(state.op==='add-members'){confirmed=true;break}
  }
  assert.deepEqual(focused,[0,1,2,3,4,5])
  assert.ok(confirmed)
  await checkLayout()
  await click(confirm)
  await page.click('[data-op=confirm-plan]')
  await page.waitForSelector('dialog',{state:'hidden'})
  await count(2,11) // The last candidate has no unassigned work.
  await click('nav [data-id=agent]')
  assert.doesNotMatch(await page.innerText('#view'),/当前状态未知|无心跳数据/)
  await click('.agent-options>summary')
  await click('[data-op=agent-filter][data-id=history]')
  assert.equal(await page.innerText('#agentCount'),'1 / 4 个会话')
  await click('[data-op=agent-filter][data-id=unknown]')
  assert.equal(await page.innerText('#agentCount'),'0 / 4 个会话')
  assert.equal(await page.innerText('[data-op=agent-filter][data-id=unknown]'),'未上报')
  await click('[data-op=agent-filter][data-id=all]')
  await shot('03-agents')
  await select('blank')
  await count(0,0)
  assert.equal(await page.textContent('[data-op=overview][data-id=running] strong'),'0')
  await shot('04-blank')
  await click(pending)
  assert.equal(await picks.count(),2)
  assert.equal(await checked.count(),0)
  await click(close)
  await select('mixed')
  await count(1,1)
  await click(pending)
  assert.match(await page.innerText('#sheet'),/多项目来源.*按编号/)
  assert.equal(await picks.count(),0)
  for(const n of ['103','105']){
    await item(n)
    assert.equal(await loc('[data-op=add-link]').count(),0)
  }
  await item('102')
  assert.equal(await loc('[data-op=add-link]').count(),1)
  assert.match(await page.innerText('#link-results'),/仅该事项/)
  await shot('05-mixed')
  await click('[data-op=add-link][data-id^=item-]')
  await page.click('[data-op=confirm-plan]')
  await count(1,2)

  await select('ambiguous')
  await click(pending)
  assert.equal(await loc('[data-member]:disabled').count(),3)
  const layout=await loc('.member-pick').first().evaluate(el=>{
    const list=el.closest('.link-scroll'),bounds=list.getBoundingClientRect()
    const row=el.getBoundingClientRect(),note=el.querySelector('.needs-review')
    const reason=note.getBoundingClientRect()
    return {scroll:list.scrollTop,clearance:bounds.bottom-row.bottom,reason:note.textContent,
      visible:row.top>=bounds.top&&reason.bottom<=bounds.bottom&&document.elementFromPoint(reason.x+4,reason.bottom-2)===note}
  })
  assert.equal(layout.scroll,0)
  assert.ok(layout.clearance>=0&&layout.visible,JSON.stringify(layout))
  assert.match(layout.reason,/需核对来源.*多个会话/)
  assert.match(await loc('.needs-review').last().innerText(),/缺少群名/)
  assert.match(await page.innerText('#sheet'),/不进入共享或 MCP.*不保存.*混用项目.*已禁选/s)
  await shot('06-first-disabled')
  await lookup('重名演练组')
  assert.match(await page.innerText('#link-results'),/无法唯一核实来源.*事项编号/)
  assert.equal(await picks.count(),0)
  assert.equal(await loc('.batch-bar').isVisible(),false)
  await shot('06-ambiguous')
  await click(close)
  await select('practice')
  await count(0,0)
  await click(pending)
  assert.equal(await loc('[data-member]:disabled').count(),4)
  assert.equal(await loc('[data-member]:enabled').count(),0)
  assert.match(await page.innerText('#sheet'),/仅在本机临时比对，不保存、不列出群名，不按名称自动归属/)
  await shot('07-disabled')
  await lookup('春季')
  assert.equal(await picks.count(),0)
  await group.fill('春季排期组')
  await page.keyboard.press('Enter')
  assert.equal(await loc('[data-member]:enabled').count(),2)
  assert.equal(await checked.count(),0)
  assert.ok(await loc(confirm).isDisabled())
  assert.doesNotMatch(await loc('#sheet').innerHTML(),/春季排期组|秋季排期组|PRIVATE|bot-group-member|DO_NOT_USE/)
  assert.match(await page.innerText('#link-results'),/只确认所勾选会话，新 Bot 需另行确认/)
  await picks.first().check()
  const labels=await loc('.member-pick b').allTextContents()
  assert.ok((await review.innerText()).includes(labels[0]))
  await picks.last().check()
  await review.locator('summary').press('Enter')
  assert.deepEqual(await review.locator('li').allInnerTexts(),labels)
  assert.doesNotMatch(await review.innerHTML(),/春季排期组|秋季排期组|PRIVATE|bot-group-member|member-|DO_NOT_USE/)
  await checkLayout()
  await shot('08-batch')
  await group.fill('秋季排期组')
  assert.equal(await picks.count(),0)
  assert.ok(await loc(confirm).isHidden())
  assert.equal(await review.textContent(),'已选 0 个会话')
  await page.keyboard.press('Enter')
  assert.equal(await checked.count(),0)
  await picks.last().check()
  await item('101')
  assert.equal(await review.textContent(),'已选 0 个会话')
  assert.equal(await group.inputValue(),'')
  assert.equal(await picks.count(),0)
  assert.ok(await loc(confirm).isHidden())
  await lookup('秋季排期组')
  await picks.last().check()
  await click(close)
  await select('blank')
  await count(0,0)
  await click(pending)
  assert.equal(await group.inputValue(),'')
  assert.equal(await checked.count(),0)
  await click(close)
  await select('practice')
  await click(manage)
  await lookup('春季排期组')
  assert.equal(await checked.count(),0)
  await picks.first().check()
  await checkLayout(true)
  await shot('08-exact')
  await click(confirm)
  await page.click('[data-op=confirm-plan]')
  await count(1,0)
  await click('#demo-arrive')
  await count(1,1)
  await click('[data-op=overview][data-id=review]')
  const work=await page.innerText('#sheet')
  assert.match(work,/春季工作 · 101/)
  assert.doesNotMatch(work,/秋季工作|春季工作 · 102/)
  await shot('09-selected-only')
  await click(close)
  await click(manage)
  assert.equal(await group.inputValue(),'')
  await click('[data-op=remove-link][data-id^=member-]')
  await click('[data-op=confirm-remove-link]')
  await count(0,0)
  await click('#refresh')
  await count(0,0)
  await click(pending)
  await lookup('秋季排期组')
  await picks.first().check()
  await click(confirm)
  await page.click('[data-op=confirm-plan]')
  await count(1,1)
  await click('[data-op=overview][data-id=review]')
  const autumn=await page.innerText('#sheet')
  assert.match(autumn,/秋季工作 · 103/)
  assert.doesNotMatch(autumn,/春季工作|秋季工作 · 104/)
  await shot('10-autumn')
  await click(close)
  await select('blank')
  await click(pending)
  await lookup('入门练习组')
  assert.equal(await picks.count(),2)
  await picks.first().check()
  await click(confirm)
  await page.click('[data-op=confirm-plan]')
  await count(1,0)
  await click(manage)
  await click('[data-op=remove-link][data-id^=member-]')
  await click('[data-op=confirm-remove-link]')
  await count(0,0)
  await select('mixed')
  await count(1,2)
  return {name,initial,focused,confirmed,reviewed:[101,103],revoked:true,firstDisabled:layout}
}

async function lateAndPrivacy(page){
  await page.selectOption('#project','practice')
  await page.evaluate(()=>{
    const request=window.orca.plugin.request
    window.orca.plugin.request=async(op,args)=>{
      if(op==='link')throw Error(args.groupName)
      if(op==='findLinks'&&args.groupName==='PRIVATE_QUERY')throw Error(args.groupName)
      if(op==='findLinks'&&args.lookup==='group'&&window.delayNext){
        window.delayNext=false
        const delayed=new Promise(done=>window.resumeLookup=done).then(()=>request(op,args))
        window.finishLookup=async()=>{window.resumeLookup();await delayed}
        return delayed
      }
      return request(op,args)
    }
  })
  const open=()=>page.click('[data-op=links][data-id=""]')
  const search=async name=>{
    await page.fill('#group-name',name)
    await page.click('[data-op=lookup][data-id=group]')
  }
  await open()
  await search('PRIVATE_QUERY')
  assert.match(await page.innerText('#link-results'),/无法查询/)
  assert.doesNotMatch(await page.innerText('#sheet'),/PRIVATE_QUERY/)
  await page.evaluate(()=>window.delayNext=true)
  await search('春季排期组')
  await page.fill('#group-name','秋季排期组')
  await page.evaluate(()=>window.finishLookup())
  assert.equal(await page.innerText('#link-results'),'')
  await search('秋季排期组')
  await page.locator('[data-member]').first().check()
  await page.click('[data-op=add-members]')
  await page.click('[data-op=confirm-plan]')
  assert.match(await page.innerText('#saveError'),/刷新核对/)
  assert.doesNotMatch(await page.innerText('#sheet'),/PRIVATE_QUERY|秋季排期组/)
  await page.evaluate(()=>window.delayNext=true)
  await search('春季排期组')
  await page.selectOption('#project','blank')
  await open()
  await page.evaluate(()=>window.finishLookup())
  await page.waitForSelector('#group-name')
  assert.equal(await page.inputValue('#group-name'),'')
  assert.equal(await page.locator('[data-member]').count(),0)
  assert.equal(await page.innerText('#link-results'),'')
  assert.deepEqual(await page.evaluate(()=>[localStorage.length,sessionStorage.length]),[0,0])
}

async function run(){
  const browser=await chromium.launch({executablePath:process.env.CHROME_BIN,headless:true,args:['--disable-background-networking']})
  const checks=[],errors=[]
  try{
    for(const [width,height,colorScheme] of [[320,900,'light'],[320,520,'light'],[320,520,'dark'],
      [390,844,'light'],[390,844,'dark'],[1180,950,'light'],[1180,950,'dark']]){
      const page=await browser.newPage({viewport:{width,height},colorScheme,locale:'zh-CN',timezoneId:'Asia/Shanghai',offline:true})
      const name=colorScheme+'-'+width+'x'+height
      page.setDefaultTimeout(4000)
      page.on('request',r=>{if(!r.url().startsWith('file:'))errors.push('external request')})
      page.on('pageerror',()=>errors.push('page error'))
      page.on('console',m=>{if(/PRIVATE|春季排期组|秋季排期组|重名演练组/.test(m.text()))errors.push('sensitive console output')})
      try{
        const result=await exercise(page,name)
        await lateAndPrivacy(page)
        checks.push(result)
        console.log('PASS',name)
      }catch(error){
        await page.screenshot({path:join(out,'failure.png')})
        throw error
      }
      await page.close()
    }
    assert.deepEqual(errors,[])
  }finally{
    writeFileSync(join(out,'results.json'),JSON.stringify({chrome:browser.version(),checks,errors},null,2))
    await browser.close()
  }
}
run().catch(e=>{console.error(e);process.exitCode=1})
