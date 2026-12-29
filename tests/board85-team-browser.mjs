// Standalone collaboration component. The panel's shared avatar slot is an
// anonymous size/identity probe here; the final shell owns image loading.
import assert from 'node:assert/strict'
import {createRequire} from 'node:module'
import {mkdir,writeFile} from 'node:fs/promises'
import {join} from 'node:path'
import {appointedTeam} from './fixtures/board85-team.mjs'

const {chromium}=createRequire(import.meta.url)(process.env.PLAYWRIGHT_CORE||'playwright-core')
const out=process.argv[2]
if(!out)throw Error('node tests/board85-team-browser.mjs <output-directory>')
await mkdir(out,{recursive:true})
const data=await appointedTeam()
data.tasks[1].name='跨项目同名测试 · 独立复核与长名称互不遮挡'
const browser=await chromium.launch({headless:true,executablePath:process.env.CHROME_BIN,args:['--disable-background-networking']})
const results=[],errors=[]
try{
  for(const colorScheme of ['light','dark']){
    const p=await browser.newPage({viewport:{width:1080,height:960},offline:true,colorScheme,reducedMotion:'reduce',locale:'zh-CN'})
    p.setDefaultTimeout(4500)
    p.on('pageerror',e=>errors.push(String(e)))
    p.on('request',r=>{if(/^https?:/.test(r.url()))errors.push(r.url())})
    await p.setContent('<!doctype html><meta charset="utf-8"><style>*{box-sizing:border-box}body{margin:16px;font:14px sans-serif;background:#f3f3f6}@media(prefers-color-scheme:dark){body{background:#101012}}.probe{flex:none;display:grid;place-items:center;background:#1253a1;color:white;border-radius:50%}</style><main></main>')
    for(const path of ['board.css','board-team.css'])await p.addStyleTag({path})
    for(const path of ['board-data.js','board-team.js'])await p.addScriptTag({path})
    await p.evaluate(data=>{
      const root=document.querySelector('main')
      const esc=v=>String(v).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('"','&quot;')
      const avatar=({botId,child,size,active})=>'<span class="probe" data-owner="'+esc(botId)+'" data-child="'+child+
        '" data-active="'+active+'" style="width:'+size+'px;height:'+size+'px">'+(child?'子':'主')+'</span>'
      const state={teamSelected:data.tasks[1].agentId}
      const ctx={data,esc,avatar,state,root,openTree:k=>window.tree=k,openTask:k=>window.task=k,
        render(){root.innerHTML=BoardTeam.render(ctx);BoardTeam.afterRender(ctx)}}
      root.addEventListener('click',e=>{const el=e.target.closest('button');if(el)BoardTeam.handle(el,ctx)})
      ctx.render()
    },data)
    const op=(name,id='')=>p.locator('[data-op="team-'+name+'"]'+(id?'[data-id="'+id+'"]':''))
    await op('tree').click()
    await op('task').click()
    assert.deepEqual(await p.evaluate(()=>[window.tree,window.task]),[data.tasks[1].space,'t1'])
    await op('view','graph').click()
    for(const width of [1080,420,390,320,1280]){
      await p.setViewportSize({width,height:960})
      await p.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve()))))
      const check=await p.evaluate(()=>{
        const svg=document.querySelector('.bt-graph svg'),r=svg.getBoundingClientRect()
        const nodes=[...svg.querySelectorAll('foreignObject')]
        const ok=nodes.every(obj=>{
          const b=obj.querySelector('button'),rect=b.getBoundingClientRect(),box=obj.getBoundingClientRect()
          return rect.width>100&&rect.height>32&&b.scrollWidth<=b.clientWidth+1&&rect.right<=r.right&&rect.left>=r.left&&
            rect.bottom<=r.bottom+1&&rect.bottom<=box.bottom+1&&rect.right<=box.right+1&&b.tabIndex===0
        })
        const rgb=color=>color.match(/\d+/g).slice(0,3).map(Number)
        const lum=color=>rgb(color).map(x=>x/255).map(x=>x<=.04045?x/12.92:((x+.055)/1.055)**2.4)
          .reduce((a,c,i)=>a+c*[.2126,.7152,.0722][i],0)
        const min=Math.min(...[...document.querySelectorAll('.bt-source,.bt-status')].map(el=>{
          const s=getComputedStyle(el),a=lum(s.color)+.05,b=lum(s.backgroundColor)+.05
          return Math.max(a,b)/Math.min(a,b)
        }))
        const links=[...svg.querySelectorAll('path[data-from]')].every(line=>{
          const b=line.getBoundingClientRect()
          return b.left>=r.left&&b.right<=r.right&&b.top>=r.top&&b.bottom<=r.bottom
        })
        return {ok:ok&&links,columns:new Set(nodes.map(o=>o.getAttribute('x'))).size,vertical:!!document.querySelector('.bt-vertical'),
          nodes:nodes.length,paths:svg.querySelectorAll('path[d]').length,overflow:document.documentElement.scrollWidth-innerWidth,
          minContrast:+min.toFixed(2),selected:svg.querySelector('button[aria-pressed=true]')?.dataset.id}
      })
      results.push({width,colorScheme,...check})
      assert.ok(check.ok&&check.nodes===6&&check.paths===4&&check.overflow===0&&check.minContrast>=4.5,JSON.stringify(check))
      assert.equal(check.vertical,width<=420)
      if(width>=1080)assert.equal(check.columns,3)
      assert.equal(check.selected,data.tasks[1].agentId)
      const last=p.locator('.bt-graph button').last()
      await last.click()
      assert.equal(await last.getAttribute('aria-pressed'),'true')
      const selected=p.locator('.bt-graph button[data-id="'+data.tasks[1].agentId+'"]')
      await selected.focus()
      await p.keyboard.press('Enter')
      assert.equal(await selected.getAttribute('aria-pressed'),'true')
      assert.equal(await p.locator('.bt-chain .probe').count(),3)
      assert.equal(await p.locator('.bt-head .probe[data-owner=three][data-child=true]').count(),1)
      if(width===320||width===1080)await p.screenshot({path:join(out,colorScheme+'-'+width+'.png'),fullPage:true})
    }
    await op('filter','二级分派').click()
    for(const view of ['cards','tree','graph']){
      await op('view',view).click()
      assert.equal(await p.locator('.bt-content .bt-node').count(),1)
      assert.equal(await op('filter','二级分派').getAttribute('aria-pressed'),'true')
      assert.equal(await p.locator('.bt-content .bt-node[aria-pressed=true]').getAttribute('data-id'),data.tasks[1].agentId)
    }
    await p.close()
  }
  assert.deepEqual(errors,[])
  console.log(results.length+' viewport checks, minimum contrast '+Math.min(...results.map(r=>r.minContrast)))
}finally{
  await writeFile(join(out,'checks.json'),JSON.stringify({results,errors},null,2))
  await browser.close()
}
