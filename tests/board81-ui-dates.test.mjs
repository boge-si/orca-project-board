import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import test from 'node:test'
import {JSDOM} from 'jsdom'
import {scripts} from '../scripts/panel-assets.mjs'
import {makeStages,stampGroups} from '../src/core.ts'
import {calendarFixture} from './fixtures/calendar.mjs'

const read=file=>readFileSync(new URL('../'+file,import.meta.url),'utf8')
const midnight=+new Date(2026,11,29),now=midnight+12*3600000
const previous='2026-12-28',today='2026-12-29'
const iso=ms=>new Date(ms).toISOString()

async function panel(t,board){
  const {window}=new JSDOM(read('panel.html'),{runScripts:'outside-only',pretendToBeVisual:true})
  t.after(()=>window.close())
  window.Date=class extends window.Date{
    constructor(...args){super(...(args.length?args:[now]))}
    static now(){return now}
  }
  window.HTMLDialogElement.prototype.showModal=function(){this.open=true}
  window.HTMLDialogElement.prototype.close=function(){this.open=false}
  window.orca={storage:{get:async()=>''},plugin:{async request(op){
    const snapshot={...board,stages:makeStages(board.items,board.tasks,board.layout),alerts:[]}
    if(op==='projects')return {projects:[board.project],focused:board.project.id}
    if(op==='portfolio')return {projects:[{projectId:board.project.id,projectName:board.project.name,snapshot}]}
    if(op==='avatar')return {reason:'default'}
    assert.equal(op,'board')
    return snapshot
  }}}
  for(const file of scripts)window.eval(read(file))
  await new Promise(resolve=>setImmediate(resolve))
  const find=s=>window.document.querySelector(s)
  const click=s=>find(s).click()
  click('.ck-project')
  await new Promise(resolve=>setImmediate(resolve))
  function set(id,value){
    const e=find('#'+id)
    e.value=value
    e.dispatchEvent(new window.Event(id==='query'?'input':'change',{bubbles:true}))
  }
  const shown=()=>Array.from(window.document.querySelectorAll('#rows .row'),b=>b.dataset.id)
  return {find,click,set,shown}
}

test('任务时间线、详情、创建和完成筛选及日报以同一本地零点处理毫秒与 ISO 记录',async t=>{
  const board=calendarFixture(new Date(now))
  board.items=[]
  board.layout.groups=[]
  board.tasks=[['ms',ms=>ms],['iso',iso]].map(([id,encode])=>({
    ...board.tasks.find(t=>t.id==='same'),id,name:id==='ms'?'数值样例':'文本样例',
    created:encode(midnight-1),finished:encode(midnight),updated:encode(midnight+1000)
  }))
  const {click,set,shown,find}=await panel(t,board)
  click('[data-op=report]')
  assert.match(find('#report-text').value,/本期工作 2 项/)
  click('[data-op=close]')
  click('nav [data-id=task]')
  for(const id of ['ms','iso']){
    const row=find('#rows [data-id='+id+']')
    assert.deepEqual(Array.from(row.querySelectorAll('time'),e=>e.dateTime),[midnight-1,midnight,midnight+1000].map(iso))
    assert.match(row.textContent,/昨天 23:59 创建·今天 00:00 完成·00:00 更新/)
    row.click()
    assert.match(find('.event-detail').textContent,/创建时间2026\/12\/28 23:59:59完成时间2026\/12\/29 00:00:00/)
    click('[data-op=close]')
  }
  set('range','today')
  assert.deepEqual(shown(),[])
  set('basis','finished')
  assert.deepEqual(shown().sort(),['iso','ms'])
  set('range','yesterday')
  assert.deepEqual(shown(),[])
  set('basis','created')
  assert.deepEqual(shown().sort(),['iso','ms'])
})

