// Run against scripts/preview.mjs output only. All changes are local to the page.
const {chromium}=require(process.env.PLAYWRIGHT_CORE||'playwright-core')
const assert=require('node:assert/strict')
const {mkdirSync,writeFileSync}=require('node:fs')
const {resolve,join}=require('node:path')
const {pathToFileURL}=require('node:url')
const [file,out]=process.argv.slice(2)
if(!file||!out)throw Error('node tests/board59-browser.cjs <preview.html> <results-directory>')
const shifted='#view [data-op=stage][data-id=local-shifted]'
const action=op=>'dialog .actions [data-op='+op+']'

async function inspectEditor(p,atEnd){
  const geometry=await p.evaluate(()=>{
    const rect=el=>el.getBoundingClientRect()
    const dialog=rect(document.querySelector('dialog'))
    const header=rect(document.querySelector('dialog .dialog-top'))
    const fields=document.querySelector('.editor-fields')
    const box=rect(fields),actions=rect(document.querySelector('dialog .actions'))
    function visible(el,container){
      const {left,right,top,bottom,width,height}=rect(el)
      const fits=width>0&&height>0&&left>=Math.max(0,container.left)&&right<=Math.min(innerWidth,container.right)
        &&top>=Math.max(0,container.top)&&bottom<=Math.min(innerHeight,container.bottom)
      const hit=[top+4,(top+bottom)/2,bottom-4].every(y=>el.contains(document.elementFromPoint((left+right)/2,y)))
      return {top,bottom,fits,hit}
    }
    return {dialogBottom:dialog.bottom,fieldsBottom:box.bottom,controlsTop:actions.top,
      headerClear:header.top>=0&&header.bottom<=box.top+1,
      scrollWidth:fields.scrollWidth,clientWidth:fields.clientWidth,scrollTop:fields.scrollTop,
      buttons:[...document.querySelectorAll('dialog .actions button')].map(b=>({op:b.dataset.op,...visible(b,dialog)})),
      last:visible([...fields.querySelectorAll('input[name=task]')].at(-1),box)}
  })
  const note=JSON.stringify(geometry)
  assert.ok(geometry.headerClear&&geometry.fieldsBottom<=geometry.controlsTop+1,note)
  assert.ok(geometry.scrollWidth<=geometry.clientWidth+1,note)
  assert.deepEqual(geometry.buttons.map(b=>b.op),['delete','back','save'])
  assert.ok(geometry.buttons.every(b=>b.fits&&b.hit),note)
  if(atEnd)assert.ok(geometry.last.fits&&geometry.last.hit,note)
  return geometry
}

async function exercise(p,name){
  const shot=key=>p.screenshot({path:join(out,name+'-'+key+'.png'),animations:'disabled'})
  const edit=()=>p.click('dialog [data-op=edit]')
  await p.goto(pathToFileURL(resolve(file)).href)
  await p.click('nav [data-id=stage]')
  const tones=await p.locator('#view [data-op=stage] .due-badge').evaluateAll(badges=>badges.map(b=>({
    id:b.closest('[data-op=stage]').dataset.id,text:b.textContent,tone:b.dataset.tone,color:getComputedStyle(b).color
  })))
  for(const [id,tone,text] of [['shifted','later','距截止 2 天'],['due','soon','明天截止'],['today','soon','今天截止'],['late','late','已逾期']]){
    const cue=tones.find(c=>c.id==='local-'+id)
    assert.equal(cue?.tone,tone,JSON.stringify(tones))
    assert.equal(cue.text,text)
  }
  assert.equal(new Set(tones.map(t=>t.color)).size,3)
  assert.equal(tones.some(c=>c.id==='local-done'),false)
  await p.click(shifted)
  await edit()
  assert.equal(await p.evaluate(()=>document.activeElement.id),'name')
  const first=await inspectEditor(p,false)
  await shot('first')
  const last=p.locator('dialog input[name=task]').last()
  for(let i=0;i<32&&!await last.evaluate(b=>b===document.activeElement);i++)await p.keyboard.press('Tab')
  assert.ok(await last.evaluate(b=>b===document.activeElement))
  const end=await inspectEditor(p,true)
  await shot('last')
  for(const op of ['delete','back','save']){
    await p.keyboard.press('Tab')
    assert.ok(await p.locator(action(op)).evaluate(b=>b===document.activeElement),op)
  }
  await p.click(action('back'))
  await edit()
  await p.fill('#name','模拟验收计划修改')
  await last.click()
  assert.ok(await last.isChecked())
  await p.click(action('save'))
  await p.locator(shifted).filter({hasText:'模拟验收计划修改'}).waitFor()
  assert.match(await p.innerText(shifted),/距截止 2 天/)
  await p.click(shifted)
  await edit()
  assert.ok(await last.isChecked())
  await p.click(action('delete'))
  await p.click(action('confirm'))
  await p.locator(shifted).waitFor({state:'detached'})
  await p.click('nav [data-id=task]')
  await p.selectOption('#basis','finished')
  await p.selectOption('#range','today')
  await p.click('#view [data-op=filter][data-id=ok]')
  await p.fill('#query','归属')
  assert.match(await p.innerText('#amount'),/命中 1 \/ 6/)
  await shot('filter')
  await p.click('#view [data-op=clear-search]')
  assert.match(await p.innerText('#amount'),/6/)
  assert.equal(await p.inputValue('#range'),'all')
  assert.equal(await p.inputValue('#query'),'')
  return {name,tones,first,end}
}

async function run(){
  mkdirSync(out,{recursive:true})
  const browser=await chromium.launch({headless:true,executablePath:process.env.CHROME_BIN,args:['--disable-background-networking']})
  const checks=[],errors=[]
  try{
    for(const colorScheme of ['light','dark'])for(const [width,height] of [[320,950],[320,480],[390,700],[420,700],[1180,950],[1180,440]]){
      const p=await browser.newPage({viewport:{width,height},colorScheme,locale:'zh-CN',timezoneId:'Asia/Shanghai'})
      p.setDefaultTimeout(3500)
      p.on('pageerror',e=>errors.push(String(e)))
      await p.route(/^https?:/,r=>{errors.push(r.request().url());return r.abort()})
      const name=colorScheme+'-'+width+'x'+height
      checks.push(await exercise(p,name))
      await p.close()
      console.log('PASS',name)
    }
    assert.deepEqual(errors,[])
  }finally{
    writeFileSync(join(out,'results.json'),JSON.stringify({chrome:browser.version(),checks,errors},null,2))
    await browser.close()
  }
}
run().catch(e=>{console.error(e);process.exitCode=1})
