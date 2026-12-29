import assert from 'node:assert/strict'
import {input,host,embeddedPaths,occupancyInput,remoteInput,appointedHost,now} from './host.mjs'
import {branch,chain,linked} from './observations.mjs'

export async function additional({flow,openTab,enter,click,refresh,settle,home,nav,mode,activate,body,privacy,privateText,
  reportButton,projectName,selectedTree,current,row,selected,readPixels}){
  const item=(p,id)=>p.locator('[data-bw-tree="'+id+'"]')
  const kpis=p=>p.locator('.bw-kpi .bw-value').allInnerTexts()
  const inspector=p=>p.locator('#branches aside:visible')

  await flow('paired-worktree',async(p,h)=>{
    await openTab(p,'agent')
    const b=current(h),desk=branch(b,'topic/layout'),{first}=chain(b)
    await click(p,row(p,first.id))
    const target=p.locator('.bt-detail [data-op=team-tree]')
    assert.equal(await target.getAttribute('data-id'),desk.id)
    await activate(p,target)
    assert.equal(await selectedTree(p),desk.id)
    assert.match(await inspector(p).innerText(),/topic\/layout/)
    assert.match(await inspector(p).innerText(),/作业中/)
    assert.match(await inspector(p).innerText(),/文竹/)
    await privacy(p)
    await click(p,item(p,branch(b,'topic/dust').id))
    assert.match(await inspector(p).innerText(),/1 项未提交改动/)
    // Include closed details, hidden attributes and text, not just painted pixels.
    await privacy(p)
  },{h:host(embeddedPaths(true))})

  await flow('conflicting-worktree',async(p,h)=>{
    await openTab(p,'agent')
    const b=current(h),valid=linked(b,'check','bot85-c')
    // The contradictory checkout must not contribute a clickable execution.
    assert.equal(b.tasks.find(t=>t.id==='same').agentId,'')
    assert.doesNotMatch(await p.innerText('.bt-content'),/红杉布局|文竹/)
    await click(p,row(p,valid.id))
    assert.ok(await selected(p,valid.id))
    await click(p,p.locator('.bt-detail [data-op=team-tree]'))
    assert.equal(await selectedTree(p),branch(b,'topic/check').id)
    assert.equal(await p.locator('[data-bw-tree]').count(),8)
    assert.doesNotMatch(await p.innerText('main'),/topic\/layout/)
    assert.equal((await kpis(p))[0],'—')
    await click(p,item(p,branch(b,'topic/check').id))
    assert.match(await inspector(p).innerText(),/topic\/check/)
    await privacy(p)
  },{h:host(embeddedPaths())})

  await flow('graph-three-levels',async(p,h,r)=>{
    await openTab(p,'agent')
    await activate(p,mode(p,'graph'))
    const {root,first,last,native}=chain(current(h))
    const nodes=[root,first,native,last]
    r.chain=[]
    for(const [index,n] of nodes.entries()){
      const target=row(p,n.id)
      assert.ok(await target.evaluate(e=>!!e.closest('svg')))
      const container=target.locator('xpath=ancestor::*[@data-col][1]')
      const depth=await container.getAttribute('data-depth')
      assert.equal(Number(depth),[0,1,2,2][index])
      assert.equal(await container.getAttribute('data-col'),depth)
      await click(p,target)
      assert.ok(await selected(p,n.id))
      const hops=await p.locator('.bt-detail .bt-hop').evaluateAll(els=>els.map(e=>e.dataset.id))
      assert.deepEqual(hops,[root.id,first.id,n.id].slice(0,Number(depth)+1))
      r.chain.push([Number(depth),hops.length])
      await activate(p,target)
      assert.ok(await selected(p,n.id))
    }
    await click(p,p.locator('.bt-detail .bt-hop').nth(1))
    assert.ok(await selected(p,first.id))
    await click(p,p.locator('.bt-detail .bt-next [data-id="'+last.id+'"]'))
    assert.ok(await selected(p,last.id))
    await click(p,p.locator('.bt-detail [data-op=team-task]'))
    assert.match(await p.locator('dialog[open] #heading').innerText(),/红杉复验/)
    await privacy(p)
  },{h:appointedHost()})

  // Supply two independently collected snapshots at the real component boundary.
  // No branch row or count is edited. The second sample alone sees the extra activity.
  await flow('mounted-occupancy',async(p,h,r)=>{
    await openTab(p,'tree')
    const a=current(h),more=host(occupancyInput()),extra=await more.request('board',{id:'red'})
    assert.deepEqual(more.unexpected,[])
    assert.deepEqual(more.writes,[])
    const behind=branch(a,'topic/behind'),blank=branch(a,'topic/blank')
    assert.equal(behind.occupation.state,'idle')
    const mount=async(report,team)=>p.evaluate(({report,team,now})=>{
      const occupants=BoardData.team(team,now).occupants
      Board85Branches.mount(document.querySelector('#branches'),report,{state:{},occupants})
    },{report:report.branches,team,now})
    await mount(a,extra)
    const check=async()=>{
      assert.match(await item(p,behind.id).innerText(),/作业中/)
      await click(p,item(p,behind.id))
      const detail=await inspector(p).innerText()
      assert.match(detail,/作业中/)
      assert.match(detail,/文竹/)
      assert.doesNotMatch(detail,/建议整合|建议清理/)
      await click(p,p.locator('.bw-kpi[data-bw-filter=active]'))
      assert.equal(await p.locator('[data-bw-tree]').count(),5)
      assert.ok(await item(p,behind.id).isVisible())
    }
    r.extra=await kpis(p)
    assert.deepEqual(r.extra.slice(0,2),['9','5'])
    await check()
    await mount(extra,a)
    r.reverse=await kpis(p)
    assert.deepEqual(r.reverse.slice(0,2),['9','—'])
    await click(p,item(p,blank.id))
    assert.match(await inspector(p).innerText(),/占用待核对|不能确认.*空闲/)
    assert.doesNotMatch(await inspector(p).innerText(),/当前空闲|建议整合|建议清理/)
    await check()
  })

  for(const mode of ['offline','empty','verified','failure']){
    const d=remoteInput(mode==='failure'?'verified':mode),instance=host(d)
    if(mode==='failure')instance.fail.add('git')
    await flow('branch-evidence-'+mode,async(p,h,r)=>{
      const headline=p.locator('[data-metric=worktrees] strong')
      assert.equal(await headline.innerText(),'—')
      await openTab(p,'tree')
      const b=current(h)
      r.cards=await kpis(p)
      const card=item(p,branch(b,'topic/check').id)
      assert.equal(await p.locator('[data-bw-tree]').count(),9)
      assert.match(await card.innerText(),/作业中/)
      await click(p,card)
      assert.match(await inspector(p).innerText(),/红杉复验|白桦/)
      assert.deepEqual(branch(b,'topic/check').occupation.current.map(person=>person.botId),['bot85-c'])
      assert.deepEqual((await p.evaluate(readPixels)).filter(img=>img.detail).map(img=>img.pixel),['12603f'])
      await click(p,item(p,branch(b,'topic/ahead').id))
      r.detail=await inspector(p).innerText()
      if(mode==='failure')assert.match(r.detail,/工作区状态不可读/)
      else assert.match(r.detail,/领先 3 个提交/)
      if(mode==='verified'){
        assert.match(r.detail,/建议整合/)
        await click(p,item(p,branch(b,'topic/merged').id))
        assert.match(await inspector(p).innerText(),/建议清理/)
      }else assert.doesNotMatch(r.detail,/建议整合|建议清理/)
      if(mode==='empty')assert.match(await p.innerText('main'),/0 个开放 PR/)
      if(['failure','offline'].includes(mode))assert.doesNotMatch(await p.innerText('main'),/0 个开放 PR/)
      await click(p,nav(p,'home'))
      const glance=p.locator('.ck-trees').first()
      r.glance=await glance.innerText()
      await home(p)
      r.returned=await headline.innerText()
      assert.equal(r.returned,'—')
      await privacy(p)
      const expected=mode==='verified'?'1':mode==='empty'?'0':'—'
      assert.deepEqual(r.cards,['9','4',expected,expected])
      if(mode==='failure')assert.doesNotMatch(r.glance,/暂无待处置记录|\d+ 先核对|可清理|待整合/)
    },{h:instance})
  }

  for(const width of [420,1180])await flow('fullscreen-'+width,async p=>{
    await openTab(p,'agent')
    await click(p,mode(p,'graph'))
    const trigger=p.locator('#fullscreen')
    await activate(p,trigger)
    assert.ok(await trigger.evaluate(e=>e.getAttribute('aria-pressed')==='true'||!!document.fullscreenElement))
    await p.keyboard.press('Escape')
    await settle(p)
    assert.ok(await trigger.evaluate(e=>e.getAttribute('aria-pressed')==='false'&&!document.fullscreenElement&&document.activeElement===e))
    assert.ok(await p.locator('.bt-graph').isVisible())
  },{width})

  await flow('unavailable-cache-retry',async p=>{
    await openTab(p,'task')
    await p.evaluate(()=>{qa.fail='board'})
    await refresh(p)
    assert.match(await body(p),/缓存|上次成功/)
    assert.match(await p.innerText('#view'),/红杉复验/)
    await home(p)
    await enter(p,'海蓝计划')
    assert.match(await p.innerText('#view'),/不可用|读取失败/)
    assert.doesNotMatch(await p.innerText('#view'),/红杉|暂无任务|0\s*\/\s*0|SECRET85/)
    await p.evaluate(()=>{qa.fail=null})
    await click(p,p.getByRole('button',{name:'重试'}))
    await click(p,nav(p,'task'))
    assert.match(await p.innerText('#view'),/海蓝阻塞/)
    assert.doesNotMatch(await p.innerText('#view'),/红杉/)
    await privacy(p)
  })

  await flow('all-partial',async(p,h)=>{
    h.fail.add('orchestration task-list')
    await refresh(p)
    assert.match(await p.innerText('main'),/已知|已核实|部分|失败|待核实|不完整/)
    assert.doesNotMatch(await p.innerText('main'),/0\s*\/\s*0|暂无任务|SECRET85/)
    assert.equal(await p.locator('.ck-decision').count(),0)
    h.fail.clear()
    await refresh(p)
    assert.equal(await p.locator('.ck-decision').count(),1)
    assert.equal(await p.locator('main [data-op=links],main [data-op=save],main [data-op=share]').count(),0)
    assert.ok(await p.evaluate(()=>qa.calls.some(([op,,force])=>op==='portfolio'&&force)))
    await privacy(p)
  })

  await flow('copy-denied-and-stale',async p=>{
    await openTab(p,'task')
    await p.evaluate(()=>{qa.deny=true})
    await activate(p,reportButton(p))
    const copy=p.locator('[data-op=copy-report]')
    await click(p,copy)
    assert.match(await p.innerText('#report-status'),/复制失败|无法复制|手动复制|拒绝/)
    assert.deepEqual(await p.evaluate(()=>qa.copies),[])
    await privacy(p)
    await p.evaluate(()=>{qa.deny=false})
    await click(p,copy)
    const before=await p.evaluate(()=>qa.copies)
    assert.equal(before.length,1)
    assert.doesNotMatch(before[0],privateText)
    await p.fill('#report-date','2026-12-28')
    assert.ok(await copy.isDisabled())
    assert.deepEqual(await p.evaluate(()=>qa.copies),before)
  })

  const twin=input()
  twin.repos[1].displayName=twin.repos[0].displayName
  await flow('same-name-drill',async p=>{
    const cards=p.locator('.ck-project'),seen=[],peers=[]
    assert.equal(await cards.count(),2)
    for(let i=0;i<2;i++){
      await click(p,cards.nth(i))
      seen.push(await projectName(p))
      await click(p,nav(p,'task'))
      const body=await p.innerText('#rows')
      const red=body.includes('红杉布局')
      peers.push(red)
      assert.notEqual(red,body.includes('海蓝阻塞'))
      await click(p,p.locator('#rows [data-op=task]').filter({hasText:red?'红杉布局':'海蓝阻塞'}).first())
      assert.equal(await p.innerText('dialog[open] #heading'),red?'红杉布局':'海蓝阻塞')
      await p.keyboard.press('Escape')
      await home(p)
    }
    assert.equal(new Set(seen).size,2)
    assert.equal(new Set(peers).size,2)
  },{h:host(twin)})

  for(const part of [0,1]){
    const d=input()
    if(part)d.items=Array.from({length:1550},(_,i)=>({...d.items[0],number:i+1000,uid:'SECRET85_UID_'+i,title:'批量'+i+'匿名材料'.repeat(45)}))
    await flow(part?'large-late-report':'all-late',async p=>{
      await p.evaluate(n=>{qa.hold='portfolio';qa.part=n},part)
      await p.click('#refresh')
      await p.waitForFunction(()=>!!qa.release)
      await p.locator('.ck-project').filter({hasText:'海蓝计划'}).click()
      await p.waitForFunction(()=>qa.pending===1&&document.querySelector('#nav [aria-current=page]')?.dataset.id==='home')
      await p.locator('#nav [data-id=task]').click()
      assert.match(await p.innerText('#rows'),/海蓝阻塞/)
      await reportButton(p).click()
      await p.evaluate(()=>qa.release())
      await settle(p)
      assert.equal(await projectName(p),'海蓝计划')
      const text=await p.inputValue('#report-text')
      assert.match(text,/海蓝/)
      assert.doesNotMatch(text,/红杉|批量|匿名材料|SECRET85/)
    },{h:host(d)})
  }
}
