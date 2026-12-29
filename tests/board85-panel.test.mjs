// 加载面板实际脚本。匿名桥只提供宿主边界和可控返回时序，不替代汇总、报表或组件。
import {readFileSync} from 'node:fs'
import test from 'node:test'
import assert from 'node:assert/strict'
import {JSDOM} from 'jsdom'
import {checkPanel,scripts} from '../scripts/panel-assets.mjs'
import {demoSources} from './fixtures/links.mjs'
import {calendarFixture} from './fixtures/calendar.mjs'
import {previewFixture} from './fixtures/board71.mjs'
import {registerPanels} from '../src/worker.ts'
import {makeStages,readLayout,stampGroups} from '../src/core.ts'
import {alerts} from '../src/alerts.ts'

const read=file=>readFileSync(new URL('../'+file,import.meta.url),'utf8')
const tick=()=>new Promise(resolve=>setImmediate(resolve))
const privacy=/PRIVATE|::|[a-z]:[\\/]|secret-pane|\/sample\/|orca_session_id:/i
const oldNoise=/来源涉及多个项目|群成员会话|未归属事项|待核对会话|版本提示|历史成员|工作区用量|管理关联|当前状态未知|无心跳数据/
const counts={total:6,active:1,merge:2,clean:1,review:1,actionable:4}
function sample(id){
  const board=calendarFixture()
  board.project={id,name:'同名项目',kind:'git',path:'/sample/PRIVATE'}
  board.tasks[0].status='blocked'
  board.tasks[0].result='PRIVATE_RESULT'
  board.tasks[0].space=id+'::PRIVATE_SPACE'
  board.tasks[0].name='测试 '+id
  board.tasks[1].result='PRIVATE_DONE_RESULT'
  board.items[0].detail='PRIVATE_DETAIL'
  board.items[0].outcome='PRIVATE_OUTCOME'
  board.gates=id==='a'?[{state:'pending',task:'work',title:'PRIVATE_GATE'}]:[]
  board.coverage={mixed:true,conflicts:2}
  board.linkRevision=0
  board.links=[]
  board.branches={summary:{...counts}}
  return board
}
function snapshot(board){
  const stages=makeStages(board.items,board.tasks,board.layout)
  return structuredClone({...board,stages,alerts:alerts(board,stages)})
}
async function open(t,boards=[sample('a'),sample('b')],request){
  const html=read('panel.html')
  checkPanel(html)
  const {window}=new JSDOM(html,{runScripts:'outside-only',pretendToBeVisual:true})
  t.after(()=>window.close())
  const doc=window.document
  const calls=[],writes=[],copies=[],errors=[]
  window.addEventListener('error',e=>errors.push(e.error))
  t.after(()=>assert.deepEqual(errors,[]))
  window.HTMLDialogElement.prototype.showModal=function(){this.open=true}
  window.HTMLDialogElement.prototype.close=function(){this.open=false}
  Object.defineProperty(window.navigator,'clipboard',{value:{writeText:async text=>{copies.push(text)}}})
  const state={boards,conflict:false}
  window.orca={plugin:{async request(op,args={}){
    calls.push({op,id:args.id})
    const board=state.boards.find(b=>b.project.id===args.id)
    if(state.fail===op)throw Error('PRIVATE_BRIDGE_ERROR')
    if(op==='projects')return {focused:'b',projects:state.boards.map(b=>b.project)}
    if(op==='portfolio'){
      const projects=state.boards.map(b=>({projectId:b.project.id,projectName:b.project.name,
        snapshot:b.error?null:snapshot(b),partial:!!b.error,error:b.error,branchSummary:b.shallow??b.branches?.summary}))
      return {projects,updated:Date.now()}
    }
    if(op==='avatar')return {reason:'default'}
    if(op==='board'){
      if(state.hold===args.id)return new Promise(resolve=>{state.release=()=>resolve(snapshot(board))})
      return snapshot(board)
    }
    if(op==='organize'){
      if(state.conflict||args.expectedRevision!==board.layout.revision)throw Object.assign(Error('冲突'),{code:'conflict'})
      const next=readLayout(args.layout)
      board.layout={...next,revision:board.layout.revision+1,groups:stampGroups(board.layout.groups,next.groups,Date.now())}
      writes.push(args.id)
      return {saved:true,revision:board.layout.revision}
    }
    if(op==='share'){board.shared=args.enabled;writes.push(args.id);return {shared:args.enabled}}
    throw Error('unexpected '+op)
  }}}
  if(request)window.orca.plugin.request=request
  for(const file of scripts)window.eval(read(file))
  await tick()
  const find=selector=>doc.querySelector(selector)
  const all=selector=>[...doc.querySelectorAll(selector)]
  const click=selector=>{
    const button=typeof selector==='string'?find(selector):selector
    assert.ok(button,String(selector))
    button.click()
  }
  const change=(selector,value)=>{
    const field=find(selector)
    field.value=value
    field.dispatchEvent(new window.Event('change',{bubbles:true}))
  }
  const safe=()=>assert.doesNotMatch(doc.body.innerHTML,privacy)
  return {window,doc,state,boards,writes,calls,copies,find,all,click,change,safe}
}

