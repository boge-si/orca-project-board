import assert from 'node:assert/strict'
import test from 'node:test'
import {execOrcaCli,collect} from '../src/reader.ts'
import {makeStages} from '../src/core.ts'
import {alerts} from '../src/alerts.ts'
import {createPortfolioReader,readStoredLayout} from '../src/worker.ts'
import '../board-data.js'
import '../board-report.js'

const peers=['甲','乙'].map((name,i)=>({id:'p'+i,name,displayName:name,kind:'folder',path:'/sample/'+i}))
const worktrees=peers.map(p=>({repoId:p.id,worktreeId:p.id+'::local',path:p.path,agents:[]}))
const now=Date.parse('2027-01-05T12:00:00Z')
const iso=ms=>new Date(ms).toISOString()
const localDay='2027-01-04'

// Only CLI stdout and the local store are simulated. Supply raw snake-case
// task fields before the JSON boundary, never patched panel or report rows.
async function read(groups,saved={}){
  const storage={async keys(){return Object.keys(saved)},async get(k){return saved[k]}}
  const tasks=groups.flatMap((rows,p)=>rows.map((fields,i)=>({
    id:'t'+p+'-'+i,run_id:'r'+p,dispatch_id:'d'+p+'-'+i,
    display_name:peers[p].name+'任务'+(i+1),status:'success',...fields
  })))
  const workers=tasks.map(t=>({taskId:t.id,runId:t.run_id,dispatchId:t.dispatch_id,
    resource:{worktreeId:worktrees[t.run_id==='r0'?0:1].worktreeId}}))
  async function runner(_file,args){
    const run=args[args.indexOf('--run')+1]
    const result={
      'repo list':{repos:peers},'worktree ps':{worktrees},'agent list':{agents:[]},'bot list':{bots:[]},
      'orchestration worker-list':{workers},'orchestration run-list':{runs:[{id:'r0'},{id:'r1'}]},
      'orchestration task-list':{tasks:tasks.filter(t=>t.run_id===run)},'orchestration gate-list':{gates:[]}
    }[args.slice(0,2).join(' ')]
    assert.ok(result,'unexpected offline command')
    return {stdout:JSON.stringify({ok:true,result})}
  }
  const cliFn=(...args)=>execOrcaCli(args,{candidates:['offline'],runner})
  const scopes=[]
  for(const project of peers){
    const board=await collect(project,{cliFn,links:{keys:[],peers}})
    const {layout}=await readStoredLayout(storage,project.id)
    const stages=makeStages(board.items,board.tasks,layout)
    const snapshot={project,...board,stages,alerts:alerts(board,stages,new Date(now))}
    scopes.push([{projectId:project.id,projectName:project.name,snapshot}])
  }
  const reader=createPortfolioReader(storage,{cliFn,now:()=>now})
  const batch=await BoardData.load(async(op,args)=>{
    assert.equal(op,'portfolio')
    return JSON.parse(JSON.stringify(await reader.read(args)))
  })
  assert.equal(batch.partial,false)
  scopes.push(batch.projects)
  return scopes
}

function report(projects,period,date){
  const model=BoardData.build({projects,now})
  const {text,partial}=BoardReport.build({projects,period,date,now,partial:model.partial,activity:model.summary})
  assert.equal(partial,false)
  return text
}

function work(text,expected){
  const body=text.split('### 项目交付')[0]
  assert.ok(body.includes('本期工作 '+expected.length+' 项'))
  assert.deepEqual([...body.matchAll(/[甲乙]任务\d+/g)].map(m=>m[0]).sort(),expected)
}

const at=Date.parse('2027-01-03T16:00:00.000Z')
function seven(format){
  return [5,2].map(size=>Array.from({length:size},(_,i)=>({
    status:i===size-1?'pending':'success',created_at:format(at),completed_at:i===size-1?null:format(at+1),updated_at:format(at+2)
  })))
}

test('原始毫秒经过读取器和汇总快照后仍是任务时间字符串，创建、完成、更新均保留毫秒精度',async()=>{
  const scopes=await read(seven(ms=>ms))
  for(const projects of scopes)for(const {snapshot} of projects){
    const [done]=snapshot.tasks
    assert.deepEqual([done.created,done.finished,done.updated],[iso(at),iso(at+1),iso(at+2)])
    assert.equal(snapshot.tasks.at(-1).finished,'')
  }
})

for(const tz of ['Asia/Shanghai','America/New_York','UTC']){
  test(tz+' · 同一时刻的数字、UTC ISO 和带偏移 ISO 在两份单板和全部项目的日报周报完全一致',async t=>{
    const original=process.env.TZ,local=Intl.DateTimeFormat().resolvedOptions().timeZone
    t.after(()=>{
      process.env.TZ=original??local
      if(original===undefined)delete process.env.TZ
    })
    process.env.TZ=tz
    const numeric=await read(seven(ms=>ms))
    const utc=await read(seven(iso))
    const offset=await read(seven(ms=>'2027-01-04T00:00:00.00'+(ms-at)+'+08:00'))
    const a=['甲任务1','甲任务2','甲任务3','甲任务4','甲任务5'],b=['乙任务1','乙任务2']
    const expected=[a,b,[...a,...b].sort()]
    for(const period of ['day','week'])for(const date of ['2027-01-03','2027-01-04']){
      const inside=date===(tz==='Asia/Shanghai'?'2027-01-04':'2027-01-03')
      for(const [i,projects] of numeric.entries()){
        const reference=report(utc[i],period,date)
        work(reference,inside?expected[i]:[])
        assert.equal(report(offset[i],period,date),reference)
        assert.equal(report(projects,period,date),reference)
      }
    }
  })
}

