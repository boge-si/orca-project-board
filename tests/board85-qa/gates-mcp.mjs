// Same 22 gate-list inputs as G1. Run after build with node --test tests/board85-qa/gates-mcp.mjs.
// Optional BOARD85_GATE_OUT names a fresh local evidence directory. No live MCP transport.
import assert from 'node:assert/strict'
import {mkdirSync,writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {after,test} from 'node:test'
import {pathToFileURL} from 'node:url'
import {root,bundle,host,input,now,sha256,canary} from './host.mjs'

const {alerts}=await import(pathToFileURL(join(root,'src/alerts.ts')))
const {makeStages}=await import(pathToFileURL(join(root,'src/core.ts')))
await import(pathToFileURL(join(bundle,'board-data.js')))
const out=process.env.BOARD85_GATE_OUT
const results=[]
if(out)mkdirSync(out)
function save(name,data){
  if(out)writeFileSync(join(out,name+'.json'),JSON.stringify(data,null,2)+'\n',{flag:'wx'})
}
after(()=>save('results',results))

const states=['pending','open','blocked','failed','done','success','error','accepted',
  'working','waiting','resolved','closed','approved','rejected','canceled','cancelled',
  'unknown','future-gate-state','',null,'missing','absent']
const decisions=rows=>Array.from(rows).filter(a=>a.kind==='decision').map(a=>a.op+'/'+a.id)
const leaked=/SECRET85|bot-group-member-|sid85-|\/home\/|[a-z]:[\\/]+users|(?:red|blue)::|"(?:question|result|prompt|detail|path)"\s*:/i

for(const [index,state] of states.entries()){
  test('G5 get_project_alerts gate.state = '+JSON.stringify(state),async t=>{
    const d=input()
    if(state==='absent')d.gates.length=0
    else if(state==='missing')delete d.gates[0].state
    else d.gates[0].state=state
    const h=host(d)
    // A fresh module instance for every case keeps the five-second production
    // cache within one input, including the read-back of the exact collected board.
    const {query,cachedCollect}=h.mcp()
    const catalog=await query('list_projects',{})
    assert.equal(catalog.total,2)
    const responses={},targets={},raw={}
    for(const {id,displayName} of d.repos){
      const {projectId}=catalog.items.find(p=>p.name===displayName)
      const response=responses[id]=await query('get_project_alerts',{projectId})
      const board=await cachedCollect({id},()=>assert.fail('Missing MCP snapshot'))
      const stages=makeStages(board.items,board.tasks,{groups:[],order:[]})
      raw[id]=decisions(alerts(board,stages,new Date(now)))
      const tasks=await query('list_tasks',{projectId})
      const title=id==='red'?'红杉布局':'海蓝阻塞'
      assert.ok(board.tasks.some(t=>t.id==='same'&&t.name===title))
      targets[id]=tasks.items.find(t=>t.title===title).id
      assert.match(targets[id],/^[0-9a-f]{24}$/)
      assert.equal(response.project.projectId,projectId)
      assert.equal(response.nextOffset,null)
      assert.equal(response.total,response.items.length)
      assert.doesNotMatch(JSON.stringify([catalog,tasks]),canary)
    }
    save('case-'+String(index+1).padStart(2,'0'),{state,inputHash:sha256(JSON.stringify(d)),gates:d.gates,targets,responses})
    const mcp=Object.fromEntries(Object.entries(responses).map(([id,response])=>[id,
      Array.from(response.items).filter(a=>a.kind==='decision').map(a=>a.target+'/'+a.targetId)]))
    const single=await h.request('board',{id:'red'})
    const other=await h.request('board',{id:'blue'})
    const all=await BoardData.load(h.request,{force:true})
    const model=BoardData.build({...all,now})
    const projected=id=>decisions(all.projects.find(p=>p.projectId===id).snapshot.alerts)
    const details=s=>s.details.decisions.map(r=>[r.projectId,r.op,r.id].join('/'))
    const project=id=>model.projects.find(p=>p.projectId===id)
    const positive=state==='open'||state==='pending'
    const expected=Number(positive)
    const obs={raw,mcp,single:decisions(single.alerts),other:decisions(other.alerts),
      red:projected('red'),blue:projected('blue'),all:details(model),project:details(project('red')),
      totals:[model.summary.decisions,project('red').summary.decisions,project('blue').summary.decisions],
      isolated:targets.red!==targets.blue&&responses.blue.items.some(a=>a.kind==='blocked'&&a.target==='task'&&a.targetId===targets.blue),
      private:canary.test(JSON.stringify(responses))||leaked.test(JSON.stringify([responses,single,other,all])),
      writes:h.writes.length,unexpected:h.unexpected.length}
    results.push({state,expected,...obs})
    t.diagnostic(JSON.stringify({state,expected,...obs}))
    const tasks=positive?['task/same']:[],rows=positive?['red/task/same']:[]
    assert.deepEqual(obs,{raw:{red:tasks,blue:[]},mcp:{red:positive?['task/'+targets.red]:[],blue:[]},
      single:tasks,other:[],red:tasks,blue:[],all:rows,project:rows,totals:[expected,expected,0],
      isolated:true,private:false,writes:0,unexpected:0})
  })
}