test('默认全部项目，同名按标识区分，拍板只读且阻塞不触发，返回恢复焦点和滚动',async t=>{
  const {find,all,click,calls,boards,safe,doc,writes}=await open(t)
  assert.ok(find('#nav').hidden)
  assert.equal(calls.filter(c=>c.op==='board').length,0)
  assert.equal(all('.ck-metric').length,4)
  assert.equal(find('[data-metric=worktrees] strong').textContent,'8')
  assert.match(find('[data-metric=worktrees]').textContent,/4 整合 · 2 清理 · 2 核对/)
  assert.equal(all('.ck-decision').length,1)
  assert.match(find('.ck-decision').textContent,/整理验收记录/)
  assert.match(all('.ck-project')[1].textContent,/同名项目（2）/)
  assert.doesNotMatch(find('#view').textContent,oldNoise)
  safe()
  click('.ck-decision')
  await tick()
  assert.equal(find('#project').value,'a')
  assert.equal(find('#heading').textContent,'整理验收记录')
  assert.match(find('#sheet').textContent,/决策状态待拍板/)
  safe()
  click('[data-op=close]')
  boards[0].gates[0].state='resolved'
  click('#back-home')
  await tick()
  assert.equal(find('.ck-decision'),null)
  click('.ck-project')
  await tick()
  click('#nav [data-id=task]')
  click('#rows [data-id=work]')
  assert.doesNotMatch(find('#sheet').textContent,/决策状态|待拍板/)
  safe()
  click('[data-op=close]')
  click('#back-home')
  await tick()
  doc.documentElement.scrollTop=212
  click(all('.ck-project')[1])
  await tick()
  assert.equal(find('#project').value,'b')
  assert.deepEqual(all('#nav button>span').map(e=>e.textContent),['总览','智能体协作','任务与交付','分支与工作树'])
  assert.doesNotMatch(find('#view').textContent,oldNoise)
  click('#back-home')
  await tick()
  assert.equal(doc.activeElement,all('.ck-project')[1])
  assert.equal(doc.documentElement.scrollTop,212)
  assert.deepEqual(writes,[])
})

