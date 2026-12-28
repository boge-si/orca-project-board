// Exercise only the standalone synthetic board. Check the paths the browser painted against
// actual cards, including layouts that cannot be represented by a single fixed CSS midpoint.
const {chromium}=require(process.env.PLAYWRIGHT_CORE||'playwright-core')
const assert=require('node:assert/strict')
const {mkdirSync,writeFileSync}=require('node:fs')
const {join}=require('node:path')
const {pathToFileURL}=require('node:url')
const [file,out]=process.argv.slice(2)
if(!file||!out)throw Error('node tests/board79-acceptance.cjs index.html results')
mkdirSync(out,{recursive:true})

function geometry(){
  const graph=document.querySelector('.members.graph')
  const svg=graph.querySelector('.member-edges')
  const paths=[...svg.querySelectorAll('path')]
  const pairs=[...graph.querySelectorAll('.member-line:has(+.branches)')].flatMap(parent=>
    [...parent.nextElementSibling.querySelectorAll(':scope > .branch > .member-line')].map(child=>({parent,child})))
  if(paths.length!==pairs.length)throw Error('Wrong number of parent-child paths')
  return paths.map((path,i)=>{
    const {parent,child}=pairs[i]
    const a=parent.getBoundingClientRect(),b=child.getBoundingClientRect()
    const origin=svg.getBoundingClientRect()
    const at=n=>path.getPointAtLength(n).matrixTransform(svg.getScreenCTM())
    const start=at(0),end=at(path.getTotalLength())
    const horizontal=innerWidth>=941
    const stack=!horizontal&&getComputedStyle(parent.nextElementSibling).flexDirection==='column'
    const [x,y,bridge,dest,last]=path.getAttribute('d').match(/-?[\d.]+/g).map(Number)
    const mid=horizontal?bridge+origin.left:bridge+origin.top
    const endX=horizontal||stack?b.left:(b.left+b.right)/2
    const endY=horizontal||stack?(b.top+b.bottom)/2:b.top
    const entry=stack?dest+origin.left<b.left&&last+origin.top===endY:
      Math.abs(dest+(horizontal?origin.top:origin.left)-(horizontal?endY:endX))<1
    const clearance=horizontal?Math.min(mid-a.right,b.left-mid):Math.min(mid-a.bottom,b.top-mid)
    const gap=Math.max(Math.abs(start.x-(horizontal?a.right:(a.left+a.right)/2)),
      Math.abs(start.y-(horizontal?(a.top+a.bottom)/2:a.bottom)),Math.abs(end.x-endX),Math.abs(end.y-endY))
    const joint=horizontal?x<bridge&&bridge<last:y<bridge&&bridge<last
    return {gap,mid,clearance,entry,joint,height:b.height,children:parent.nextElementSibling.children.length}
  })
}

