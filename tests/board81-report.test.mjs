import assert from 'node:assert/strict'
import test from 'node:test'
import {makeStages} from '../src/core.ts'
import {alerts} from '../src/alerts.ts'
import {calendarFixture} from './fixtures/calendar.mjs'
import {previewFixture} from './fixtures/board71.mjs'
import '../board-report.js'

const {build}=globalThis.BoardReport
const date='2026-12-29',now=new Date(date+'T15:10:00')
const project=(snapshot={},projectName='春季企划',projectId='scope-a')=>({
  projectId,projectName,snapshot:{tasks:[],stages:[],alerts:[],...snapshot}
})
const report=(snapshot,options={})=>build({projects:[project(snapshot)],period:'day',date,now,...options})
const stage=(id,name,finished=date)=>({id,name,finished,state:'done',editable:false})
const count=(text,name)=>text.split(name).length-1

function inZone(t,tz){
  const original=process.env.TZ,local=Intl.DateTimeFormat().resolvedOptions().timeZone
  t.after(()=>{
    // Windows Node 只删除 TZ 时，Date 仍沿用上次的时区。
    process.env.TZ=original??local
    if(original===undefined)delete process.env.TZ
  })
  process.env.TZ=tz
}

test('原始面板结构 · 派发与交付分开，同一工作创建与完成只计一次，保留当前待办',()=>{
  const s=calendarFixture(now)
  s.stages=makeStages(s.items,s.tasks,s.layout)
  s.alerts=alerts(s,s.stages)
  const input={period:'day',date,now,projects:[project(s,s.project.name,s.project.id)]}
  const before=structuredClone(input)
  const {text,partial}=build(input)
  assert.deepEqual(input,before)
  assert.equal(partial,false)
  assert.match(text,/^# 项目日报 · 2026-12-29/)
  assert.match(text,/本期工作 3 项 · 项目交付 1 项/)
  assert.equal(count(text,'检查窄屏日期换行'),1)
  assert.match(text,/检查窄屏日期换行 · 2026-12-29 创建、2026-12-29 完成/)
  assert.match(text,/### 项目交付（1 项）\s+- .*智能体协作视图与工作区归属核对/)
  assert.match(text,/## 当前工作与待办[\s\S]*整理验收记录 · 待拍板/)
  assert.doesNotMatch(text,/示例结论|示例事项|旧记录迁移|确认本轮验收范围|验收和发布另行确认/)
})

for(const tz of ['Asia/Shanghai','America/New_York','UTC']){
  test(tz+' · 周一零点、跨年周、日界、SQLite UTC、ISO 本地和两种偏移',t=>{
    inZone(t,tz)
    const options={now:new Date('2027-01-15T09:00').getTime(),date:'2027-01-03',period:'week'}
    const snapshot={stages:[
      stage('s0','前一周','2026-12-27T23:59:59.999'),
      stage('s1','起始周一','2026-12-28T00:00:00'),
      stage('s2','跨年交付',new Date('2027-01-01T00:00:00').getTime()),
      stage('s3','最后一刻','2027-01-03T23:59:59.999'),
      stage('s4','下周一','2027-01-04T00:00:00')
    ]}
    const {text}=report(snapshot,options)
    assert.match(text,/项目周报 · 2026-12-28 至 2027-01-03/)
    assert.match(text,/项目交付 3 项/)
    assert.match(text,/起始周一[\s\S]*跨年交付[\s\S]*最后一刻/)
    assert.doesNotMatch(text,/前一周|下周一/)
    assert.equal(text,report(snapshot,{...options,date:'2026-12-28'}).text)
    assert.match(report(snapshot,{...options,date:'2027-01-04'}).text,/项目交付 1 项[\s\S]*下周一/)

    const tasks=['2026-12-31 17:00:00','2026-12-31T17:00:00Z','2027-01-01T01:00:00+0800','2027-01-01 01:00:00+08:00',
      '2027-01-01T00:00:00','2027-01-01T23:59:59.999','2027-01-02T00:00:00','2027-01-01 03:00:00']
      .map((finished,i)=>({id:'task-'+i,name:'核对时间 '+i,status:'completed',finished}))
    const daily=report({tasks},{...options,date:'2027-01-01',period:'day'}).text
    const expected={'Asia/Shanghai':[0,1,2,3,4,5,7],UTC:[4,5,7],'America/New_York':[4,5]}
    assert.deepEqual([...daily.matchAll(/核对时间 (\d)/g)].map(m=>Number(m[1])),expected[tz])
  })
}

test('纽约夏令时 · 23 小时和 25 小时自然日及所在周不按固定毫秒数切割',t=>{
  inZone(t,'America/New_York')
  for(const [date,first,end] of [
    ['2026-03-08','2026-03-08T05:00:00Z','2026-03-09T04:00:00Z'],
    ['2026-11-01','2026-11-01T04:00:00Z','2026-11-02T05:00:00Z']
  ]){
    const stages=[stage('s1','当天最早',first),stage('s2','当天最晚',Date.parse(end)-1),stage('s3','隔天',end)]
    for(const period of ['day','week']){
      const {text}=report({stages},{date,period})
      assert.match(text,/项目交付 2 项[\s\S]*当天最早[\s\S]*当天最晚/)
      assert.doesNotMatch(text,/隔天/)
    }
  }
})

test('只计实际发生的完成、关闭、验收，历史补录和撤回的时间不作为新交付',()=>{
  const stages=[
    {...stage('a','完成后验收',date+'T09:30'),editable:true,completed:true,accepted:true,acceptedAt:date+'T13:00'},
    {...stage('b','仅验收',0),editable:true,accepted:true,acceptedAt:date},
    {...stage('c','前期工作本期验收','2025-01-01'),accepted:true,acceptedAt:date},
    {...stage('d','关闭事项'),state:'closed'},
    {...stage('e','旧补录','2025-03-02'),created:date,updated:date,linkedAt:date},
    {...stage('f','缺时间',0),updated:date},
    {...stage('g','错误日期','2026-02-31 10:00:00'),updated:date},
    {...stage('h','已经撤回','2025-03-01'),accepted:false,acceptedAt:date},
    {...stage('i','已取消'),state:'cancelled'},
    stage('j','尚未发生',date+'T15:10:00.001'),
    stage('k','刚完成',date+'T15:10:00'),
    {...stage('l','空验收时间',0),editable:true,accepted:true,updated:date}
  ]
  const {text}=report({stages})
  assert.match(text,/项目交付 5 项/)
  assert.equal(count(text,'完成后验收'),1)
  assert.match(text,/完成后验收 · 2026-12-29 完成、2026-12-29 验收/)
  assert.match(text,/前期工作本期验收 · 2026-12-29 验收/)
  assert.match(text,/关闭事项 · 2026-12-29 关闭/)
  assert.match(text,/3 项的完成、关闭或验收时间未记录/)
  assert.doesNotMatch(text,/旧补录|缺时间|错误日期|已经撤回|已取消|尚未发生|空验收时间/)
  const past=report({stages},{date:'2025-03-02'}).text
  assert.match(past,/项目交付 1 项[\s\S]*旧补录 · 2025-03-02 完成/)
})

test('沿用已有离线关联流程 · 手动补入的旧事项仅在原关闭日列出，生成报表不修改关联',async()=>{
  const f=previewFixture({id:'collaboration',size:6,count:0,unlinked:0,tasks:0,completed:0})
  const old=f.items.find(i=>i.number===208)
  old.createdAt=Date.parse('2026-12-16T08:00')
  old.closedAt=Date.parse('2026-12-21T11:00')
  old.updatedAt=+now
  const before=await f.board()
  assert.ok(!before.stages.some(s=>s.name===old.title))
  const {choices}=await f.find('208')
  const change={lookup:'208',key:choices.find(c=>c.key.startsWith('item-')).key,remove:false}
  const {review}=await f.review(change)
  await f.edit({...change,revision:before.linkRevision,review})
  const snapshot=await f.board()
  const stored=structuredClone(f.map)
  const projects=[{projectId:f.project.id,projectName:f.project.name,snapshot}]
  for(const period of ['day','week']){
    assert.ok(!report({},{projects,period}).text.includes(old.title))
    assert.ok(report({},{projects,period,date:'2026-12-21'}).text.includes(old.title))
  }
  assert.deepEqual(f.map,stored)
})

test('同批确证事项跨项目合并并列出归属，重名、相同本地键和缺少凭据的记录各自保留',()=>{
  const projects=['甲','乙'].map((suffix,i)=>project({
    stages:[
      {...stage('alias-'+i,'共同成果'),recordKey:'batch-key'},
      {...stage('local-same','本地工作'),editable:true,recordKey:'batch-key'},
      stage('same-id','同名同号'),
      {...stage('another','同名同号'),recordKey:'key-'+i},
      {id:'open-'+i,name:'共同待核对',recordKey:'check-key',state:'blocked'}
    ],
    alerts:[{op:'stage',id:'open-'+i,kind:i?'blocked':'decision'}]
  },'重名项目','p'+suffix))
  const {text}=report({},{projects})
  assert.match(text,/项目交付 7 项/)
  assert.equal(count(text,'共同成果'),1)
  assert.match(text,/【项目 1（重名项目）、项目 2（重名项目）】事项 · 共同成果/)
  assert.equal(count(text,'本地工作'),2)
  assert.equal(count(text,'同名同号'),4)
  assert.match(text,/待决定 1 项 · 阻塞 0 项/)
  assert.equal(count(text,'共同待核对'),1)
  assert.match(text,/共同待核对 · 待拍板、阻塞/)
  assert.doesNotMatch(text,/batch-key|check-key|local-same|alias-|same-id/)
  const next=report({},{projects:projects.slice(1)}).text
  assert.match(next,/项目交付 4 项/)
  assert.doesNotMatch(next,/项目 1|项目 2|同一事项列出/)
})

test('过去日期只改变事件范围，当前风险以同一目标优先级归类，主子活动只用运行数',()=>{
  const snapshot={
    stages:[stage('prior','往期交付','2026-11-05'),stage('today','今天完成')],
    tasks:[{id:'t1',name:'待核对款式',status:'working'},{id:'t2',name:'继续打版',status:'working'}],
    alerts:[
      {op:'task',id:'t1',kind:'blocked'},{op:'task',id:'t1',kind:'decision'},{op:'task',id:'t1',kind:'decision'},
      {op:'agent',id:'a1',kind:'failed'},{op:'agent',id:'a1',kind:'overdue'},
      {op:'tree',id:'w1',kind:'behind',tone:'warn'},{op:'tree',id:'w2',kind:'dirty',tone:'neutral'},
      {op:'task',id:'t3',kind:'waiting'}
    ]
  }
  const activity={bots:5,workingBots:2,main:3,children:4,mainRecords:77,childRecords:88,delivered:99}
  const {text}=report(snapshot,{date:'2026-11-05',activity})
  assert.match(text,/项目交付 1 项/)
  assert.match(text,/往期交付/)
  assert.doesNotMatch(text,/今天完成|77|88|99|dirty/)
  assert.match(text,/待决定 1 项 · 阻塞 1 项 · 风险 2 项/)
  assert.match(text,/当前工作与待办[\s\S]*Bot 5 个 · 工作中 2 个 · 运行中主会话 3 个 · 运行中原生子级 4 个/)
  assert.equal(count(text,'待核对款式'),1)
  assert.match(text,/待核对款式 · 阻塞、待拍板/)
  assert.match(text,/会话 · 失败、逾期/)
  assert.match(text,/继续打版/)
})

test('读取不全时按项目和已知来源标范围，不拿其他项目补数，不把未读当作零',()=>{
  const projects=[
    project({stages:[stage('a','已知交付')]}),
    project({tasks:[{id:'t1',name:'已知工作',created:date}],modules:{
      agents:{ok:true,partial:true,error:'私密诊断'},orchestration:{ok:false},unknown:{ok:false}
    }},'秋季企划','b'),
    {projectId:'c',projectName:'冬季企划',snapshot:null,partial:true,error:'私密错误'},
    project({project:{id:'other'},stages:[stage('d','不应读取')]},'夏季企划','d')
  ]
  const {text,partial}=report({},{projects})
  assert.equal(partial,true)
  assert.match(text,/已读取 2 个项目/)
  assert.match(text,/读取失败 · .*冬季企划.*夏季企划/)
  assert.match(text,/读取不全 · .*秋季企划.*会话、派发与决定/)
  assert.match(text,/已知合计 · 本期工作 1 项 · 项目交付 1 项/)
  assert.match(text,/已知交付/)
  assert.match(text,/已知工作/)
  assert.doesNotMatch(text,/暂无记录|0 项|不应读取|私密|unknown/)
  assert.equal(report({},{partial:true}).partial,true)
  assert.equal(report({partial:true}).partial,true)
  assert.equal(report({degraded:true}).partial,true)
  assert.equal(report({},{projects:[{...project(),partial:true}]}).partial,true)
  assert.equal(report({},{projects:[{...project(),error:'不可读'}]}).partial,true)
  assert.equal(report({alerts:undefined}).partial,true)
  assert.equal(report({tasks:[{name:'缺标识的任务'}]}).partial,true)
})

test('全失败、未选项目和完整空快照有区别',()=>{
  for(const projects of [[],[{projectId:'empty',projectName:'空白企划',snapshot:null}]]){
    const {text,partial}=report({},{projects})
    assert.equal(partial,true)
    assert.match(text,/无可用项目快照，无法统计/)
    assert.doesNotMatch(text,/0 项|暂无记录/)
  }
  const {text,partial}=report({})
  assert.equal(partial,false)
  assert.match(text,/暂无记录/)
  assert.match(text,/待决定 0 项 · 阻塞 0 项 · 风险 0 项/)
})

test('只读白名单，任意正文、提示和报错不可混入，外部标题中的路径、标识、凭据和 Markdown 一并挡住',()=>{
  const privateLabels=[
    '隐私 C:\\hidden\\sample','隐私 /home/member/work','隐私 \\\\host\\share','隐私 ../local','隐私 ~/folder',
    '隐私 https://invalid.example','隐私 www.example.com','隐私 secret','隐私 密码 ABC','隐私 Bearer abcd',
    '隐私 sk-sample','隐私 ghp_example','隐私 api-key dummy','隐私 TOKEN','隐私 uid-abc','隐私 密钥样例',
    '隐私 task_danger','隐私 task-abc','隐私 bot-group-member-xyz','隐私 ctx_at','隐私 62f38a21-9f90-46f7-9022-7eb042520789',
    '隐私 <img onerror>','隐私｜新列','隐私\n# 新标题','隐私 [链接](url)','隐私 \u202E倒序','隐私 • 附件','隐私 abcdef012345',
    '隐私 keyFromBatch','隐私 rawProjectId','隐私 Basic c2FtcGxl','隐私 工作标题 · rawTaskId','隐私 &amp;'
  ]
  const never=()=>assert.fail('不该读取正文')
  const task={id:'rawTaskId',name:privateLabels.at(-2),created:date,get result(){return never()},status:'working'}
  const stages=privateLabels.map((name,i)=>({...stage('record-'+i,name),recordKey:name.includes('keyFromBatch')?'keyFromBatch':undefined}))
  const safe={...stage('record-9999','补齐发货清单'),origin:'隐私来源',get outcome(){return never()},get detail(){return never()}}
  const snapshot={
    project:{id:'rawProjectId',path:'/home/hidden'},stages:[...stages,safe],tasks:[task],
    get chats(){return never()},get agents(){return never()},get gates(){return never()},get warnings(){return never()},
    get items(){return never()},get links(){return never()},get trees(){return never()},
    alerts:[
      {op:'task',id:'rawTaskId',kind:'decision',get summary(){return never()}},
      {op:'agent',id:'rawAgentId',kind:'隐私故障',summary:'隐私调试原文'},
      {op:'tree',id:'C:/hidden',kind:'behind',summary:'隐私分支'},
      {op:'stage',id:'absent',kind:'attention',name:'隐私旁路',summary:'隐私事项'}
    ]
  }
  const projects=[{snapshot,projectName:'隐私 C:/hidden',projectId:'rawProjectId'}]
  const {text}=report({},{projects,activity:{bots:1,workingBots:0,main:'隐私',children:3}})
  assert.match(text,/补齐发货清单/)
  assert.match(text,/标题已隐藏/)
  assert.match(text,/待拍板/)
  assert.doesNotMatch(text,/隐私|hidden|keyFromBatch|rawProjectId|rawTaskId|rawAgentId|record-|absent|abc|example|Bearer|label|token|uid-/i)
})

test('日期、周期、生成时刻和项目列表的非法输入不能生成有效预览',()=>{
  for(const date of ['','0000-01-01','2026-02-29','2026-12-31T01:00:00','2027-13-01','12/29/2026',null]){
    assert.throws(()=>report({},{date}),RangeError)
  }
  assert.throws(()=>report({},{period:'month'}),RangeError)
  assert.throws(()=>report({},{now:NaN}),RangeError)
  assert.throws(()=>report({},{projects:null}),TypeError)
  assert.match(report({},{date:'2024-02-29'}).text,/项目日报 · 2024-02-29/)
})
