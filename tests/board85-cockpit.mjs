// Exercise the built single file, including the real team and branch widgets.
// All traffic except the file itself and in-memory portrait data is rejected.
import assert from 'node:assert/strict'
import {createRequire} from 'node:module'
import {mkdirSync,readFileSync,writeFileSync} from 'node:fs'
import {join,resolve} from 'node:path'
import {pathToFileURL} from 'node:url'
import {inspect} from './board85-qa/visual.mjs'

const {chromium}=createRequire(import.meta.url)(process.env.PLAYWRIGHT_CORE||'playwright-core')
const [file,out]=process.argv.slice(2)
if(!file||!out)throw Error('node tests/board85-cockpit.mjs <preview/index.html> <new output folder>')
mkdirSync(out)
const url=pathToFileURL(resolve(file)).href
const html=readFileSync(file,'utf8')
assert.match(html,/离线模拟 · [0-9a-f]{10}/)
assert.doesNotMatch(html,/PRIVATE_RESULT|SECRET85_|请确认上线时段|bot-group-member-|DO_NOT_USE|secret-pane|\/sample\//i)
const browser=await chromium.launch({headless:true,executablePath:process.env.CHROME_BIN,args:['--disable-background-networking']})
const report={browser:browser.version(),screens:[],resize:[],scaled:[],errors:[]}
try{
  for(const colorScheme of ['light','dark']){
    const p=await browser.newPage({viewport:{width:1440,height:980},colorScheme,reducedMotion:'reduce',
      offline:true,serviceWorkers:'block',locale:'zh-CN',timezoneId:'Asia/Shanghai'})
    p.setDefaultTimeout(5000)
    p.on('pageerror',e=>report.errors.push(e.message))
    await p.route('**/*',route=>{
      const href=route.request().url()
      if(href===url||href.startsWith('data:'))return route.continue()
      report.errors.push('External request')
      return route.abort()
    })
    const settle=async()=>{
      await p.waitForFunction(()=>!document.querySelector('#refresh:disabled')&&
        !document.querySelector('.ck-avatar[data-avatar]:not(.loaded):not(.initial):not([title])'))
      await p.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(()=>done()))))
    }
    const click=async selector=>{await p.locator(selector).first().click();await settle()}
    const tab=key=>click('#nav [data-id="'+key+'"]')
    const mode=key=>click('[data-op=team-view][data-id="'+key+'"]')
    const open=async name=>{await p.locator('.ck-project').filter({hasText:name}).first().click();await settle()}
    const shot=async (name,width)=>{
      const id=[colorScheme,width,name].join('-')
      await p.evaluate(()=>scrollTo(0,0))
      await settle()
      await p.screenshot({fullPage:true,path:join(out,id+'.png')})
      const result=await p.evaluate(inspect)
      const raw=await p.evaluate(()=>[...document.querySelectorAll('body > :not(script)')].map(n=>n.outerHTML).join(''))
      assert.doesNotMatch(raw,/PRIVATE|SECRET85_|[a-z]:[\\/]users|\/sample\/|bot-group-member-|::|请确认上线时段|DO_NOT_USE|secret-pane/i)
      const problems=['overflow','motion','blur','unreachable'].flatMap(k=>result[k].map(v=>[k,v]))
      problems.push(...result.pairs.filter(pair=>pair.low).map(pair=>['contrast',pair.colors]))
      report.screens.push({id,problems,pairs:result.pairs,pending:result.pending})
      if(problems.length)report.errors.push([id,problems])
    }
    for(const width of [1440,390]){
      await p.setViewportSize({width,height:width===390?844:980})
      await p.goto(url)
      await p.locator('.ck-project').first().waitFor()
      await settle()
      const info=await p.evaluate(async()=>{
        const request=window.orca.plugin.request
        const {projects}=await request('projects'),portfolio=await BoardData.load(request)
        const board=await request('board',{id:'scope'}),team=BoardData.team(board)
        const missing=BoardData.team(await request('board',{id:'other'}))
        const review=team.nodes.find(n=>n.source==='二级分派')
        const samples=[]
        for(const {botId} of team.members){
          const result=await request('avatar',{botId})
          samples.push([botId,'data:image/png;base64,'+result.data])
        }
        window.avatarSamples=new Map(samples)
        window.teamSample=team
        return {projects:projects.length,count:portfolio.projects.length,review:review.id,tree:review.worktreeId,
          lead:team.lead?.botId,missing:missing.lead,origins:[...new Set(team.nodes.map(n=>n.source).filter(Boolean))].sort()}
      })
      assert.equal(info.projects,5)
      assert.equal(info.count,5)
      assert.equal(info.lead,'one')
      assert.equal(info.missing,null)
      assert.deepEqual(info.origins,['总控派发','二级分派','子智能体','自主执行'].sort())
      assert.equal(await p.locator('.ck-decision').count(),1)
      assert.equal(await p.locator('.ck-project .ck-lead .loaded').count(),1)
      assert.equal(await p.locator('.ck-project .ck-member .initial').count(),1)
      assert.equal(await p.locator('.ck-decision .loaded').count(),1)
      assert.match(await p.locator('.ck-decision').innerText(),/关联执行 晴川/)
      await shot('home',width)
      await open('协作工作台')
      await p.locator('.ck-glance').waitFor()
      assert.ok(await p.locator('.ck-roster .loaded').count()>=4)
      await shot('overview',width)
      await tab('agent')
      const target='.bt-content [data-agent-id="'+info.review+'"]'
      await click(target)
      for(const kind of ['tree','cards','graph']){
        await mode(kind)
        assert.equal(await p.locator(target).getAttribute('aria-pressed'),'true')
        assert.equal(await p.locator('.bt-chain .loaded').count(),3)
        assert.equal(await p.locator('.bt-head .loaded.is-child.is-active .ck-child').count(),1)
        const checks=await p.evaluate(async()=>{
          async function color(src){
            const image=new Image()
            image.src=src
            await image.decode()
            const ctx=document.createElement('canvas').getContext('2d')
            ctx.drawImage(image,0,0)
            return [...ctx.getImageData(1,1,1,1).data].join()
          }
          const errors=[]
          for(const row of document.querySelectorAll('.board-team [data-agent-id],.bt-head')){
            const id=row.dataset.agentId||document.querySelector('.bt-content [aria-pressed=true]').dataset.agentId
            const n=teamSample.nodes.find(n=>n.id===id)
            const slot=row.querySelector('.ck-avatar')
            const src=slot?.querySelector('img')?.src||slot?.querySelector('image')?.getAttribute('href')
            if(!n||!src||await color(src)!==await color(avatarSamples.get(n.botId)))errors.push('wrong execution portrait')
            if(!!n?.child!==!!slot?.querySelector('.ck-child')||!!n?.active!==slot?.classList.contains('is-active'))errors.push('wrong status')
            if(n?.child&&n.active){
              const dot=getComputedStyle(slot,'::after')
              const top=slot.getBoundingClientRect().top+parseFloat(dot.top)
              if(top+parseFloat(dot.height)>slot.querySelector('.ck-child').getBoundingClientRect().top)errors.push('overlap')
            }
          }
          return errors
        })
        assert.deepEqual(checks,[])
        await shot(kind,width)
      }
      assert.equal(await p.locator('foreignObject .ck-photo image').count(),6)
      for(const w of [1440,1080,420,390,320,1080,width]){
        await p.setViewportSize({width:w,height:860})
        await settle()
        const row=p.locator(target)
        await row.scrollIntoViewIfNeeded()
        const state=await row.evaluate(e=>{
          const box=e.getBoundingClientRect()
          const split=document.querySelector('.bt-content').getBoundingClientRect()
          const detail=document.querySelector('.bt-detail').getBoundingClientRect()
          const svg=document.querySelector('.bt-graph>svg').getBoundingClientRect()
          const right=Math.max(...[...document.querySelectorAll('foreignObject button')].map(n=>n.getBoundingClientRect().right))
          return {hit:e.contains(document.elementFromPoint(box.left+box.width/2,box.top+box.height/2)),right,limit:svg.right,
            overflow:document.documentElement.scrollWidth-document.documentElement.clientWidth,
            side:detail.left>=split.right-1,below:detail.top>=split.bottom-1,graph:svg.width}
        })
        report.resize.push({w,colorScheme,...state})
        assert.ok(state.right<=state.limit+1&&state.overflow<=0&&state.hit&&(w>=1080?state.side:state.below),JSON.stringify(state))
        await row.press('Enter')
        await settle()
        assert.ok(await row.evaluate(e=>document.activeElement===e&&e.matches(':focus-visible')))
      }
      await click('[data-op=team-filter][data-id="二级分派"]')
      await mode('cards')
      await click('#refresh')
      assert.equal(await p.locator('[data-op=team-filter][aria-pressed=true]').getAttribute('data-id'),'二级分派')
      assert.equal(await p.locator(target).getAttribute('aria-pressed'),'true')
      await click('[data-op=team-tree]')
      assert.equal(await p.locator('.bw-card[aria-pressed=true]').getAttribute('data-bw-tree'),info.tree)
      assert.ok(await p.locator('#branches aside .ck-avatar.loaded').count())
      assert.match(await p.locator('#branches aside').innerText(),/保留此工作树/)
      await shot('branches',width)
      await click('.bw-filter[data-bw-filter=merge]')
      const comparison=await p.locator('#branches aside').innerText()
      assert.match(comparison,/领先 3 个提交/)
      assert.match(comparison,/本机跟踪上游\s*领先 0 · 落后 0 个提交/)
      await click('.bw-filter[data-bw-filter=review]')
      await click('.bw-files summary')
      assert.match(await p.locator('#branches aside').innerText(),/2 项未提交改动/)
      assert.doesNotMatch(await p.locator('#branches').innerHTML(),/SECRET85|PRIVATE_SCHEDULE|dirtyFiles/)
      await click('.bw-card:last-child')
      const review=await p.locator('.bw-card[aria-pressed=true]').getAttribute('data-bw-tree')
      await click('#refresh')
      assert.equal(await p.locator('.bw-card[aria-pressed=true]').getAttribute('data-bw-tree'),review)
      assert.notEqual(review,info.tree)
      await tab('task')
      assert.ok(await p.locator('#rows .loaded').count())
      await shot('tasks',width)
      await click('#reports')
      const text=await p.inputValue('#report-text')
      assert.doesNotMatch(text,/PRIVATE|SECRET85_|::|bot-group-member-|请确认上线时段/)
      await shot('report',width)
      await click('[data-op=close]')
      await click('#back-home')
      await open('并行联调')
      await tab('tree')
      assert.match(await p.locator('#branches').innerText(),/仅本地 Git 状态/)
      assert.equal(await p.locator('.bw-filter[aria-pressed=true]').getAttribute('data-bw-filter'),'all')
      assert.notEqual(await p.locator('.bw-card[aria-pressed=true]').getAttribute('data-bw-tree'),review)
      await shot('offline',width)
      await click('#back-home')
      await open('归档服务')
      await tab('tree')
      assert.equal(await p.locator('.bw-card').count(),6)
      assert.deepEqual((await p.locator('.bw-kpi .bw-value').allTextContents()).slice(-2),['—','—'])
      assert.match(await p.locator('#branches').innerText(),/不可读|读取失败|待核实|无法核实/)
      await shot('unavailable',width)
    }
    await click('#back-home')
    await open('协作工作台')
    for(const value of ['200%','100%']){
      await p.evaluate(s=>document.documentElement.style.fontSize=s,value)
      for(const width of [320,390,420,520,521,960,1080,1440]){
        await p.setViewportSize({width,height:860})
        for(const id of ['home','agent','task','tree']){
          await tab(id)
          if(id==='agent')await mode('graph')
          const {overflow,unreachable}=await p.evaluate(inspect)
          const row={colorScheme,value,width,id,overflow,unreachable}
          report.scaled.push(row)
          if(overflow.length||unreachable.length)report.errors.push(row)
        }
      }
    }
    await p.close()
  }
  assert.deepEqual(report.errors,[])
}finally{
  await browser.close()
  writeFileSync(join(out,'cockpit.json'),JSON.stringify(report,null,2))
  console.log('screens',report.screens.length,'resize',report.resize.length,'scaled',report.scaled.length,'errors',report.errors.length)
}
