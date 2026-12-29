// Offline adapter for the same source resolver, storage transactions and panel as the plugin.
import {build} from 'esbuild'
import {execFileSync} from 'node:child_process'
import {mkdirSync,readFileSync,writeFileSync} from 'node:fs'
import {resolve,join} from 'node:path'
import {createHash} from 'node:crypto'
import {previewFixture} from '../tests/fixtures/board71.mjs'

const dest=resolve(process.argv[2]||'dist/preview71')
const commit=execFileSync('git',['rev-parse','HEAD'],{encoding:'utf8'}).trim()
const empty={size:2,count:0,unlinked:0,tasks:0,completed:0}
const sampleOptions=[{},{...empty,id:'collaboration',size:6},{...empty,id:'dispatch',size:4,tasks:16},
  {...empty,id:'executions',size:4,tasks:16},{...empty,id:'native',size:4,tasks:4},
  ...['ended','unproven','disputed'].map(id=>({...empty,id,size:4,tasks:16,completed:16})),
  {...empty,id:'acceptance',tasks:5,completed:4}, {id:'studio',room:true,size:4,count:9,unlinked:3,tasks:8,completed:4},
  {id:'practice',...empty},{id:'ambiguous',...empty},{id:'blank',...empty},{id:'mixed',room:true,size:3,count:5,unlinked:4,tasks:4,completed:1}]
// Node's synchronous SHA-256 is unavailable in a browser. Precompute the synthetic inputs only.
const digests={}
function digest(...parts){
  const value=JSON.stringify(parts)
  return digests[value]=createHash('sha256').update(value).digest('hex')
}
for(const options of sampleOptions){
  const sample=previewFixture(options)
  sample.arrive?.()
  const {project,bots,chats,items,root}=sample
  for(const [i,c] of chats.entries()){
    digest(project.id,bots[c.botIndex??i].id,c.id)
    const id='observed-'+digest(c.id).slice(0,24)
    digest('seat-'+i)
    for(const child of root.children)digest(id,child.id)
    if(c.groupId){
      digest(c.groupId)
      digest(project.id,c.groupId)
    }
  }
  for(const a of sample.tree.agents)for(const child of a.children||[])digest(a.orcaSessionId||a.paneKey,child.id)
  for(const item of items){
    digest(project.id,item.owner.botId,item.uid)
    digest('record',project.id,item.owner.botId,item.uid)
  }
}

