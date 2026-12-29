// Run against the self-contained anonymous page produced by scripts/preview85.mjs.
import assert from 'node:assert/strict'
import {mkdir,readFile,writeFile} from 'node:fs/promises'
import {createRequire} from 'node:module'
import {join} from 'node:path'
import {pathToFileURL} from 'node:url'
import {previewFixture} from './fixtures/board71.mjs'
import {panelSnapshot,readStoredLayout} from '../src/worker.ts'

const [file,out]=process.argv.slice(2)
if(!file||!out)throw Error('node tests/board85-team-graph.mjs <preview/index.html> <output-directory>')
const html=await readFile(file,'utf8')
assert.match(html,/class="demo-mark">离线模拟/)
assert.doesNotMatch(html,/<script\b[^>]*\bsrc\s*=|<link\b[^>]*\bhref\s*=/i)
const {chromium}=createRequire(import.meta.url)(process.env.PLAYWRIGHT_CORE||'playwright-core')
const url=pathToFileURL(file).href,results=[],errors=[]
await mkdir(out,{recursive:true})

// The same native execution fixture with only one issuer exercises four
// sibling subtrees. Keep the preview's real avatar loader and all its UI.
async function singleRoot(p){
  const f=previewFixture({id:'native',size:1,tasks:4,completed:0,count:0,unlinked:0})
  f.project.name='单根联调'
  const data=await f.board(),stored=await readStoredLayout(f.storage,f.project.id)
  const board=panelSnapshot(f.project,data,stored)
  const snapshot=panelSnapshot(f.project,data,stored,'preview')
  await p.locator('.ck-project').first().waitFor()
  await p.evaluate(({board,snapshot})=>{
    const {id:projectId,name:projectName}=board.project
    const previous=window.orca.plugin.request
    window.orca.plugin.request=async(op,args)=>{
      if(op==='projects')return {projects:[board.project],focused:''}
      if(op==='portfolio')return {projects:[{projectId,projectName,snapshot}],updated:Date.now()}
      if(op==='board'&&args.id===projectId)return structuredClone(board)
      return previous(op,args)
    }
  },{board,snapshot})
  await p.locator('#refresh').click()
}