test('读取缺项保留未知，空项目和读取失败分开显示，刷新后不使用旧项目记录',async t=>{
  const bad=sample('b')
  bad.error='PRIVATE_DENIED'
  const {find,all,click,state,safe}=await open(t,[sample('a'),bad])
  assert.equal(find('[data-metric=worktrees] strong').textContent,'—')
  assert.match(all('.ck-project')[1].textContent,/暂不可读/)
  safe()
  state.fail='portfolio'
  click('#refresh')
  await tick()
  assert.match(find('#notice').textContent,/刷新失败.*上次/)
  assert.equal(all('.ck-project').length,2)
  state.fail=''
  state.boards=[]
  click('#refresh')
  await tick()
  assert.equal(find('.ck-project'),null)
  assert.match(find('#view').textContent,/打开一个本机项目/)
  state.boards=[sample('b')]
  click('#refresh')
  await tick()
  assert.equal(all('.ck-project').length,1)
  assert.equal(find('.ck-decision'),null)
  state.fail='board'
  click('.ck-project')
  await tick()
  assert.match(find('.error-state').textContent,/暂不可用/)
  assert.equal(all('[data-op=retry]').length,1)
  safe()
  state.fail=''
  click('[data-op=retry]')
  await tick()
  assert.ok(find('.ck-glance'))
})

test('工作树速览缺值不计零，已看详情标明来源和时间，刷新或占用变化后不沿用',async t=>{
  const a=sample('a'),b=sample('b')
  a.branches.online=false
  a.shallow={total:6,active:1,merge:null,clean:null,review:null,actionable:null}
  const {click,find,all}=await open(t,[a,b])
  const count=()=>find('[data-metric=worktrees] strong').textContent
  assert.equal(count(),'—')
  assert.match(find('.ck-trees').textContent,/处置待核实/)
  click('.ck-project')
  await tick()
  assert.match(find('.ck-glance').textContent,/仅本地 Git 状态/)
  click('#back-home')
  await tick()
  assert.equal(count(),'8')
  assert.match(find('.ck-trees').textContent,/上次详情.*仅本地 Git 状态/)
  assert.doesNotMatch(all('.ck-trees')[1].textContent,/上次详情/)
  click('#refresh')
  await tick()
  assert.equal(count(),'—')
  click('.ck-project')
  await tick()
  a.shallow.active=2
  click('#back-home')
  await tick()
  assert.equal(count(),'—')
  assert.doesNotMatch(find('.ck-trees').textContent,/上次详情/)
})

test('跨项目迟到响应不能串页，任务筛选、选中焦点和面板汇报可恢复',async t=>{
  const {window,doc,state,find,click,change,safe}=await open(t)
  state.hold='a'
  click('.ck-project')
  await tick()
  change('#project','b')
  await tick()
  click('#nav [data-id=task]')
  state.release()
  await tick()
  assert.match(find('#rows').textContent,/测试 b/)
  assert.doesNotMatch(find('#rows').textContent,/测试 a/)
  const input=find('#query')
  input.value='测试'
  input.dispatchEvent(new window.Event('input',{bubbles:true}))
  input.focus()
  input.setSelectionRange(1,2)
  click('#refresh')
  await tick()
  assert.equal(doc.activeElement,find('#query'))
  assert.equal(find('#query').value,'测试')
  assert.equal(find('#query').selectionStart,1)
  click('#fullscreen')
  assert.equal(doc.body.dataset.presentation,'panel')
  window.document.dispatchEvent(new window.KeyboardEvent('keydown',{key:'Escape',bubbles:true}))
  assert.equal(doc.body.dataset.presentation,undefined)
  assert.equal(find('#query').value,'测试')
  click('#rows .row')
  assert.equal(find('#heading').textContent,'测试 b')
  safe()
})

