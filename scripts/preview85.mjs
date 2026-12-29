// 仅在 Node 内处理合成记录。HTML 只带正式投影和内存适配器，无原始样例、CLI、网络或个人配置。
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {mkdirSync,readFileSync,writeFileSync} from 'node:fs'
import {join,resolve} from 'node:path'
import {build} from 'esbuild'
import {inlinePanel} from './panel-assets.mjs'
import {previewFixture} from '../tests/fixtures/board71.mjs'
import {fixture as branchFixture} from '../tests/fixtures/board85-branches.mjs'
import {panelSnapshot,readStoredLayout} from '../src/worker.ts'
import {readBranches,branchCounts} from '../src/board85-branches.ts'

const dest=resolve(process.argv[2]||'dist/preview85')
const commit=execFileSync('git',['rev-parse','HEAD'],{encoding:'utf8'}).trim()
const now=new Date()
const rows=[]
for(const [id,size,tasks,completed] of [
  ['collaboration',6,0,0],['dispatch',4,16,0],['native',4,4,0],['acceptance',2,5,4],['blank',2,0,0]
])rows.push(await sample(id,size,tasks,completed))

const input=JSON.stringify(rows)
assert.doesNotMatch(input,/PRIVATE|DO_NOT_USE|secret-pane|bot-group-member-|exec-\d+|::|\/sample\/|\b[a-z]:[\\/]|请确认上线时段/i)
const boot=await build({
  stdin:{resolveDir:process.cwd(),contents:`
    import {makeStages,readLayout,stampGroups} from './src/core.ts'
    import {alerts} from './src/alerts.ts'
    const rows=${input}
    const avatars=new Map()
    function avatar({botId,known}){
      if(!avatars.has(botId)){
        const canvas=document.createElement('canvas')
        canvas.width=canvas.height=96
        const c=canvas.getContext('2d')
        const colors=['#036b59','#2556ac','#693ca3','#a54c0c','#395668','#006573']
        c.fillStyle=colors[avatars.size%colors.length]
        c.fillRect(0,0,96,96)
        c.fillStyle='#fff'
        c.beginPath();c.roundRect(16,30,64,45,18);c.fill()
        c.fillRect(46,17,4,18)
        c.beginPath();c.arc(48,17,6,0,2*Math.PI);c.fill()
        c.fillStyle='#142236';c.fillRect(32,44,8,14);c.fillRect(56,44,8,14)
        avatars.set(botId,{version:'demo-'+avatars.size,parts:1,data:canvas.toDataURL().split(',')[1]})
      }
      const image=avatars.get(botId)
      return image.version===known?{version:known,unchanged:true}:image
    }
    function update(row,args){
      const before=row.board.layout
      if(before.revision!==args.expectedRevision)throw Error('本地分组冲突')
      const next=readLayout(args.layout)
      const layout={...next,revision:before.revision+1,groups:stampGroups(before.groups,next.groups,Date.now())}
      row.board.layout=layout
      for(const s of [row.board,row.summary.snapshot]){
        s.stages=makeStages(s.items,s.tasks,layout)
        s.alerts=alerts({...s,trees:[]},s.stages)
      }
      return {saved:true,revision:layout.revision}
    }
    window.orca={plugin:{async request(method,args={}){
      if(method==='projects')return {projects:rows.map(r=>r.board.project),focused:''}
      if(method==='avatar')return avatar(args)
      if(method==='portfolio')return structuredClone({projects:rows.map(r=>r.summary),updated:${+now},partial:rows.some(r=>r.summary.partial)})
      const row=rows.find(r=>r.board.project.id===args.id)
      if(!row)throw Error('项目不在此演练中')
      if(method==='board')return structuredClone(row.board)
      if(method==='organize')return update(row,args)
      throw Error('离线演练未连接本机服务')
    }}}
  `},platform:'browser',target:'es2022',bundle:true,write:false,minify:true,format:'iife'
})
const read=name=>readFileSync(join('dist/project-board',name),'utf8')
const html=inlinePanel(read,boot.outputFiles[0].text,'.demo-mark{text-align:center;color:var(--warn);padding:4px var(--pad)}')
  .replace('<header>','<small class="demo-mark">离线模拟 · '+commit.slice(0,10)+' · 仅演练，刷新页面复原</small><header>')
assert.doesNotMatch(html,/<script\b[^>]*\bsrc\s*=|<link\b[^>]*\bhref\s*=|DO_NOT_USE|secret-pane|bot-group-member-|\/sample\//i)
mkdirSync(dest,{recursive:true})
writeFileSync(join(dest,'index.html'),html,{flag:'wx'})
console.log('驾驶舱离线演练',commit,join(dest,'index.html'))

async function sample(id,size,tasks,completed){
  const source=previewFixture({id,size,tasks,completed,count:0,unlinked:0})
  if(source.state.layout)await source.organize({layout:source.state.layout,expectedRevision:0})
  // 先按普通文件夹走匿名 CLI。Git 数据只允许由分支样例的内存 runner 生成。
  assert.equal(source.project.kind,'folder')
  const raw=await source.board()
  if(id==='collaboration'){
    const roles=['安排交付与验收','实现界面','交互设计','校对需求','验证功能']
    raw.projectAppointments=source.bots.slice(0,roles.length).map((b,i)=>({projectId:id,botId:b.id,role:roles[i],lead:i===0}))
  }
  const stored=await readStoredLayout(source.storage,id)
  let project=source.project
  if(id!=='blank'){
    const f=branchFixture(6,id)
    assert.equal(typeof f.run,'function')
    if(id==='native')f.options.offline=true
    project={...f.project,id,name:source.project.name}
    const original=source.tree.worktreeId,target=f.board.trees[3].id
    raw.trees=f.board.trees
    for(const a of raw.agents)if(a.workspace===original)a.workspace=target
    for(const task of raw.tasks){
      if(task.space===original)task.space=target
      for(const attempt of task.attempts)if(attempt.space===original)attempt.space=target
    }
    raw.branches=await readBranches(project,raw,f.run)
  }
  const branchSummary=branchCounts(project,raw)
  const board={...panelSnapshot(project,raw,stored,'',now),shared:false,shareFile:'disabled',
    usage:[],historyTruncated:false,workspaceListTruncated:false,linkRevision:raw.linkRevision}
  const snapshot=panelSnapshot(project,raw,stored,'preview',now)
  const summary={projectId:board.project.id,projectName:board.project.name,snapshot,branchSummary,partial:snapshot.partial,error:''}
  return {board,summary}
}