// Compare rendered geometry with the real project projection. In particular a
// child badge says nothing about a node's depth or its nearest visible parent.
async function measure(){
  const id=document.querySelector('#project').value
  const team=BoardData.team(await window.orca.plugin.request('board',{id}))
  const filter=document.querySelector('.bt-filter [aria-pressed=true]').dataset.id
  const visible=new Map(team.nodes.filter(n=>!filter||n.source===filter).map(n=>[n.id,n]))
  const svg=document.querySelector('.bt-graph>svg'),r=svg.getBoundingClientRect()
  const vertical=!!svg.closest('.bt-vertical'),issues=new Set(),groups=new Map()
  const round=x=>Math.round(x*10)/10
  const nodes=[...svg.querySelectorAll('foreignObject')].map((obj,i)=>{
    const b=obj.querySelector('button'),n=visible.get(b.dataset.id),rect=b.getBoundingClientRect()
    const left=round(rect.left-r.left),right=round(rect.right-r.left),top=round(rect.top-r.top),bottom=round(rect.bottom-r.top)
    const chain=[n.id]
    for(let p=visible.get(n.parent);p;p=visible.get(p.parent))chain.unshift(p.id)
    const depth=chain.length-1,root=chain[0],col=vertical?0:Math.floor((left+right)*1.5/r.width)
    if(!vertical&&col!==Math.min(depth,2))issues.add('wrong column')
    const band=groups.get(root)||{top,bottom}
    groups.set(root,{top:Math.min(band.top,top),bottom:Math.max(band.bottom,bottom)})
    const avatar=b.querySelector('.ck-avatar'),badge=avatar.querySelector('.ck-child')
    const dot=getComputedStyle(avatar,'::after'),ring=getComputedStyle(avatar.querySelector('.ck-face'))
    if((b.querySelector('.bt-source')?.textContent||'')!==(n.source||''))issues.add('source')
    if(!avatar.querySelector('.ck-photo image')||!avatar.classList.contains('loaded')||
      !!badge!==n.child||avatar.classList.contains('is-active')!==n.active)issues.add('avatar')
    if(n.active&&(!parseFloat(dot.height)||dot.content==='none'))issues.add('activity dot')
    if(badge&&(!parseFloat(ring.outlineWidth)||n.active&&avatar.getBoundingClientRect().top+
      parseFloat(dot.top)+parseFloat(dot.height)>badge.getBoundingClientRect().top))issues.add('child markers')
    if(left<0||right>r.width+1||top<0||bottom>r.height+1||rect.width<100||b.scrollWidth>b.clientWidth+1||
      b.tabIndex!==0||parseFloat(getComputedStyle(b.querySelector('strong')).fontSize)<13)issues.add('node bounds')
    return {i,id:n.id,name:n.name,chain,depth,col,root,left,right,top,bottom}
  })
  if(new Set(nodes.map(n=>n.id)).size!==visible.size)issues.add('missing node')
  if(vertical!==(innerWidth<=420)||document.documentElement.scrollWidth>innerWidth)issues.add('viewport')
  const bands=[...groups.values()]
  if(bands.some((b,i)=>i&&bands[i-1].bottom>=b.top))issues.add('overlapping roots')
  const occupied=new Map(),edges=[]
  const paint=document.createElement('canvas').getContext('2d',{willReadFrequently:true})
  function luminance(color){
    paint.fillStyle=color
    paint.fillRect(0,0,1,1)
    const [r,g,b]=Array.from(paint.getImageData(0,0,1,1).data,x=>x/255)
      .map(v=>v<=.04045?v/12.92:((v+.055)/1.055)**2.4)
    return .2126*r+.7152*g+.0722*b+.05
  }
  const bg=luminance(getComputedStyle(svg.parentElement).backgroundColor)
  for(const p of svg.querySelectorAll('path[data-from]')){
    const a=nodes[+p.dataset.from],b=nodes[+p.dataset.to],len=p.getTotalLength()
    const start=p.getPointAtLength(0),end=p.getPointAtLength(len),box=p.getBBox()
    const same=vertical||a.depth>=2
    const near=(v,target)=>Math.abs(v-target)<1
    if(b.chain.at(-2)!==a.id)issues.add('wrong parent')
    if(!near(end.x,b.left)||!near(end.y,(b.top+b.bottom)/2))issues.add('target endpoint')
    if(same?(!near(start.y,a.bottom)||start.x<=a.left||start.x>=a.right||b.left<=a.left):
      (!near(start.x,a.right)||!near(start.y,(a.top+a.bottom)/2)))issues.add('source endpoint')
    const band=groups.get(a.root)
    if(box.y<band.top-1||box.y+box.height>band.bottom+1)issues.add('outside root')
    const ink=luminance(getComputedStyle(p).stroke),contrast=round(Math.max(ink,bg)/Math.min(ink,bg))
    if(contrast<3)issues.add('link contrast')
    for(let j=1;j<len;j++){
      const {x,y}=p.getPointAtLength(j)
      const pixel=Math.round(x)+','+Math.round(y)
      if(occupied.has(pixel)&&occupied.get(pixel)!==a.i)issues.add('shared route across parents')
      occupied.set(pixel,a.i)
      if(nodes.some(n=>x>n.left+1&&x<n.right-1&&y>n.top+1&&y<n.bottom-1))issues.add('through node')
    }
    edges.push({from:a.i,to:b.i,start:[round(start.x),round(start.y)],end:[round(end.x),round(end.y)],contrast,path:p.getAttribute('d')})
  }
  if(new Set(edges.map(e=>e.to)).size!==nodes.length-groups.size)issues.add('missing edge')
  const buttons=[...svg.querySelectorAll('foreignObject button')]
  for(const b of buttons){
    b.scrollIntoView({block:'center',behavior:'instant'})
    const rect=b.getBoundingClientRect()
    if(!b.contains(document.elementFromPoint(rect.left+rect.width/2,rect.top+rect.height/2)))issues.add('hit test')
  }
  scrollTo(0,0)
  return {id,filter,vertical,width:round(r.width),height:round(r.height),nodes,edges,bands,issues:[...issues]}
}