test('设置内核对混用与冲突，详情、隐藏属性、剪贴板均无路径、结果、提问和说明正文',async t=>{
  const {find,click,safe,copies,change}=await open(t)
  click('.ck-project')
  await tick()
  assert.equal(find('[data-op=links]'),null)
  assert.equal(find('#notice').textContent,'')
  click('#settings summary')
  click('#settings [data-op=links]')
  assert.match(find('#sheet').textContent,/多项目来源/)
  assert.match(find('#sheet').textContent,/2 条归属冲突/)
  click('[data-op=close]')
  assert.equal(find('#settings').open,false)
  assert.ok(find('#settings summary:focus'))
  click('#nav [data-id=task]')
  click('#rows [data-id=previous]')
  safe()
  click('[data-op=close]')
  click('[data-id=stage]')
  click('[data-id=active]')
  safe()
  click('[data-op=close]')
  click('#reports')
  assert.ok(find('#report-text').value.startsWith('# 项目日报'))
  assert.equal(copies.length,0)
  click('[data-op=copy-report]')
  await tick()
  assert.equal(copies.length,1)
  assert.doesNotMatch(copies[0],privacy)
  change('#report-period','week')
  assert.ok(find('[data-op=copy-report]').disabled)
  assert.equal(find('#report-text').value,'')
})

test('从设置按完整群名批选，同一 Bot 的另一群不混入，取消不落库，确认只保存当前关联',async t=>{
  const f=previewFixture({id:'practice',size:2,count:0,unlinked:0,tasks:0,completed:0})
  f.arrive()
  const handlers=new Map()
  registerPanels({
    panels:{handle:(op,handler)=>handlers.set(op,handler)},
    storage:{...f.storage,keys:async()=>[...f.map.keys()]},
    host:{async call(op){
      if(op==='workspace.readContext')return {workspaceId:f.tree.worktreeId}
      if(op==='workspace.list')return {workspaces:[]}
      assert.equal(op,'agent.listSessions')
      return {sessions:[]}
    }}
  },async(...args)=>args[0]==='repo'&&args[1]==='list'?
    {repos:[{...f.project,displayName:f.project.name}]}:f.cliFn(...args))
  const {click,find,all,doc,safe}=await open(t,[],(op,args)=>
    op==='avatar'?{reason:'default'}:handlers.get(op)(args))
  click('.ck-project')
  await tick()
  click('#settings summary')
  click('#settings [data-op=links]')
  find('#group-name').value='春季排期组'
  click('[data-op=lookup][data-id=group]')
  await tick()
  const members=all('#link-results [data-member]:enabled')
  assert.equal(members.length,2,find('#link-results').textContent)
  members.forEach(click)
  click('[data-op=add-members]')
  await tick()
  const plan=find('#link-plan')
  assert.equal(plan.hidden,false,find('#saveError').textContent)
  assert.match(plan.textContent,/将补入 2 条记录/)
  assert.doesNotMatch(plan.textContent,/秋季/)
  safe()
  click('[data-op=cancel-plan]')
  assert.equal(doc.activeElement,find('[data-op=add-members]'))
  assert.equal(f.map.size,0)
  click('[data-op=add-members]')
  await tick()
  click('[data-op=confirm-plan]')
  await tick()
  assert.equal(find('#sheet').open,false)
  assert.equal(f.map.size,1)
  assert.doesNotMatch(JSON.stringify([...f.map]),/排期组|bot-group-member-|PRIVATE/)
  assert.deepEqual((await f.board()).items.map(i=>i.number).sort(),[101,102])
  assert.equal(f.items.length,4)
  safe()
})

test('顶部报表区分全部项目和所选项目，改日期、关窗或切项目均不能复制旧内容',async t=>{
  const a=sample('a'),b=sample('b')
  a.project.name='红项目'
  b.project.name='蓝项目'
  const {find,click,change,copies}=await open(t,[a,b])
  const show=scope=>{
    assert.equal(find('#reports').textContent,'报表')
    assert.equal(find('#reports').getAttribute('aria-label'),'日报与周报 · '+scope)
    click('#reports')
    assert.equal(find('#heading').textContent,scope+' · 日报与周报')
    return find('#report-text').value
  }
  const all=show('全部项目')
  assert.match(all,/红项目/)
  assert.match(all,/蓝项目/)
  click('[data-op=close]')
  click('.ck-project')
  await tick()
  click('#nav [data-id=task]')
  const red=show('红项目')
  assert.match(red,/红项目/)
  assert.doesNotMatch(red,/蓝项目/)
  const before=find('[data-op=copy-report]')
  change('#report-date','2024-02-29')
  assert.ok(before.disabled)
  assert.equal(find('#report-text').value,'')
  click('[data-op=generate-report]')
  assert.notEqual(find('#report-text').value,red)
  change('#project','b')
  await tick()
  assert.equal(find('dialog').open,false)
  before.click()
  assert.deepEqual(copies,[])
  const blue=show('蓝项目')
  assert.match(blue,/蓝项目/)
  assert.doesNotMatch(blue,/红项目/)
  click('[data-op=copy-report]')
  await tick()
  assert.deepEqual(copies,[blue])
})

