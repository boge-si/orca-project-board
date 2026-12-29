// 在 panel.js 前加载。输入为选中的同批原始 projects，period 为 day 或 week，
// date 为本地 YYYY-MM-DD，now 为统一的毫秒时刻或 Date。可选 partial 来自整批，
// activity 只接受同一范围 BoardData.build({projects,now}).summary 的当前计数。
// build(input) 和 createPreview().generate(input) 都返回 {text,partial}。
// 接线及失效规则见 tests/board81-report-wiring.test.mjs。
;(()=>{
'use strict'

function build(input){
  const period=reportPeriod(input)
  const scope=readScope(input)
  const rows=collect(scope,period)
  const text=markdown(scope,period,rows,input.activity)
  return {text,partial:scope.partial}
}

function createPreview(writeText=text=>globalThis.navigator.clipboard.writeText(text)){
  let current=null
  const invalidate=()=>{current=null}
  const stale={ok:false,stale:true,message:'预览已失效，请重新生成。'}
  function generate(input){
    invalidate()
    current=Object.freeze(build(input))
    return current
  }
  async function copy(preview){
    // 只认此次生成的对象，切回相同项目、日期或相同文字也不能复用旧预览。
    if(!current||preview!==current)return stale
    try{
      await writeText(preview.text)
      return current===preview?{ok:true,stale:false,message:'已复制 Markdown。'}:stale
    }catch{
      return current===preview?{ok:false,stale:false,message:'无法访问剪贴板，请选中预览文本手动复制。'}:stale
    }
  }
  return {generate,invalidate,copy}
}

const two=n=>String(n).padStart(2,'0')
const day=d=>[String(d.getFullYear()).padStart(4,'0'),two(d.getMonth()+1),two(d.getDate())].join('-')
function validDay(value){
  if(typeof value!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(value)||value.startsWith('0000'))return false
  const d=new Date(value+'T00:00:00Z')
  return Number.isFinite(d.getTime())&&d.toISOString().slice(0,10)===value
}

// 独立面板脚本，日期口径与 src/core.ts 的 parseTimestampMs 一致。
function timestamp(raw){
  if(typeof raw==='number')return Number.isSafeInteger(raw)&&raw>0&&raw<=8640000000000000?raw:0
  if(typeof raw!=='string')return 0
  const m=raw.match(/^(\d{4}-\d{2}-\d{2})(?:([ T])(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d(?:\.\d+)?)?(Z|[+-]\d{2}:?\d{2})?)?$/)
  if(!m||!validDay(m[1]))return 0
  if(!m[2])raw+='T00:00:00'
  else if(m[2]===' ')raw=raw.replace(' ','T')+(m[3]?'':'Z')
  return Date.parse(raw)||0
}

function shift(d,days){
  const next=new Date(d)
  next.setDate(next.getDate()+days)
  next.setHours(0,0,0,0)
  return next
}

function reportPeriod({period,date,now=Date.now()}){
  if(!validDay(date)||!['day','week'].includes(period))throw RangeError('请选择有效的日期和报表周期。')
  const when=new Date(typeof now==='string'?timestamp(now):now)
  if(!Number.isFinite(+when)||!+when)throw RangeError('报表生成时间无效。')
  const selected=new Date(date+'T00:00:00')
  const week=period==='week'
  const start=week?shift(selected,-((selected.getDay()+6)%7)):selected
  const end=shift(start,week?7:1)
  const title=week?'项目周报 · '+day(start)+' 至 '+day(shift(start,6)):'项目日报 · '+date
  return {title,asOf:day(when)+' '+two(when.getHours())+':'+two(when.getMinutes()),
    includes:ms=>ms!==0&&ms>=start&&ms<end&&ms<=when}
}

const key=value=>typeof value==='string'&&value.trim()!==''
const list=value=>Array.isArray(value)?value:[]

// 仅项目名和工作标题可进入正文。整段舍弃可疑名称，避免截断凭据或拼出 Markdown 链接。
function label(raw,ids){
  if(!key(raw))return ''
  const s=raw.trim()
  if(!/^[\p{L}\p{N} ，、。·（）()：！？+.,—–-]{1,96}$/u.test(s))return ''
  if(ids.has(s)||s.match(/[a-z0-9-]+/gi)?.some(token=>ids.has(token)))return ''
  if(/token|secret|passw(?:or)?d|passphrase|pwd|cookie|bearer|basic +[a-z0-9]{6}|auth|credential|api[ -]*key|(?:access|private)[ -]*key|密码|密钥|口令|令牌|私钥|凭据|凭证|验证码|sk-|glpat-|xox[baprs]-|ssh-|AKIA/i.test(s))return ''
  if(/(?:^|[^a-z0-9-])(?:bot|task|dispatch|agent|run|session|record|item|project|repo|observed|link|worker|ctx|uid|id)-[a-z0-9]|[a-f0-9]{8}|[a-z0-9]{18}|[a-z0-9-]\.[a-z]{2,}|traceback|stack trace/i.test(s))return ''
  return s
}

const modules={worktrees:'工作区',agents:'会话',orchestration:'派发与决定',bots:'成员与事项',git:'版本状态',history:'历史',sharing:'共享'}
function readScope({projects,partial=false}){
  if(!Array.isArray(projects))throw TypeError('缺少项目列表。')
  const seen=new Set(),ids=new Set(),selected=[]
  for(const p of projects){
    const id=p?.projectId,s=p?.snapshot
    if(seen.has(id))continue
    if(key(id))seen.add(id)
    const row={id,name:p?.projectName}
    selected.push(row)
    ids.add(id)
    if(!key(id)||!s||(s.project?.id!=null&&s.project.id!==id))continue
    if(!Array.isArray(s.stages)&&!Array.isArray(s.tasks)&&!Array.isArray(s.alerts))continue
    // 一个标题也可能引用另一条记录的标识，先收齐同批标识再生成文字。
    for(const field of ['stages','tasks','alerts']){
      row[field]=list(s[field]).filter(r=>key(r?.id))
      if(row[field].length!==s[field]?.length)row.partial=true
      for(const r of row[field]){
        ids.add(r.id)
        if(field==='stages'&&key(r.recordKey))ids.add(r.recordKey)
      }
    }
    const unavailable=Object.keys(modules).filter(k=>s.modules?.[k]&&(!s.modules[k].ok||s.modules[k].partial))
    row.missing=unavailable.map(k=>modules[k]).join('、')
    row.partial=!!(row.partial||p.partial||p.error||s.partial||s.degraded||s.layoutCorrupt||s.coverage?.partial||row.missing)
  }
  const rows=[],failed=[],limited=[]
  for(const [index,row] of selected.entries()){
    const name=label(row.name,ids)
    row.title=selected.length===1&&name?name:'项目 '+(index+1)+(name?'（'+name+'）':'')
    if(!row.stages){failed.push(row.title);continue}
    if(row.partial)limited.push(row.title+(row.missing?' · '+row.missing:''))
    rows.push(row)
  }
  return {projects:rows,failed,limited,ids,partial:!!(partial||!rows.length||failed.length||limited.length)}
}

const done=state=>['completed','done','succeeded','success'].includes(state)
const active=state=>['working','running','dispatched','active','in_progress','live'].includes(state)
const types={stage:'事项',task:'派发任务',agent:'会话',tree:'工作区'}

function collect({projects,ids},period){
  const records=new Map()
  for(const {title,stages,tasks,alerts,id} of projects){
    const targets=new Map()
    function target(op,source){
      const local=JSON.stringify([id,op,source.id])
      if(targets.has(local))return targets.get(local)
      // recordKey 只在本批内证明跨项目同源。常规事项标识、分组、任务和会话均留在项目内。
      const localStage=op==='stage'&&(source.editable||source.id.startsWith('local-'))
      const shared=op==='stage'&&!localStage&&key(source.recordKey)
      const identity=shared?JSON.stringify([op,source.recordKey]):local
      let row=records.get(identity)
      if(!row){
        const type=localStage?'本地里程碑':types[op]
        const name=key(source.name)?label(source.name,ids)||'标题已隐藏':''
        row={title:type+(name?' · '+name:''),projects:new Set(),events:new Map(),reasons:new Set()}
        records.set(identity,row)
      }
      row.projects.add(title)
      targets.set(local,row)
      return row
    }
    for(const s of stages)readEvents(target('stage',s),s,true,period)
    for(const t of tasks)readEvents(target('task',t),t,false,period)
    for(const a of alerts){
      if(!Object.hasOwn(types,a.op))continue
      if(a.op==='tree'&&(a.tone==='neutral'||['dirty','unmerged','ahead','idle_24h'].includes(a.kind)))continue
      target(a.op,{id:a.id}).reasons.add(a.kind)
    }
  }
  return [...records.values()]
}

function readEvents(row,source,stage,period){
  const state=stage?source.state:source.status
  const accepted=stage&&source.accepted===true
  const closed=stage&&state==='closed'
  const finished=timestamp(source.finished),created=timestamp(source.created)
  const complete=closed||done(state)||(stage&&source.completed===true)||(accepted&&!!finished)
  if(active(state)&&!accepted&&!complete)row.active=true
  if(period.includes(created)&&(!finished||created<=finished))row.events.set('创建',created)
  if(complete&&period.includes(finished)){
    row.events.set(closed?'关闭':'完成',finished)
    if(stage)row.delivered=true
  }
  if(complete&&!finished&&!(source.editable&&accepted&&!source.completed))row.undated=true
  if(accepted){
    const at=timestamp(source.acceptedAt)
    if(period.includes(at)){
      row.events.set('验收',at)
      row.delivered=true
    }
    if(!at)row.undated=true
  }
}

// 与面板 pending 的优先级一致。同一目标只占一个待办名额，保留其他已知原因。
const decisions=['needs_you','needs-you','decision','approval_needed','permission','input_required']
const blockers=['blocked','failure','failed','error','interrupted','overdue','timeout','stalled','conflict','rate_limited']
const reasons=new Map(Object.entries({
  needs_you:'待处理','needs-you':'待处理',decision:'待拍板',approval_needed:'待授权',permission:'待授权',input_required:'待补充',
  blocked:'阻塞',failure:'失败',failed:'失败',error:'出错',interrupted:'中断',overdue:'逾期',timeout:'超时',stalled:'停滞',
  conflict:'冲突',rate_limited:'受限',waiting:'等待中',behind:'落后上游',stale:'失联',review_required:'待复核'
}))

function sections(rows){
  const groups={work:[],delivered:[],active:[],decision:[],blocked:[],risk:[]}
  for(const row of rows){
    const line='- 【'+[...row.projects].join('、')+'】'+row.title
    if(row.events.size){
      const events=[...row.events].sort((a,b)=>a[1]-b[1]).map(([label,ms])=>day(new Date(ms))+' '+label)
      groups[row.delivered?'delivered':'work'].push(line+' · '+events.join('、'))
    }
    if(row.reasons.size){
      const bucket=decisions.some(k=>row.reasons.has(k))?'decision':blockers.some(k=>row.reasons.has(k))?'blocked':'risk'
      const labels=new Set([...row.reasons].map(k=>reasons.get(k)||'需关注'))
      groups[bucket].push(line+' · '+[...labels].join('、'))
    }else if(row.active)groups.active.push(line)
  }
  return groups
}

function markdown(scope,period,rows,activity){
  const {projects,limited,failed,partial}=scope
  const lines=['# '+period.title,'','本地时间 · 生成于 '+period.asOf,'']
  if(projects.length)lines.push('已读取 '+projects.length+' 个项目 · '+projects.map(p=>p.title).join('、'))
  if(partial)lines.push('','> 部分数据未能读取，仅汇总已知记录。未读部分仍需核实。')
  if(failed.length)lines.push('> 读取失败 · '+failed.join('、'))
  if(limited.length)lines.push('> 读取不全 · '+limited.join('、'))
  if(!projects.length)return [...lines,'','已知合计 · 无可用项目快照，无法统计。'].join('\n')
  const groups=sections(rows)
  const count=n=>partial&&!n?'待核实':n+' 项'
  const names={work:'本期工作',delivered:'项目交付',active:'其他进行中工作',decision:'待决定',blocked:'阻塞',risk:'风险'}
  lines.push('',(partial?'已知合计':'合计')+' · '+Object.keys(names).map(k=>names[k]+' '+count(groups[k].length)).join(' · '))
  if(rows.some(r=>r.projects.size>1))lines.push('','同一事项列出全部归属项目，每栏只计一次。')
  lines.push('','## 本期记录','','按创建、完成、关闭或验收日期统计。派发任务完成单列为工作，不代表项目验收或发布。')
  const missing=rows.filter(r=>r.undated).length
  if(missing)lines.push('','已读范围内有 '+missing+' 项的完成、关闭或验收时间未记录，缺少日期的事件未计入本期。')
  function section(k){
    const group=groups[k]
    lines.push('','### '+names[k]+'（'+count(group.length)+'）','')
    if(group.length)for(const line of group)lines.push(line)
    else lines.push(partial?'已读部分未见记录，其他来源待核实。':'暂无记录。')
  }
  section('work')
  section('delivered')
  lines.push('','## 当前工作与待办','','按生成时的快照列示，不回推所选日期的状态。同一目标按待决定、阻塞、风险的顺序归类。')
  if(['bots','workingBots','main','children'].every(k=>Number.isSafeInteger(activity?.[k])&&activity[k]>=0)){
    const number=n=>partial&&!n?'待核实':n+' 个'
    lines.push('','当前已知 · Bot '+number(activity.bots)+' · 工作中 '+number(activity.workingBots)+' · 运行中主会话 '+number(activity.main)+' · 运行中原生子级 '+number(activity.children))
  }
  if(Number.isSafeInteger(activity?.dispatchDone)&&Number.isSafeInteger(activity.dispatchTotal)&&
      activity.dispatchDone>=0&&activity.dispatchDone<=activity.dispatchTotal&&activity.dispatchTotal>0){
    lines.push('','当前已知 · 派发任务完成 '+activity.dispatchDone+' / '+activity.dispatchTotal+' · 按项目及任务去重')
  }
  section('decision')
  section('blocked')
  section('risk')
  section('active')
  return lines.join('\n')
}

globalThis.BoardReport=Object.freeze({build,createPreview})
})()