async function exercise(p,label,width){
  const loc=s=>p.locator(s)
  const op=id=>'[data-op="'+id+'"]'
  const tab=id=>p.click('nav [data-id='+id+']')
  const mode=id=>p.click(op('agent-view')+'[data-id='+id+']')
  const select=async id=>{
    await p.selectOption('#project',id)
    await p.waitForFunction(id=>data?.project?.id===id,id)
  }
  const top=()=>p.evaluate(()=>window.scrollTo({top:0,behavior:'instant'}))
  const settle=()=>p.evaluate(async()=>{
    await document.fonts.ready
    await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))
  })
  const snap=async name=>{
    await settle()
    const errors=await p.evaluate(()=>{
      const issues=[]
      const surface=document.querySelector('dialog[open]')||document
      for(const e of surface.querySelectorAll('button,summary,select,label.pick')){
        if(innerWidth<941&&e.checkVisibility()&&e.getClientRects().length&&(e.offsetWidth<44||e.offsetHeight<44))
          issues.push([e.id||e.className,e.offsetWidth,e.offsetHeight])
      }
      for(const e of [document.documentElement,...surface.querySelectorAll('.members,.member-line,.plan-scroll,.member-actions,dialog[open]')])
        if(e.scrollWidth>e.clientWidth+1)issues.push([e.className||e.tagName,e.clientWidth,e.scrollWidth])
      return issues
    })
    await p.screenshot({path:join(out,label+'-'+name+'.png')})
    assert.deepEqual(errors,[],name+' '+JSON.stringify(errors))
  }
  const result={label,geometry:{}}
  const checkGraph=async (name,n=3)=>{
    await settle()
    const edges=await p.evaluate(geometry)
    assert.equal(edges.length,n)
    if(n===3)assert.deepEqual(edges.map(e=>e.children).sort(),[1,2,2])
    for(const edge of edges)assert.ok(edge.gap<1&&edge.clearance>0&&edge.entry&&edge.joint,JSON.stringify(edge))
    if(name.includes('uneven'))assert.equal(new Set(edges.filter(e=>e.children===2).map(e=>e.height)).size,2)
    result.geometry[name]=edges
    if(name==='graph-uneven-200'){
      await loc('.members.graph>.branch:last-child>.member-line').evaluate(e=>{
        const top=document.querySelector('header').getBoundingClientRect().bottom
        const bottom=innerWidth<941?document.querySelector('nav').getBoundingClientRect().top:innerHeight
        scrollBy(0,e.getBoundingClientRect().bottom-(top+bottom)/2)
      })
    }
    await snap(name)
  }
  const firstScreen=async selector=>{
    await top()
    await settle()
    const room=await loc(selector).first().evaluate(e=>{
      const rect=e.getBoundingClientRect()
      return {above:rect.top-document.querySelector('header').getBoundingClientRect().bottom,
        below:(innerWidth<941?document.querySelector('nav').getBoundingClientRect().top:innerHeight)-rect.bottom}
    })
    assert.ok(room.above>=-1&&room.below>=-1,selector+JSON.stringify(room))
    return room
  }
  const zoom=async on=>{
    await p.evaluate(on=>document.documentElement.style.fontSize=on?'200%':'',on)
    await settle()
  }
  await p.goto(pathToFileURL(file).href)
  await loc('.source-summary').waitFor()
  await select('collaboration')
  result.home=await firstScreen('.focus-box')
  await snap('home')
  await tab('agent')
  await mode('tree')
  result.tree=await firstScreen('.members.tree .work-button')
  await snap('tree')
  await mode('graph')
  await top()
  await checkGraph('graph')
  const style=await p.addStyleTag({content:'.members.graph .branch-child:nth-child(2)>.member-line{padding-block:38px}'})
  await checkGraph('graph-uneven')
  await zoom(true)
  await checkGraph('graph-uneven-200')
  await style.evaluate(e=>e.remove())
  if(width<941){
    await p.focus('.agent-options>summary')
    result.focus=[]
    for(let i=0;i<6;i++){
      await p.keyboard.press('Tab')
      await settle()
      const focused=await p.evaluate(()=>{
        const e=document.activeElement,b=e.getBoundingClientRect()
        const top=document.querySelector('header').getBoundingClientRect().bottom
        const bottom=document.querySelector('nav').getBoundingClientRect().top
        return e.matches('.work-button')&&b.top>=top-1&&b.bottom<=bottom+1&&
          e.contains(document.elementFromPoint(b.left+b.width/2,b.top+b.height/2))
      })
      assert.ok(focused,'Obscured member '+i)
      result.focus.push(focused)
    }
    await snap('keyboard-200')
  }
  await zoom(false)
  await select('native')
  await tab('agent')
  await mode('graph')
  await top()
  await checkGraph('graph-quad',16)
  if(width<941){
    await select('paper')
    await tab('agent')
    await mode('graph')
    await p.click(op('full-graph'))
    const full=loc('.vertical-detail')
    await full.waitFor()
    await settle()
    const initial=await full.evaluate(e=>{
      const top=document.querySelector('header').getBoundingClientRect().bottom
      const bottom=document.querySelector('nav').getBoundingClientRect().top
      return [...e.querySelectorAll('.g-node-box')].map(card=>{
        const b=card.getBoundingClientRect()
        return {above:b.top-top,below:bottom-b.bottom}
      })
    })
    assert.equal(initial.length,3)
    assert.ok(initial.every(card=>card.above>=0&&card.below>=0),JSON.stringify(initial))
    result.initial=initial
    await snap('detail-open')
    for(const big of [false,true]){
      await zoom(big)
      await full.scrollIntoViewIfNeeded()
      const clipped=await full.evaluate(e=>{
        const box=e.getBoundingClientRect(),cards=[...e.querySelectorAll('.g-node-box')]
        return cards.length!==3||e.scrollWidth>e.clientWidth+1||cards.some(node=>{
          const b=node.getBoundingClientRect()
          return b.left<box.left-1||b.right>box.right+1||b.width<=0
        })
      })
      assert.ok(!clipped)
      await snap(big?'detail-200':'detail')
    }
    await zoom(false)
    await p.click(op('full-graph'))
  }
  await select('collaboration')
  await tab('agent')
  await mode('cards')
  const past=loc('.past')
  if(!await past.evaluate(e=>e.open))await p.click('.past>summary')
  assert.match(await p.innerText('.past>summary'),/待验收 2/)
  const readOnly=loc('.member-actions '+op('stage')).filter({hasText:'待验收'})
  assert.equal(await readOnly.count(),3)
  await readOnly.filter({hasText:'梳理验收清单'}).scrollIntoViewIfNeeded()
  await snap('cards')
  await readOnly.filter({hasText:'梳理验收清单'}).click()
  assert.match(await p.innerText('#sheet'),/验收和发布需另行核对/)
  assert.equal(await loc('#sheet '+op('edit')).count(),0)
  await snap('readonly')
  await p.keyboard.press('Escape')
  for(const name of ['设计协作组','发布协作组']){
    await p.click('#top-links')
    await p.fill('#group-name',name)
    await p.press('#group-name','Enter')
    await loc('[data-member]').check()
    await p.click(op('add-members'))
    await p.click(op('confirm-plan'))
    await loc('#sheet').waitFor({state:'hidden'})
    await loc('#bot-summary').waitFor()
  }
  await p.click('#top-links')
  await p.click('[data-op=source-section][data-id=item-number]')
  await p.fill('#item-number','207')
  await p.press('#item-number','Enter')
  await p.click('[data-op=add-link][data-id^=item-]')
  await p.click(op('confirm-plan'))
  await loc('#sheet').waitFor({state:'hidden'})
  await p.click('#top-links')
  await p.click('[data-op=source-section][data-id=linked-sources]')
  const titles=['补充常见问题','整理发版说明']
  const row=t=>loc('.link-option').filter({hasText:t}).filter({has:loc(op('remove-link')+'[data-id^=member-]')})
  const codes=[]
  for(const title of titles){
    const label=await row(title).locator('b').innerText()
    assert.match(label,/成员 [a-f0-9]{6}/)
    codes.push(label.match(/成员 [a-f0-9]{6}/)[0])
  }
  assert.notEqual(...codes)
  await row(titles[0]).locator(op('remove-link')).click()
  const plan=loc('.plan-scroll')
  await plan.waitFor()
  assert.match(await plan.innerText(),/将移出 1 条记录.*补充常见问题.*仍保留 2 条记录.*编写快速入门.*整理发版说明.*不删除原群聊或原事项。其他来源仍有效。/s)
  for(const big of [false,true]){
    await zoom(big)
    await plan.focus()
    if(big){
      await p.keyboard.press('End')
      await p.waitForFunction(()=>{const box=document.querySelector('.plan-scroll');return box.scrollHeight-box.scrollTop<=box.clientHeight+1})
    }
    const visible=await plan.evaluate(box=>{
      const rect=box.getBoundingClientRect(),bar=document.querySelector('#link-plan .actions').getBoundingClientRect()
      const text=box.lastElementChild,r=text.getBoundingClientRect()
      return {clearance:Math.min(rect.bottom,bar.top)-r.bottom,top:r.top-rect.top,
        hit:text.contains(document.elementFromPoint(r.left+4,r.bottom-3))}
    })
    assert.ok(visible.hit&&visible.clearance>=0&&visible.top>=0,JSON.stringify(visible))
    result[big?'unlink200':'unlink']=visible
    await p.keyboard.press('Tab')
    for(const name of ['cancel-plan','confirm-remove-link']){
      assert.ok(await loc(op(name)).evaluate(e=>e===document.activeElement&&e.getBoundingClientRect().bottom<=innerHeight))
      if(name==='cancel-plan')await p.keyboard.press('Tab')
    }
    await snap(big?'unlink-200':'unlink')
    await p.keyboard.press('Shift+Tab')
    await p.keyboard.press('Shift+Tab')
    assert.ok(await plan.evaluate(e=>e===document.activeElement))
  }
  await zoom(false)
  await p.click(op('cancel-plan'))
  await p.keyboard.press('Escape')

  for(let i=0;i<2;i++){
    if(!await past.evaluate(e=>e.open))await p.click('.past>summary')
    const person=loc('.past-member').filter({hasText:'文档'})
    if(!await person.locator('details').evaluate(e=>e.open))await person.locator('summary').click()
    assert.doesNotMatch(await person.innerText(),/成员 [a-f0-9]{6}|协作组|bot-group-member/)
    await person.locator('.work-button').filter({hasText:i?'整理发版说明':'编写快速入门'}).click()
    const detail=await p.innerText('#sheet')
    assert.ok(detail.includes(codes[i])&&!detail.includes(codes[1-i]),detail)
    assert.ok(detail.includes(titles[i])&&!detail.includes(titles[1-i]))
    assert.doesNotMatch(detail,/父会话|协作组|bot-group-member/)
    assert.equal(detail.match(/更新时间/g)?.length,1)
    await snap('source-'+(i+1))
    await p.keyboard.press('Escape')
  }
  await select('acceptance')
  await tab('agent')
  await mode('cards')
  const progress=()=>p.innerText('.local-progress')
  assert.match(await progress(),/3 \/ 5/)
  assert.equal(await p.innerText('.branch-child .work-button b'),'确认上线时段')
  const decision=loc('.member-actions '+op('task')).filter({hasText:'待拍板'})
  await decision.click()
  assert.match(await p.innerText('#sheet'),/请确认上线时段/)
  assert.equal(await loc('#sheet '+op('save')).count(),0)
  await snap('decision')
  await p.keyboard.press('Escape')
  result.progress=[]
  for(const accept of [true,false]){
    const action=loc('.members '+op('edit'))
    assert.match(await action.innerText(),accept?/去验收/:/查看或撤回验收/)
    await top()
    await snap(accept?'pending':'accepted')
    await action.click()
    assert.equal(await loc('#accepted').isChecked(),!accept)
    await loc('#accepted').setChecked(accept)
    await snap(accept?'accept':'reverse')
    await p.click('#sheet '+op('save'))
    await loc('#sheet').waitFor({state:'hidden'})
    await p.waitForFunction(v=>!refreshing&&data.stages.find(s=>s.name==='验证导出功能').accepted===v,accept)
    await p.click('#refresh')
    await p.waitForFunction(()=>!refreshing)
    const count=await progress()
    assert.match(count,accept?/4 \/ 5/:/3 \/ 5/)
    await tab('home')
    const rate=await p.innerText('.progress-key b')
    assert.equal(rate,'4 / 5 · 80%')
    result.progress.push({count,rate})
    await tab('agent')
  }
  return result
}

async function run(){
  const browser=await chromium.launch({headless:true,executablePath:process.env.CHROME_BIN})
  try{
    const report=[]
    for(const [width,height,colorScheme] of [[320,520,'light'],[320,520,'dark'],[390,844,'light'],[420,900,'dark'],[1180,950,'light'],[1440,1000,'dark']]){
      const label=colorScheme+'-'+width+'x'+height
      const p=await browser.newPage({viewport:{width,height},locale:'zh-CN',colorScheme})
      p.setDefaultTimeout(4000)
      const errors=[]
      p.on('pageerror',e=>errors.push(e.message))
      await p.route(/^https?:/,route=>{errors.push('Unexpected network request');return route.abort()})
      try{
        report.push(await exercise(p,label,width))
        assert.deepEqual(errors,[])
        console.log(label,'OK')
      }catch(e){
        console.error(label,errors)
        await p.screenshot({path:join(out,'failure.png')})
        throw e
      }finally{await p.close()}
    }
    writeFileSync(join(out,'review.json'),JSON.stringify(report,null,2))
  }finally{await browser.close()}
}
run().catch(e=>{console.error(e);process.exitCode=1})