test('里程碑仍可新建排序、编辑、验收和二次删除，冲突保留输入，共享开关只作用于本项目',async t=>{
  const {boards,state,find,click,writes}=await open(t)
  click('.ck-project')
  await tick()
  click('#nav [data-id=task]')
  click('[data-id=stage]')
  assert.equal(find('#nav [aria-current=page]').dataset.id,'task')
  click('[data-op=new]')
  find('#name').value='本地计划'
  click('input[name=task]')
  state.conflict=true
  click('[data-op=save]')
  await tick()
  assert.match(find('#saveError').textContent,/其他窗口/)
  assert.equal(find('#name').value,'本地计划')
  state.conflict=false
  click('[data-op=save]')
  await tick()
  const group=boards[0].layout.groups.find(g=>g.name==='本地计划')
  assert.deepEqual(group.tasks,['unknown'])
  const selector='[data-op=stage][data-id="'+group.id+'"]'
  click('[data-op=sort-stages]')
  click('[data-op=down][data-id="'+group.id+'"]')
  await tick()
  assert.equal(boards[0].layout.order[1],group.id)
  click(selector)
  click('[data-op=edit]')
  click('#accepted')
  click('[data-op=save]')
  await tick()
  assert.ok(boards[0].layout.groups.find(g=>g.id===group.id).accepted)
  click(selector)
  click('[data-op=edit]')
  click('[data-op=delete]')
  assert.ok(boards[0].layout.groups.some(g=>g.id===group.id))
  click('[data-op=confirm]')
  await tick()
  assert.ok(!boards[0].layout.groups.some(g=>g.id===group.id))
  for(const enabled of [true,false]){
    click('[data-op=share]')
    await tick()
    assert.equal(boards[0].shared,enabled)
  }
  assert.equal(writes.length,6)
  assert.ok(writes.every(id=>id==='a'))
  assert.equal(boards[1].layout.revision,0)
})

test('未保存警告、排队刷新与模块读取不全均保留，不将编排不可用显示为零项',async t=>{
  const {boards,window,find,click,calls,change}=await open(t)
  boards[0].tasks=[]
  boards[0].dispatchCount=null
  boards[0].modules.orchestration={ok:false}
  click('.ck-project')
  await tick()
  click('#nav [data-id=task]')
  assert.match(find('.progress-key').textContent,/待核实/)
  assert.match(find('#amount').textContent,/— \/ —/)
  click('[data-id=stage]')
  click('[data-op=new]')
  change('#name','未保存分组')
  change('#due','2026-12-31')
  click('#accepted')
  click('#refresh')
  await tick()
  assert.ok(find('#sheet').open)
  assert.match(find('#stamp').textContent,/待更新/)
  let confirms=0
  window.confirm=()=>{confirms++;return false}
  change('#project','b')
  assert.equal(confirms,1)
  assert.equal(find('#project').value,'a')
  assert.equal(find('#name').value,'未保存分组')
  assert.equal(find('#due').value,'2026-12-31')
  assert.ok(find('#accepted').checked)
  const before=calls.length
  click('[data-op=close]')
  await tick()
  assert.ok(calls.slice(before).some(c=>c.op==='board'&&c.id==='a'))
})

