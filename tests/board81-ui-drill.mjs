// Browser-level counterexample. Only the offline bridge injects the collision;
// the bundled panel, report, worker and drill-down paths are the production ones.
import assert from 'node:assert/strict'
import {createRequire} from 'node:module'
import {mkdirSync} from 'node:fs'
import {join} from 'node:path'
import {pathToFileURL} from 'node:url'
import {bundle,host,now} from './board81-qa-fixture.mjs'
const {chromium}=createRequire(import.meta.url)(process.env.PLAYWRIGHT_CORE||'playwright-core')
const out=process.argv[2]
if(!out)throw Error('node tests/board81-ui-drill.mjs <output directory>')
mkdirSync(out,{recursive:true})
const h=host(),errors=[]
const collision='qa-a-t0'
function collide(snapshot){
  if(snapshot.project.id!=='qa-b')return
  const task=snapshot.tasks.find(t=>t.name==='乙任务2')
  const previous=task.id
  task.id=collision
  for(const attempt of task.attempts||[])attempt.task=collision
  for(const stage of [...snapshot.stages,...snapshot.layout?.groups||[]]){
    stage.tasks=stage.tasks.map(id=>id===previous?collision:id)
  }
  for(const row of snapshot.alerts)if(row.op==='task'&&row.id===previous)row.id=collision
}
async function request(op,args){
  if(op==='avatar')return null
  assert.ok(['projects','board','portfolio'].includes(op))
  const data=await h.request(op,args)
  if(op==='board')collide(data)
  if(op==='portfolio'){
    for(const {snapshot} of data.projects){
      collide(snapshot)
      const task=snapshot.tasks.find(t=>t.id===collision)
      snapshot.tasks.push(structuredClone(task))
    }
  }
  return data
}
const browser=await chromium.launch({headless:true,executablePath:process.env.CHROME_BIN,args:['--disable-background-networking']})
try{
  for(const width of [420,1180]){
    const p=await browser.newPage({viewport:{width,height:900},timezoneId:'Asia/Shanghai',colorScheme:width===420?'dark':'light',offline:true})
    p.setDefaultTimeout(4000)
    p.on('pageerror',e=>errors.push(e.message))
    p.on('request',r=>{if(/^https?:/.test(r.url()))errors.push('Network request')})
    await p.clock.setFixedTime(new Date(now))
    await p.exposeFunction('bridge',request)
    await p.addInitScript(()=>{
      window.orca={storage:{get:async()=>'',set:async()=>{}},plugin:{request:window.bridge}}
      document.addEventListener('DOMContentLoaded',()=>document.documentElement.classList.toggle('dark',matchMedia('(prefers-color-scheme: dark)').matches))
    })
    await p.goto(pathToFileURL(join(bundle,'panel.html')).href)
    await p.waitForSelector('.dispatch-summary')
    await p.selectOption('#project',{label:'全部项目'})
    await p.waitForSelector('.portfolio-summary')
    assert.match(await p.innerText('.portfolio-summary'),/5 \/ 7/)
    await p.screenshot({path:join(out,width+'-summary.png')})
    const report=async rate=>{
      await p.click('[data-op=report]')
      const text=await p.inputValue('#report-text')
      assert.ok(text.includes('派发任务完成 '+rate))
      assert.doesNotMatch(text,/recordKey|executionKey|QA_(?:KEY|PRIVATE|UID)|qa-[ab]-t\d/)
      await p.keyboard.press('Escape')
      return text
    }
    const all=await report('5 / 7')
    assert.equal(all.split('甲任务1').length,2)
    assert.equal(all.split('乙任务2').length,2)
    for(const [index,id,title,rate] of [[0,'qa-a','甲任务1','4 / 5'],[1,'qa-b','乙任务2','1 / 2']]){
      const row=p.locator('.portfolio-entry').nth(index)
      await row.locator('summary').click()
      const target=row.locator('.portfolio-records button').filter({hasText:title}).last()
      await target.waitFor()
      assert.deepEqual(JSON.parse(await target.getAttribute('data-id')),[id,'task',collision])
      await target.click()
      await p.waitForSelector('dialog[open]')
      assert.equal(await p.inputValue('#project'),id)
      assert.equal(await p.innerText('#heading'),title)
      await p.keyboard.press('Escape')
      await p.click('nav [data-id=home]')
      assert.ok((await p.innerText('.dispatch-summary')).includes(rate))
      assert.doesNotMatch(await report(rate),index?/甲任务1/:/乙任务2/)
      await p.click('[data-op=portfolio-back]')
      await target.waitFor()
      assert.ok(await target.evaluate(e=>e===document.activeElement))
      assert.match(await p.innerText('.portfolio-summary'),/5 \/ 7/)
    }
    await p.click('nav [data-id=agent]')
    await p.screenshot({path:join(out,width+'-workload.png')})
    await p.click('nav [data-id=todo]')
    await p.screenshot({path:join(out,width+'-risks.png')})
    assert.doesNotMatch(await p.innerText('#view'),/recordKey|executionKey|QA_(?:KEY|PRIVATE|UID)/)
    await p.close()
    console.log('PASS',width,'5/7, 4/5, 1/2, both destinations and restored focus')
  }
  assert.deepEqual(h.writes,[])
  assert.deepEqual(h.unexpected,[])
  assert.deepEqual(errors,[])
}finally{await browser.close()}
