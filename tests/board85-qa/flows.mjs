import assert from 'node:assert/strict'
import {host,conflictInput,occupancyInput,appointedHost,now} from './host.mjs'
import {chain,branch} from './observations.mjs'
import {focused,avatarFacts} from './visual.mjs'

export async function flows({flow,enter,settle,body,nav,mode,activate,readPixels,baseline,privateText}){
  const click=async(p,locator)=>{await locator.click();await settle(p)}
  const button=(p,pattern)=>p.getByRole('button',{name:pattern}).first()
  const openTab=async(p,id)=>{await enter(p);await click(p,nav(p,id))}
  const refresh=p=>click(p,p.locator('#refresh'))
  const home=async p=>{
    if(baseline)await p.selectOption('#project',{label:'全部项目'})
    else await p.click('#back-home')
    await settle(p)
  }
  const row=(p,id)=>p.locator(baseline?'[data-agent-id="'+id+'"]:visible':
    '.bt-content [data-op=team-select][data-id="'+id+'"]:visible').first()
  const current=h=>h.boards.get('red')
  const review=h=>chain(current(h)).last.id
  const selected=(p,id)=>row(p,id).evaluate(e=>e.matches('.is-selected,[aria-current=true],[aria-pressed=true],[aria-selected=true]'))
  const privacy=async p=>assert.ok(!privateText.test(await p.evaluate(()=>document.body.outerHTML)),'DOM canary')
  const projectName=p=>p.locator('#project').evaluate(e=>e.selectedOptions[0]?.textContent.trim())
  const reportButton=p=>button(p,/日报|周报|报表/)
  const selectedTree=p=>p.locator('[data-bw-tree][aria-pressed=true]').getAttribute('data-bw-tree')

  await flow('system-theme',async(p,h,r)=>{
    const read=()=>p.evaluate(()=>[document.documentElement,document.body,document.querySelector('main')].map(e=>getComputedStyle(e).backgroundColor))
    r.light=await read()
    await p.emulateMedia({colorScheme:'dark'})
    await settle(p)
    r.dark=await read()
    assert.notDeepEqual(r.light,r.dark)
  },{legacy:false})

  await flow('decision',async(p,h,r)=>{
    if(baseline)await home(p)
    r.pending=(await body(p)).includes('需你拍板')
    if(!baseline){
      assert.equal(await p.locator('.ck-decision').count(),1)
      await click(p,p.locator('.ck-decision'))
      assert.match(await p.locator('dialog[open]').innerText(),/红杉布局/)
      assert.doesNotMatch(await p.locator('dialog[open]').innerText(),/海蓝阻塞/)
      await privacy(p)
      await p.keyboard.press('Escape')
      await home(p)
    }
    h.data.gates[0].state='resolved'
    await refresh(p)
    r.resolved=(await body(p)).includes('需你拍板')
    assert.deepEqual([r.pending,r.resolved],[true,false])
    assert.equal(h.data.tasks.at(-1).row.status,'blocked')
    await privacy(p)
  })

  await flow('task-days',async p=>{
    await openTab(p,'task')
    const rows=p.locator('#rows')
    const list=await rows.innerText()
    const order=['红杉复验','红杉布局','红杉零点','红杉昨夜'].map(t=>list.indexOf(t))
    assert.ok(order.every((n,i)=>n>=0&&(!i||n>order[i-1])),JSON.stringify(order))
    await p.selectOption('#basis','finished')
    for(const [range,yes,no] of [['today',/红杉零点/,/红杉昨夜/],['yesterday',/红杉昨夜/,/红杉零点/]]){
      await p.selectOption('#range',range)
      assert.match(await rows.innerText(),yes)
      assert.doesNotMatch(await rows.innerText(),no)
    }
    await p.click('[data-op=timeline][data-id=deliveries]')
    await p.selectOption('#range','today')
    assert.match(await rows.innerText(),/红杉交付/)
    assert.doesNotMatch(await rows.innerText(),/海蓝/)
  })

  await flow('task-privacy',async(p,h,r)=>{
    await openTab(p,'task')
    await p.locator('#rows [data-op=task]').filter({hasText:'红杉零点'}).first().click()
    await settle(p)
    assert.match(await body(p),/红杉零点/)
    r.canaries=[...new Set((await p.evaluate(()=>document.body.outerHTML)).match(/SECRET85_[A-Z]+/g)||[])]
    await privacy(p)
  })

  await flow('task-report',async p=>{
    await openTab(p,baseline?'home':'task')
    assert.equal(await projectName(p),'红杉计划')
    const report=reportButton(p)
    assert.ok(await report.isVisible()&&await report.isEnabled())
    await report.focus()
    await p.keyboard.press('Shift+Tab')
    await p.keyboard.press('Tab')
    assert.ok(await report.evaluate(e=>e===document.activeElement&&e.matches(':focus-visible')))
    await activate(p,report)
    assert.match(await p.locator('dialog[open] #heading').innerText(),/红杉计划/)
    const area=p.locator('#report-text')
    const today=await area.inputValue()
    assert.match(today,/红杉零点/)
    assert.doesNotMatch(today,/海蓝|红杉昨夜/)
    assert.doesNotMatch(today,privateText)
    await p.selectOption('#report-period','week')
    assert.ok(await p.locator('[data-op=copy-report]').isDisabled())
    await p.click('[data-op=generate-report]')
    const week=await area.inputValue()
    assert.match(week,/红杉昨夜/)
    await p.click('[data-op=copy-report]')
    assert.deepEqual(await p.evaluate(()=>qa.copies),[week])
    assert.doesNotMatch(week,privateText)
    await p.keyboard.press('Escape')
    await home(p)
    await enter(p,'海蓝计划')
    await click(p,nav(p,'task'))
    await activate(p,reportButton(p))
    assert.match(await p.locator('dialog[open] #heading').innerText(),/海蓝计划/)
    const blue=await area.inputValue()
    assert.doesNotMatch(blue,/红杉|2\s*\/\s*5/)
    assert.match(blue,/海蓝/)
    await privacy(p)
  })

  await flow('stage-revoke',async(p,h)=>{
    await openTab(p,baseline?'stage':'task')
    if(!baseline)await click(p,p.locator('main [data-id=stage]').first())
    for(const expected of [true,false]){
      await p.click('[data-op=stage][data-id=local-stage]')
      await p.click('[data-op=edit][data-id=local-stage]')
      await p.locator('#accepted').setChecked(expected)
      await p.click('[data-op=save]')
      await p.locator('dialog[open]').waitFor({state:'hidden'})
      await settle(p)
      const layout=h.storage.get('layout-red')
      assert.equal(layout.groups[0].accepted,expected)
      assert.deepEqual(layout.groups[0].tasks,['finish'])
      assert.equal((await h.request('board',{id:'red'})).dispatchCount,5)
    }
    assert.ok(h.writes.length>0&&h.writes.every(k=>k==='layout-red'))
  },{writes:true})

  await flow('project-late',async p=>{
    await enter(p)
    await p.evaluate(()=>{qa.hold='board'})
    if(baseline)await p.selectOption('#project','blue')
    else{
      await home(p)
      await p.locator('.ck-project').filter({hasText:'海蓝计划'}).click()
    }
    await p.waitForFunction(()=>!!qa.release)
    assert.doesNotMatch(await body(p),/红杉布局|红杉里程碑|红杉复验/)
    if(baseline)await p.selectOption('#project','red')
    else{
      await p.click('#back-home')
      await p.locator('.ck-project').filter({hasText:'红杉计划'}).click()
    }
    await p.waitForFunction(()=>qa.pending===1)
    await p.evaluate(()=>qa.release())
    await settle(p)
    await click(p,nav(p,'task'))
    const text=await body(p)
    assert.match(text,/红杉复验/)
    assert.doesNotMatch(text,/海蓝阻塞/)
  })

  await flow('links',async(p,h)=>{
    await enter(p)
    async function settings(){
      if(baseline)await p.click('#top-links')
      else{
        await p.click('#settings summary')
        await p.click('#settings [data-op=links]')
      }
    }
    await settings()
    await p.fill('#item-number','91')
    await p.press('#item-number','Enter')
    await p.click('[data-op=add-link][data-id^=item-]')
    assert.match(await p.innerText('#link-plan'),/补录样本/)
    assert.deepEqual(h.writes,[])
    await p.click('[data-op=confirm-plan]')
    await p.locator('dialog[open]').waitFor({state:'hidden'})
    await settle(p)
    await settings()
    await p.click('[data-op=remove-link][data-id^=item-]')
    await p.click('[data-op=confirm-remove-link]')
    await p.locator('dialog[open]').waitFor({state:'hidden'})
    await settle(p)
    assert.deepEqual(h.writes,['sources-red','sources-red'])
    assert.equal(h.storage.get('sources-red').keys.length,0)
    assert.deepEqual(h.storage.get('layout-red').groups[0].tasks,['finish'])
  },{writes:true})

  await flow('avatars',async(p,h,r)=>{
    await openTab(p,'agent')
    const {root,first,last,native}=chain(current(h))
    r.views=[]
    for(const id of ['tree','graph','cards']){
      await click(p,mode(p,id))
      const pixels=await p.evaluate(readPixels)
      r.views.push({id,pixels})
      const has=(target,pixel)=>pixels.some(v=>v.node&&v.id===target.id&&v.pixel===pixel)
      assert.ok(has(first,'b34026'),'布局执行 '+id)
      assert.ok(has(last,'12603f'),'复验执行 '+id)
      assert.ok(has(root,'2563aa'),'发起人 '+id)
      assert.ok(has(native,'b34026'),'原生子级 '+id)
      assert.ok(!pixels.some(v=>v.pixel==='6144ba'),'wrong same-name bot')
    }
    await refresh(p)
    assert.ok((await p.evaluate(readPixels)).some(v=>v.pixel==='12603f'))
    await home(p)
    await enter(p,'海蓝计划')
    await click(p,nav(p,'agent'))
    const blue=await p.evaluate(readPixels)
    assert.ok(blue.some(v=>v.pixel==='6144ba')&&!blue.some(v=>v.pixel==='12603f'))
  })

  await flow('unowned',async(p,h,r)=>{
    const card=p.locator('.ck-project').filter({hasText:'红杉计划'})
    assert.equal(await card.count(),1)
    assert.equal(await card.locator('.ck-member').filter({hasText:'白桦'}).count(),1)
    await enter(p)
    const b=current(h),valid=review(h)
    const ids=b.agents.filter(a=>[now-20,now-10,now].includes(a.updated)).map(a=>a.id)
    assert.equal(new Set(ids).size,3)
    r.observed=ids.length
    const misdirected=async()=>p.locator('[data-id]').evaluateAll((els,ids)=>els.filter(e=>ids.includes(e.dataset.id)&&
      (/白桦|文竹/.test(e.innerText)||e.querySelector('img,svg image'))).length,ids)
    assert.equal(await misdirected(),0)
    assert.equal(await p.locator('.ck-roster-item').filter({hasText:'白桦'}).count(),1)
    await click(p,p.locator('main [data-op=agent][data-id="'+valid+'"]').first())
    assert.equal(await nav(p,'agent').getAttribute('aria-current'),'page')
    assert.ok(await selected(p,valid))
    assert.match(await p.locator('.bt-detail').innerText(),/红杉复验/)
    for(const view of ['tree','graph','cards']){
      await click(p,mode(p,view))
      const pixels=await p.evaluate(readPixels)
      assert.equal(await misdirected(),0)
      assert.ok(!pixels.some(v=>ids.includes(v.id)&&v.pixel),'unowned received avatar')
      assert.ok(!pixels.some(v=>v.pixel==='6144ba'),'foreign bot')
      assert.ok(pixels.some(v=>v.node&&v.id===valid&&v.pixel==='12603f'),'positive control')
    }
    await home(p)
    await enter(p)
    assert.equal(review(h),valid)
    assert.equal(await misdirected(),0)
  },{h:host(conflictInput())})

  await flow('avatar-failure',async(p,h)=>{
    h.fail.add('avatar')
    await openTab(p,'agent')
    await refresh(p)
    assert.ok(!await p.locator('img').evaluateAll(imgs=>imgs.some(i=>i.complete&&!i.naturalWidth)))
    assert.ok(!(await p.evaluate(readPixels)).some(v=>v.pixel))
    h.fail.clear()
    await refresh(p)
    assert.ok((await p.evaluate(readPixels)).some(v=>v.pixel==='b34026'))
  })

  await flow('appointment-ui-only',async(p,h,r)=>{
    // Only the project appointment is injected after the worker, see appointedHost.
    await openTab(p,'agent')
    const {root,first,last,native}=chain(current(h))
    const expected=[[root,'自主执行',false,'2563aa'],[first,'总控派发',false,'b34026'],
      [last,'二级分派',true,'12603f'],[native,'子智能体',true,'b34026']]
    r.views=[]
    for(const id of ['tree','graph','cards']){
      await click(p,mode(p,id))
      const pixels=await p.evaluate(readPixels)
      const tags=[]
      const decorations=[]
      for(const [target,source,child,color] of expected){
        const button=row(p,target.id)
        assert.equal(await button.locator('.bt-source').innerText(),source)
        assert.equal(await button.getByText('子',{exact:true}).count(),Number(child))
        assert.ok(pixels.some(img=>img.node&&img.id===target.id&&img.pixel===color),'actual executor '+id+' '+source)
        tags.push(source)
        decorations.push(await button.evaluate(avatarFacts))
      }
      await click(p,row(p,last.id))
      assert.ok(await selected(p,last.id))
      assert.match(await p.locator('.bt-detail').innerText(),/红杉复验/)
      const path=(await p.evaluate(readPixels)).filter(img=>img.chain)
      assert.deepEqual(path.map(img=>img.pixel),['2563aa','b34026','12603f'])
      r.views.push({id,tags,pixels,decorations})
    }
    await click(p,mode(p,'tree'))
    await click(p,row(p,last.id))
    const detail=p.locator('aside:visible').last()
    assert.match(await detail.innerText(),/派发与指挥链路/)
    const colors=await p.evaluate(readPixels)
    assert.ok(colors.filter(img=>img.pixel==='12603f').length>=3,'review node, inspector and chain')
    await click(p,detail.locator('[data-op=team-tree]'))
    assert.equal(await nav(p,'tree').getAttribute('aria-current'),'page')
    const tree=branch(current(h),'topic/check')
    assert.equal(await p.locator('[data-bw-tree][aria-pressed=true]').getAttribute('data-bw-tree'),tree.id)
    assert.ok((await p.evaluate(readPixels)).some(img=>img.id===tree.id&&img.pixel==='12603f'))
    assert.ok((await p.evaluate(readPixels)).some(img=>img.detail&&img.pixel==='12603f'))
    assert.ok(await p.locator('aside').getByText('子',{exact:true}).count()>0)
    for(const {decorations,id} of r.views)for(const [i,facts] of decorations.entries()){
      assert.ok(facts.dot&&facts.round&&facts.painted,id+' '+JSON.stringify(facts))
      assert.equal(facts.purple,expected[i][2],id+' ring '+i)
      assert.equal(facts.corner,expected[i][2],id+' corner '+i)
    }
  },{h:appointedHost()})

  await flow('graph-resize',async(p,h,r)=>{
    await openTab(p,'agent')
    await click(p,mode(p,'graph'))
    r.range=[]
    for(const width of [1440,1080,420,390,320,1080]){
      await p.setViewportSize({width,height:850})
      await settle(p)
      const id=review(h),last=row(p,id)
      await last.scrollIntoViewIfNeeded()
      const box=await last.boundingBox()
      const hit=await last.evaluate(e=>{
        const r=e.getBoundingClientRect()
        return e.contains(document.elementFromPoint(r.left+r.width/2,r.top+r.height/2))
      })
      r.range.push({width,box,hit})
      assert.ok(hit&&box.x>=-1&&box.x+box.width<=width+1)
      await last.click()
      assert.ok(await selected(p,id))
      if(baseline&&await p.locator('dialog[open]').count())await p.keyboard.press('Escape')
      await last.focus()
      await p.keyboard.press('Enter')
      if(baseline&&await p.locator('dialog[open]').count())await p.keyboard.press('Escape')
      await settle(p)
      const state=await p.evaluate(focused)
      assert.ok(state.ring&&state.hit,JSON.stringify(state))
    }
  })

  await flow('selection',async(p,h)=>{
    await openTab(p,'agent')
    const id=review(h)
    await click(p,row(p,id))
    const filter=p.locator(baseline?'[data-op=agent-filter][data-id=live]':'[data-op=team-filter][data-id="二级分派"]').first()
    if(baseline)await p.click('details.agent-options>summary')
    await click(p,filter)
    for(const modeId of ['graph','cards','tree']){
      await activate(p,mode(p,modeId))
      assert.ok(await filter.evaluate(e=>e.matches('[aria-pressed=true],.chosen')))
      assert.ok(await selected(p,id))
      assert.equal(await p.locator('.bt-content [data-op=team-select]').count(),1)
    }
    await refresh(p)
    assert.equal(review(h),id)
    assert.ok(await selected(p,id))
    assert.equal(await filter.getAttribute('aria-pressed'),'true')
  })

  await flow('branches',async(p,h,r)=>{
    await openTab(p,'tree')
    r.hasBranches=await p.evaluate(()=>!!window.Board85Branches)
    const initial=await body(p)
    assert.match(initial,/topic\/layout/)
    assert.match(initial,/topic\/dust/)
    h.fail.add('git')
    await refresh(p)
    const offline=await body(p)
    assert.match(offline,/topic\/layout/)
    assert.match(offline,/读取失败|不可读|待核实|无法核实|先核对/)
    assert.ok(r.hasBranches,'Board85Branches absent')
    assert.match(initial,/仅本地 Git 状态/)
    assert.match(initial,/主干基线/)
    assert.match(initial,/作业中/)
    assert.ok(!/可安全删除|可直接合并/.test(offline))
    await privacy(p)
  })

  await flow('branch-jump',async(p,h)=>{
    await openTab(p,'agent')
    const b=current(h)
    await click(p,row(p,review(h)))
    await click(p,p.locator('.bt-detail [data-op=team-tree]'))
    assert.equal(await p.locator('[data-bw-tree][aria-pressed=true]').getAttribute('data-bw-tree'),branch(b,'topic/check').id)
    assert.equal(await nav(p,'tree').getAttribute('aria-current'),'page')
    const aside=p.locator('aside:visible').last()
    assert.match(await aside.innerText(),/topic\/check/)
    assert.match(await aside.innerText(),/作业中|保留/)
    await click(p,button(p,/^先核对/))
    await click(p,button(p,/topic\/dust/))
    assert.match(await aside.innerText(),/topic\/dust/)
    assert.equal(await selectedTree(p),branch(b,'topic/dust').id)
    await home(p)
    await enter(p,'海蓝计划')
    await click(p,nav(p,'tree'))
    const blue=h.boards.get('blue')
    assert.equal(await projectName(p),'海蓝计划')
    const key=await selectedTree(p)
    assert.ok(blue.branches.trees.some(t=>t.id===key))
    assert.ok(!b.branches.trees.some(t=>t.id===key))
    assert.doesNotMatch(await p.innerText('#view'),/topic\/dust|topic\/check|复验执行|红杉/)
    assert.doesNotMatch(await aside.innerText(),/红杉|复验|文竹 · 子智能体/)
    await click(p,p.locator('[data-bw-tree="'+branch(blue,'topic/layout').id+'"]'))
    assert.match(await aside.innerText(),/topic\/layout/)
    assert.doesNotMatch(await aside.innerText(),/文竹|复验|红杉/)
    assert.notEqual(await selectedTree(p),branch(b,'topic/layout').id)
    await privacy(p)
  })

  await flow('branch-guards',async(p,h,r)=>{
    await openTab(p,'tree')
    const list=p.locator('main button:visible')
    const cases=[
      [/main/,'主干基线'],[/topic\/layout/,'作业中'],[/topic\/behind/,'作业中'],
      [/topic\/gone/,'作业中'],[/topic\/dust/,'先核对'],[/topic\/blank/,'先核对']
    ]
    r.guards=[]
    for(const [name,expected] of cases){
      const entry=list.filter({hasText:name}).filter({hasNotText:/建议整合到|统计/}).first()
      const actual=await entry.innerText()
      r.guards.push({branch:String(name),expected,actual})
      assert.doesNotMatch(actual,/建议清理|建议整合/)
    }
    assert.ok(r.guards.every(g=>g.actual.includes(g.expected)),'protect main, independent activity and uncertainty')
    for(const [name,expected] of cases){
      await click(p,list.filter({hasText:name}).filter({hasNotText:/建议整合到|统计/}).first())
      const detail=await p.locator('aside:visible').last().innerText()
      assert.match(detail,name)
      assert.ok(detail.includes(expected))
      assert.doesNotMatch(detail,/建议清理|建议整合/)
    }
    for(const metric of [/全部工作树/,/作业中.*勿删/,/建议整合到/,/已合入.*建议清理/]){
      const card=button(p,metric)
      await click(p,card)
      assert.equal(await card.getAttribute('aria-pressed'),'true')
    }
    for(const pattern of [/^先核对/,/^作业中/,/^建议整合/,/^建议清理/,/^全部/]){
      const filter=p.getByRole('button',{name:pattern}).last()
      await click(p,filter)
      assert.equal(await filter.getAttribute('aria-pressed'),'true')
    }
  },{h:host(occupancyInput())})
  if(!baseline){
    const {additional}=await import('./flows-extra.mjs')
    await additional({flow,openTab,enter,click,refresh,settle,home,nav,mode,activate,body,privacy,privateText,
      reportButton,projectName,selectedTree,current,row,selected,readPixels})
  }
}
