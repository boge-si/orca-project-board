'use strict'
const el = id => document.getElementById(id)
const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[c])
const names = {home:'总览',agent:'智能体协作',task:'任务与交付',tree:'分支与工作树'}
const moduleNames = {worktrees:'工作区',agents:'智能体',orchestration:'编排',bots:'机器人',git:'Git',sharing:'共享存储'}
const symbols = {
  home:'M3 3h7v7H3z M14 3h7v7h-7z M3 14h7v7H3z M14 14h7v7h-7z',
  stage:'M5 22V3c5-4 9 4 15 0v11c-6 4-10-4-15 0',
  task:'M10 5h11M10 12h11M10 19h11M2 4l2 2 3-4M2 11l2 2 3-4M2 18l2 2 3-4',
  agent:'M5 7h14q2 0 2 2v9q0 2-2 2H5q-2 0-2-2V9q0-2 2-2zM12 3v4M10 3h4M8 12v3m8-3v3',
  tree:'M6 3v12M6 15a3 3 0 1 1 0 6 3 3 0 1 1 0-6M18 3a3 3 0 1 1 0 6 3 3 0 1 1 0-6M18 9q0 6-6 6t-6 3',
  todo:'M3 13l3-9h12l3 9v7H3zM3 13h5l2 3h4l2-3h5',
  refresh:'M3 11a9 9 0 0 1 15-6l3 3m0-6v6h-6m6 5a9 9 0 0 1-15 6l-3-3m0 6v-6h6',
  down:'M6 9l6 6 6-6',right:'M9 5l7 7-7 7',up:'M6 15l6-6 6 6',close:'M5 5l14 14M5 19L19 5',
  check:'M4 12l5 5L20 6',plus:'M5 12h14M12 5v14',search:'M10 3a7 7 0 1 1 0 14 7 7 0 1 1 0-14M15 15l6 6',
  edit:'M4 16L16 4l4 4L8 20l-5 1zM13 7l4 4',clock:'M12 2a10 10 0 1 1 0 20 10 10 0 1 1 0-20M12 6v6l4 2',
  alert:'M12 3L2 21h20L12 3zM12 10v4m0 3v.3',pulse:'M2 12h5l3-8 4 16 3-8h5',
  link:'M10 13a5 5 0 0 0 7 .1l3-3a5 5 0 0 0-7-7l-2 2M14 11a5 5 0 0 0-7-.1l-3 3a5 5 0 1 0 7 7l2-2',
  expand:'M3 9V4h5m8 0h5v5M3 15v5h5m8 0h5v-5',
  collapse:'M3 9h6V3m6 0v6h6M3 15h6v6m6 0v-6h6',
  pane:'M5 4h14a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2zm10 0v16',
  report:'M6 3h8l5 5v13H5V3zm8 0v5h5M9 12h6m-6 4h5',
  settings:'M4 7h9m4 0h3M4 17h3m4 0h9M17 7a2 2 0 1 1-4 0 2 2 0 1 1 4 0M11 17a2 2 0 1 1-4 0 2 2 0 1 1 4 0'
}
const icon = key => '<svg class="ck-icon" aria-hidden="true" viewBox="0 0 24 24"><path d="'+symbols[key]+'"/></svg>'
const labels = {working:'工作中',dispatched:'已派发',blocked:'阻塞',waiting:'等待中',needs_you:'待你处理',
  'needs-you':'待你处理',permission:'等待授权',ready:'就绪',pending:'待处理',planned:'计划中',
  active:'活跃',inactive:'闲置',running:'执行中',in_progress:'进行中',done:'已完成',completed:'已完成',
  succeeded:'成功',failed:'失败',canceled:'已取消',cancelled:'已取消',skipped:'跳过',unknown:'未知',
  stopped:'已停止',idle:'空闲',local:'本地整理',accepted:'已验收',closed:'已关闭',unconfirmed:'未确认',
  interrupted:'已中断',paused:'已暂停',live:'在线',exited:'已退出',stale:'失联',failure:'失败',success:'成功',
  cancellation:'已取消',interruption:'已中断',approval_needed:'待授权',root_completion:'已完成'}