test('跨日完成与验收均可查到同一交付，跨两日只显示一次，按命中事件排序',async t=>{
  const board=calendarFixture(new Date(now))
  const group=(id,name,finished,acceptedAt,accepted=!!acceptedAt)=>({
    id:'local-'+id,name,created:midnight-86400000,due:'',tasks:[],completed:!!finished,finished,accepted,acceptedAt
  })
  board.items=[]
  board.layout.groups=[
    group('both','跨日验收',midnight-2,midnight+4),
    group('late','昨日末项',midnight-1),
    group('same','同日完成验收',midnight,midnight+2),
    group('withdrawn','撤销验收',midnight-3,midnight+5,false),
    group('only','仅有验收',0,midnight+3)
  ]
  const {click,set,shown,find}=await panel(t,board)
  click('[data-op=report]')
  set('report-date',previous)
  click('[data-op=generate-report]')
  assert.match(find('#report-text').value,/项目交付 3 项/)
  assert.match(find('#report-text').value,/跨日验收/)
  click('[data-op=close]')
  click('nav [data-id=task]')
  click('[data-op=timeline][data-id=deliveries]')
  const yesterday=['local-late','local-both','local-withdrawn']
  set('range','yesterday')
  assert.deepEqual(shown(),yesterday)
  set('range','today')
  assert.deepEqual(shown(),['local-both','local-only','local-same'])
  const line=id=>find('#rows [data-id=local-'+id+'] .event-line')
  assert.deepEqual(Array.from(line('both').querySelectorAll('time'),e=>e.dateTime),
    [midnight-86400000,midnight-2,midnight+4].map(iso))
  assert.match(line('both').textContent,/23:59 完成·今天 00:00 验收/)
  assert.doesNotMatch(line('only').textContent,/完成/)
  set('range','custom')
  set('date-start',previous)
  set('date-end',today)
  assert.deepEqual(shown(),['local-both','local-only','local-same','local-late','local-withdrawn'])
  set('query','昨天')
  assert.deepEqual(shown(),yesterday)
  set('query','')
  set('range','today')
  set('basis','created')
  assert.deepEqual(shown(),[])
  set('range','yesterday')
  assert.equal(shown().length,5)
})

test('撤回验收并刷新后只保留原完成日，单有更新时间的记录不计入日期范围',async t=>{
  const board=calendarFixture(new Date(now))
  board.items=[]
  board.tasks=[]
  const before=[
    {id:'local-cross',name:'跨日验收',completed:true,finished:midnight-1,accepted:true,acceptedAt:midnight+1,due:'',tasks:[]},
    {id:'local-open',name:'仅更新',updated:midnight+2,accepted:false,due:'',tasks:[]},
    {id:'local-undated',name:'缺完成时间',completed:true,updated:midnight+3,accepted:false,due:'',tasks:[]}
  ]
  board.layout.groups=before
  const {click,set,shown,find}=await panel(t,board)
  click('nav [data-id=task]')
  click('[data-op=timeline][data-id=deliveries]')
  set('range','today')
  assert.deepEqual(shown(),['local-cross'])
  board.layout.groups=stampGroups(before,before.map(g=>({...g,accepted:false})),midnight+4)
  click('#refresh')
  await new Promise(resolve=>setImmediate(resolve))
  assert.equal(find('#range').value,'today')
  assert.deepEqual(shown(),[])
  set('range','yesterday')
  assert.deepEqual(shown(),['local-cross'])
  const line=find('#rows [data-id=local-cross] .event-line')
  assert.deepEqual(Array.from(line.querySelectorAll('time'),e=>e.dateTime),[midnight-1,midnight+4].map(iso))
  assert.match(line.textContent,/昨天 23:59 完成·今天 00:00 更新/)
  assert.doesNotMatch(line.textContent,/验收/)
  set('range','week')
  assert.deepEqual(shown(),['local-cross'])
  click('nav [data-id=home]')
  click('[data-op=report]')
  const report=find('#report-text').value
  assert.match(report,/项目交付 待核实/)
  assert.match(report,/1 项的完成、关闭或验收时间未记录/)
  assert.doesNotMatch(report,/跨日验收|仅更新|缺完成时间/)
  set('report-date',previous)
  click('[data-op=generate-report]')
  assert.match(find('#report-text').value,/项目交付 1 项/)
})