const browser=await chromium.launch({headless:true,executablePath:process.env.CHROME_BIN,args:['--disable-background-networking']})
try{
  const p=await browser.newPage({offline:true,locale:'zh-CN',reducedMotion:'reduce',serviceWorkers:'block'})
  p.setDefaultTimeout(5000)
  p.on('pageerror',e=>errors.push(e.message))
  await p.route('**/*',route=>{
    if(route.request().url()===url)return route.continue()
    errors.push('unexpected network request')
    return route.abort()
  })
  const view=mode=>p.locator('[data-op=team-view][data-id='+mode+']').click()
  const selected=()=>p.locator('.bt-content .bt-node[aria-pressed=true]').getAttribute('data-id')
  async function ready(){
    await p.waitForFunction(()=>document.querySelector('.bt-graph button')&&!document.querySelector('.bt-graph .ck-avatar:not(.loaded)'))
    await p.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve()))))
  }
  const cases=[['并行联调',24,4],['协作工作台',6,2],['版本验收',2,1],['单根联调',21,1]]
  for(const theme of ['light','dark'])for(const [name,count,roots] of cases){
    await p.emulateMedia({colorScheme:theme})
    await p.goto(url)
    if(name==='单根联调')await singleRoot(p)
    await p.locator('.ck-project').filter({hasText:name}).click()
    await p.locator('#nav [data-id=agent]').click()
    await view('graph')
    for(const width of [1080,320,390,420,1440]){
      const before=await selected()
      await p.setViewportSize({width,height:width===320?600:width<=420?844:960})
      await ready()
      assert.equal(await selected(),before)
      const result=await p.evaluate(measure)
      assert.equal(result.nodes.length,count)
      assert.equal(result.bands.length,roots)
      const tag=(name==='单根联调'?'single':result.id)+'-'+theme+'-'+width
      await p.screenshot({path:join(out,tag+'.png'),fullPage:true})
      const buttons=p.locator('.bt-graph .bt-node')
      const path=()=>p.locator('.bt-chain button').evaluateAll(a=>a.map(b=>b.dataset.id))
      const deep=result.nodes.reduce((a,b)=>a.depth>=b.depth?a:b)
      await buttons.nth(deep.i).click()
      assert.deepEqual(await path(),deep.chain)
      await p.evaluate(()=>scrollTo(0,0))
      await ready()
      const trail=await p.locator('.bt-trail path').evaluateAll(paths=>paths.map(line=>+line.dataset.to))
      if(trail.map(i=>result.nodes[i].id).join()!==deep.chain.slice(1).join())result.issues.push('selected route')
      if(width===1080||width===320)await p.screenshot({path:join(out,tag+'-selected.png'),fullPage:true})
      await buttons.nth(count-2).focus()
      await p.keyboard.press('Tab')
      assert.equal(await buttons.last().evaluate(b=>b.matches(':focus-visible')),true)
      await p.keyboard.press('Enter')
      assert.equal(await selected(),result.nodes.at(-1).id)
      assert.deepEqual(await path(),result.nodes.at(-1).chain)
      assert.equal(await buttons.last().evaluate(b=>b.matches(':focus')),true)
      results.push({name,theme,viewport:width,tag,clicked:deep.i,trail,keyboard:count-1,...result})
    }
    await p.locator('[data-op=team-filter][data-id=子智能体]').click()
    const chosen=await selected()
    for(const mode of ['cards','tree','graph']){
      await view(mode)
      assert.equal(await selected(),chosen)
      assert.equal(await p.locator('.bt-filter [aria-pressed=true]').getAttribute('data-id'),'子智能体')
    }
    await ready()
    const filtered=await p.evaluate(measure)
    results.push({name,theme,viewport:1440,...filtered})
  }
  const failures=results.filter(r=>r.issues.length)
  console.log(results.length+' layouts, '+failures.length+' failures, '+errors.length+' browser errors')
  assert.deepEqual(errors,[])
  assert.deepEqual([...new Set(failures.flatMap(r=>r.issues))],[])
}finally{
  await writeFile(join(out,'geometry.json'),JSON.stringify({results,errors},null,2))
  await browser.close()
}
