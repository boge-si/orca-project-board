import { readFileSync } from 'node:fs'
import assert from 'node:assert/strict'
import { JSDOM } from 'jsdom'
import { makeStages, readLayout } from '../src/core.ts'
import { alerts } from '../src/alerts.ts'

const html=readFileSync(new URL('../panel.html',import.meta.url),'utf8')
const js=readFileSync(new URL('../panel.js',import.meta.url),'utf8')
const dom=new JSDOM(html,{runScripts:'outside-only',pretendToBeVisual:true})
const {window}=dom
const doc=window.document
const select=s=>doc.querySelector(s)
const click=s=>{const b=select(s);assert.ok(b,s);b.click()}
const op=(action,id)=>'[data-op="'+action+'"]'+(id?'[data-id="'+id+'"]':'')
const settle=()=>new Promise(resolve=>setImmediate(resolve))
const project={id:'a',name:'项目甲',kind:'git'}, second={id:'b',name:'项目乙',kind:'folder'}
const tasks=[{id:'t',name:'任务 <img src=x>',space:'w',spaceName:'主分支',status:'dispatched',attempts:[{id:'d',space:'w',state:'in_progress',model:'示例模型'}],current:'d',ownerIds:['i'],deps:[],agentId:'agent1'}]
const items=[{id:'i',title:'自动分组',owner:'协调者',number:1,state:'in_progress',tasks:['t']}]
const empty={items:[],tasks:[],trees:[],agents:[],parents:[],warnings:[],dispatchCount:0,usage:[],gates:[]}
const active={...empty,tasks,items,dispatchCount:1,agents:[{id:'agent1',name:'子会话',workspace:'w',parent:'p',state:'working'}],
  parents:[{id:'p',name:'协调会话'}],trees:[{id:'w',name:'主分支',branch:'main',main:true,path:'C:/repo',state:'working',
  git:{changes:1,dirtyFiles:['README.md']}}],gates:[{task:'t',state:'open',title:'待答复'}]}
const settings=new Map(),layouts=new Map()
let failing=false,projects=[project,second]
window.HTMLDialogElement.prototype.showModal=function(){this.open=true}
window.HTMLDialogElement.prototype.close=function(){this.open=false}
window.orca={
  storage:{async get(key){return settings.get(key)},async set(key,value){settings.set(key,value)}},
  plugin:{async request(method,body){
    if(method==='projects')return {projects,focused:'a'}
    const {id}=body
    if(method==='share'){settings.set('share-'+id,body.enabled);return {shared:body.enabled}}
    if(method==='organize'){layouts.set(id,readLayout(body.layout));return {saved:true}}
    assert.equal(method,'board')
    if(failing)throw Error('offline')
    const snap=id==='a'?active:empty
    const layout=layouts.get(id)||{groups:[],order:[]}
    const stages=makeStages(snap.items,snap.tasks,layout)
    return {...snap,project:id==='a'?project:second,updated:Date.now(),layout,stages,shared:settings.get('share-'+id),alerts:alerts(snap,stages)}
  }}
}
function switchTo(id){
  select('#project').value=id
  select('#project').dispatchEvent(new window.Event('change'))
}
try{
  window.eval(js)
  await settle()
  assert.equal(select('#project').value,'a')
  assert.ok(select('#view').textContent.includes('自动分组'))
  assert.equal(select('#view img'),null)
  click(op('goto','stage'))
  assert.equal(select(op('share')).textContent,'开启共享')
  click(op('share'))
  await settle()
  assert.equal(select(op('share')).textContent,'关闭共享')
  click(op('share'))
  await settle()
  assert.equal(settings.get('share-a'),false)
  click(op('new'))
  select('#name').value='验收'
  select('#due').value='2026-12-25'
  click('input[name=task]')
  click(op('save'))
  await settle()
  const local=layouts.get('a').groups[0]
  assert.equal(local.name,'验收')
  assert.equal(local.tasks[0],'t')
  assert.ok(select('.milestone b').textContent.includes('验收'))
  click(op('down',local.id))
  await settle()
  assert.equal(select('.milestone b').textContent,'自动分组')
  click(op('stage',local.id))
  click('#sheet '+op('edit'))
  click('#accepted')
  click(op('save'))
  await settle()
  assert.equal(layouts.get('a').groups[0].accepted,true)
  click(op('stage',local.id))
  click('#sheet '+op('edit'))
  click(op('delete'))
  click(op('confirm'))
  await settle()
  assert.equal(layouts.get('a').groups.length,0)
  click(op('stage','i'))
  click('#sheet '+op('task','t'))
  assert.ok(select('#sheet').textContent.includes('示例模型'))
  click('#sheet '+op('agent','agent1'))
  assert.ok(select('#sheet').textContent.includes('协调会话'))
  click('#sheet '+op('tree','w'))
  assert.ok(select('#sheet').textContent.includes('README.md'))
  click('#sheet '+op('back'))
  assert.equal(select('#heading').textContent,'子会话')
  click(op('close'))
  console.log('通过 · 归组、排序、编辑、验收、删除还原、详情跳转和安全显示')
  click(op('goto','agent'))
  assert.ok(select('.sub').textContent.includes('子会话'))
  click(op('goto','tree'))
  click(op('filter','dirty'))
  assert.equal(select('#amount').textContent,'1 条')
  click(op('goto','todo'))
  assert.ok(select('#view').textContent.includes('待答复'))
  click(op('goto','task'))
  click(op('filter','free'))
  assert.equal(select('#amount').textContent,'0 条')
  click(op('filter','live'))
  assert.equal(select('#amount').textContent,'1 条')
  select('#query').value='找不到'
  select('#query').dispatchEvent(new window.Event('input',{bubbles:true}))
  assert.equal(select('#amount').textContent,'0 条')
  console.log('通过 · 六个视图、筛选和搜索')
  failing=true
  switchTo('b')
  await settle()
  assert.ok(!select('#view').textContent.includes('任务 <img'))
  assert.ok(select('#notice').textContent.includes('无法读取'))
  failing=false
  click(op('retry'))
  await settle()
  assert.ok(select('#view').textContent.includes('暂无任务'))
  assert.equal(select('#project').value,'b')
  switchTo('a')
  await settle()
  assert.ok(select('#view').textContent.includes('自动分组'))
  failing=true
  click('#refresh')
  await settle()
  assert.ok(select('#notice').textContent.includes('上次结果'))
  assert.ok(select('#view').textContent.includes('自动分组'))
  failing=false
  projects=[]
  click('#refresh')
  await settle()
  assert.ok(select('#view').textContent.includes('打开一个本机项目'))
  assert.equal(select('#project').disabled,true)
  console.log('通过 · 跨项目切换、失败重试、同项目缓存、空项目和无项目状态')
}finally{
  window.close()
}