test('跨年周一零点前后 1 毫秒、范围外、仅完成和纯日期，更新时刻不补成事件',async()=>{
  const start=+new Date('2026-12-28T00:00:00'),end=+new Date(localDay+'T00:00:00')
  const samples=format=>[
    [{created_at:format(start-1)},{created_at:format(start)},{completed_at:format(end-1)},
      {created_at:format(end)},{created_at:format(start-2),completed_at:format(start-1),updated_at:format(start)}],
    [{created_at:'2026-12-28'},{completed_at:localDay},{updated_at:format(end)},{created_at:format(now+1)}]
  ]
  const numeric=await read(samples(ms=>ms)),utc=await read(samples(iso))
  for(const [period,date,a,b] of [
    ['week','2027-01-01',['甲任务2','甲任务3'],['乙任务1']],
    ['day','2026-12-28',['甲任务2'],['乙任务1']],
    ['day','2027-01-03',['甲任务3'],[]],
    ['day',localDay,['甲任务4'],['乙任务2']],
    ['week',localDay,['甲任务4'],['乙任务2']]
  ]){
    for(const [i,projects] of numeric.entries()){
      const text=report(projects,period,date)
      work(text,[a,b,[...a,...b].sort()][i])
      assert.equal(text,report(utc[i],period,date))
    }
  }
})

test('不猜测秒数、纯数字文本或非法日期，不丢任务，不以更新代完成',async()=>{
  const invalid=[null,undefined,'',false,0,-1,at+0.5,Number.MAX_SAFE_INTEGER+1,8.64e15+1,Date.UTC(10000,0,1),
    '2026-11-31','2027-01-04T24:00:00','2027-01-04T01:00:00+2500','2027/01/04','1.798992e12']
  const groups=[invalid.map(raw=>({created_at:raw,completed_at:raw,updated_at:at})),[
    {created_at:String(at),completed_at:String(at+1)},{created_at:at/1000},{updated_at:at}
  ]]
  const scopes=await read(groups)
  for(const projects of scopes){
    for(const {snapshot,projectId} of projects){
      assert.equal(snapshot.tasks.length,projectId==='p0'?invalid.length:3)
      if(projectId==='p1')assert.equal(snapshot.tasks.find(t=>t.name==='乙任务1').created,String(at))
      else for(const [i,value] of invalid.entries()){
        if(typeof value==='string')continue
        const task=snapshot.tasks.find(t=>t.name==='甲任务'+(i+1))
        assert.deepEqual([task.created,task.finished],['',''])
      }
    }
    for(const period of ['day','week'])for(const date of ['2027-01-03',localDay,'2026-12-01']){
      work(report(projects,period,date),[])
    }
  }
})

test('昨日完成两条、今日验收其中一条，单板和全部项目按事件分日，周报同一交付只计一次',async()=>{
  const today='2027-01-05',midnight=+new Date(today+'T00:00:00')
  const common={completed:true,accepted:false,due:'',tasks:[],updated:midnight}
  const groups=[
    {...common,id:'local-one',name:'验收样册',finished:midnight-1,accepted:true,acceptedAt:midnight},
    {...common,id:'local-two',name:'完成色卡',finished:midnight-1000}
  ]
  const scopes=await read([[],[]],{'layout-p0':{order:[],groups}})
  for(const projects of [scopes[0],scopes[2]]){
    const deliveries=(period,date)=>report(projects,period,date).split('### 项目交付')[1].split('## 当前工作')[0]
    const yesterday=deliveries('day',localDay)
    assert.match(yesterday,/（2 项）/)
    assert.match(yesterday,/验收样册 · 2027-01-04 完成/)
    assert.match(yesterday,/完成色卡 · 2027-01-04 完成/)
    assert.doesNotMatch(yesterday,/2027-01-05|2027-01-04 验收/)
    const accepted=deliveries('day',today)
    assert.match(accepted,/（1 项）/)
    assert.match(accepted,/验收样册 · 2027-01-05 验收/)
    assert.doesNotMatch(accepted,/完成色卡|2027-01-04|2027-01-05 完成/)
    const week=deliveries('week',today)
    assert.match(week,/（2 项）/)
    assert.match(week,/验收样册 · 2027-01-04 完成、2027-01-05 验收/)
    assert.equal(week.match(/验收样册/g).length,1)
    assert.match(week,/完成色卡 · 2027-01-04 完成/)
  }
})
