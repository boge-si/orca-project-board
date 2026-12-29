// Only the reference pair with the pinned hashes and a locally built offline preview.
import assert from 'node:assert/strict'
import {readFileSync,writeFileSync} from 'node:fs'
import {join,resolve} from 'node:path'
import {pathToFileURL} from 'node:url'
import {createRequire} from 'node:module'
import {JSDOM} from 'jsdom'
import {root,bundle,sha256} from './host.mjs'

const [out,design,spec]=process.argv.slice(2)
assert.ok(out&&design&&spec,'node tests/board85-qa/artifacts.mjs <fresh.json> <design.html> <spec.md>')
const hashes={html:sha256(readFileSync(design)),spec:sha256(readFileSync(spec))}
assert.equal(hashes.html,'4692265e87b1ca78d0efc308610118a7a4a8838c49e71f34d2cf8f8ec595f051')
assert.equal(hashes.spec,'0008271b83392b254b3581aa0bf3c918e1f1cad9512be74793788aeb829137a0')
const preview=join(root,'dist/preview/index.html')
const html=readFileSync(preview,'utf8')
const report={hashes,reference:[],preview:{sha256:sha256(html)},errors:[]}
const {chromium}=createRequire(import.meta.url)(process.env.PLAYWRIGHT_CORE||'playwright-core')
const browser=await chromium.launch({executablePath:process.env.CHROME_BIN,headless:true,args:['--disable-background-networking']})

async function offline(path){
  const url=pathToFileURL(resolve(path)).href
  const page=await browser.newPage({offline:true,serviceWorkers:'block',reducedMotion:'reduce'})
  page.setDefaultTimeout(3500)
  await page.route('**/*',route=>{
    const target=route.request().url()
    if(target===url||target.startsWith('data:'))return route.continue()
    report.errors.push('external resource')
    return route.abort()
  })
  page.on('pageerror',()=>report.errors.push('pageerror'))
  await page.goto(url)
  return page
}

async function reference(){
  const p=await offline(design)
  try{
    await p.locator('.ck-proj-card').first().click()
    await p.click('.ck-nav [data-id=agents]')
    await p.click('[data-id=graph]')
    for(const width of [320,390,420,1080,1440]){
      await p.setViewportSize({width,height:900})
      report.reference.push(await p.evaluate(()=>{
        const box=document.querySelector('.ck-graph-box')
        const nodes=[...box.querySelectorAll('.ck-g-node')].map(e=>e.getBoundingClientRect())
        return {width:innerWidth,page:document.documentElement.scrollWidth,client:box.clientWidth,scroll:box.scrollWidth,
          boxRight:Math.round(box.getBoundingClientRect().right),nodes:nodes.length,
          outside:nodes.filter(n=>n.left<0||n.right>innerWidth).length}
      }))
    }
  }finally{await p.close()}
}

function embedding(){
  const scripts=s=>[...new JSDOM(s).window.document.scripts]
  const panel=scripts(readFileSync(join(bundle,'panel.html'),'utf8')).map(s=>s.getAttribute('src')).filter(Boolean)
  const embedded=scripts(html).map(s=>s.textContent.replaceAll('<\\/script','</script'))
  const positions=panel.map(name=>embedded.indexOf(readFileSync(join(bundle,name),'utf8')))
  const other=embedded.filter((_,i)=>!positions.includes(i)).join('\n')
  return {panel,positions,order:positions.every((p,i)=>p>=0&&(!i||positions[i-1]<p)),
    css:html.includes(readFileSync(join(bundle,'board.css'),'utf8')),
    rawMarkers:{absolute:/\/sample\/|\/home\/|(?:[A-Z]:[\\/]+Users[\\/])/i.test(other),
      composite:/::(?:local|bot|[a-z]:[\\/]|\/)/i.test(other),fixtureSecret:/DO_NOT_USE|SECRET85_|['"]PRIVATE['"]/.test(other)}}
}

async function outputs(){
  const p=await offline(preview)
  try{
    // Read the standalone in-memory adapter, never the user's installed bridge.
    return await p.evaluate(async()=>{
      const read=(name,args={})=>window.orca.plugin.request(name,args)
      const marks=[]
      function examine(label,value){
        const json=JSON.stringify(value)
        const paths=[]
        const visit=(object,path)=>{
          if(!object||typeof object!=='object')return
          for(const [k,v] of Object.entries(object)){
            if(/^(result|question|prompt|detail|outcome)$/.test(k)&&typeof v==='string'&&v)paths.push(path+'.'+k)
            if(k==='gates'&&Array.isArray(v)&&v.some(g=>g.title||g.prompt||g.question))paths.push(path+'.gates')
            visit(v,path+'.'+(Array.isArray(object)?'*':k))
          }
        }
        visit(value,label)
        marks.push({label,paths:[...new Set(paths)],absolute:/\/sample\/|\/home\/|[a-z]:[\\/]+users/i.test(json),
          composite:/::(?:local|bot|[a-z]:[\\/]|\/)/i.test(json),secret:/DO_NOT_USE|SECRET85_|"PRIVATE"|bot-group-member-/i.test(json)})
      }
      const projects=await read('projects')
      examine('projects',projects)
      let i=0
      for(const p of projects.projects)examine('board-'+(++i),await read('board',{id:p.id}))
      const all=await window.BoardData.load(async(op,args)=>{
        const packet=await read(op,args)
        examine('page-'+(packet.part||0),packet)
        return packet
      },{force:true})
      examine('portfolio',all)
      return {projects:i,portfolio:all.projects.length,marks}
    })
  }finally{await p.close()}
}

try{
  await reference()
  const info=report.preview
  Object.assign(info,embedding(),await outputs())
  if(!info.order||!info.css||!info.projects||info.projects!==info.portfolio||Object.values(info.rawMarkers).some(Boolean)||
    info.marks.some(r=>r.paths.length||r.absolute||r.composite||r.secret)||report.errors.length)process.exitCode=1
  console.log(report.reference,info.panel,info.positions,info.rawMarkers,info.projects,
    info.marks.filter(r=>r.paths.length||r.absolute||r.composite||r.secret).length)
}finally{
  await browser.close()
  writeFileSync(out,JSON.stringify(report,null,2)+'\n',{flag:'wx'})
}