const offline={
  'node:crypto':'const keys='+JSON.stringify(digests)+'; export const createHash=()=>({update:key=>({digest:()=>keys[key]})}); export const randomBytes=unavailable,randomUUID=()=>crypto.randomUUID()',
  'node:child_process':'export const execFile=unavailable',
  'node:util':'export const promisify=()=>unavailable',
  'node:path':'export const win32={},join=unavailable,resolve=unavailable,isAbsolute=unavailable',
  'node:os':'export const homedir=unavailable',
  'node:fs':'export const existsSync=unavailable',
  'node:fs/promises':'export const readFile=unavailable,writeFile=unavailable,lstat=unavailable,readdir=unavailable,mkdir=unavailable,rm=unavailable,rename=unavailable,stat=unavailable',
  'node:zlib':'export const crc32=unavailable'
}
const adapter=await build({stdin:{contents:`
  import {previewFixture} from './tests/fixtures/board71.mjs'
  const samples=${JSON.stringify(sampleOptions)}.map(previewFixture)
  const practice=samples.find(s=>s.arrive)
  const arrive=document.getElementById('demo-arrive')
  arrive.onclick=()=>{
    practice.arrive()
    arrive.disabled=true
    arrive.textContent='两群各新增 2 项'
    document.getElementById('refresh').click()
  }
  const projects=samples.map(s=>s.project)
  const avatars=new Map()
  for(const sample of samples.filter(s=>['collaboration','dispatch','native','executions','acceptance','ended','unproven','disputed'].includes(s.project.id))){
    sample.bots.forEach((b,i)=>{
      const canvas=document.createElement('canvas')
      canvas.width=canvas.height=96
      const ctx=canvas.getContext('2d')
      const color=['#00735c','#215ac4','#7641ad','#a94d17','#315867','#167c92'][i]
      ctx.fillStyle=color+'26';ctx.fillRect(0,0,96,96)
      ctx.fillStyle=color
      ctx.beginPath();ctx.roundRect(12,24,72,53,24);ctx.fill()
      ctx.fillRect(46,12,5,21)
      ctx.beginPath();ctx.arc(49,14,6,0,2*Math.PI);ctx.fill()
      ctx.fillStyle='#112538'
      ctx.beginPath();ctx.roundRect(21,33,54,34,15);ctx.fill()
      ctx.fillStyle='#ffffff';ctx.fillRect(34,43,6,12);ctx.fillRect(56,43,6,12)
      if(sample.expected){
        ctx.fillStyle=color;ctx.fillRect(0,0,96,96)
        ctx.fillStyle='#fff';ctx.font='bold 60px sans-serif';ctx.textAlign='center'
        ctx.fillText('ABCD'[i],48,69)
      }
      avatars.set(b.id,canvas.toDataURL())
    })
  }
  const theme=matchMedia('(prefers-color-scheme: dark)')
  const paint=()=>document.documentElement.classList.toggle('dark',theme.matches)
  paint()
  theme.addEventListener('change',paint)
  async function snapshot(s){
    if(s.state.layout){
      await s.organize({layout:s.state.layout,expectedRevision:0})
      delete s.state.layout
    }
    return structuredClone(await s.board())
  }
  window.orca={
    storage:samples[0].storage,
    plugin:{async request(op,args){
      if(op==='projects')return {projects,focused:projects[0].id}
      if(op==='avatar')return avatars.get(args.botId)||null
      if(op==='portfolio'){
        for(const label of ['collaboration','practice','mixed','ambiguous'])document.getElementById('demo-'+label).hidden=true
        const rows=await Promise.all(samples.map(async s=>({
          projectId:s.project.id,projectName:s.project.name,snapshot:await snapshot(s)
        })))
        return {projects:rows,updated:Date.now(),partial:rows.some(p=>p.snapshot.partial)}
      }
      const s=samples.find(s=>s.project.id===args.id)
      if(op==='board'){
        document.getElementById('demo-collaboration').hidden=s.project.id!=='collaboration'
        document.getElementById('demo-practice').hidden=s!==practice
        document.getElementById('demo-mixed').hidden=s.project.id!=='mixed'
        document.getElementById('demo-ambiguous').hidden=s.project.id!=='ambiguous'
        return snapshot(s)
      }
      if(op==='findLinks')return s.find(args.lookup,args.groupName)
      if(op==='previewLink')return s.review(args)
      if(op==='link')return s.edit(args)
      if(op==='organize')return s.organize(args)
      throw Error('离线模拟未连接共享服务')
    }}
  }
`,resolveDir:process.cwd()},bundle:true,platform:'browser',target:'es2022',format:'iife',write:false,
  plugins:[{name:'offline',setup(build){
    build.onResolve({filter:/avatars\.ts$/},()=>({path:resolve('src/avatars.ts'),sideEffects:false}))
    build.onResolve({filter:/^node:/},({path})=>({path,namespace:'offline'}))
    build.onLoad({filter:/.*/,namespace:'offline'},({path})=>({
      contents:'function unavailable(){throw Error("Offline")} '+offline[path]
    }))
  }}],minify:true})
const read=f=>readFileSync(join('dist/project-board',f),'utf8')
const inline=code=>'<script>'+code.replaceAll('</script','<\\/script')+'</script>'
const page=read('panel.html')
  .replace('<link rel="stylesheet" href="board.css">',()=>'<style>'+read('board.css')+
    '.demo-mark{font-size:13px;color:var(--warn);line-height:1.3;text-align:center;padding:3px var(--pad)}#demo-collaboration{padding:12px var(--pad)}'+
    '</style>')
  .replace('<header>','<small class="demo-mark" title="刷新浏览器页面复原">离线模拟 · '+commit.slice(0,10)+'</small><header>')
  .replace('</header>','</header><div id="demo-practice" class="demo-mark" hidden><small>测试群名「春季排期组」「秋季排期组」</small><button id="demo-arrive" class="secondary">模拟两群新增</button></div>'+
    '<div id="demo-ambiguous" hidden><small>测试群名「重名演练组」，另一个成员缺少标题。</small></div>'+
    '<div id="demo-mixed" hidden><small>测试编号 102 可单独关联，103 属于其他项目，105 有冲突。</small></div>')
  .replace('</main>','</main><small id="demo-collaboration" hidden>模拟群名「设计协作组」「发布协作组」 · 事项 207 · 刷新页面复原</small>')
  .replace('<script src="board-data.js" defer></script>',()=>inline(read('board-data.js')))
  .replace('<script src="board-report.js" defer></script>',()=>inline(read('board-report.js')))
  .replace('<script src="panel.js" defer></script>',()=>inline(adapter.outputFiles[0].text)+inline(read('panel.js')))
mkdirSync(dest,{recursive:true})
writeFileSync(join(dest,'index.html'),page)
console.log('Offline preview',commit,join(dest,'index.html'))
