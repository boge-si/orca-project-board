import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import test from 'node:test'
import {JSDOM} from 'jsdom'
import {alerts} from '../src/alerts.ts'
import {makeStages} from '../src/core.ts'
import {collect,execOrcaCli} from '../src/reader.ts'
import {createPortfolioReader,readStoredLayout,sourceRequest} from '../src/worker.ts'

const project={id:'a',name:'甲',displayName:'甲',path:'/sample/a',kind:'folder'}
const storage={async keys(){return []},async get(){}}
const read=file=>readFileSync(new URL('../'+file,import.meta.url),'utf8')
const iso=ms=>new Date(ms).toISOString()
const local=ms=>iso(ms-new Date(ms).getTimezoneOffset()*60000).slice(0,-1)
const offset=ms=>iso(ms-7*3600000).replace('Z','-07:00')
const sqlite=ms=>iso(ms).replace('T',' ').slice(0,-1)
const mixed=[local,ms=>ms,iso,offset,sqlite]
const tick=()=>new Promise(resolve=>setImmediate(resolve))

// Supply anonymous rows at the CLI boundary, before taskTime and linkBoard.
async function display(created,finished=[],formats=[iso],reverse=false,decision=''){
  const now=+new Date('2026-12-29T12:00:00')
  const tasks=created.map((ms,i)=>{
    const format=formats[i%formats.length]
    return {id:'t'+(i+1),run_id:'run',dispatch_id:'d'+i,display_name:'甲任务'+(i+1),
      created_at:typeof ms==='number'?format(ms):ms,completed_at:finished[i]?format(finished[i]):'',
      status:finished[i]?'success':'blocked',result:finished[i]?'完成记录':''}
  })
  if(reverse)tasks.reverse()
  const workers=tasks.map(t=>({dispatchId:t.dispatch_id,taskId:t.id,runId:t.run_id,resource:{worktreeId:'a::local'}}))
  const gates=decision?[{task_id:decision,run_id:'run',state:'pending',question:'待决定'}]:[]
  async function runner(_exe,args){
    const result={
      'repo list':{repos:[project]},'worktree ps':{worktrees:[{repoId:'a',worktreeId:'a::local',agents:[]}]},
      'agent list':{agents:[]},'bot list':{bots:[]},'orchestration run-list':{runs:[{id:'run'}]},
      'orchestration worker-list':{workers},'orchestration task-list':{tasks},'orchestration gate-list':{gates}
    }[args.slice(0,2).join(' ')]
    assert.ok(result,'unexpected CLI call')
    return {stdout:JSON.stringify({ok:true,result})}
  }
  const cliFn=(...args)=>execOrcaCli(args,{candidates:['offline'],runner})
  const links=await sourceRequest(storage,project,[project])
  const board=await collect(project,{cliFn,links})
  assert.equal(board.partial,false)
  const {layout}=await readStoredLayout(storage,project.id)
  const stages=makeStages(board.items,board.tasks,layout)
  const reader=createPortfolioReader(storage,{cliFn,now:()=>now})
  const {window}=new JSDOM(read('panel.html'),{runScripts:'outside-only',pretendToBeVisual:true})
  try{
    window.Date=class extends window.Date{
      constructor(...args){super(...(args.length?args:[now]))}
      static now(){return now}
    }
    window.HTMLDialogElement.prototype.showModal=function(){this.open=true}
    window.HTMLDialogElement.prototype.close=function(){this.open=false}
    window.orca={storage,plugin:{async request(op,args){
      if(op==='projects')return {projects:[project],focused:project.id}
      if(op==='portfolio')return reader.read(args)
      assert.equal(op,'board')
      return {project,...board,layout,stages,alerts:alerts(board,stages,new Date(now)),linkRevision:links.revision,usage:[]}
    }}}
    for(const file of ['board-data.js','board-report.js','panel.js'])window.eval(read(file))
    await tick()
    const find=selector=>window.document.querySelector(selector)
    const ids=selector=>Array.from(window.document.querySelectorAll(selector),e=>e.dataset.id)
    const click=selector=>find(selector).click()
    function reports(){
      click('[data-op=report]')
      const day=find('#report-text').value
      find('#report-period').value='week'
      click('[data-op=generate-report]')
      const week=find('#report-text').value
      click('[data-op=close]')
      assert.match(day,/^# 项目日报/)
      assert.match(week,/^# 项目周报/)
      return {day,week}
    }
    const warnings=ids('.priority-list [data-op=task]')
    const recent=ids('.more-home button[data-op=task]:not(.result-card)')
    const conclusions=ids('.more-home .result-card[data-op=task]')
    const report=reports()
    click('nav [data-id=task]')
    const list=ids('#rows [data-op=task]')
    const details={}
    for(const id of list){
      click('#rows [data-id='+id+']')
      details[id]=[find('#heading').textContent,find('.event-detail').textContent]
      click('[data-op=close]')
    }
    const select=find('#project')
    select.value=Array.from(select.options).find(o=>o.textContent==='全部项目').value
    select.dispatchEvent(new window.Event('change',{bubbles:true}))
    await tick()
    assert.ok(find('.portfolio-summary'))
    assert.deepEqual(reports(),report)
    return {warnings,recent,conclusions,list,details,report}
  }finally{window.close()}
}

for(const zone of ['Asia/Shanghai','America/New_York','UTC']){
  test(zone+' · 同级阻塞、同秒完成和创建时间相同的任务不因时间格式或输入顺序换位',async t=>{
    const original=process.env.TZ,localZone=Intl.DateTimeFormat().resolvedOptions().timeZone
    t.after(()=>{
      process.env.TZ=original??localZone
      if(original===undefined)delete process.env.TZ
    })
    process.env.TZ=zone
    const midnight=+new Date('2026-12-29T00:00:00')
    const starts=[1,2,3,4,5].map(i=>midnight+i*1000)
    const ends=Array(5).fill(midnight+60000)
    const cases=[['阻塞',starts,[]],['同秒完成',starts,ends],['创建和完成均相同',Array(5).fill(starts[2]),ends]]
    for(const [name,created,finished] of cases)await t.test(name,async()=>{
      const expected=await display(created,finished)
      const done=finished.length>0
      assert.deepEqual(expected.warnings,done?[]:['t1','t2','t3'])
      assert.deepEqual(expected.recent,done?['t1','t2','t3','t4']:['t5','t4','t3','t2'])
      assert.deepEqual(expected.conclusions,done?['t1','t2','t3']:[])
      assert.deepEqual(expected.list,['t5','t4','t3','t2','t1'])
      for(const id of expected.list)assert.equal(expected.details[id][0],'甲任务'+id.slice(1))
      assert.match(expected.details.t3[1],/创建时间2026\/12\/29 00:00:03/)
      if(done)assert.match(expected.details.t3[1],/完成时间2026\/12\/29 00:01:00/)
      for(const text of Object.values(expected.report)){
        assert.deepEqual(text.split('### 项目交付')[0].match(/甲任务\d/g),['甲任务1','甲任务2','甲任务3','甲任务4','甲任务5'])
      }
      assert.deepEqual(await display(created,finished,[iso],true),expected,'仅逆转输入')
      assert.deepEqual(await display(created,finished,mixed),expected,'仅更换时间写法')
      assert.deepEqual(await display(created,finished,mixed,true),expected,'更换时间写法并逆转输入')
    })
  })
}

test('创建升序、最近事件降序和待决定优先互不替代，精确到毫秒',async()=>{
  const base=+new Date('2026-12-29T01:00:00')
  const created=[3,5,1,4,2].map(ms=>base+ms)
  const blocked=await display(created,[],mixed,true,'t4')
  assert.deepEqual(blocked.warnings,['t4','t3','t5'])
  assert.deepEqual(blocked.recent,['t2','t4','t1','t5'])
  assert.deepEqual(blocked.list,['t2','t4','t1','t5','t3'])
  const done=await display(created,[60,90,50,100,75].map(ms=>base+ms),mixed,true)
  assert.deepEqual(done.recent,['t4','t2','t5','t1'])
  assert.deepEqual(done.conclusions,['t4','t2','t5'])
})

test('缺失和非法创建时间按现有零值排序，详情和报表不补日期',async()=>{
  const result=await display([null,undefined,'2026-02-30','2026-12-29T00:00:02','2026-12-29T00:00:01'],[],mixed,true)
  assert.deepEqual(result.warnings,['t1','t2','t3'])
  assert.deepEqual(result.list,['t4','t5','t3','t2','t1'])
  for(const id of ['t1','t2','t3'])assert.match(result.details[id][1],/创建时间未记录/)
  assert.match(result.report.day,/本期工作 2 项/)
})