// 沿用 tests/panel.mjs 的同一组时刻与期望。现在从四栏进入对应的任务和里程碑页。
test('旧版跨午夜、跨年、截止与任务日期筛选，去重拍板与结果正文隔离',async t=>{
  const {window,doc,boards,find:select,all:selectAll,click}=await open(t)
  const op=(action,id)=>'[data-op="'+action+'"]'+(id?'[data-id="'+id+'"]':'')
  const NativeDate=window.Date
  let instant=new NativeDate(2026,2,8,23,59,58).getTime()
  window.Date=class extends NativeDate{
    constructor(...args){super(...(args.length?args:[instant]))}
    static now(){return instant}
  }
  const demo=calendarFixture(new NativeDate(instant))
  // UTC SQL + offset-bearing ISO may describe different local days, independent of host time zone.
  const overnight=demo.tasks.find(t=>t.id==='overnight')
  overnight.created=new NativeDate(overnight.created).toISOString().slice(0,19).replace('T',' ')
  demo.tasks.unshift({...overnight,id:'bad',created:'2026-02-31 12:00:00',finished:'',ownerIds:[]})
  for(const [id,created] of [['short-zone','2025-12-25 11:00:00+0800'],['long-zone','2025-12-25 11:00:00+08:00'],
    ['unlocal','2026-03-08T11:00:00'],['leap','2024-02-29T12:00:00Z']]){
    demo.tasks.unshift({...overnight,id,created,finished:'',ownerIds:[]})
  }
  demo.layout.groups.push({...demo.layout.groups[0],id:'local-invalid',due:'2026-02-31'})
  demo.stages=makeStages(demo.items,demo.tasks,demo.layout)
  // Only the browser clock is stubbed. Supply the single past-due record for this snapshot.
  demo.alerts=alerts(demo,[]).concat([
    {op:'stage',kind:'overdue',id:'local-late',tone:'warn',summary:'跟进未完成的复核'},
    {op:'task',kind:'blocked',id:'work',tone:'warn',summary:'整理验收记录'},
    {op:'tree',kind:'dirty',id:'demo-main',tone:'neutral',summary:'未提交修改'},
    {op:'tree',kind:'dirty',id:'demo-main',tone:'neutral',summary:'未提交修改'},
    {op:'tree',kind:'ahead',id:'demo-main',tone:'neutral',summary:'独有提交'}
  ])
  demo.stages.find(s=>s.id==='closed').due='2026-01-02'
  demo.project=boards[0].project
  const request=window.orca.plugin.request
  window.orca.plugin.request=async(op,args)=>op==='board'?demo:request(op,args)
  click('.ck-project')
  await tick()
  click('#nav [data-id=task]')
  const inView=(kind,id)=>select('#view .dated'+op(kind,id))
  const when=(kind,id)=>inView(kind,id).querySelector('.event-line').textContent
  assert.equal(selectAll('.priority-list .row').length,3)
  assert.equal(selectAll('.priority-list '+op('task','work')).length,1)
  assert.match(select('.priority-list '+op('task','work')).textContent,/待拍板.*整理验收记录/)
  assert.equal(select('.task-notes '+op('tree','demo-main')),null)
  assert.doesNotMatch(select('#view').textContent,/确认本轮验收范围/)
  assert.match(select('#view').textContent,/发布/)
  assert.equal(when('task','overnight'),'昨天 16:20 创建·今天 09:10 完成')
  click('[data-id=stage]')
  assert.equal(when('stage','closed'),'昨天 16:20 创建·今天 09:10 完成')
  assert.equal(when('stage','active'),'昨天 14:31 创建·今天 10:05 更新')
  assert.equal(when('stage','legacy'),'创建时间未记录·昨天 18:10 更新')
  assert.equal(when('stage','local-due'),'2025/12/18 09:15 创建')
  assert.equal(inView('stage','local-due').querySelector('.due-line').textContent,'截止 2026-03-09')
  const dueCue=id=>inView('stage',id).querySelector('.due-badge')?.textContent
  const cueTone=id=>inView('stage',id).querySelector('.due-badge')?.dataset.tone
  assert.equal(cueTone('local-due'),'soon')
  assert.equal(cueTone('local-today'),'soon')
  assert.equal(cueTone('local-late'),'late')
  assert.equal(dueCue('local-due'),'明天截止')
  assert.equal(dueCue('local-today'),'今天截止')
  assert.equal(dueCue('local-late'),'已逾期')
  assert.equal(dueCue('local-done'),undefined)
  assert.equal(dueCue('closed'),undefined)
  assert.match(inView('stage','closed').textContent,/截止 2026-01-02/)
  assert.equal(inView('stage','local-invalid').querySelector('.due-line'),null)
  assert.doesNotMatch(inView('stage','closed').textContent,/已验收/)
  click(inView('stage','local-due'))
  assert.equal(select('#sheet .due-badge').textContent,'明天截止')
  const original=instant
  instant=new NativeDate(2026,2,9,0,0,3).getTime()
  doc.dispatchEvent(new window.Event('visibilitychange'))
  assert.equal(select('#sheet .due-badge').textContent,'今天截止')
  assert.equal(dueCue('local-today'),'已逾期')
  assert.equal(cueTone('local-today'),'late')
  instant=original
  click('#sheet '+op('close'))
  click(inView('stage','closed'))
  assert.match(select('#sheet').textContent,/2026\/03\/07 16:20:00/)
  assert.match(select('#sheet').textContent,/2026\/03\/08 09:10:00/)
  click('#sheet '+op('close'))
  click('#nav [data-id=task]')
  click(inView('task','overnight'))
  const resultText=select('#sheet').textContent
  assert.doesNotMatch(resultText,/任务状态/)
  assert.equal(selectAll('#sheet .badge').length,1)
  assert.doesNotMatch(resultText,/示例结论|任务 ID/)
  assert.ok(select('#sheet '+op('stage','closed')))
  click('#sheet '+op('close'))
  click('[data-id=stage]')
  const fold=select('details.completed-group')
  click(fold.querySelector('summary'))
  await new Promise(r=>setTimeout(r,0))
  click('#refresh')
  await tick()
  assert.equal(select('details.completed-group').open,false)
  click('nav '+op('goto','task'))
  assert.equal(when('task','overnight'),'昨天 16:20 创建·今天 09:10 完成')
  assert.equal(when('task','same'),'今天 09:15 创建·09:35 完成')
  assert.equal(when('task','unknown'),'创建时间未记录·昨天 18:10 更新')
  assert.equal(when('task','bad'),'创建时间未记录·完成时间未记录')
  for(const id of ['short-zone','long-zone']){
    assert.equal(inView('task',id).querySelector('time').dateTime,'2025-12-25T03:00:00.000Z')
  }
  assert.match(when('task','unlocal'),/今天 11:00 创建/)
  assert.equal(inView('task','leap').querySelector('time').dateTime,'2024-02-29T12:00:00.000Z')
  assert.match(when('task','previous'),/2025\/12\/18/)
  instant=new NativeDate(2026,2,9,0,0,3).getTime()
  doc.dispatchEvent(new window.Event('visibilitychange'))
  assert.equal(when('task','overnight'),'03/07 16:20 创建·昨天 09:10 完成')
  instant=original
  const setValue=(id,value,evt='change')=>{
    select('#'+id).value=value
    select('#'+id).dispatchEvent(new window.Event(evt,{bubbles:true}))
  }
  const shown=()=>selectAll('#rows [data-op=task]').map(b=>b.dataset.id).sort()
  setValue('query','今天','input')
  assert.deepEqual(shown(),['same','unlocal','work'])
  setValue('basis','finished')
  assert.deepEqual(shown(),['overnight','same'])
  setValue('query','今天 跨日','input')
  assert.equal(shown().length,0)
  setValue('query','今天 归属','input')
  assert.deepEqual(shown(),['overnight'])
  click(op('filter','live'))
  assert.equal(shown().length,0)
  click(op('clear-search'))
  assert.equal(select('#basis').value,'created')
  setValue('range','yesterday')
  assert.deepEqual(shown(),['overnight'])
  setValue('range','week')
  assert.deepEqual(shown(),['overnight','same','unlocal','work'])
  setValue('range','custom')
  setValue('date-start','2026-03-08')
  setValue('date-end','2026-03-07')
  assert.match(select('#date-note').textContent,/晚于/)
  assert.equal(shown().length,0)
  setValue('date-start','2026-03-07')
  assert.deepEqual(shown(),['overnight'])
  setValue('date-end','2026-03-08')
  assert.deepEqual(shown(),['overnight','same','unlocal','work'])
  setValue('range','today')
  instant=+new NativeDate(2026,2,9,0,0,1)
  doc.dispatchEvent(new window.Event('visibilitychange'))
  assert.deepEqual(shown(),[])
  setValue('query','昨天','input')
  setValue('range','all')
  assert.deepEqual(shown(),['same','unlocal','work'])
})