const gateLabels={...labels,open:'待拍板',resolved:'已处理',accepted:'已接受',approved:'已批准',rejected:'已拒绝'}
const good = s => ['completed','done','succeeded','success'].includes(s)
const busy = s => ['working','running','dispatched','active','in_progress','live'].includes(s)
const need = s => ['needs_you','needs-you','permission','blocked','waiting','failed','interrupted','failure'].includes(s)
const isKnownState = s => Boolean(s && Object.prototype.hasOwnProperty.call(labels,s))
const color = s => good(s)||s==='accepted'?'ok':busy(s)?'live':need(s)?'warn':'neutral'
const stateCue = s => {
  if(good(s)||s==='accepted') return '✓'
  if(busy(s)) return '●'
  if(s==='failed'||s==='interrupted'||s==='failure') return '✕'
  if(need(s)) return '▲'
  if(!isKnownState(s)||s==='unknown') return '?'
  return '○'
}
const stateText = s => isKnownState(s)?labels[s]:'待核实'
const badge = s => '<span class="badge '+color(s)+'"><span class="cue" aria-hidden="true">'+stateCue(s)+'</span>'+esc(stateText(s))+'</span>'
const attr = (op,id='') => ' type="button" data-op="'+op+'" data-id="'+esc(routeKey(id))+'"'
const btn = (op,id,label,cls='link') => '<button class="'+cls+'"'+attr(op,id)+'>'+label+'</button>'
const small = (op,id,symbol,title) => '<button class="square" aria-label="'+esc(title)+'" title="'+esc(title)+'"'+attr(op,id)+'>'+icon(symbol)+'</button>'
const title = (name,extra='',avatar='') => '<div class="section-title"><h2'+(avatar?' class="coord-title"':'')+'>'+avatar+esc(name)+'</h2>'+extra+'</div>'
const hint = str => '<p class="hint">'+esc(str)+'</p>'
const empty = (message,symbol='check',extra='') => '<div class="empty">'+icon(symbol)+'<span>'+esc(message)+'</span>'+extra+'</div>'
const num = n => n == null?'—':n.toLocaleString('zh-CN')
const pct = (n,d) => d?Math.round(n/d*100):0
const time = n => n?new Date(n).toLocaleTimeString('zh-CN',{hour12:false}):'未记录'
const two=n=>String(n).padStart(2,'0')
const localDay=d=>Date.UTC(d.getFullYear(),d.getMonth(),d.getDate())
const fullDay=d=>d.getFullYear()+'/'+two(d.getMonth()+1)+'/'+two(d.getDate())
const hm=d=>two(d.getHours())+':'+two(d.getMinutes())
const fullTime=d=>fullDay(d)+' '+hm(d)+':'+two(d.getSeconds())
function calendarDay(value){
  if(typeof value!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(value)||value.startsWith('0000'))return ''
  const d=new Date(value+'T00:00:00Z')
  return Number.isFinite(d.getTime())&&d.toISOString().slice(0,10)===value?value:''
}
// The panel runs as a standalone script. Keep the time contract in sync with src/core.ts.
function parseIsoMs(raw){
  if(typeof raw!=='string'||!raw)return 0
  const m=raw.match(/^(\d{4}-\d{2}-\d{2})(?:([ T])(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d(?:\.\d+)?)?(Z|[+-]\d{2}:?\d{2})?)?$/)
  if(!m||!calendarDay(m[1]))return 0
  // Only the space-separated SQLite form defaults to UTC. Unzoned ISO T stays local.
  if(!m[2])raw+='T00:00:00'
  else if(m[2]===' ')raw=raw.replace(' ','T')+(m[3]?'':'Z')
  const ms=Date.parse(raw)
  return Number.isFinite(ms)?ms:0
}
function eventDate(value){
  const ms=typeof value==='string'?parseIsoMs(value):value
  if(!Number.isFinite(ms)||!ms)return null
  const d=new Date(ms)
  return Number.isFinite(d.getTime())?d:null
}
function dayLabel(d,now=new Date()){
  const diff=localDay(now)-localDay(d)
  if(!diff)return '今天'
  if(diff===86400000)return '昨天'
  return d.getFullYear()===now.getFullYear()?two(d.getMonth()+1)+'/'+two(d.getDate()):fullDay(d)
}
function updateTime(value,detail=false){
  const d=eventDate(value)
  if(!d)return '未记录'
  return '<time title="'+fullTime(d)+'" datetime="'+d.toISOString()+'"><span data-day="'+d.getTime()+'">'+
    dayLabel(d)+'</span> '+hm(d)+'</time>'+(detail?'<small>'+fullTime(d)+'</small>':'')
}
function dueLabel(day,now=new Date()){
  const diff=day-localDay(now)
  return diff<0?'已逾期':diff===0?'今天截止':diff===86400000?'明天截止':'距截止 '+(diff/86400000)+' 天'
}
function dueTone(day,now=new Date()){
  const diff=day-localDay(now)
  return diff<0?'late':diff<=86400000?'soon':'later'
}
function deadline(row,detail=false,showCue=true){
  const due=calendarDay(row.due)
  if(!due)return ''
  const active=showCue&&!stageDone(row)&&!['accepted','canceled','cancelled'].includes(row.state)
  // Use the calendar components directly for local-day comparisons, not an instant in the user's zone.
  const day=Date.parse(due+'T00:00:00Z')
  const cue=active?'<span class="due-badge" data-tone="'+dueTone(day)+'" data-due="'+day+'">'+dueLabel(day)+'</span>':''
  const original=calendarDay(row.originalDue)
  const prior=original&&original<due?'已延期 · 原定 '+original+' → ':''
  if(detail)return (prior?field('原计划',original):'')+line(prior?'已延期至':'计划截止','<time>'+due+'</time>'+cue)
  return '<span class="deadline"><span class="due-line">'+prior+'截止 <time>'+due+'</time></span>'+cue+'</span>'
}
function eventsFor(row){
  const state=row.status||row.state
  const events=[['创建',eventDate(row.created)]]
  const finished=eventDate(row.finished)
  const accepted=eventDate(row.acceptedAt)
  const updated=eventDate(row.updated)
  if(!finished&&good(state)&&!row.editable)events.push(['完成',null])
  if(finished)events.push([good(state)?'完成':state==='closed'?'关闭':state==='canceled'||state==='cancelled'?'取消':'结束',finished])
  if(accepted&&row.accepted)events.push(['验收',accepted])
  if(updated&&events.every(([,d])=>!d||+d!==+updated))events.push(['更新',updated])
  return events
}
function timeline(row,showCue=true){
  const events=eventsFor(row)
  const stamps=events.map(([action,d],i)=>{
    if(!d)return '<span class="no-date">'+action+'时间未记录</span>'
    const same=i>0&&events[i-1][1]&&localDay(events[i-1][1])===localDay(d)
    return '<time title="'+fullTime(d)+'" datetime="'+d.toISOString()+'">'+
      (same?'':'<span data-day="'+d.getTime()+'">'+dayLabel(d)+'</span> ')+hm(d)+' '+action+'</time>'
  })
  return '<span class="event-line">'+stamps.join('<span aria-hidden="true">·</span>')+'</span>'+
    deadline(row,false,showCue)
}
function eventDetails(row,stage=false){
  const events=eventsFor(row)
  const rows=events.map(([action,d])=>field(stage&&action==='完成'?'实际完成':action+'时间',d?fullTime(d):'未记录'))
  if(stage){
    rows.push(deadline(row,true)||field('计划截止','未记录'))
    if(!events.some(([action])=>action==='完成'))rows.push(field('实际完成','未记录'))
    if(!events.some(([action])=>action==='验收'))rows.push(field('验收',row.accepted?'已验收，时间未记录':awaiting(row)?'待验收':'未记录'))
  }
  return '<dl class="event-detail">'+rows.join('')+'</dl>'
}
function lastEvent(row){
  return Math.max(...eventsFor(row).map(([,d])=>d?d.getTime():0))
}
function refreshCalendar(){
  if(data&&page==='home'&&overviewDay!==localDay(new Date()))render()
  const now=new Date()
  if(page==='task'&&data&&el('rows')&&(dates.range!=='all'||/今天|昨天/.test(query))){
    const saved=capturePosition()
    updateRows()
    restorePosition(saved)
  }
  for(const span of document.querySelectorAll('[data-day]')){
    const label=dayLabel(new Date(+span.dataset.day),now)
    if(label!==span.textContent)span.textContent=label
  }
  for(const span of document.querySelectorAll('[data-due]')){
    const label=dueLabel(+span.dataset.due,now)
    span.dataset.tone=dueTone(+span.dataset.due,now)
    if(label!==span.textContent)span.textContent=label
  }
}
const word = parts => parts.filter(Boolean).map(esc).join(' · ')
const countDone = tasks => tasks.filter(t=>t&&good(t.status)).length
const api = (method,payload={}) => window.orca.plugin.request(method,payload,{timeoutMs:60000})
function cssEscapeAttr(val){
  return String(val??'').replace(/\\/g,'\\\\').replace(/"/g,'\\"')
}

let data=null, page='home', query='', filter='all', seq=0, projectsSeq=0, refreshing=false, alertText='', modalTrail=[]
let activeProjectId='', lastSuccessAt=0, pendingRefresh=false, dirtyEdit=false
const foldState=new Map()
const foldAttr=(key,initial=false)=>' data-fold="'+esc(key)+'"'+((foldState.get(key)??initial)?' open':'')
const view=el('view'), sheet=el('sheet'), project=el('project')
const taskById=id=>data?.tasks.find(t=>t.id===id)
const stageById=id=>data?.stages.find(s=>s.id===id)
let lastFocusSelector=null,lastFocusElement=null,sortStages=false
let team=null,teamState={},branchState={},treeTarget='',deliveryRange='today',overviewDay=0
let allProjectsId='',portfolio=null,returnToPortfolio=null,report=null
const reportPreview=window.BoardReport?.createPreview()
const isPortfolio=()=>Boolean(allProjectsId&&activeProjectId===allProjectsId)
const known=(value,partial)=>partial&&!value?'—':num(value)

// 组合标识只留在内存中，刷新、焦点恢复和项目切换都用同一份映射。
const refs=new Map(),keys=new Map()
function routeKey(id){
  if(!id||/^[\w.-]+$/.test(id))return id
  if(!keys.has(id)){
    const key='@'+keys.size
    keys.set(id,key)
    refs.set(key,id)
  }
  return keys.get(id)
}
const routeId=value=>refs.get(value)??value
const selectedProject=()=>routeId(project.value)
const sensitive=/(?:[a-z]:[\\/]|\\\\|file:\/\/|(?:^|[\s（“"'，：])(?:~|\.\.)?\/[^\s/]|::|orca_session_id:)/i
const label=value=>sensitive.test(value)?'已隐藏敏感信息':value

const avatarRequests=new Map(), avatarThumbs=new Map()
const avatarMessages={
  home:'没有找到对应的本机 Bot 目录，请核对所在设备和账户。',
  config:'部分 Bot 配置不可用，无法核对头像归属。',
  ambiguous:'有多个目录对应同一 Bot，已避免显示错误头像。',
  source:'当前头像来源不受支持，使用通用图标。',
  missing:'本机未找到头像文件，请检查 Bot 的头像是否已同步。',
  file:'头像文件不可用，请核对 Bot 的本机头像。',
  access:'无法读取本机头像，请检查目录和文件读取权限。',
  size:'头像文件超过 2 MB，暂时无法显示。',
  format:'头像文件格式异常或不完整，无法读取。',
  changed:'头像版本与配置不一致，请稍后刷新看板。',
  request:'未能取得头像，请刷新看板后重试。',
  decode:'已收到头像，但图片无法显示，请刷新后重试。'
}
async function avatarThumbnail(botId){
  const cached=avatarThumbs.get(botId)
  const first=await api('avatar',cached?{botId,known:cached.version}:{botId})
  // A panel already open during an upgrade can still receive the earlier worker's reply.
  if(typeof first==='string'&&first.startsWith('data:image/png;base64,'))return {src:first}
  if(first?.unchanged&&cached?.version===first.version&&cached)return cached
  // Offline and older bridges can return no information about an avatar.
  if(first==null)return {}
  if(first?.reason)return {reason:first.reason}
  if(!first.data)return {}
  if(!Number.isInteger(first.parts)||first.parts<1||first.parts>5)return {reason:'request'}
  let encoded=first.data
  for(let part=1;part<first.parts;part++){
    const next=await api('avatar',{botId,part,version:first.version})
    if(next?.reason)return {reason:next.reason}
    if(!next?.data||next.parts!==first.parts)return {reason:'request'}
    if(next.version!==first.version)return {reason:'changed'}
    encoded+=next.data
  }
  try{
    const image=new Image()
    image.src='data:image/png;base64,'+encoded
    await image.decode()
    const canvas=document.createElement('canvas')
    canvas.width=canvas.height=Math.min(96,image.naturalWidth)
    const ctx=canvas.getContext('2d')
    ctx.imageSmoothingQuality='high'
    ctx.drawImage(image,0,0,canvas.width,canvas.height)
    return {src:canvas.toDataURL('image/png'),version:first.version}
  }catch{return {reason:'decode'}}
}

const avatarSlots=new Map(),botNames=new Map()
function avatar({botId,name,child=false,active=false,size=32}={},requestedSize=size){
  const px=Number.isFinite(requestedSize)?requestedSize:32
  const key=botId?routeKey('bot:'+botId):''
  if(key)avatarSlots.set(key,botId)
  const classes='ck-avatar'+(child?' is-child':'')+(active?' is-active':'')
  const initialName=botNames.get(botId)||(!child&&name)||''
  const first=Array.from(String(sensitive.test(initialName)?'':initialName).trim())[0]||''
  const variant=botId?Array.from(botId).reduce((n,c)=>n+c.codePointAt(0),0)%5:0
  return '<span class="'+classes+'" style="--ava:'+px+'px" aria-hidden="true"'+(key?' data-avatar="'+key+'"':'')+'>'+
    '<span class="ck-face tone-'+variant+'">'+icon('agent')+'<span class="ck-initial">'+esc(first)+'</span></span>'+
    (child?'<span class="ck-child">子</span>':'')+'</span>'
}
function avatarProblem(slot,reason){
  if(!slot.isConnected)return
  if(reason==='default'&&slot.querySelector('.ck-initial').textContent){
    slot.classList.add('initial')
    return
  }
  if(!Object.hasOwn(avatarMessages,reason))return
  const message=avatarMessages[reason]
  slot.title=message
  if(slot.closest('.dialog-top')){
    const note=sheet.querySelector('[data-avatar-note]')
    if(note){note.textContent=message;note.hidden=false}
  }
}
function loadAvatars(root){
  for(const slot of root.querySelectorAll('.ck-avatar[data-avatar]:not([data-requested])')){
    const id=avatarSlots.get(slot.dataset.avatar)
    if(!id)continue
    slot.dataset.requested=''
    if(!avatarRequests.has(id))avatarRequests.set(id,avatarThumbnail(id).catch(()=>({reason:'request'})))
    avatarRequests.get(id).then(result=>{
      if(!slot.isConnected)return
      if(!result.src){
        avatarThumbs.delete(id)
        return avatarProblem(slot,result.reason)
      }
      if(result.version&&!avatarThumbs.has(id)&&avatarThumbs.size>=32)avatarThumbs.delete(avatarThumbs.keys().next().value)
      if(result.version)avatarThumbs.set(id,result)
      displayAvatar(slot,id,result.src)
    })
  }
}
function displayAvatar(slot,id,src){
  const svg=slot.closest('foreignObject')
  const ns='http://www.w3.org/2000/svg'
  const image=svg?document.createElementNS(ns,'image'):new Image()
  const frame=svg?document.createElementNS(ns,'svg'):image
  frame.classList.add('ck-photo')
  image.onload=()=>slot.classList.add('loaded')
  image.onerror=()=>{
    frame.remove()
    if(!slot.isConnected)return
    avatarThumbs.delete(id)
    avatarProblem(slot,'decode')
  }
  if(svg){
    frame.setAttribute('viewBox','0 0 96 96')
    image.setAttribute('width','96')
    image.setAttribute('height','96')
    image.setAttribute('href',src)
    frame.append(image)
  }else{
    image.alt=''
    image.src=src
  }
  slot.querySelector('.ck-face').append(frame)
}
const stageFor=id=>data?.stages.find(s=>s.tasks.includes(id))
const unassigned=()=>data?data.tasks.filter(t=>!stageFor(t.id)):[]
function syncHeaderOffset(){
  const hdr=document.querySelector('header')
  if(!hdr) return
  const h=hdr.getBoundingClientRect().height
  const tall=h>window.innerHeight*.35
  hdr.classList.toggle('tall',tall)
  if(h>0) document.documentElement.style.setProperty('--header-h',tall?'0px':Math.ceil(h+4)+'px')
}


function numberedNames(rows,field,id){
  const count=new Map(),order=new Map()
  for(const r of rows)count.set(r[field],(count.get(r[field])||0)+1)
  return new Map(rows.map(r=>{
    const name=r[field]
    order.set(name,(order.get(name)||0)+1)
    return [r[id],count.get(name)>1?name+'（'+order.get(name)+'）':name]
  }))
}
function teamFor(snapshot,now){
  if(!snapshot||!window.BoardData.team)return null
  const group=BoardData.team(snapshot,now)
  for(const m of group.members)if(m.botId&&m.name)botNames.set(m.botId,m.name)
  return group
}
function projectStatus(row,snapshot){
  if(row.error)return ['暂不可读','warn']
  if(row.summary.decisions)return ['待拍板','warn']
  if(row.summary.main||row.summary.children||row.summary.workingBots||snapshot?.tasks?.some(t=>busy(t.status))||
    snapshot?.stages?.some(s=>busy(s.state)&&!stageDone(s)))return ['推进中','ok']
  if(row.summary.blocked)return ['有阻塞','warn']
  if(row.partial)return ['待核实','neutral']
  if(snapshot?.project?.status==='已稳定')return ['已稳定','neutral']
  return ['暂无运行','neutral']
}
function projectPhase(snapshot){
  if(snapshot?.project?.phase)return label(snapshot.project.phase)
  const running=snapshot?.stages?.filter(s=>busy(s.state)&&!stageDone(s))||[]
  if(running.length===1)return '进行中 · '+label(running[0].name)
  return running.length?running.length+' 项里程碑进行中':''
}
function tag(text,tone='neutral',dot=false){
  return '<span class="ck-tag ck-'+tone+'">'+(dot?'<i aria-hidden="true"></i>':'')+esc(text)+'</span>'
}
function branchTags(summary){
  const labels={merge:['待整合','accent'],clean:['可清理','teal'],review:['先核对','warn']}
  const tags=Object.entries(labels).map(([key,[name,tone]])=>summary?.[key]>0?tag(num(summary[key])+' '+name,tone):'').join('')
  if(tags)return tags
  if(summary?.actionable==null)return '<span>处置待核实</span>'
  return '<span>'+(summary.active?num(summary.active)+' 个作业中':'暂无待处置记录')+'</span>'
}
// 首页只读取轻量清单。曾打开的项目可以暂用带时间的详情，手动刷新或清单有变化时失效。
const treeReadings=new Map()
function rememberTrees(id,report){
  treeReadings.delete(id)
  if(report?.summary?.actionable==null)return
  const scope=report.online===false?'仅本地 Git 状态':report.partial?'远端清单不全':''
  const occupied=report.trees?.some(t=>!t.main&&t.action!=='active'&&team?.occupants(t.id).some(n=>n.active))
  const summary=occupied?{total:report.summary.total}:report.summary
  treeReadings.set(id,{summary,scope:occupied?'占用需核对':scope,at:Date.now()})
}
function recentTrees(id,summary,now){
  const last=treeReadings.get(id)
  if(!last||summary?.actionable!=null||summary?.total==null||summary.total!==last.summary.total||
    summary.active!==last.summary.active||now-last.at>=30000)return {summary}
  return {summary:last.summary,note:['上次详情 '+time(last.at),last.scope].filter(Boolean).join(' · ')}
}
function treeGlance(summary,overview=false,note=''){
  const total=summary?.total==null?'工作树数量待核实':num(summary.total)+' 个工作树'
  return '<span class="ck-trees"><span>'+icon('tree')+total+'</span><span class="ck-tags">'+
    (overview&&summary?.active&&summary?.actionable?tag(num(summary.active)+' 作业中','ok'):'')+branchTags(summary)+'</span>'+
    (note?'<small>'+esc(note)+'</small>':'')+'</span>'
}
function face(person,size){
  return avatar({...person,size})
}
function personLine(person,lead=false){
  return face(person,lead?36:26)+'<span class="ck-person-info"><b>'+esc(label(person.name))+'</b>'+
    (person.role?'<span>'+esc(label(person.role))+'</span>':'')+'</span>'
}
function projectTeam(group){
  const lead=group?.lead
  const people=group?.members.filter(m=>!lead||m.botId!==lead.botId)||[]
  const control='<span class="ck-lead">'+(lead?personLine(lead,true):'<span>暂无已核实的总控</span>')+
    tag('项目总控','accent')+'</span>'
  const chips=people.map(p=>'<span class="ck-member">'+personLine(p)+'</span>').join('')
  return control+(chips?'<span class="ck-team">'+chips+'</span>':'')
}
function projectCard({row,name,group,status,phase,summary,note}){
  const s=row.summary
  const live=[s.workingBots?num(s.workingBots)+' 个 Bot 工作中':'',s.children?num(s.children)+' 个子智能体运行中':'',
    s.decisions?num(s.decisions)+' 项待拍板':'',s.blocked?num(s.blocked)+' 项阻塞':'',s.delivered?num(s.delivered)+' 项今日交付':''].filter(Boolean)
  if(row.partial&&!row.error)live.push('仅展示已核实记录')
  const text=row.error?'进入项目重新读取':live.join(' · ')||'暂无运行或今日交付记录'
  return btn('drill',JSON.stringify([row.projectId]),
    '<span class="ck-project-head"><span><strong>'+esc(name)+'</strong>'+(phase?'<small>'+esc(phase)+'</small>':'')+'</span>'+
    tag(...status,true)+'</span>'+(row.error?'':projectTeam(group)+treeGlance(summary,false,note))+
    '<span class="ck-project-foot"><span>'+esc(text)+'</span><b>进入 ›</b></span>','ck-project')
}

// 只使用已有汇总。首页不逐仓扫描，也不将未查的 Git 统计累加为零。
function metrics(cards){
  const {summary}=portfolio.model
  const partial=portfolio.partial
  const count=key=>known(summary[key],partial)
  const active=cards.filter(c=>c.status[0]==='推进中').length
  const sum=key=>cards.length&&cards.every(c=>c.summary?.[key]!=null)?cards.reduce((n,c)=>n+c.summary[key],0):null
  const metric=(key,value,name,note='')=>'<div class="ck-metric" data-metric="'+key+'"><strong>'+value+'</strong><span>'+name+'</span>'+
    (note?'<small>'+note+'</small>':'')+'</div>'
  return '<section class="ck-metrics" aria-label="全局指标">'+
    metric('projects',count('projects'),'名下项目',known(active,partial)+' 个推进中')+
    metric('workingBots',count('workingBots'),'工作中 Bot')+
    metric('children',count('children'),'运行中子智能体')+
    metric('worktrees',num(sum('actionable')),'待处置工作树',num(sum('merge'))+' 整合 · '+num(sum('clean'))+' 清理 · '+num(sum('review'))+' 核对')+
    '</section>'
}
function decisions(cards){
  const rows=portfolio.model.details.decisions
  if(!rows.length)return ''
  const byId=new Map(cards.map(c=>[c.row.projectId,c]))
  return '<div class="ck-decisions" role="region" aria-label="需你拍板">'+rows.map(r=>{
    const {name,group}=byId.get(r.projectId)
    const who=group?.[r.op](r.id)
    // 待决记录只提供任务与状态。能核实执行者时标明关系，不能由此认定提问者。
    const actor=label(who?.botName||who?.name)
    return btn('drill',JSON.stringify([r.projectId,r.op,r.id]),face(who,30)+
      '<span class="ck-decision-text"><strong>需你拍板 · '+esc(name)+'</strong><span>'+word([actor&&'关联执行 '+actor,label(r.title)])+
      '</span></span><b>查看 ›</b>','ck-decision')
  }).join('')+'</div>'
}
function portfolioPage(){
  const {model,projects,projectNames}=portfolio
  // 与 BoardData.build 一致，重复项目只取首条，不能用后一条的成员覆盖前一条。
  const rows=new Map()
  for(const row of projects)if(!rows.has(row.projectId))rows.set(row.projectId,row)
  const now=Date.now()
  const cards=model.projects.map(row=>{
    const project=rows.get(row.projectId)
    const snapshot=row.error?null:project.snapshot
    return {row,name:label(projectNames.get(row.projectId)),status:projectStatus(row,snapshot),phase:projectPhase(snapshot),
      group:teamFor(snapshot,now),...recentTrees(row.projectId,row.error?null:project.branchSummary,now)}
  })
  return decisions(cards)+metrics(cards)+
    '<div class="section-title ck-projects-title"><h2>我的项目与 Bot 团队</h2>'+
    (portfolio.partial?'<small>仅读取到部分数据，— 表示待核实</small>':'')+'</div>'+
    (cards.length?'<div class="ck-projects">'+cards.map(projectCard).join('')+'</div>':empty(portfolio.partial?'项目列表未能读全，请刷新':'暂无可汇总的项目','home'))
}

function roster(){
  const people=team?.members||[]
  const head=title('项目团队与职责'+(people.length?' · '+num(people.length)+' 个 Bot':''),
    btn('goto','agent','查看协作 ›'))
  const rows=people.map(p=>{
    const lead=team.lead?.botId===p.botId
    const content=personLine(p,true)+(lead?tag('总控','accent'):'')
    return p.id?btn('agent',p.id,content,'ck-roster-item'):'<div class="ck-roster-item">'+content+'</div>'
  })
  return '<section>'+head+(rows.length?'<div class="ck-roster">'+rows.join('')+'</div>':hint(team?.partial||!team?'团队数据暂未读全。':'暂无已核实的项目成员。'))+
    (people.length&&team.partial?hint('部分归属待核实，仅显示已确认成员。'):'')+'</section>'
}
function executions(){
  const running=team?.nodes.filter(n=>n.active)||[]
  const rows=running.map(n=>btn('agent',n.id,face(n,32)+'<span class="fill"><b>'+esc(label(n.name))+'</b>'+
    '<small>'+word([label(n.source),label(n.role)])+'</small></span>'+tag('工作中','ok',true),'row')).join('')
  return '<section>'+title('正在执行 · '+known(running.length,!team||team.partial),btn('goto','agent','全部协作 ›'))+
    (rows||hint(!team||team.partial?'未读到可确认的运行记录。':'暂无正在执行的记录。'))+'</section>'
}
function deliveries(){
  const ranges={today:'今天',yesterday:'昨天',week:'近 7 天'}
  const choices=Object.entries(ranges).map(([id,name])=>'<button'+attr('range',id)+' aria-pressed="'+(id===deliveryRange)+'">'+name+'</button>').join('')
  const inRange=value=>{
    const day=eventDate(value)
    if(!day)return false
    const age=(overviewDay-localDay(day))/86400000
    return deliveryRange==='week'?age>=0&&age<=6:age===(deliveryRange==='today'?0:1)
  }
  const records=matchingDeliveries((s,finished)=>inRange(finished))
  const body=records.map(({stage,latest})=>{
    const who=team?.stage(stage.id)
    return btn('stage',stage.id,face(who,30)+'<span class="fill"><b>'+esc(label(stage.name))+'</b>'+
      '<small>'+word([label(who?.name),label(who?.source)])+' '+updateTime(latest)+'</small></span>'+stageLabel(stage),'row')
  }).join('')
  return '<section>'+title('项目交付','<div class="ck-range" role="group" aria-label="交付时间范围">'+choices+'</div>')+
    (body||hint(partialModule('bots')?'事项读取不全，暂无可核实交付。':'此时间范围内暂无交付记录。'))+
    btn('deliveries','','交付时间线 ›')+'</section>'
}
function home(){
  overviewDay=localDay(new Date())
  const last=treeReadings.get(activeProjectId)
  return roster()+'<section class="ck-glance"><h2>分支与工作树</h2>'+treeGlance(last?.summary||data.branches?.summary,true,last?.scope)+
    btn('goto','tree','查看处置建议 ›')+'</section>'+
    '<div class="ck-columns">'+executions()+deliveries()+'</div>'
}


const partialModule=k=>Boolean(data.modules?.[k]&&(!data.modules[k].ok||data.modules[k].partial))
const groupingHint='停用自动事项后，没有其他里程碑的任务会变为未归组。派发完成率不受影响。'
function readingNotes(){
  const c=data.coverage
  return (c?.conflicts?hint('已排除 '+num(c.conflicts)+' 条归属冲突的事项。'):'')+
    (c?.partial?hint('部分来源读取不全，仅统计已核实记录。'):'')+
    (data.agents.some(a=>a.ownerSource==='归属冲突')?hint('部分会话归属冲突，已排除相应的 Bot 归属。'):'')
}
function settings(){
  const health=Object.entries(moduleNames).filter(([key])=>partialModule(key)).map(([key,name])=>
    hint(name+(data.modules[key].partial?'仅读取到部分数据':'暂不可用')))
  return title('项目来源')+readingNotes()+health.join('')+btn('links','','管理本项目关联','secondary')+
    hint('只在本机维护当前项目的关联，不改动原群聊与事项。')
}
function closeSettings(){
  el('settings').open=false
  el('settings-content').replaceChildren()
}
function progressSummary(){
  const total=data.tasks.length,done=countDone(data.tasks),partial=partialModule('orchestration')
  const summary=total?done+' / '+total+' · '+pct(done,total)+'%':partial?'待核实':'暂无派发'
  return '<div class="progress-key"><strong>派发任务完成率</strong><b>'+summary+'</b></div>'+
    (total?'<progress value="'+done+'" max="'+total+'" aria-label="派发任务完成率"></progress>':'')+
    hint((partial?'编排数据不全，仅含已知记录。':'')+'按任务去重 · '+known(unassigned().length,partial)+' 未归组 · '+known(data.dispatchCount,partial)+' 次派发。完成不代表验收或发布。')+
    (data.hiddenLinks?.some(o=>o.number!=null)?hint(groupingHint):'')
}
function recordHeading(record,person,badgeHtml){
  const who=person?face(person,28):''
  return '<span class="record-head">'+who+'<b>'+esc(label(record.name))+'</b>'+badgeHtml+'</span>'+
    (person?.name?'<small class="record-owner">'+word([label(person.name),label(person.source)])+'</small>':'')
}
function taskRow(t){
  const source=word([label(t.spaceName),t.attempts.length>1?t.attempts.length+' 次派发':'',t.historical?'历史工作区':'',t.agentLinkInferred?'按标题推断关联':''])
  return btn('task',t.id,recordHeading(t,team?.task(t.id),badge(t.status))+timeline(t)+
    (source?'<small class="record-meta">'+source+'</small>':''),'row dated')
}
const awaiting=s=>!s.accepted&&(s.editable?s.completed:good(s.state))
const stageLabel=s=>s.accepted?badge('accepted'):awaiting(s)?'<span class="badge live">已完成 · 待验收</span>':badge(s.state==='local'?'planned':s.state)
const stageDone=s=>s.accepted||good(s.state)||s.state==='closed'
function stageRow(s,editing=false){
  const tasks=s.tasks.map(taskById).filter(Boolean)
  const n=tasks.length,done=countDone(tasks)
  const stats=n?done+'/'+n+' 任务完成':''
  const bar=n?'<progress value="'+done+'" max="'+n+'" aria-label="已完成 '+done+' 项"></progress>':''
  const moves=editing?'<div class="moves">'+small('up',s.id,'up','上移')+small('down',s.id,'down','下移')+'</div>':''
  return '<div class="milestone">'+btn('stage',s.id,recordHeading(s,team?.stage(s.id),stageLabel(s))+timeline(s)+
    '<small class="record-meta">'+word([label(s.origin),stats])+'</small>'+bar,'row dated')+moves+'</div>'
}
function stageList(editing=false){
  const rows=data.stages
  if(!rows.length)return ''
  if(editing&&sortStages)return rows.map(s=>stageRow(s,true)).join('')
  const complete=rows.filter(stageDone)
  const current=rows.filter(s=>!stageDone(s))
  return current.map(s=>stageRow(s)).join('')+
    (complete.length?'<details class="completed-group"'+foldAttr('completed',complete.length<=3)+'>'+
      '<summary>已完成及已关闭 · '+complete.length+'</summary>'+complete.map(s=>stageRow(s)).join('')+'</details>':'')
}
function stagePage(){
  return '<section>'+title('项目里程碑','<span>'+btn('sort-stages','',sortStages?'完成排序':'调整排序','secondary')+btn('new','',icon('plus')+'新建','primary')+'</span>')+
    hint('事项按派发或手动关联显示。计划和验收在本地里程碑维护，不回写原事项。')+
    (data.layoutCorrupt?'<div class="warning">'+icon('alert')+'<span>本地分组记录已损坏，当前已回退为自动归属。重新保存分组即可恢复。</span></div>':'')+
    (stageList(true)||empty('尚未设置里程碑','stage'))+
    btn('unassigned','','未归组任务 · '+known(unassigned().length,partialModule('orchestration'))+icon('right'),'callout')+'</section>'+
    hint('本地分组优先，移出后恢复自动归属。验收与任务完成率分别记录。')+
    '<section>'+title('通过 MCP 共享本地分组',btn('share','',data.shared?'关闭共享':'开启共享',data.shared?'secondary':'primary'))+
    hint('共享文件 · '+({ok:'已核实',error:'缺失或异常',disabled:'未检查'}[data.shareFile]||'待核实'))+hint('手动关联不共享，不会安装外部工具。')+
    hint(data.shared?'已允许读取本地分组、截止日和验收状态。关闭后删除共享副本。':
      '已关闭。MCP 只显示自动里程碑。开启后，分组、任务归属、截止日和验收状态将供本机 MCP 客户端读取。')+'</section>'
}

const resetDates=()=>({basis:'created',range:'all',start:'',end:''})
let dates=resetDates(),deliveryView=false
function dateControls(){
  const options=(values,key)=>Object.entries(values).map(([id,text])=>
    '<option value="'+id+'"'+(dates[key]===id?' selected':'')+'>'+text+'</option>').join('')
  const day=(key,label)=>'<label>'+label+'<input aria-label="'+label+'" data-date="'+key+'" id="date-'+key+'" type="date" value="'+esc(dates[key])+'"></label>'
  return '<div class="date-tools"><select id="basis" data-date="basis" aria-label="日期依据">'+
    options({created:'按创建日',finished:'按完成日'},'basis')+'</select>'+
    '<select id="range" data-date="range" aria-label="日期范围">'+
    options({all:'全部日期',today:'今天',yesterday:'昨天',week:'近七天',custom:'自定义'},'range')+'</select>'+
    btn('clear-search','','清除筛选','secondary')+'</div>'+
    '<div id="custom-days"'+(dates.range==='custom'?'':' hidden')+'>'+day('start','开始日期')+day('end','结束日期')+'</div>'+
    '<small id="date-note" role="status"></small>'
}
function taskMatcher(){
  const today=localDay(new Date()), span=86400000
  const parts=query.trim().toLowerCase().split(/\s+/)
  const days=parts.filter(w=>w==='今天'||w==='昨天')
  const words=parts.filter(w=>w!=='今天'&&w!=='昨天')
  const {range,basis,start,end}=dates
  const custom=range==='custom'
  const error=!custom?'':!calendarDay(start)||!calendarDay(end)?'请选择开始和结束日期':
    start>end?'开始日期晚于结束日期，请重新选择':''
  el('date-note').textContent=error||(days.length?'日期关键词按'+(basis==='created'?'创建':'完成')+'日匹配':'')
  const from=custom?Date.parse(start+'T00:00:00Z'):today-(range==='week'?6:range==='yesterday'?1:0)*span
  const to=custom?Date.parse(end+'T00:00:00Z'):range==='yesterday'?today-span:today
  return t=>{
    if(error)return false
    if(range!=='all'||days.length){
      const date=eventDate(t[basis])
      if(!date||(basis==='finished'&&!good(t.status)))return false
      const day=localDay(date)
      if(range!=='all'&&(day<from||day>to))return false
      if(days.length&&!days.some(d=>day===today-(d==='昨天'?span:0)))return false
    }
    const text=[t.name,t.id,t.origin,t.spaceName,t.coordinator,t.runName,stageFor(t.id)?.name,...(t.attempts||[]).map(d=>d.id)].join(' ').toLowerCase()
    return words.every(w=>text.includes(w))
  }
}
function taskNotes(){
  const recent=[...data.tasks].sort((a,b)=>lastEvent(b)-lastEvent(a)).slice(0,4)
  const finished=[...data.tasks].filter(t=>good(t.status)).sort((a,b)=>lastEvent(b)-lastEvent(a)).slice(0,3)
  const attention=pending()
  if(!attention.length&&!recent.length)return ''
  const alerts=attention.map(a=>{
    const row=a.op==='task'?taskById(a.id):a.op==='stage'?stageById(a.id):team?.agent(a.id)
    return row?btn(a.op,a.id,face(team?.[a.op](a.id),26)+tag(a.label,'warn')+esc(label(row.name)),'row'):''
  }).filter(Boolean)
  return '<details class="task-notes"'+foldAttr('task-notes')+'><summary>近期记录'+
    (attention.length?' · '+num(attention.length)+' 项需跟进':'')+'</summary>'+
    (alerts.length?'<div class="priority-list">'+title('需跟进')+alerts.slice(0,3).join('')+'</div>':'')+
    (alerts.length>3?'<details'+foldAttr('more-alerts')+'><summary>其余 '+num(alerts.length-3)+' 项</summary>'+alerts.slice(3).join('')+'</details>':'')+
    (recent.length?'<div class="recent">'+title('近期任务')+recent.map(taskRow).join('')+'</div>':'')+
    (finished.length?'<div class="finished">'+title('近期完成')+finished.map(taskRow).join('')+'</div>':'')+'</details>'
}
function searchPage(){
  const choices=deliveryView?{all:'全部',waiting:'待验收',accepted:'已验收'}:{all:'全部',live:'进行中',warn:'需处理',ok:'已完成',free:'未归组'}
  return '<section>'+progressSummary()+
    '<div class="section-title"><div class="view-toggle task-tabs" role="group" aria-label="任务与交付">'+
    btn('timeline','tasks','派发任务',deliveryView?'':'chosen')+btn('timeline','deliveries','交付时间线',deliveryView?'chosen':'')+
    '</div><small id="amount"></small></div>'+
    '<div class="find">'+icon('search')+'<input type="search" id="query" aria-label="搜索" placeholder="'+
    (deliveryView?'搜索交付、事项编号或负责人':'搜索任务、编号、里程碑、工作区')+'" value="'+esc(query)+'"></div>'+
    '<div class="chips">'+Object.entries(choices).map(([k,v])=>btn('filter',k,v,k===filter?'chip chosen':'chip')).join('')+'</div>'+
    dateControls()+'<div id="rows"></div></section>'+
    hint(deliveryView?'按实际完成、关闭或验收时间统计，补入时间不计入交付。':'仅统计派发到本项目的编排任务。多次派发的任务只计一次。')+
    taskNotes()
}
function work(){
  const tabs='<div class="ck-work-tabs">'+btn('goto','task','任务与交付',page==='task'?'chosen':'')+
    btn('goto','stage','里程碑',page==='stage'?'chosen':'')+'</div>'
  return tabs+readingNotes()+(partialModule('bots')?hint('事项读取不全，请在项目设置中核对来源。'):'')+
    (page==='stage'?stagePage():searchPage())
}

// 完成与验收可能跨天。按范围内最后一次命中事件排序，同一里程碑只列一次。
function matchingDeliveries(match){
  return data.stages.filter(stageDone).flatMap(stage=>{
    const events=[stage.finished]
    if(stage.accepted&&stage.acceptedAt)events.push(stage.acceptedAt)
    const hits=events.filter(finished=>match(stage,finished))
    if(!hits.length)return []
    return [{stage,latest:Math.max(...hits.map(value=>Number(eventDate(value))))}]
  }).sort((a,b)=>b.latest-a.latest)
}
function updateRows(){
  const test=taskMatcher()
  const partial=partialModule('orchestration')||deliveryView&&partialModule('bots')
  let rows,total
  if(deliveryView){
    total=data.stages.filter(stageDone).length
    const matches=matchingDeliveries((s,finished)=>(filter==='all'||(filter==='waiting'?awaiting(s):s.accepted))&&
      test({...s,status:'done',finished}))
    rows=matches.map(({stage})=>stageRow(stage))
  }else{
    total=data.tasks.length
    rows=[...data.tasks].reverse().filter(t=>(filter==='all'||filter===color(t.status)||filter==='free'&&!stageFor(t.id))&&test(t)).map(taskRow)
  }
  el('rows').innerHTML=rows.join('')||empty(partial?'读取不全，暂无可确认的匹配记录':'没有匹配的记录','search')
  el('amount').textContent='命中 '+known(rows.length,partial)+' / '+known(total,partial)+' 项'
  loadAvatars(el('rows'))
}
function pending(){
  const kinds={overdue:'已逾期',decision:'待拍板',attention:'需关注',failure:'失败'}
  // 同一条记录只计一次，优先列出待拍板事项。
  const priority=a=>isDecision(a)?0:isBlocked(a)?1:a.tone==='warn'?2:3
  const rows=new Map()
  for(const a of [...(data?.alerts||[])].sort((a,b)=>priority(a)-priority(b))){
    if(a.op==='tree'||a.op==='agent'&&!team?.agent(a.id))continue
    const key=a.op+':'+a.id
    const label=kinds[a.kind]||labels[a.kind]||'需跟进'
    const first=rows.get(key)
    if(!first)rows.set(key,{op:a.op,id:a.id,label})
  }
  return [...rows.values()]
}

const isDecision=a=>['needs_you','needs-you','decision','approval_needed','permission','input_required'].includes(a.kind)
const isBlocked=a=>['blocked','failure','failed','error','interrupted','overdue','timeout','stalled','conflict','rate_limited'].includes(a.kind)


function notice(){
  el('notice').innerHTML=alertText?'<div class="warning">'+icon('alert')+'<span>'+esc(alertText)+'</span>'+btn('retry','','重试')+'</div>':''
}
function renderNavigation(){
  const single=Boolean(activeProjectId&&!isPortfolio())
  const nav=el('nav')
  if(!nav.childElementCount)nav.innerHTML=Object.entries(names).map(([id,name])=>btn('goto',id,'<span>'+name+'</span>','tab')).join('')
  for(const b of nav.children){
    b.setAttribute('aria-current',b.dataset.id===(page==='stage'?'task':page)?'page':'false')
    const n=b.dataset.id==='agent'&&team?known(team.nodes.filter(a=>a.active).length,team.partial):
      b.dataset.id==='tree'?treeReadings.get(activeProjectId)?.summary.actionable:null
    b.querySelector('small')?.remove()
    if(n!=null&&n!=='—')b.insertAdjacentHTML('beforeend','<small>'+esc(n)+'</small>')
  }
  nav.hidden=!single||!data
  el('cockpit').hidden=single
  for(const id of ['back-home','divider','project'])el(id).hidden=!single
  el('settings').hidden=!data
  if(!data)closeSettings()
  else if(el('settings').open)el('settings-content').innerHTML=settings()
  el('reports').hidden=!reportPreview||!data&&!portfolio
  project.title=project.selectedOptions[0]?.textContent||''
  const reportScope='日报与周报 · '+(single?project.title:'全部项目')
  el('reports').title=reportScope
  el('reports').setAttribute('aria-label',reportScope)
}

async function drill(target,trigger){
  const [projectId,op,id]=JSON.parse(target)
  if(!Array.from(project.options).some(o=>routeId(o.value)===projectId)){
    alertText='项目列表已变化，请刷新全部项目。'
    return notice()
  }
  returnToPortfolio=viewState()
  returnToPortfolio.position.selector=stableSelectorFor(trigger)
  project.value=routeKey(projectId)
  resetProjectState(projectId)
  el('back-home').focus({preventScroll:true})
  const current=await loadBoard()
  if(!current||!op||activeProjectId!==projectId)return
  const record=op==='agent'?team?.agent(id):op==='stage'?stageById(id):taskById(id)
  if(!record){
    alertText='该项目已无法核对这条记录，请返回驾驶舱刷新。'
    return notice()
  }
  if(op==='agent')return openAgent(id)
  go(op)
  openDetail(op,id,false,el('back-home'))
}
async function portfolioBack(){
  const saved=returnToPortfolio
  returnToPortfolio=null
  project.value=routeKey(allProjectsId)
  resetProjectState(allProjectsId)
  if(await loadBoard()&&isPortfolio()&&saved)resumeView(saved)
  if(isPortfolio()&&document.activeElement===document.body)view.querySelector('.ck-project')?.focus({preventScroll:true})
}

function invalidateReport(){
  reportPreview?.invalidate()
  report=null
  if(!el('report-text'))return
  el('report-text').value=''
  el('report-status').textContent='预览已失效，请重新生成。'
  sheet.querySelector('[data-op=copy-report]').disabled=true
}
function reportForm(){
  return '<div class="date-tools"><select id="report-period" aria-label="报告周期"><option value="day">日报</option><option value="week">周报</option></select>'+
    '<input type="date" id="report-date" aria-label="报告日期" value="'+fullDay(new Date()).replaceAll('/','-')+'">'+
    btn('generate-report','','生成预览','secondary')+'</div>'+
    '<textarea readonly id="report-text" aria-label="Markdown 预览" spellcheck="false"></textarea>'+
    '<div class="report-actions"><p id="report-status" role="status"></p>'+btn('copy-report','','复制报告','primary')+'</div>'
}
function generateReport(){
  invalidateReport()
  const date=calendarDay(el('report-date').value)
  const status=el('report-status'),copy=sheet.querySelector('[data-op=copy-report]')
  copy.disabled=true
  if(!date){status.textContent='请选择报告日期。';return}
  const projects=portfolio?.projects||[{projectId:data.project.id,projectName:data.project.name,snapshot:data,partial:data.partial}]
  const partial=Boolean(alertText||portfolio?.partial||data?.partial)
  try{
    const now=Date.now()
    const model=BoardData.build({projects,now,partial})
    report=reportPreview.generate({projects,period:el('report-period').value,date,now,partial:partial||model?.partial,activity:model?.summary})
    el('report-text').value=report.text
    status.textContent=report.partial?'读取不全，报告仅含已知数据。':'请核对内容后再复制。'
    copy.disabled=false
  }catch{status.textContent='暂时无法生成预览，请刷新数据后重试。'}
}
async function copyReport(button){
  const current=report
  const output=el('report-text')
  if(!current||current.text!==output.value)return invalidateReport()
  button.disabled=true
  const result=await reportPreview.copy(current)
  if(report!==current||result.stale)return
  button.disabled=false
  el('report-status').textContent=result.message
  if(!result.ok){output.focus();output.select()}
}

// Snapshot the live view just before replacing it. It may have changed while a request was in flight.
function capturePosition(root=view){
  for(const d of root.querySelectorAll('details[data-fold]'))foldState.set(d.dataset.fold,d.open)
  const active=document.activeElement
  const selector=root.contains(active)?stableSelectorFor(active):null
  const scrollers=['[data-team-scroll]','[data-branch-scroll]'].flatMap(key=>{
    const node=root.querySelector(key)
    return node?[{key,top:node.scrollTop,left:node.scrollLeft}]:[]
  })
  return {selector,start:active?.selectionStart,end:active?.selectionEnd,top:document.documentElement.scrollTop,scrollers}
}
function restorePosition(saved){
  if(!saved)return
  const target=saved.selector&&document.querySelector(saved.selector)
  if(target){
    target.focus({preventScroll:true})
    if(typeof saved.start==='number')target.setSelectionRange?.(saved.start,saved.end)
  }
  for(const {key,top,left} of saved.scrollers){
    const node=view.querySelector(key)
    if(node){node.scrollTop=top;node.scrollLeft=left}
  }
  document.documentElement.scrollTop=saved.top
}
function openAgent(id){
  if(sheet.open)closeDetail(true)
  teamState.teamSelected=id
  go('agent')
}
function openTree(id){
  if(sheet.open)closeDetail(true)
  treeTarget=id
  go('tree')
}
function teamContext(){
  return {data,team,root:view,state:teamState,esc,avatar,api,openAgent,openTree,
    openTask:id=>openDetail('task',id),render:()=>render()}
}
function agents(){
  if(!team||!window.BoardTeam)return empty('协作组件暂不可用，请刷新后重试。','alert')
  return readingNotes()+BoardTeam.render(teamContext())
}
function mountTeam(){
  // 兼容已有视图切换和焦点定位接口，只使用组件已脱敏的标识。
  for(const button of view.querySelectorAll('[data-op=team-view]'))button.dataset.act='agent-view'
  for(const node of view.querySelectorAll('[data-op=team-select]'))node.dataset.agentId=node.dataset.id
  BoardTeam.afterRender(teamContext())
}
function branches(){
  return window.Board85Branches?'<div id="branches"></div>':empty('工作树组件暂不可用，请刷新后重试。','alert')
}
function mountBranches(){
  const current=team,worktreeId=treeTarget
  treeTarget=''
  const options={state:branchState,
    avatar:(person,size)=>avatar({...person,child:person.sub??person.child,size:size??person.size}),
    afterRender:loadAvatars,occupants:id=>current?.occupants(id)||[]}
  if(worktreeId)options.worktreeId=worktreeId
  Board85Branches.mount(el('branches'),data.branches,options)
}
function render(position=capturePosition()){
  notice()
  renderNavigation()
  if(portfolio)view.innerHTML=portfolioPage()
  else if(data){
    view.innerHTML=({home,stage:work,task:work,agent:agents,tree:branches})[page]()
    for(const b of view.querySelectorAll('.task-tabs button,.ck-work-tabs button,.chip'))b.setAttribute('aria-pressed',String(b.classList.contains('chosen')))
    if(page==='agent'&&team&&window.BoardTeam)mountTeam()
    if(page==='tree'&&el('branches'))mountBranches()
    if(page==='task')updateRows()
  }
  if(portfolio||data)loadAvatars(view)
  syncHeaderOffset()
  restorePosition(position)
}
function go(tab,selected='all',deliveries=false){
  if(!Object.hasOwn(names,tab)&&tab!=='stage')return
  const focusNav=view.contains(document.activeElement)||document.activeElement===document.body
  dates=resetDates()
  page=tab
  deliveryView=deliveries
  if(deliveries)dates.basis='finished'
  filter=selected
  query=''
  document.documentElement.scrollTop=0
  render(null)
  if(focusNav&&document.activeElement===document.body)el('nav').querySelector('[aria-current=page]')?.focus({preventScroll:true})
}
function viewState(){
  return {page,query,filter,dates:{...dates},deliveryView,sortStages,deliveryRange,
    teamState:{...teamState},branchState:{...branchState},folds:new Map(foldState),position:capturePosition()}
}
function resumeView(saved){
  ;({page,query,filter,dates,deliveryView,sortStages,deliveryRange,teamState,branchState}=saved)
  foldState.clear()
  for(const [key,open] of saved.folds)foldState.set(key,open)
  render(saved.position)
}

// A restricted host can deny the request even if the WebView exposes the API.
let presentation=null
async function startPresentation(){
  if(!activeProjectId||saving||sheet.open)return
  const session={id:activeProjectId,saved:viewState()}
  presentation=session
  if(document.fullscreenEnabled&&document.documentElement.requestFullscreen){
    try{await document.documentElement.requestFullscreen()}catch{}
  }
  if(presentation!==session)return
  const native=document.fullscreenElement===document.documentElement
  document.body.dataset.presentation=native?'fullscreen':'panel'
  const label=native?'全屏汇报':'面板内展开 · 宿主未开放全屏'
  el('presentation').hidden=false
  el('presentation').innerHTML='<b>'+esc(project.selectedOptions[0]?.textContent)+'</b><span>'+label+'</span>'
  const button=el('fullscreen')
  button.innerHTML=icon('collapse')+'退出'
  button.setAttribute('aria-pressed','true')
  button.setAttribute('aria-label',native?'退出全屏':'退出面板内展开')
  button.title=button.getAttribute('aria-label')+' (Esc)'
  syncHeaderOffset()
  button.focus({preventScroll:true})
}
async function endPresentation(){
  if(document.fullscreenElement===document.documentElement){
    try{await document.exitFullscreen()}catch{
      if(document.fullscreenElement===document.documentElement){
        el('presentation').textContent='退出全屏失败，请按 Esc 退出。'
        return
      }
    }
  }
  finishPresentation()
}
function finishPresentation(){
  if(!presentation)return
  const {id,saved}=presentation
  presentation=null
  delete document.body.dataset.presentation
  el('presentation').hidden=true
  el('presentation').replaceChildren()
  const button=el('fullscreen')
  button.innerHTML=icon('expand')
  button.setAttribute('aria-pressed','false')
  button.setAttribute('aria-label','全屏汇报')
  button.title='全屏汇报'
  if(id===activeProjectId)resumeView(saved)
  if(!sheet.open&&!saved.position.selector)button.focus({preventScroll:true})
}
document.addEventListener('fullscreenchange',()=>{
  if(document.body.dataset.presentation==='fullscreen'&&!document.fullscreenElement)finishPresentation()
})

const line=(name,value)=>'<div class="pair"><dt>'+esc(name)+'</dt><dd>'+value+'</dd></div>'
const field=(name,value)=>line(name,esc(value||'—'))
const related=tasks=>tasks.map(taskRow).join('')||empty('未关联任务','task')
function stageInfo(s){
  const stageTasks=s.tasks.map(taskById).filter(Boolean)
  return title(label(s.origin),stageLabel(s))+(data.itemSources?.[s.id]?hint('归属依据 · '+data.itemSources[s.id]):'')+eventDetails(s,true)+
    (s.editable?'':hint('事项状态单独记录，验收和发布需另行核对。'))+(s.editable?btn('edit',s.id,icon('edit')+'编辑本地里程碑','primary'):'')+
    title('关联任务','<small>'+countDone(stageTasks)+' / '+stageTasks.length+' 已完成</small>')+related(stageTasks)
}
function taskInfo(t){
  const s=stageFor(t.id),person=team?.task(t.id)
  const deps=t.deps.map(taskById).filter(Boolean),after=data.tasks.filter(job=>job.deps.includes(t.id))
  const sources=(t.ownerIds||[]).map(stageById).filter(o=>o&&o.id!==s?.id)
  const decisions=data.gates.filter(g=>g.task===t.id)
  return title('派发状态',badge(t.status))+eventDetails(t)+
    (sources.length?title('关联事项')+sources.map(o=>btn('stage',o.id,esc(label(o.origin+' · '+o.name)))).join(''):'')+
    '<dl>'+line('里程碑',s?btn('stage',s.id,esc(label(s.name))):'未归组')+
    (person?line('执行者',btn('agent',person.id,face(person,28)+esc(label(person.name)))):'')+
    (t.agentLinkInferred?field('关联依据','按标题推断，执行者待核实'):'')+
    (person?.worktreeId?line('工作树',btn('tree',person.worktreeId,'查看所在工作树 ›')):'')+
    (t.historical?field('工作区','历史工作区'):'')+
    decisions.map(g=>field('决策状态',Object.hasOwn(gateLabels,g.state)?gateLabels[g.state]:'请在原任务核对')).join('')+'</dl>'+
    (deps.length?title('依赖任务')+related(deps):'')+(after.length?title('后续任务')+related(after):'')+
    '<details class="original"><summary>派发记录 · '+t.attempts.length+' 次</summary>'+
    t.attempts.map((d,i)=>'<div class="row"><span>第 '+(i+1)+' 次</span>'+
      (t.attempts.length===1&&d.state===t.status?'':badge(d.state))+
      '<span class="fill">'+word([label(d.model),labels[d.liveness]])+'</span></div>').join('')+
    '</details>'+hint('派发结果与决策请在原记录核对。任务完成不代表验收或发布。')
}

function linkManager(pending){
  if(data.linkRevision==null)return hint('关联存储暂不可用，请刷新重试。')
  const c=data.coverage
  const warning=c?.mixed?'发现多项目来源，已暂停相应整群和成员范围。请按编号只选本项目事项。':''
  const jump=c&&!pending?'<div class="view-toggle link-jump" role="group" aria-label="快速定位">'+
    btn('source-section','group-name','按群查找')+btn('source-section','item-number','单条事项')+
    btn('source-section','linked-sources','已关联')+'</div>':''
  return '<div class="link-scroll">'+jump+hint('仅本机「'+label(data.project.name)+'」，不进入共享或 MCP。')+
    (warning?'<div class="audit-note">'+esc(warning)+'</div>':'')+
    readingNotes()+
    (c?'<div class="group-lookup"><div class="link-search"><input id="group-name" type="text" autocomplete="off" spellcheck="false" autocorrect="off" autocapitalize="off" placeholder="输入已知完整群名" aria-label="完整群名">'+
      btn('lookup','group','精确查找','primary')+'</div>'+
      hint('仅在本机临时比对，不保存、不列出群名，不按名称自动归属。')+'</div>':'')+
    '<div class="link-search"><input id="item-number" inputmode="numeric" placeholder="事项编号" aria-label="事项编号">'+
    btn('lookup','item','查找','secondary')+btn('lookup','members','核对群成员','secondary')+'</div>'+
    hint('混用项目时，请按事项编号逐条关联。')+
    '<div id="link-results" role="status"></div>'+
    '<div id="linked-sources" tabindex="-1">'+title('已手动关联 · '+data.links.length)+'</div>'+
    (data.links.map(o=>linkOption(o,'linked')).join('')||hint('尚未手动关联来源。'))+
    sourceList('自动显示',data.autoLinks,'linked')+sourceList('已停用的自动来源',data.hiddenLinks,'hidden')+'</div>'+
    '<div class="batch-bar" hidden><div id="batch-review" aria-live="polite"><span id="batch-count">已选 0 个会话</span></div>'+
    '<button class="primary" disabled'+attr('add-members')+'>预览所选</button></div><div id="link-plan" hidden></div>'
}
function sourceList(name,rows,mode){
  if(!rows?.length)return ''
  return '<details class="original"'+(mode==='hidden'?' open':'')+'><summary>'+esc(name)+' · '+rows.length+'</summary>'+
    rows.map(o=>linkOption(o,mode)).join('')+'</details>'
}
function optionInfo(o){
  const text=o.scope||(o.key.startsWith('member-')?'整个成员会话':'仅该事项')
  const summary=o.unavailable?'暂不可核实，保留原设置':[
    text,o.size!=null?o.size+' 个未关闭成员会话':'',o.examples?o.count+' 项未归属':'',
    o.examples?.length?'事项 #'+o.examples.join('、#'):''
  ].filter(Boolean).join(' · ')
  return '<b>'+esc(label(o.label))+'</b><small>'+esc(label(summary))+(o.updated?' · 更新 '+updateTime(o.updated):'')+'</small>'+
    (o.roster?'<small>'+esc(o.roster.map(label).join('，'))+'</small>':'')+
    (o.records?.length?'<small>已覆盖 · '+esc(o.records.map(label).join('、'))+'</small>':'')
}
function linkOption(o,mode){
  const room=o.key.startsWith('room-'),member=o.key.startsWith('member-')
  const action=mode==='hidden'?btn('restore-link',o.key,'恢复自动显示','secondary'):
    mode==='linked'?btn('remove-link',o.key,o.key.startsWith('auto-')?'停用':'解绑','secondary'):
    o.disabled?'<small>来源待核对</small>':
    data.links.some(x=>x.key===o.key)?'<small>已关联</small>':
    btn('add-link',o.key,room?'确认整群':member?'关联成员':'单独保留事项',room?'primary':'secondary')
  return '<div class="link-option"><div>'+optionInfo(o)+'</div>'+action+'</div>'
}
function memberChoices(choices,byName){
  const rooms=choices.filter(o=>o.key.startsWith('room-'))
  const members=choices.filter(o=>o.key.startsWith('member-'))
  const warning=choices.some(o=>o.disabled)?'<p class="audit-note">来源不明已禁选，请核对来源或查事项编号。</p>':''
  const roomInfo=byName?hint('同名结果可能来自不同群。只确认所勾选会话，新 Bot 需另行确认。'):
    rooms.length?title('可按稳定群标识确认')+rooms.map(o=>linkOption(o)).join(''):
    hint(data.coverage?.rooms?'当前没有可整群确认的来源。':'无统一群标识，新成员需另行确认。')
  if(!members.length)return warning+roomInfo
  const picks=members.map(o=>'<label class="pick member-pick"><input type="checkbox" data-member="'+esc(routeKey(o.key))+'"'+(o.disabled?' disabled':'')+'><span>'+
    optionInfo(o)+(o.disabled?'<small class="needs-review">'+word(['需核对来源',o.disabledReason])+'</small>':'')+'</span></label>').join('')
  const locked=members.every(o=>o.disabled)
  return warning+(locked?'':roomInfo)+title('选择成员会话 · '+members.length)+
    (members.some(o=>!o.disabled)?hint('只选本项目会话，包含可观测主子会话和历史、后续未归属事项。'):'')+
    picks+(locked?roomInfo:'')
}
const selectedMembers=()=>[...el('link-results').querySelectorAll('[data-member]:checked:enabled')]
function reviewBatch(selected){
  const labels=selected.map(input=>esc(input.closest('.member-pick').querySelector('b').textContent))
  const count='<span id="batch-count">已选 '+labels.length+' 个会话</span>'
  const first=labels.length?'<small>'+labels[0]+(labels.length>1?' 等':'')+'</small>':''
  const list=labels.length>1?'<details><summary>'+count+' · 核对清单</summary>'+
    '<ol tabindex="0" aria-label="已选会话">'+labels.map(label=>'<li>'+label+'</li>').join('')+'</ol></details>':count
  el('batch-review').innerHTML=list+first
  sheet.querySelector('[data-op=add-members]').disabled=!labels.length
}
function resetBatch(){
  sheet.querySelector('.batch-bar').hidden=true
  reviewBatch([])
}
let pendingLink=null
function cancelPlan(){
  const box=el('link-plan')
  if(!box)return
  const trigger=pendingLink?.keys?'[data-op=add-members]':pendingLink?.key?'[data-id="'+cssEscapeAttr(routeKey(pendingLink.key))+'"]':''
  pendingLink=null
  box.hidden=true
  el('heading').textContent='管理本项目关联'
  box.replaceChildren()
  sheet.querySelector('.link-scroll').hidden=false
  sheet.querySelector('.batch-bar').hidden=!el('link-results').querySelector('[data-member]:enabled')
  if(trigger)sheet.querySelector(trigger)?.focus()
  el('saveError').textContent=''
}
function impactMarkup(impact,{remove,key}){
  const scope=key?.startsWith('item-')?'仅单独保留这一事项，不增加成员或跟进其他事项。':
    key?.startsWith('room-')?'跟进此群标识下无冲突的成员和新增成员。':
    '跟进所选会话的后续未归属事项，新成员需另行确认。'
  const {names,added,kept,removed,bots,sessions,followed}=impact
  const list=(name,rows)=>!rows.length?'':'<section><b>'+name+' '+rows.length+' 条记录</b>'+
    rows.map(r=>'<p>'+esc(label(r.title))+' <small>#'+esc(r.number)+'</small></p>').join('')+'</section>'
  const delta=(n,label)=>n?(n>0?'新增 ':'减少 ')+Math.abs(n)+' 个'+label:label+'数不变'
  return '<div class="plan-scroll" tabindex="0" aria-label="影响清单"><strong>'+names.map(label).map(esc).join('、')+'</strong>'+
    '<p>'+[delta(sessions,'成员会话'),delta(bots,'Bot'),delta(followed,'跟进来源')].join('，')+'</p>'+
    list('将补入',added)+list('将移出',removed)+list('仍保留',kept)+
    (!added.length&&!removed.length?hint('已有记录不会重复计入。'):'')+
    hint(remove?'不删除原群聊或原事项。其他来源仍有效。':'只更新本机看板。'+scope)+'</div>'
}
async function previewLink(change){
  const box=el('link-plan'),results=el('link-results'),id=activeProjectId
  const seq=String(Number(results.dataset.seq||0)+1),revision=data.linkRevision
  results.dataset.seq=seq
  const request={...change,id,revision}
  if(change.lookup==='group')request.groupName=el('group-name').value
  const previous=sheet.querySelector('.link-scroll')
  const current=()=>box===el('link-plan')&&sheet.open&&activeProjectId===id&&results.dataset.seq===seq
  el('saveError').textContent='正在重新核对影响范围…'
  try{
    const plan=await api('previewLink',request)
    if(!current())return
    if(plan.id!==id||!plan.review||!plan.impact)throw Error()
    pendingLink={...change,review:plan.review}
    previous.hidden=true
    sheet.querySelector('.batch-bar').hidden=true
    box.hidden=false
    el('heading').textContent=change.remove?'解除关联':'确认关联'
    box.innerHTML=impactMarkup(plan.impact,change)+
      '<div class="actions">'+btn('cancel-plan','','取消','secondary')+
      btn(change.remove?'confirm-remove-link':'confirm-plan','',change.remove?'确认解除':'确认关联','primary')+'</div>'
    el('saveError').textContent=''
    box.querySelector('[data-op=cancel-plan]').focus()
  }catch{
    if(current())el('saveError').innerHTML='无法确认影响范围，请刷新后重新核对。'+btn('reload-conflict','','刷新')
  }
}
async function findLinks(mode){
  pendingLink=null
  const box=el('link-results'), projectId=activeProjectId
  const byName=mode==='group'
  const lookup=mode==='item'?el('item-number').value.trim().replace(/^#/,''):mode
  resetBatch()
  const input=el('group-name')
  if(!byName&&input)input.value=''
  if(mode!=='item')el('item-number').value=''
  el('saveError').textContent=''
  const token=String(Number(box.dataset.seq||0)+1)
  box.dataset.seq=token
  box.dataset.lookup=lookup
  if(byName&&!input.value.trim()){box.textContent='请输入完整群名。';return}
  if(mode==='item'&&!/^[1-9]\d{0,14}$/.test(lookup)){box.textContent='请输入有效的事项编号';return}
  box.textContent='正在核对来源…'
  try{
    const result=await api('findLinks',{id:projectId,lookup,...(byName?{groupName:input.value}:{})})
    if(!sheet.open||box!==el('link-results')||projectId!==activeProjectId||token!==box.dataset.seq)return
    if(result.id&&result.id!==projectId){box.textContent='项目已变化，请重新查询。';return}
    if(result.partial){
      box.innerHTML=hint('来源读取不完整，已暂停新增关联。请刷新后重试。')+btn('reload-conflict','','刷新','secondary')
      return
    }
    if(result.ambiguous){
      box.innerHTML='<p class="audit-note">存在重名或缺名会话，无法唯一核实来源。已停用本次批选，请核对来源或按具体事项编号查找。</p>'
      return
    }
    if(result.restore?.length){
      box.innerHTML='<p class="audit-note">事项 #'+esc(lookup)+' 的自动显示已停用。恢复只影响这一项。</p>'+
        result.restore.map(o=>linkOption(o,'hidden')).join('')+hint(groupingHint)+
        result.choices.filter(o=>o.key.startsWith('item-')).map(o=>linkOption(o)).join('')
      return
    }
    if(!result.choices.length){
      box.innerHTML=hint(byName?'未匹配到可确认的新会话。请检查完整群名。若缺少群名或来源不明，请按事项编号查找。':
        '没有可补充的来源。自动归属、已确认或有冲突的记录不会重复列出。')
      return
    }
    box.innerHTML=mode!=='item'&&data.coverage?memberChoices(result.choices,byName):result.choices.map(o=>linkOption(o)).join('')
    sheet.querySelector('.batch-bar').hidden=!box.querySelector('[data-member]:enabled')
  }catch{
    if(token===box.dataset.seq)box.textContent='无法查询候选来源，请重试。'
  }
}
function editor(id){
  const group=data.layout.groups.find(s=>s.id===id)
  const taskList=data.tasks.map(t=>'<label class="pick"><input name="task" type="checkbox" value="'+esc(routeKey(t.id))+'" '+
    (group?.tasks.includes(t.id)?'checked':'')+'><span>'+esc(label(t.name))+'<small>'+esc(label(stageFor(t.id)?.name)||'未归组')+'</small></span></label>').join('')
  return '<div class="editor-fields"><label class="form">名称<input id="name" maxlength="70" required placeholder="例如 联调验收" value="'+esc(group?.name)+'"></label>'+
    '<label class="form">原计划截止日（可选）<input id="due" type="date" value="'+esc(group?.originalDue||group?.due)+'"></label>'+
    '<label class="form">已确认延期至（可选）<input id="extension" type="date" value="'+esc(group?.originalDue?group.due:'')+'"></label>'+
    hint('仅填写已确认的新截止日。保存后按新日期提醒，清空延期则恢复原计划。')+
    '<label class="pick"><input id="completed" type="checkbox" '+(group?.completed?'checked':'')+'>已完成（首次勾选保存时记时）</label>'+
    '<label class="pick"><input id="accepted" type="checkbox" '+(group?.accepted?'checked':'')+'>已验收</label>'+
    title('选择任务')+hint('选中的任务会移入本组。取消勾选后恢复自动归属。')+
    '<div class="choices">'+(taskList||empty('可以先创建空里程碑','stage'))+'</div></div>'+
    '<div class="actions">'+(group?btn('delete',id,'删除分组','danger'):'')+btn('back','','取消','secondary')+btn('save',id,'保存','primary')+'</div>'
}

function stableSelectorFor(src){
  if(!src||typeof src.getAttribute!=='function') return null
  if(src.id)return '[id="'+cssEscapeAttr(src.id)+'"]'
  if(src.matches('summary')&&src.parentElement.dataset.fold)return '[data-fold="'+cssEscapeAttr(src.parentElement.dataset.fold)+'"]>summary'
  const scope=view.contains(src)?'#view ':''
  const gNode=src.getAttribute('data-graph-node')
  if(gNode) return '[data-graph-node="'+cssEscapeAttr(gNode)+'"]'
  const fk=src.getAttribute('data-focus-key')
  if(fk) return scope+'[data-focus-key="'+cssEscapeAttr(fk)+'"]'
  for(const name of ['data-bw-tree','data-bw-filter']){
    if(src.hasAttribute(name))return '#branches ['+name+'="'+cssEscapeAttr(src.getAttribute(name))+'"]'
  }
  const opAttr=src.getAttribute('data-op'), idAttr=src.getAttribute('data-id')
  if(opAttr) return scope+'[data-op="'+cssEscapeAttr(opAttr)+'"]'+(idAttr?'[data-id="'+cssEscapeAttr(idAttr)+'"]':'')
  return null
}

function openDetail(op,id,back=false,triggerEl=null,presetFocusSelector=null){
  if(!sheet.open){
    const src=triggerEl||document.activeElement
    lastFocusElement=src&&src!==document.body?src:null
    lastFocusSelector=presetFocusSelector||stableSelectorFor(src)
  }
  if(!back) modalTrail.push({op,id})
  const info={stage:[stageById,stageInfo],task:[taskById,taskInfo]}
  let heading,body,avatar=''
  if(op==='report'){
    heading=project.selectedOptions[0].textContent+' · 日报与周报'
    body=reportForm()
  }else if(op==='links'){
    heading='管理本项目关联'
    body=linkManager(false)
  }else if(op==='edit'||op==='new'){
    heading=id?'编辑本地里程碑':'新建本地里程碑'
    body=editor(id)
    dirtyEdit=false
  }else{
    dirtyEdit=false
    const entry=info[op]
    if(!entry) return closeDetail()
    const [find,display]=entry,obj=find(id)
    if(!obj)return closeDetail()
    heading=label(obj.name)
    const who=team?.[op](id)
    if(who)avatar=face(who,36)
    body=display(obj)
    if(avatar)body='<p class="hint" role="status" data-avatar-note hidden></p>'+body
  }
  sheet.classList.toggle('milestone-editor',op==='edit'||op==='new')
  sheet.classList.toggle('link-manager',op==='links')
  sheet.classList.toggle('report-preview',op==='report')
  const backButton=modalTrail.length>1?btn('back','','返回'):''
  sheet.innerHTML='<div class="dialog-top">'+backButton+avatar+'<h2 id="heading">'+esc(heading)+
    '</h2>'+small('close','','close','关闭')+'</div><div class="body">'+body+'<div id="saveError" role="alert"></div></div>'
  loadAvatars(sheet)
  if(!sheet.open)sheet.showModal()
  if(op==='report')generateReport()
  sheet.scrollTop=0
  if(el('name'))el('name').focus()
  else sheet.querySelector('.dialog-top button')?.focus()
}
function restoreTriggerFocus(){
  const toFocus=(lastFocusElement&&lastFocusElement.isConnected)?lastFocusElement:(lastFocusSelector?document.querySelector(lastFocusSelector):null)
  lastFocusElement=null
  lastFocusSelector=null
  toFocus?.focus?.({preventScroll:true})
}
function flushPendingRefresh(){
  if(pendingRefresh&&!saving&&!refreshing&&!sheet.open&&(data||portfolio)){
    pendingRefresh=false
    loadBoard(false,true)
  }
}
function closeDetail(skipRefresh=false){
  invalidateReport()
  pendingLink=null
  modalTrail=[]
  dirtyEdit=false
  if(sheet.open) sheet.close()
  sheet.replaceChildren()
  restoreTriggerFocus()
  if(!skipRefresh) flushPendingRefresh()
}
function back(){
  dirtyEdit=false
  modalTrail.pop()
  const last=modalTrail.at(-1)
  if(last)openDetail(last.op,last.id,true)
  else closeDetail()
}
function order(){
  return [...new Set([...data.stages.map(s=>s.id),...data.layout.order])]
}
function edited(id){
  const groupId=id||'local-'+crypto.getRandomValues(new Uint32Array(4)).join('-')
  const selected=Array.from(sheet.querySelectorAll('input[name=task]:checked'),box=>routeId(box.value))
  const hidden=data.layout.groups.find(g=>g.id===id)?.tasks.filter(t=>!taskById(t))||[]
  const groups=data.layout.groups.filter(g=>g.id!==id).map(g=>({...g,tasks:g.tasks.filter(t=>!selected.includes(t))}))
  const original=el('due').value, extension=el('extension').value
  groups.push({id:groupId,name:el('name').value.trim(),due:extension||original,...(extension?{originalDue:original}:{}),
    completed:el('completed').checked,accepted:el('accepted').checked,tasks:[...selected,...hidden]})
  return {groups,order:id?order():[groupId,...order()]}
}
let saving=false
async function save(layout,share=false,link=null){
  if(saving||!data)return
  // Bind mutation strictly to the active visible project so stale responses can never cause cross-project actions.
  const targetId=data.project?.id
  if(!targetId||targetId!==activeProjectId||(project.value&&selectedProject()!==targetId)) return
  const autoItem=link?.key?.startsWith('auto-item-')
  const freeBefore=autoItem?unassigned().length:0
  ++projectsSeq
  saving=true
  project.disabled=true
  el('refresh').disabled=true
  sheet.setAttribute('aria-busy','true')
  try{
    let result
    if(link)result=await api('link',{...link,id:targetId,revision:data.linkRevision})
    else if(share)await api('share',{id:targetId,enabled:!data.shared})
    else await api('organize',{id:targetId,layout,expectedRevision:data.layout?.revision??0})
    dirtyEdit=false
    if(targetId!==activeProjectId)return
    closeDetail(true)
    if(link){
      data=null
      view.innerHTML=empty('正在刷新项目关联…','refresh')
    }
    await loadBoard(false)
    if(link&&targetId===activeProjectId){
      const refreshed=data?.project.id===targetId&&data.linkRevision===result.revision
      let text=link.keys?'已确认 '+result.count+' 个成员会话':link.remove?'已解除该来源':'已保存关联设置'
      if(autoItem&&refreshed){
        const freeAfter=unassigned().length
        text=(link.remove?'已停用':'已恢复')+(freeBefore!==freeAfter?' · 未归组 '+freeBefore+'→'+freeAfter:'')
      }
      el('stamp').classList.add('feedback')
      el('stamp').textContent=refreshed?text:'设置已保存，请刷新核对'
    }
  }catch(err){
    if(targetId!==activeProjectId)return
    const msg=link?.lookup==='group'?'来源可能已变更或保存冲突，请刷新核对结果后重新选择。':label(String(err?.message||''))
    if(link&&sheet.open){
      if(pendingLink)cancelPlan()
      el('saveError').innerHTML=esc(msg||'保存结果未知，请刷新核对。')+' '+btn('reload-conflict','','刷新')
      el('saveError').scrollIntoView?.({block:'nearest'})
      return
    }
    const isConflict=err?.code==='conflict'||/其他窗口|冲突/.test(msg)
    if(sheet.open){
      el('saveError').innerHTML=isConflict
        ?esc('本地分组已在其他窗口更新，原数据未覆盖。请先刷新获取最新分组。')+' '+btn('reload-conflict','','立即刷新')
        :esc(msg||'未能保存本地分组，请检查输入后重试。')
    }else{
      alertText=isConflict?'本地分组已在其他窗口更新，请刷新后再调整顺序':(share?'未能更改共享状态，请重试':'未能保存排序，请重试')
      notice()
    }
  }finally{
    saving=false
    sheet.removeAttribute('aria-busy')
    project.disabled=false
    el('refresh').disabled=false
  }
}
function move(id,delta){
  const ids=order(), i=ids.indexOf(id), j=i+delta
  if(j<0||j>=data.stages.length)return
  ids.splice(i,1)
  ids.splice(j,0,id)
  return save({...data.layout,order:ids})
}

async function handle(button,triggerEl=null){
  const {op}=button.dataset
  const id=routeId(button.dataset.id)
  if(saving)return
  if(op==='retry')return loadBoard(true)
  if(op==='reload-conflict'){closeDetail(true);return loadBoard(false)}
  if(op==='portfolio-back'&&activeProjectId&&!isPortfolio())return portfolioBack()
  if(!data&&!portfolio)return
  if(op==='links'&&data){
    closeSettings()
    return openDetail('links','',false,el('settings-toggle'))
  }
  if(op==='report'&&reportPreview)return openDetail('report','',false,button)
  if(op==='generate-report')return generateReport()
  if(op==='copy-report')return copyReport(button)
  if(op==='close')return closeDetail()
  if(op==='back')return back()
  if(op==='goto')return go(id)
  if(portfolio){
    if(op==='drill')return drill(id,button)
    return
  }
  if(op==='deliveries')return go('task','all',true)
  if(op==='timeline'||op==='clear-search'&&deliveryView){
    if(op==='timeline')deliveryView=id==='deliveries'
    filter='all'
    query=''
    dates={...resetDates(),basis:deliveryView?'finished':'created'}
    return render()
  }
  if(op==='sort-stages'){sortStages=!sortStages;return render()}
  if(op.startsWith('team-')&&page==='agent')return BoardTeam.handle(button,teamContext())
  if(op==='agent')return openAgent(id)
  if(op==='tree')return openTree(id)
  if(op==='range'){deliveryRange=id;return render()}
  if(op==='unassigned')return go('task','free')
  if(op==='share')return save(null,true)
  if(op==='source-section'){
    const target=el(id)
    el('group-name').value=''
    el('item-number').value=''
    resetBatch()
    const results=el('link-results')
    results.dataset.seq=String(Number(results.dataset.seq||0)+1)
    results.replaceChildren()
    el('saveError').textContent=''
    target.focus()
    target.scrollIntoView({block:'start'})
    return
  }
  if(op==='lookup')return findLinks(id)
  if(op==='add-members'){
    const keys=selectedMembers().map(el=>routeId(el.dataset.member))
    if(keys.length)return previewLink({keys,remove:false,lookup:el('link-results').dataset.lookup})
    return
  }
  if(op==='cancel-plan')return cancelPlan()
  if(op==='confirm-plan'||op==='confirm-remove-link'){
    if(!pendingLink)return
    const change=pendingLink
    if(change.lookup==='group')return save(null,false,{...change,groupName:el('group-name').value})
    return save(null,false,change)
  }
  if(['restore-link','remove-link','add-link'].includes(op)){
    const edit={key:id,remove:op==='remove-link',...(op==='add-link'?{lookup:el('link-results').dataset.lookup}:{})}
    if(data.coverage)return previewLink(edit)
    if(edit.remove){
      pendingLink=edit
      button.dataset.op='confirm-remove-link'
      button.textContent='确认解除'
      button.insertAdjacentHTML('beforebegin',hint('仅解除此关联，不删除原群聊或原事项。'))
      return
    }
    return save(null,false,edit)
  }
  if(op==='filter'){
    for(const chip of view.querySelectorAll('.chip')){
      chip.classList.toggle('chosen',chip===button)
      chip.setAttribute('aria-pressed',String(chip===button))
    }
    filter=id
    return updateRows()
  }
  if(op==='clear-search')return go(page)
  if(op==='save'){
    if(!el('name').value.trim()){el('name').value='';el('name').reportValidity();return}
    const due=el('due'), extension=el('extension')
    extension.setCustomValidity(extension.value&&(!due.value||extension.value<=due.value)?'延期日期必须晚于原计划截止日':'')
    if(!due.reportValidity()||!extension.reportValidity())return
    return save(edited(id))
  }
  if(op==='delete'){
    button.dataset.op='confirm'
    button.textContent='确认删除分组'
    return
  }
  if(op==='confirm')return save({groups:data.layout.groups.filter(g=>g.id!==id),order:order().filter(k=>k!==id)})
  if(op==='up'||op==='down')return move(id,op==='up'?-1:1)
  return openDetail(op,id,false,triggerEl||button)
}

function resetProjectState(nextId){
  if(presentation)endPresentation()
  invalidateReport()
  portfolio=null
  data=team=null
  teamState={}
  branchState={}
  treeTarget=''
  deliveryRange='today'
  avatarRequests.clear()
  avatarThumbs.clear()
  avatarSlots.clear()
  botNames.clear()
  activeProjectId=nextId||''
  deliveryView=sortStages=false
  lastSuccessAt=0
  alertText=''
  pendingRefresh=false
  page='home'
  dates=resetDates()
  filter='all'
  query=''
  foldState.clear()
  render(null)
  document.documentElement.scrollTop=0
  view.innerHTML=empty(nextId?'正在读取本机数据…':'请先在 Orca 打开一个本机项目',nextId?'refresh':'home')
}

function applyCatalog({projects}){
  if(!projects.length){
    project.innerHTML='<option value="">暂无项目</option>'
    return ''
  }
  const keep=activeProjectId&&!isPortfolio()&&projects.some(p=>p.id===activeProjectId)
  allProjectsId='__all__'
  while(projects.some(p=>p.id===allProjectsId))allProjectsId+='_'
  const names=numberedNames(projects,'name','id')
  project.innerHTML='<option value="'+allProjectsId+'">全部项目</option>'+projects.map(p=>
    '<option value="'+esc(routeKey(p.id))+'">'+esc(label(names.get(p.id)))+'</option>').join('')
  const id=keep?activeProjectId:allProjectsId
  project.value=routeKey(id)
  return id
}

async function loadBoard(reload=false,background=false){
  if(background&&sheet.open){pendingRefresh=true;return}
  invalidateReport()
  const token=++seq
  const pToken=reload?++projectsSeq:projectsSeq
  const fromRefresh=document.activeElement===el('refresh')
  refreshing=true
  el('refresh').disabled=true
  project.disabled=reload
  el('stamp').classList.remove('feedback')
  el('stamp').textContent='更新中…'
  if(!data&&!portfolio)view.innerHTML=empty('正在读取本机数据…','refresh')
  try{
    let id=selectedProject()
    if(reload){
      const cat=await api('projects')
      if(token!==seq||pToken!==projectsSeq) return
      id=applyCatalog(cat)
    }
    if(token!==seq)return
    alertText=''
    project.disabled=!id||saving
    if(id!==activeProjectId){
      resetProjectState(id)
    }
    if(!id){resetProjectState('');el('stamp').textContent='暂无项目';return}
    const all=isPortfolio()
    const next=all?await BoardData.load(api,{force:reload}):await api('board',{id})
    if(token!==seq||id!==activeProjectId||selectedProject()!==id)return
    if(!all&&next.project?.id!==id)throw Error('项目不匹配')
    const typing=view.contains(document.activeElement)&&document.activeElement.matches('input,select,textarea')
    if(sheet.open||(background&&typing)){
      pendingRefresh=true
      el('stamp').textContent=data?time(data.updated)+' 待更新':''
      return
    }
    pendingRefresh=false
    avatarRequests.clear()
    botNames.clear()
    invalidateReport()
    if(all){
      if(reload)treeReadings.clear()
      const model=BoardData.build({projects:next.projects,now:Date.now(),partial:next.partial})
      portfolio={projects:next.projects,model,partial:model.partial,projectNames:numberedNames(model.projects,'projectName','projectId'),
        updated:next.updated}
    }else{
      data=next
      team=teamFor(data,Date.now())
      rememberTrees(id,data.branches)
    }
    lastSuccessAt=next.updated||Date.now()
    el('stamp').textContent=time(lastSuccessAt)+' 更新'
    render()
    return true
  }catch(err){
    if(token!==seq)return
    const sameProject=Boolean((portfolio||data?.project?.id===activeProjectId)&&activeProjectId===selectedProject())
    if(sameProject){
      const stampTime=time(lastSuccessAt)
      el('stamp').textContent=stampTime+' 缓存'
      alertText='刷新失败，当前显示上次结果（上次成功 '+stampTime+'）'
      notice()
    }else{
      data=null
      el('stamp').textContent='读取失败'
      alertText=''
      view.innerHTML='<div class="empty error-state" role="alert">'+icon('alert')+'<strong>项目数据暂不可用</strong><small>无法读取本机数据，请检查 Orca 和插件状态</small>'+btn('retry','','重试','secondary')+'</div>'
      notice()
    }
  }finally{
    if(token===seq){
      refreshing=false
      el('refresh').disabled=saving
      project.disabled=!project.value||saving
      el('refresh').title='刷新数据 · '+el('stamp').textContent
      if(fromRefresh&&document.activeElement===document.body)el('refresh').focus({preventScroll:true})
    }
  }
}

project.addEventListener('change',()=>{
  const nextId=selectedProject()
  if(sheet.open&&dirtyEdit){
    const ok=typeof window.confirm==='function'?window.confirm('当前里程碑有未保存的修改，切换项目将丢失更改，是否继续？'):false
    if(!ok){
      project.value=routeKey(activeProjectId)
      return
    }
    closeDetail(true)
  }else if(sheet.open){
    closeDetail(true)
  }
  ++projectsSeq
  returnToPortfolio=null
  resetProjectState(nextId)
  loadBoard()
})
el('refresh').addEventListener('mousedown',event=>{if(view.contains(document.activeElement))event.preventDefault()})
el('refresh').onclick=()=>loadBoard(true)

document.addEventListener('click',event=>{
  if(el('settings').open&&!el('settings').contains(event.target))closeSettings()
  const button=event.target.closest?.('[data-op]')
  if(button&&!button.closest('#branches'))handle(button)
})
document.addEventListener('keydown',event=>{
  if(event.key==='Escape'&&el('settings').open){
    event.preventDefault()
    closeSettings()
    return el('settings-toggle').focus()
  }
  if(event.key==='Escape'&&presentation&&!sheet.open){
    event.preventDefault()
    return endPresentation()
  }
  if(el('nav').contains(event.target)&&['ArrowLeft','ArrowRight','Home','End'].includes(event.key)){
    event.preventDefault()
    const choices=[...el('nav').children]
    const index=event.key==='Home'?0:event.key==='End'?choices.length-1:(choices.indexOf(event.target)+(event.key==='ArrowLeft'?-1:1)+choices.length)%choices.length
    choices[index].focus()
    choices[index].click()
    return
  }
  if(['group-name','item-number'].includes(event.target.id)&&event.key==='Enter'&&!event.isComposing&&event.keyCode!==229&&!saving){
    event.preventDefault()
    return findLinks(event.target.id==='item-number'?'item':'group')
  }
})
document.addEventListener('focusout',event=>{
  if(view.contains(event.target)&&event.target.matches('input,select,textarea'))setTimeout(flushPendingRefresh,0)
})
sheet.addEventListener('focusin',event=>{
  if(event.target.hasAttribute('data-member'))event.target.closest('.member-pick').scrollIntoView?.({block:'nearest'})
})
document.addEventListener('input',event=>{
  if(event.target.id==='report-date'||event.target.id==='report-period')return invalidateReport()
  if(event.target.hasAttribute('data-member')){
    const results=el('link-results')
    results.dataset.seq=String(Number(results.dataset.seq||0)+1)
    reviewBatch(selectedMembers())
    event.target.closest('.member-pick').scrollIntoView?.({block:'nearest'})
    return
  }
  if(event.target.id==='item-number'||event.target.id==='group-name'){
    resetBatch()
    const results=el('link-results')
    const other=el(event.target.id==='item-number'?'group-name':'item-number')
    if(other)other.value=''
    el('saveError').textContent=''
    results.dataset.seq=String(Number(results.dataset.seq||0)+1)
    results.textContent=''
    return
  }
  if(event.target.id==='query'){query=event.target.value;updateRows();return}
  if(sheet.open&&sheet.contains(event.target)) dirtyEdit=true
})
document.addEventListener('change',event=>{
  if(event.target.id==='report-date'||event.target.id==='report-period')return invalidateReport()
  const key=event.target.dataset?.date
  if(key&&Object.hasOwn(dates,key)){
    dates[key]=event.target.value
    el('custom-days').hidden=dates.range!=='custom'
    updateRows()
    return
  }
  if(sheet.open&&sheet.contains(event.target)&&!['item-number','group-name'].includes(event.target.id)&&!event.target.hasAttribute('data-member'))dirtyEdit=true
})
sheet.addEventListener('cancel',event=>{
  if(saving){event.preventDefault();return}
  if(pendingLink&&data.coverage){event.preventDefault();return cancelPlan()}
  event.preventDefault()
  closeDetail()
})
window.addEventListener('resize',syncHeaderOffset)
if(typeof ResizeObserver==='function'){
  const hdr=document.querySelector('header')
  if(hdr) new ResizeObserver(syncHeaderOffset).observe(hdr)
}

el('logo').innerHTML=icon('home')
el('refresh').innerHTML=icon('refresh')
el('settings-toggle').innerHTML=icon('settings')
el('settings-toggle').onclick=()=>{
  el('settings-content').innerHTML=el('settings').open?'':settings()
}
el('reports').innerHTML=icon('report')+'<span>报表</span>'
el('fullscreen').innerHTML=icon('expand')
el('fullscreen').onclick=()=>presentation?endPresentation():startPresentation()
document.addEventListener('visibilitychange',refreshCalendar)
view.addEventListener('toggle',({target})=>{
  if(target.dataset.fold&&target.isConnected)foldState.set(target.dataset.fold,target.open)
},true)
project.options[0].value=''
render()
loadBoard(true)
setInterval(()=>{
  refreshCalendar()
  if(!document.hidden&&!refreshing&&!saving&&(data||portfolio))loadBoard(false,true)
},30000)
