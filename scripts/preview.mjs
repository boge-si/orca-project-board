// Generates a self-contained, disconnected panel with a memory-only Orca adapter.
// The optional local snapshot deliberately omits titles of tasks, results, paths, agents and links.
import {readFileSync,writeFileSync,mkdirSync} from 'node:fs'
import {join,resolve} from 'node:path'
import {fileURLToPath} from 'node:url'
import {build} from 'esbuild'
import {catalog,collect} from '../src/reader.ts'

const root=fileURLToPath(new URL('../',import.meta.url))
const dist=join(root,'dist','project-board')
const read=f=>readFileSync(join(dist,f),'utf8')
const dest=resolve(process.argv[2]||join(root,'dist','preview'))
const selected=process.argv[3]
async function readDates(name){
  const project=(await catalog()).find(p=>p.name===name)
  if(!project)throw Error('未找到项目')
  const b=await collect(project)
  const groups=new Map(b.items.map((i,k)=>[i.id,'item-'+k]))
  const keys=new Map(b.tasks.map((t,k)=>[t.id,'t-'+k]))
  const tasks=b.tasks.map((t,k)=>({
    id:keys.get(t.id),name:'派发任务 '+String(k+1).padStart(2,'0')+'（标题已隐去）',
    created:t.created,updated:t.updated||'',finished:t.finished,status:t.status,result:'',
    deps:t.deps.map(id=>keys.get(id)).filter(Boolean),ownerIds:t.ownerIds.map(id=>groups.get(id)).filter(Boolean),
    space:'',spaceName:'',agentId:'',runName:'已隐去',attempts:t.attempts.map((d,j)=>({state:d.state,id:'序号 '+(j+1),space:''}))
  }))
  const items=b.items.map(i=>({id:groups.get(i.id),number:i.number,owner:'事项',title:'项目事项 #'+i.number,state:i.state,
    tasks:i.tasks.map(id=>keys.get(id)).filter(Boolean),created:i.created,updated:i.updated||0,finished:i.finished||0}))
  return {project:{id:'sampled',name:'本机日期快照 · '+project.name,kind:project.kind},tasks,items,dispatchCount:b.dispatchCount,
    updated:b.updated,partial:true,modules:{orchestration:b.modules.orchestration,bots:b.modules.bots,agents:{ok:false},worktrees:{ok:false},history:{ok:false}},
    layout:{groups:[],order:[],revision:0},agents:[],trees:[],bots:[],parents:[],usage:[],gates:[],
    warnings:['本机只读日期快照，仅保留派发时间、状态和事项编号。未采集其他模块，任务标题和结果已隐去。']}
}
const snapshot=selected?await readDates(selected):null
const boot=await build({
  stdin:{contents:`
    import {demoSources} from './tests/fixtures/links.mjs'
    import {calendarFixture} from './tests/fixtures/calendar.mjs'
    import {makeStages,stampGroups,readLayout} from './src/core.ts'
    import {alerts} from './src/alerts.ts'
    const local=${JSON.stringify(snapshot)}
    const sample=calendarFixture()
    const sources=demoSources(sample)
    const blank={...sample,project:{id:'blank',name:'模拟空项目 · 隔离检查',kind:'folder'},trees:[],agents:[],bots:[],tasks:[],items:[],
      usage:[],gates:[],links:[],linkRevision:null,layout:{groups:[],order:[],revision:0},dispatchCount:0}
    const theme=matchMedia('(prefers-color-scheme: dark)')
    const applyTheme=()=>document.documentElement.classList.toggle('dark',theme.matches)
    applyTheme()
    theme.addEventListener('change',applyTheme)
    const store=new Map()
    function readBoard(row){
      const snapshot=row===sample?sources.read():row
      const stages=makeStages(snapshot.items,snapshot.tasks,snapshot.layout)
      return structuredClone({...snapshot,stages,alerts:alerts(snapshot,stages)})
    }
    window.orca={
      storage:{async set(k,v){store.set(k,v)},async get(k){return store.get(k)}},
      plugin:{async request(op,args){
        if(op==='projects')return {projects:local?[sample.project,local.project,blank.project]:[sample.project,blank.project],focused:'demo'}
        if(op==='avatar')return null
        if(op==='portfolio')return {
          projects:[sample,local,blank].filter(Boolean).map(row=>({
            projectId:row.project.id,projectName:row.project.name,snapshot:readBoard(row)
          })),updated:Date.now()
        }
        const row=args.id==='demo'?sample:args.id==='blank'?blank:local
        if(!row)throw Error('项目不存在')
        if(op==='board')return readBoard(row)
        if(row!==sample)throw Error('此对照项目只读，请切换到模拟项目')
        if(op==='findLinks')return {choices:sources.options(args.lookup)}
        if(op==='link')return sources.change(args)
        if(op==='organize'){
          const layout=readLayout(args.layout)
          const revision=row.layout.revision+1
          row.layout={...layout,groups:stampGroups(row.layout.groups,layout.groups,Date.now()),revision}
          return {saved:true,revision}
        }
        if(op==='share'){row.shared=args.enabled;return {shared:row.shared}}
        throw Error('未支持的预览操作')
      }}
    }
  `,resolveDir:root,loader:'js'},bundle:true,platform:'browser',write:false,format:'iife',target:'es2022'
})
const script=source=>'<script>'+source.replace(/<\/script/gi,'<\\/script')+'</script>'
const html=read('panel.html').replace('<link rel="stylesheet" href="board.css">',()=>'<style>'+read('board.css')+
  '.demo-label{font-size:11px;letter-spacing:.03em;padding-top:6px;color:var(--warn);text-align:center}</style>')
  .replace('<header>','<header><div class="demo-label">离线模拟 · 关联示例 #207 · 不写回 Orca</div>')
  .replace('<script src="board-data.js" defer></script>',()=>script(read('board-data.js')))
  .replace('<script src="board-report.js" defer></script>',()=>script(read('board-report.js')))
  .replace('<script src="panel.js" defer></script>',()=>script(boot.outputFiles[0].text)+script(read('panel.js')))
mkdirSync(dest,{recursive:true})
writeFileSync(join(dest,'index.html'),html)
console.log('离线预览',dest,'采样任务',snapshot?.tasks.length??0,'采样事项',snapshot?.items.length??0)