test('关联查询迟到不回填，旧版单项关联和二次解除保留，旧巡检结果原文不入 DOM',async t=>{
  const {window,doc,boards,find:select,click,change}=await open(t)
  const project=boards[0].project
  const adapter=demoSources(calendarFixture())
  let delayedLookup
  const previousApi=window.orca.plugin.request
  window.orca.plugin.request=async(method,body)=>{
    if(method==='findLinks'){
      if(body.lookup==='301')return new Promise(resolve=>{delayedLookup=resolve})
      return {choices:adapter.options(body.lookup)}
    }
    if(method==='link'){assert.equal(body.id,'a');return adapter.change(body)}
    if(method==='board'&&body.id==='a'){
      const row=adapter.read(),stages=makeStages(row.items,row.tasks,row.layout)
      return {...row,project,stages,alerts:alerts(row,stages)}
    }
    return previousApi(method,body)
  }
  click('.ck-project')
  await tick()
  assert.doesNotMatch(select('#view').textContent,/领先上游|版本提示/)
  assert.match(select('.ck-columns').textContent,/智能体协作视图/)
  click('#nav [data-id=task]')
  click('[data-id=stage]')
  assert.match(select('[data-id=local-shifted]').textContent,/已延期.*距截止 2 天/)
  const links=()=>{click('#settings summary');click('#settings [data-op=links]')}
  links()
  change('#item-number','301')
  click('[data-op=lookup][data-id=item]')
  change('#project','b')
  await tick()
  delayedLookup({choices:[{label:'过期结果',key:'item-7'}]})
  await tick()
  assert.equal(select('#sheet').open,false)
  assert.doesNotMatch(doc.body.textContent,/过期结果/)
  change('#project','a')
  await tick()
  links()
  change('#item-number','207')
  click('[data-op=lookup][data-id=item]')
  await tick()
  click('[data-op=add-link]')
  await tick()
  assert.match(select('#view').textContent,/补录示例/)
  links()
  click('[data-op=remove-link]')
  assert.match(select('#sheet').textContent,/不删除原群聊或原事项/)
  assert.equal(adapter.read().links.length,1)
  click('[data-op=confirm-remove-link]')
  await tick()
  assert.doesNotMatch(select('#view').textContent,/补录示例/)
  click('#nav [data-id=task]')
  click('#rows [data-id=long]')
  assert.equal(select('.body .original').open,false)
  assert.equal(select('.body em'),null)
  assert.doesNotMatch(select('.body').innerHTML,/原始文本|34acf92|示例内容|&lt;em&gt;/)
})
