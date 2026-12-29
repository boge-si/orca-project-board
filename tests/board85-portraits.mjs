// End-to-end PNG refresh through the existing reader and the built panel.
// Both the explicit Bot homes and the fallback root are inside this test's output directory.
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {mkdirSync,writeFileSync} from 'node:fs'
import {createRequire} from 'node:module'
import {join,resolve} from 'node:path'
import {pathToFileURL} from 'node:url'
import {createAvatarReader} from '../src/avatars.ts'
import {combined} from './fixtures/board85-team.mjs'
import '../board-data.js'

const {chromium}=createRequire(import.meta.url)(process.env.PLAYWRIGHT_CORE||'playwright-core')
const [folder]=process.argv.slice(2)
if(!folder)throw Error('node tests/board85-portraits.mjs <new output directory>')
const out=resolve(folder)
mkdirSync(out)
const bundle=pathToFileURL(resolve('dist/project-board')).href+'/'
const {input}=combined()
const homes=input.bots.map(({id})=>join(out,id))
for(const dir of homes)mkdirSync(dir)
let reader
const errors=[],calls=[]
const browser=await chromium.launch({headless:true,executablePath:process.env.CHROME_BIN,args:['--disable-background-networking']})
try{
  const p=await browser.newPage({viewport:{width:1080,height:860},reducedMotion:'reduce',offline:true,serviceWorkers:'block'})
  p.setDefaultTimeout(5000)
  p.on('pageerror',e=>errors.push(e.message))
  await p.route('**/*',route=>{
    if(route.request().url().startsWith(bundle)||route.request().url().startsWith('data:'))return route.continue()
    errors.push('Nonlocal asset')
    return route.abort()
  })
  async function configure(id,color){
    let avatar
    if(color?.startsWith('#')){
      const encoded=await p.evaluate(fill=>{
        const c=document.createElement('canvas')
        c.height=c.width=40
        const ctx=c.getContext('2d')
        ctx.fillStyle=fill
        ctx.fillRect(0,0,40,40)
        return c.toDataURL().split(',')[1]
      },color)
      const bytes=Buffer.from(encoded,'base64')
      writeFileSync(join(out,id,'avatar.png'),bytes)
      avatar='upload:'+createHash('sha256').update(bytes).digest('hex').slice(0,16)
    }else avatar=color
    writeFileSync(join(out,id,'bot.json'),JSON.stringify({id,avatar}))
  }
  await configure('one','#1246bf')
  await configure('two','#c7580a')
  await configure('three','#00805d')
  await configure('four','builtin:unverified')
  await configure('outside')
  const team=BoardData.team(await input.board())
  const node=team.task('t1')
  assert.equal(node.botId,'three')
  assert.ok(node.child)
  const sample=team.nodes.find(n=>n.child&&n.source==='子智能体')
  assert.equal(sample.botId,'two')
  let hold,release
  await p.exposeFunction('readSample',async(op,args={})=>{
    if(op==='avatar'){
      const image=await reader(args)
      calls.push({bot:args.botId,kind:image.reason||(image.unchanged?'unchanged':'png')})
      if(hold===args.botId){
        hold=''
        await new Promise(done=>{release=done})
      }
      return image
    }
    assert.ok(['projects','portfolio','board'].includes(op),op)
    const result=await input.api(op,args)
    // The real host replaces the Bot-home index when a board is read.
    if(op==='board'||op==='portfolio')reader=createAvatarReader(homes,join(out,'unused'))
    return result
  })
  await p.addInitScript(()=>{window.orca={plugin:{request:(op,args)=>window.readSample(op,args)}}})
  const color=async selector=>{
    const image=p.locator(selector+' .ck-photo').first()
    await image.waitFor()
    return image.evaluate(async node=>{
      const img=new Image()
      img.src=node.getAttribute('src')||node.firstElementChild.getAttribute('href')
      await img.decode()
      const ctx=document.createElement('canvas').getContext('2d')
      ctx.drawImage(img,0,0)
      return [...ctx.getImageData(1,1,1,1).data].slice(0,3).map(c=>c.toString(16).padStart(2,'0')).join('')
    })
  }
  await p.goto(bundle+'panel.html')
  await p.locator('.ck-project').first().waitFor()
  assert.equal(await color('.ck-decision'),'c7580a')
  await p.locator('.ck-project').filter({hasText:input.repos[0].displayName}).click()
  await p.locator('.ck-roster-item .ck-avatar[title]').waitFor()
  assert.equal(await p.locator('.ck-avatar[title].initial').count(),0)
  await p.click('#nav [data-id=agent]')
  const row=id=>'.bt-content [data-agent-id="'+id+'"]'
  await p.locator(row(node.id)).click()
  await p.click('[data-op=team-view][data-id=graph]')
  assert.equal(await color(row(node.id)),'00805d')
  assert.equal(await color(row(sample.id)),'c7580a')
  assert.equal(await color('.bt-head'),'00805d')
  assert.equal(await color('.bt-chain .bt-hop:last-child'),'00805d')
  assert.equal(await p.locator(row(node.id)+' .ck-avatar.is-active.is-child.loaded').count(),1)
  await p.click('#fullscreen')
  await p.waitForSelector('body[data-presentation]')
  const presentation=await p.getAttribute('body','data-presentation')
  await p.keyboard.press('Escape')
  await p.waitForSelector('body:not([data-presentation])')
  assert.equal(await p.locator(row(node.id)).getAttribute('aria-pressed'),'true')
  await configure('three','#7b3699')
  await p.click('#refresh')
  await p.waitForSelector('#refresh:enabled')
  assert.equal(await color(row(node.id)),'7b3699')
  assert.equal(await color('.bt-head'),'7b3699')
  assert.equal(await color(row(sample.id)),'c7580a')
  assert.ok(calls.some(c=>c.kind==='unchanged'))
  await configure('three','#ad711d')
  hold='three'
  await p.click('#refresh')
  await p.waitForSelector('#refresh:enabled')
  await p.waitForFunction(()=>!!document.querySelector('.bt-head .ck-avatar[data-requested]'))
  await p.selectOption('#project','other')
  await p.waitForSelector('.ck-roster-item .ck-avatar.initial')
  assert.ok(release)
  release()
  await p.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(()=>done()))))
  assert.equal(await p.locator('.ck-photo').count(),0)
  assert.equal(await p.locator('.ck-roster-item .ck-initial').innerText(),'同')
  assert.ok(calls.some(c=>c.kind==='default')&&calls.some(c=>c.kind==='source'))
  assert.deepEqual(errors,[])
  writeFileSync(join(out,'portraits.json'),JSON.stringify({calls,presentation,errors},null,2))
  console.log('Uploaded PNG → SVG, actor, inheritance, chain, change, cached version, unsupported, default, late response and presentation',presentation)
}finally{
  await browser.close()
}
