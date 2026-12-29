'use strict'
const el = id => document.getElementById(id)
const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[c])
const names = {home:'总览',agent:'智能体',task:'任务',stage:'里程碑',tree:'工作树'}
const moduleNames = {worktrees:'工作区',agents:'智能体',orchestration:'编排',bots:'机器人',git:'Git',history:'历史用量',sharing:'共享存储'}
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
  more:'M4 8h16M4 16h16'
}
const icon = key => '<svg aria-hidden="true" viewBox="0 0 24 24"><path d="'+symbols[key]+'"/></svg>'
const labels = {working:'工作中',dispatched:'已派发',blocked:'阻塞',waiting:'等待中',needs_you:'待你处理',
  'needs-you':'待你处理',permission:'等待授权',ready:'就绪',pending:'待处理',planned:'计划中',
  active:'活跃',inactive:'闲置',running:'执行中',in_progress:'进行中',done:'已完成',completed:'已完成',
  succeeded:'成功',failed:'失败',canceled:'已取消',cancelled:'已取消',skipped:'跳过',unknown:'未知',
  stopped:'已停止',idle:'空闲',local:'本地整理',accepted:'已验收',closed:'已关闭',unconfirmed:'未确认',
  interrupted:'已中断',paused:'已暂停',live:'在线',exited:'已退出',stale:'失联',failure:'失败',success:'成功',
  cancellation:'已取消',interruption:'已中断',approval_needed:'待授权',root_completion:'已完成'}
const good = s => ['completed','done','succeeded','success'].includes(s)
const busy = s => ['working','running','dispatched','active','in_progress','live'].includes(s)
const need = s => ['needs_you','needs-you','permission','blocked','waiting','failed','interrupted','failure'].includes(s)
const explicitIdle = s => ['idle','ready','done','completed','succeeded','stopped','inactive','canceled','cancelled'].includes(s)
const isKnownState = s => Boolean(s && Object.prototype.hasOwnProperty.call(labels,s))
const isUnknownState = s => !s || s==='unknown' || !isKnownState(s)
const STALE_ACTIVITY_MS = 30 * 60 * 1000
const color = s => good(s)||s==='accepted'?'ok':busy(s)?'live':need(s)?'warn':'neutral'
const stateCue = s => {
  if(good(s)||s==='accepted') return '✓'
  if(busy(s)) return '●'
  if(s==='failed'||s==='interrupted'||s==='failure') return '✕'
  if(need(s)) return '▲'
  if(!isKnownState(s)||s==='unknown') return '?'
  return '○'
}
const stateText = s => isKnownState(s)?labels[s]:(s?'未知('+s+')':'未知')
const badge = s => '<span class="badge '+color(s)+'"><span class="cue" aria-hidden="true">'+stateCue(s)+'</span>'+esc(stateText(s))+'</span>'
const attr = (op,id='') => ' type="button" data-op="'+op+'" data-id="'+esc(id)+'"'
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
const compact = n => n==null?'—':n>=1e6?(n/1e6).toFixed(1)+'M':n>=1000?(n/1000).toFixed(1)+'K':String(n)
const word = parts => parts.filter(Boolean).map(esc).join(' · ')
const countDone = tasks => tasks.filter(t=>t&&good(t.status)).length
const api = (method,payload={}) => window.orca.plugin.request(method,payload,{timeoutMs:60000})
const prefsKey = 'activeProject'
const MAX_GRAPH_AGENTS = 48

// Redact local filesystem paths in Relationship Graph labels, tooltips, states, sources, and reasons
// (including log_C:/..., log_/home/..., log_../..., log_~/..., 日志在/home/..., “/home/...”, 请看../secret, //server/share/...)
// while keeping /api/v1/users & https:// intact.
const GRAPH_OS_ROOTS='Users|home|etc|var|tmp|opt|root|proc|sys|mnt|srv|usr|bin|sbin|dev|lib|boot|run|media|Library|Volumes|Applications|System|private|workspace|workspaces|data|repos|projects'
const GRAPH_OS_PATH_RE=new RegExp('(?:^|[^A-Za-z0-9.\\-/])\\/(?:'+GRAPH_OS_ROOTS+')(?:\\/|$)')
const GRAPH_TRAVERSAL_RE=/(?:^|[^A-Za-z0-9.])\.\.(?:[\\/]|$)/
const GRAPH_HOME_REL_RE=/(?:^|[^A-Za-z0-9.\-/])~[\\/]/
const GRAPH_UNC_SLASH_RE=/(?<!:)\/\/[^\s/]+\/[^\s/]+/
const GRAPH_DRIVE_OR_FILE_RE=/(?:(?:^|[^A-Za-z])[A-Za-z]:[\\/]|\\\\[^\s\\]+|file:\/\/)/i
const GRAPH_SAFE_STAGES=new Set([
  'working','ready','dispatched','completed','failed','settled','input_accepted',
  'waiting','blocked','idle','running','starting','stopping','released','cancelled',
  'canceled','done','succeeded','in_progress','pending','paused','active','inactive'
])
function safeGraphStage(raw){
  const v=String(raw||'').trim().toLowerCase()
  return GRAPH_SAFE_STAGES.has(v)?v:''
}
function redactGraphText(s){
  const str=String(s??'')
  if(!str) return ''
  return (GRAPH_DRIVE_OR_FILE_RE.test(str)||GRAPH_UNC_SLASH_RE.test(str)||GRAPH_HOME_REL_RE.test(str)||GRAPH_TRAVERSAL_RE.test(str)||GRAPH_OS_PATH_RE.test(str))
    ? '[路径已省略]'
    : str
}
const safeGraphStateText = s => isKnownState(s)?labels[s]:(s?'未知('+redactGraphText(s)+')':'未知')

// Deterministic opaque key for graph DOM attributes (never leaks raw orcaSessionId/paneKey/paths into SVG attributes).
function opaqueGraphKey(logicalKey){
  let h1=0x811c9dc5, h2=0x01000193
  const str=String(logicalKey)
  for(let i=0;i<str.length;i++){
    const c=str.charCodeAt(i)
    h1=Math.imul(h1^c,0x01000193)>>>0
    h2=Math.imul(h2^(c+i),0x85ebca6b)>>>0
  }
  return 'gn-'+h1.toString(16).padStart(8,'0')+h2.toString(16).padStart(8,'0')
}

function elapsed(ts){
  if(!ts||ts<=0) return ''
  const diff=Math.max(0,Date.now()-ts)
  const mins=Math.floor(diff/60000)
  if(mins<1) return '<1m'
  if(mins<60) return mins+'m'
  const hours=Math.floor(mins/60)
  if(hours<24) return hours+'h '+(mins%60)+'m'
  return Math.floor(hours/24)+'d '+(hours%24)+'h'
}
function truncateText(str,max){
  const s=String(str||'')
  return s.length>max?s.slice(0,max-1)+'…':s
}
// CJK + wide-Latin aware visual width truncation so SVG labels never overflow 192px/154px node boxes.
function truncateVisual(str,maxUnits){
  const s=String(str||'')
  let used=0, out=''
  for(const ch of s){
    const cp=ch.codePointAt(0)
    const w=cp>0x2e7f?2.0:/[MWQG@%&]/.test(ch)?1.65:/[A-Z]/.test(ch)?1.25:/[il1.,:;!|'` ]/.test(ch)?0.65:1.0
    if(used+w>maxUnits) return out+'…'
    out+=ch
    used+=w
  }
  return out
}

function cssEscapeAttr(val){
  return String(val??'').replace(/\\/g,'\\\\').replace(/"/g,'\\"')
}

let data=null, page='home', query='', filter='all', seq=0, projectsSeq=0, refreshing=false, alertText='', modalTrail=[]
let activeProjectId='', lastSuccessAt=0, moduleLastSuccess={}, pendingRefresh=false, dirtyEdit=false
let agentFilter='all', agentProvider='', agentTree='', agentQuery='', agentView='tree', graphCompact=false, graphShowAll=false
let selectedGraphKey='', selectedAgentId=''
let sortStages=false,fullGraph=false,previewOpen=true
const foldState=new Map()
const foldAttr=(key,initial=false)=>' data-fold="'+esc(key)+'"'+((foldState.get(key)??initial)?' open':'')
let pinnedAgentIds=new Set()
let lastFocusSelector=null, lastFocusElement=null, currentGraphState=null
let graphNodeLookup=new Map()

const view=el('view'), sheet=el('sheet'), project=el('project')
const taskById=id=>data?.tasks.find(t=>t.id===id)
const stageById=id=>data?.stages.find(s=>s.id===id)
const treeById=id=>data?.trees.find(w=>w.id===id)
const agentById=id=>data?.agents.find(a=>a.id===id)
const botById=id=>id?(data?.bots||[]).find(b=>b.id===id):null
const treeCoordinatorId=w=>w?.botId||(w?.bot?'bot:'+w.bot:'')
function parentById(id){
  if(!id) return null
  const p=(data?.parents||[]).find(x=>x.id===id)||botById(id)
  if(p) return p
  const botTree=(data?.trees||[]).find(w=>treeCoordinatorId(w)===id)
  if(botTree) return {id,name:botTree.bot||'工作区负责人',kind:'机器人（元数据缺失）',state:'unknown',missingMeta:true}
  return null
}

// A workspace owner coordinates a root session. Its provider still identifies the executor.
function agentOwner(a){
  if(a.ownerSource==='归属冲突')return {}
  if(a.ownerId)return {bot:botById(a.ownerId),role:a.ownerSource}
  if(a.source==='group-chat') return {bot:botById(a.botId),role:'群聊关联'}
  if(a.botId) return {bot:botById(a.botId),role:'所属机器人'}
  // Resolve against this project's full snapshot, including parents hidden by a filter.
  const visited=new Set([a.id])
  let current=a
  while(current.parent){
    if(visited.has(current.parent)) return {}
    const parent=agentById(current.parent)
    if(!parent){
      const external=(data.parents||[]).find(p=>p.id===current.parent)
      if(currentPanel()&&!external?.botId)return {}
      return {bot:botById(external?.botId||external?.id),role:'协调方'}
    }
    if(parent.ownerSource==='归属冲突')return {}
    if(parent.ownerId)return {bot:botById(parent.ownerId),role:'来自父会话'}
    if(parent.botId) return {bot:botById(parent.botId),role:parent.parent?'来自父会话':'来自主会话'}
    visited.add(parent.id)
    current=parent
  }
  if(data.coverage)return {}
  return {bot:botById(treeById(current.workspace)?.botId),role:'工作区负责人'}
}
const ownerLabel=o=>o.bot||o.role==='群聊关联'?'<small class="agent-owner">'+word([o.role,o.bot?.name])+'</small>':''
const avatarAttr=bot=>bot?' data-avatar="'+data.bots.indexOf(bot)+'"':''
const avatarStamp=bot=>'<span class="stamp" aria-hidden="true"'+avatarAttr(bot)+'>'+icon('agent')+'</span>'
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
  if(first==null||first.reason==='default')return {}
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

function avatarProblem(slot,reason){
  if(!slot.isConnected||!Object.hasOwn(avatarMessages,reason))return
  const message=avatarMessages[reason]
  slot.setAttribute('title',message)
  if(slot.closest('.dialog-top')){
    const note=sheet.querySelector('[data-avatar-note]')
    if(note){note.textContent=message;note.hidden=false}
  }
}

function loadAvatars(root){
  for(const slot of root.querySelectorAll('[data-avatar]')){
    const bot=data.bots[slot.dataset.avatar]
    if(!bot) continue
    if(!avatarRequests.has(bot.id)){
      if(avatarRequests.size>=32)avatarRequests.delete(avatarRequests.keys().next().value)
      avatarRequests.set(bot.id,avatarThumbnail(bot.id).catch(()=>({reason:'request'})))
    }
    avatarRequests.get(bot.id).then(result=>{
      if(!slot.isConnected)return
      const {src,version}=result
      if(!src){
        avatarThumbs.delete(bot.id)
        return avatarProblem(slot,result.reason)
      }
      if(version&&!avatarThumbs.has(bot.id)&&avatarThumbs.size>=32)avatarThumbs.delete(avatarThumbs.keys().next().value)
      if(version)avatarThumbs.set(bot.id,result)
      const svg=slot.localName==='g'
      const image=svg?document.createElementNS(slot.namespaceURI,'image'):new Image()
      image.addEventListener('load',()=>slot.classList.add('loaded'))
      image.addEventListener('error',()=>{
        image.remove()
        if(!slot.isConnected)return
        avatarThumbs.delete(bot.id)
        avatarProblem(slot,'decode')
      })
      if(svg){
        image.setAttribute('width','18')
        image.setAttribute('height','18')
        image.setAttribute('clip-path','url(#g-avatar-circle)')
        image.setAttribute('href',src)
      }else{
        image.alt=''
        image.src=src
      }
      slot.append(image)
    })
  }
}
const stageFor=id=>data?.stages.find(s=>s.tasks.includes(id))
const unassigned=()=>data?data.tasks.filter(t=>!stageFor(t.id)):[]
const jobsFor=a=>data?data.tasks.filter(t=>t.agentId===a.id):[]
const currentAttempt=job=>{
  if(!job||!Array.isArray(job.attempts)||!job.attempts.length) return null
  return job.attempts.find(d=>d.id===job.current)||job.attempts[0]
}
// Deterministic winning task/dispatch selector (matches src/core.ts selectWinningTask).
function winningJobFor(a){
  const jobs=jobsFor(a)
  if(!jobs.length) return null
  const ranked=jobs.map(t=>{
    const attempt=currentAttempt(t)
    const activeOrAttn=
      busy(t.status)||need(t.status)||
      busy(attempt?.state||'')||need(attempt?.state||'')||
      attempt?.liveness==='live'||Boolean(attempt?.attention?.requiresAction)
    const tier=activeOrAttn?0:(!good(t.status)?1:2)
    const created=parseIsoMs(t.created)
    const ts=Math.max(attempt?.livenessObservedAt||0,parseIsoMs(t.finished),created)
    return {task:t,attempt,tier,ts,created}
  })
  ranked.sort((x,y)=>{
    if(x.tier!==y.tier) return x.tier-y.tier
    if(x.ts!==y.ts) return y.ts-x.ts
    const dc=y.created-x.created
    if(dc!==0) return dc
    return String(x.task.id).localeCompare(String(y.task.id))
  })
  return {task:ranked[0].task,attempt:ranked[0].attempt}
}
function cohesiveTelemetry(a){
  const win=winningJobFor(a)
  const att=win?.attempt
  const hasAttLiveness=Boolean(att&&(att.liveness!==undefined||att.livenessObservedAt!==undefined||att.livenessSource!==undefined))
  // Never borrow telemetry from a different dispatch; only fall back to agent-level fields when no winning dispatch exists
  // or when the winning task matches linkBoard's primaryTaskId (or legacy fixture without primaryTaskId).
  const canFallback=!att||!a.primaryTaskId||win.task.id===a.primaryTaskId
  const stageRaw=(att&&att.stage)||(canFallback?a.stage:'')
  return {
    job:win?.task||null,
    attempt:att||null,
    model:(att&&att.model)||(canFallback?a.model:'')||'',
    liveness:hasAttLiveness?att.liveness:(canFallback?a.liveness:undefined),
    livenessObservedAt:hasAttLiveness?att.livenessObservedAt:(canFallback?a.livenessObservedAt:undefined),
    livenessSource:hasAttLiveness?att.livenessSource:(canFallback?a.livenessSource:undefined),
    stage:safeGraphStage(stageRaw),
    attention:(att&&att.attention)||(canFallback?a.attention:undefined),
    nextAction:(att&&att.nextAction)||(canFallback?a.nextAction:'')||''
  }
}
const agentModel=a=>cohesiveTelemetry(a).model
const isLivenessStale=a=>{
  const tel=cohesiveTelemetry(a)
  if(tel.liveness==='stale') return true
  if(tel.liveness==='live'&&tel.livenessObservedAt>0&&Date.now()-tel.livenessObservedAt>STALE_ACTIVITY_MS) return true
  return false
}
const isFailedAgent=a=>{
  const tel=cohesiveTelemetry(a)
  return Boolean(['failed','interrupted'].includes(a.state)||a.interrupted||a.mainOutcome==='failure'||(tel.attention?.categories||[]).includes('failure'))
}
const isAttentionAgent=a=>{
  const tel=cohesiveTelemetry(a)
  return Boolean(need(a.state)||isFailedAgent(a)||tel.attention?.requiresAction)
}
// Stale/unconfirmed liveness=live or terminal work state never counts as 运行中.
const isLiveAgent=a=>{
  if(a.historyOnly||a.activityUnknown||a.interrupted||a.mainOutcome==='failure'||['exited','dead'].includes(a.liveness)||isLivenessStale(a))return false
  if(busy(a.state)) return true
  return false
}
const isIdleAgent=a=>Boolean(explicitIdle(a.state)&&!isAttentionAgent(a)&&!isLiveAgent(a))
const agentTone=a=>isAttentionAgent(a)?'warn':isLiveAgent(a)?'live':good(a.state)?'ok':'neutral'

// Honest separation of Work State vs Connection/Liveness Observation (never fabricates heartbeat or substitutes refresh time).
const hasReportedState=s=>Boolean(s&&s!=='unknown')
function describeLiveness(a){
  const tel=cohesiveTelemetry(a)
  const obsAt=typeof tel.livenessObservedAt==='number'&&tel.livenessObservedAt>0?tel.livenessObservedAt:0
  const obsTime=obsAt?'观测 '+time(obsAt):''
  const src=tel.livenessSource?(' · '+tel.livenessSource):''
  if(tel.liveness==='live'){
    if(obsAt&&Date.now()-obsAt>STALE_ACTIVITY_MS){
      return {text:'待确认（久未更新）',tone:'warn',detail:obsTime+src}
    }
    return {text:'在线',tone:'live',detail:obsTime+src}
  }
  if(tel.liveness==='stale'){
    return {text:'待确认（失联）',tone:'warn',detail:obsTime+src}
  }
  if(tel.liveness==='exited'){
    return {text:'已退出',tone:'neutral',detail:obsTime+src}
  }
  if(tel.liveness&&tel.liveness!=='unknown'){
    return {text:labels[tel.liveness]||tel.liveness,tone:'neutral',detail:obsTime+src}
  }
  const lastActivity=a.updated||a.stateStartedAt||0
  if(busy(a.state)&&lastActivity&&Date.now()-lastActivity>STALE_ACTIVITY_MS){
    return {text:'待确认（久未更新）',tone:'warn',detail:''}
  }
  return null
}

const attentionText=a=>{
  const tel=cohesiveTelemetry(a)
  const parts=[]
  if(a.interrupted) parts.push('已中断')
  if(a.mainOutcome==='failure') parts.push('执行失败')
  if(tel.attention?.reason) parts.push(tel.attention.reason)
  else if(tel.attention?.categories?.length) parts.push(tel.attention.categories.map(c=>labels[c]||c).join('/'))
  if(tel.nextAction&&tel.nextAction!=='none') parts.push('建议: '+(labels[tel.nextAction]||tel.nextAction))
  return parts.join(' · ')
}
const sortAgents=list=>[...list].sort((a,b)=>{
  const dp=Number(pinnedAgentIds.has(b.id))-Number(pinnedAgentIds.has(a.id))
  if(dp!==0) return dp
  const rank=x=>isAttentionAgent(x)?0:isLiveAgent(x)?1:isIdleAgent(x)?2:3
  const dr=rank(a)-rank(b)
  if(dr!==0) return dr
  const dt=(b.updated||b.stateStartedAt||0)-(a.updated||a.stateStartedAt||0)
  if(dt!==0) return dt
  return String(a.name||'').localeCompare(String(b.name||''))
})
const metric = (value,label,op,id) => btn(op,id,'<strong>'+value+'</strong><span>'+label+'</span>','metric')

function syncHeaderOffset(){
  const hdr=document.querySelector('header')
  if(!hdr) return
  const h=hdr.getBoundingClientRect().height
  const tall=h>window.innerHeight*.35
  hdr.classList.toggle('tall',tall)
  if(h>0) document.documentElement.style.setProperty('--header-h',tall?'0px':Math.ceil(h+4)+'px')
  const foot=bottomNav?.matches?el('nav').getBoundingClientRect().height:0
  document.documentElement.style.setProperty('--nav-h',Math.ceil(foot+12)+'px')
}

function pending(){
  const kinds={overdue:'已逾期',decision:'待拍板',dirty:'未提交',unmerged:'未合并',behind:'落后上游',ahead:'领先上游',idle_24h:'闲置超 24 小时',attention:'需关注',failure:'失败'}
  // One destination counts once. Keep other reasons visible under its highest-priority action.
  const priority=a=>isDecision(a)?0:isBlocked(a)?1:a.tone==='warn'?2:3
  const rows=new Map()
  for(const a of [...(data?.alerts||[])].sort((a,b)=>priority(a)-priority(b))){
    if(a.op==='tree'&&a.tone==='neutral')continue
    const key=a.op+':'+a.id
    const label=kinds[a.kind]||labels[a.kind]||a.kind
    const first=rows.get(key)
    if(!first)rows.set(key,{...a,label,also:new Set()})
    else if(a.kind!==first.kind||a.summary!==first.summary){
      first.also.add(a.summary===first.summary?label:label+' · '+a.summary)
    }
  }
  return [...rows.values()]
}

const isDecision=a=>['needs_you','needs-you','decision','approval_needed','permission','input_required'].includes(a.kind)
const isBlocked=a=>['blocked','failure','failed','error','interrupted','overdue','timeout','stalled','conflict','rate_limited'].includes(a.kind)
function actionNote(a){
  const step={
    decision:'查看决策问题并答复',needs_you:'打开事项确认选择','needs-you':'打开事项确认选择',
    permission:'核对授权范围',approval_needed:'核对授权范围',overdue:'核实进度或调整截止日',
    waiting:'核对等待条件',blocked:'查看依赖并解除阻塞',behind:'核对上游差异',
    interrupted:'核对中断记录，再决定是否重试',failure:'查看失败原因',failed:'查看失败原因'
  }
  const agent=a.op==='agent'&&agentById(a.id)
  const task=a.op==='task'&&taskById(a.id)
  const blockers=task&&a.kind==='blocked'?task.deps.map(taskById).filter(t=>t&&!good(t.status)):[]
  const reason=agent?attentionText(agent):a.op==='stage'&&a.kind!=='overdue'?stageById(a.id)?.detail:
    blockers.length?'未完成依赖 '+blockers.map(t=>t.name).join('、'):task&&isBlocked(a)?task.result:''
  return [truncateText(reason||'',92),step[a.kind]||'打开详情核对'].filter(Boolean).join(' · ')
}
const partialModule=k=>Boolean(data.modules?.[k]&&(!data.modules[k].ok||data.modules[k].partial))
function overviewRows(){
  const today=localDay(new Date())
  const onDay=value=>{const d=eventDate(value);return d&&localDay(d)===today}
  const delivered=data.stages.filter(s=>stageDone(s)&&(onDay(s.finished)||(s.accepted&&onDay(s.acceptedAt)))).sort((a,b)=>lastEvent(b)-lastEvent(a))
  const running=[...dedupedAgents().values()].filter(isLiveAgent)
  const active=data.stages.filter(s=>busy(s.state)&&!stageDone(s))
  const tasks=data.tasks.filter(t=>busy(t.status))
  return {delivered,running,active,tasks,review:data.stages.filter(awaiting)}
}
function overviewList(id){
  const {delivered,running,active,tasks,review}=overviewRows()
  if(id==='review')return hint('完成后待核对的记录。自动事项没有验收字段，不能据此判断项目验收结果。')+
    (review.map(s=>stageRow(s)).join('')||empty('暂无待核对记录'))
  if(id==='delivered')return hint('按今天实际完成、关闭或验收的事项与本地里程碑去重，不计单次派发。')+
    (delivered.map(s=>stageRow(s)).join('')||empty('今天暂无已记录交付'))
  return title('运行中会话 · '+running.length)+(running.map(a=>agentRow(a,{compact:true})).join('')||hint('未观测到运行中会话。'))+
    title('进行中事项 · '+active.length)+active.map(s=>stageRow(s)).join('')+
    title('进行中派发 · '+tasks.length)+tasks.map(taskRow).join('')
}
const linkButton=()=>btn('links','','管理关联'+(data.links?.length?' · '+data.links.length:''),'secondary')
function sourceSummary(){
  const c=data.coverage
  if(!c)return '<div class="source-bar">'+linkButton()+'</div>'
  const count=c.pending||c.gap
  const message=c.gap?'本机另有 '+c.gap+' 条未归属事项，需核对项目。':
    count?'可核对其他成员会话，确认后跟进该会话的新事项。':
    c.members?'仅统计能确认归属的记录，运行状态以实时观测为准。':'暂无已确认的群成员，可按事项编号查找。'
  const cta=count?btn('links','pending','待核对'+(c.pending?' · '+c.pending+' 个会话':''),'primary'):''
  return '<section class="source-summary"><div class="fill"><b>'+icon('agent')+'群成员会话 '+c.members+
    '</b> <span>跟进新事项 '+c.followed+'</span><small>'+esc(message)+'</small></div>'+
    '<div class="source-actions">'+cta+linkButton()+'</div></section>'
}
function workToday(){
  const {delivered,running,active,tasks}=overviewRows()
  const work=active.slice(0,2).map(s=>stageRow(s)).join('')+
    running.slice(0,2).map(a=>agentRow(a,{compact:true})).join('')
  return '<div class="columns"><section>'+title('运行中',btn('overview','running','查看全部'+icon('right')))+
    hint(running.length+' 个会话 · '+active.length+' 项事项 · '+tasks.length+' 条派发')+
    (work||tasks.slice(0,2).map(taskRow).join('')||hint('暂无已确认的进行中记录。'))+'</section>'+
    '<section>'+title('今日项目交付',data.coverage?'':linkButton())+
    (delivered.slice(0,3).map(s=>stageRow(s)).join('')||hint('暂无今天完成、关闭或验收的项目记录。'))+
    (delivered.length>3?btn('overview','delivered','全部 '+delivered.length+' 项'+icon('right')):'')+
    hint('仅统计已关联的事项与本地里程碑，可按事项编号补充。')+'</section></div>'
}
function versionHints(){
  const rows=data.trees.flatMap(w=>{
    const g=w.git
    if(!g)return []
    const notes=[g.ahead?'领先上游 '+g.ahead+' 个提交':'',g.localAhead?'分支独有 '+g.localAhead+' 个提交':'',
      g.changes?g.changes+' 项未提交修改':'',!w.main&&w.state==='inactive'&&w.updated&&Date.now()-w.updated>86400000?'闲置超 24 小时':''].filter(Boolean)
    return notes.length?[btn('tree',w.id,'<span class="fill">'+esc(w.name)+'<small>'+word(notes)+'</small></span>'+icon('right'),'row')]:[]
  })
  return rows.length?'<section class="version-notes">'+title('版本提示')+hint('按本机跟踪记录比较，不计入待办。')+rows.join('')+'</section>':''
}
function sharingFacts(){
  const file={ok:'已核实',error:'缺失或异常',disabled:'未检查',unknown:'未检测'}[data.shareFile]||'未检测'
  if(currentPanel())return '<details class="sharing-info"'+foldAttr('sharing')+'><summary>共享与发布信息 · 本机共享'+(data.shared?'允许':'关闭')+'</summary>'+
    hint('共享文件 · '+file+'。外部工具连接与发布状态请在对应客户端和发布页核对。')+
    btn('goto','stage','查看里程碑与共享设置'+icon('right'),'link')+'</details>'
  return '<div class="separate-status"><span>本机共享 · '+(data.shared?'允许':'关闭')+'</span><span>共享文件 · '+file+
    '</span><span>外部工具连接 · 未检测</span><span>版本发布 · 未核实</span></div>'
}
function hero(){
  const {delivered,running,review}=overviewRows()
  const all=pending(), decisions=all.filter(isDecision).length
  const incomplete=['orchestration','bots','agents','worktrees','git'].some(partialModule)
  const first=all.filter(a=>a.tone==='warn').slice(0,3)
  if(currentPanel()){
    const todo=first.map(todoRow).join('')||hint(incomplete?'部分记录未能读取，风险待核实。':
      all.length?'可在待办与风险中查看跟进项。':'已读记录中暂无需要决定的事项或风险。')
    return '<section class="focus-box"><div class="quick-grid">'+
      metric(all.length,'待办与风险','goto','todo')+metric(review.length,'待验收','overview','review')+
      metric(delivered.length,'今日成果','overview','delivered')+metric(running.length,'运行中会话','overview','running')+
      '</div><div class="priority-list">'+title('等我处理',btn('goto','todo','待拍板 '+decisions+icon('right'),'link'))+todo+'</div></section>'
  }
  return '<section class="focus-box"><div class="quick-grid">'+
    metric(all.length,'待办与风险','goto','todo')+metric(delivered.length,'今日成果','overview','delivered')+
    metric(running.length,'运行中会话','overview','running')+metric(review.length,'待验收','overview','review')+
    '</div><div class="focus-band"><div><small>'+esc(data.project.name)+'</small>'+
    '<h2>全部待办 '+all.length+'</h2></div>'+btn('goto','todo','查看全部'+icon('right'),'focus-go')+
    '<div class="focus-split">其中待拍板 '+decisions+'、其余待跟进 '+(all.length-decisions)+'</div></div>'+
    (first.length?'<div class="priority-list">'+first.map(todoRow).join('')+'</div>':hint(incomplete?'部分记录未能读取，风险待核实。':'已读记录中暂无需要决定的事项或风险。'))+
    (incomplete?'<div class="focus-foot">数据不全，仅统计已读记录</div>':'')+'</section>'
}
const groupingHint='停用自动事项后，没有其他里程碑的任务会变为未归组。派发完成率不受影响。'
function progressSummary(){
  const total=data.tasks.length, done=countDone(data.tasks)
  const accepted=data.stages.filter(s=>s.editable&&s.accepted).length
  const partial=partialModule('orchestration')
  const text=total?done+' / '+total+' · '+pct(done,total)+'%':partial?'读取不完整':'暂无任务'
  return '<section class="dispatch-summary"><div class="progress-key"><strong>派发任务完成率</strong><b>'+text+'</b></div>'+
    (total?'<progress value="'+done+'" max="'+total+'" aria-label="派发任务完成率"></progress>':'')+
    '<small>'+(partial?'仅部分记录 · ':'')+'按本项目任务去重 · '+unassigned().length+' 未归组 · '+data.dispatchCount+' 次派发</small>'+
    (data.hiddenLinks?.some(o=>o.number!=null)?hint(groupingHint):'')+
    '<div class="separate-status"><span>里程碑验收　'+(accepted?accepted+' 项已标记':'无明确记录')+'</span><span>派发完成不等于验收或发布</span></div>'+sharingFacts()+
    '<div class="metrics">'+metric(partial&&!total?'—':total,'派发任务','goto','task')+metric(partialModule('agents')&&!data.agents.length?'—':dedupedAgents().size,'项目会话','goto','agent')+
    metric(partialModule('worktrees')&&!data.trees.length?'—':data.trees.length,data.project.kind==='git'?'工作树':'工作区','goto','tree')+metric(partialModule('bots')&&!data.stages.length?'—':data.stages.length,'里程碑','goto','stage')+'</div></section>'
}

function auditContext(t){
  if(!/(?:巡检|审计|审查|复核|\baudit\b|\breview\b)/i.test(t.name+' '+t.result))return ''
  const evidence=[...String(t.result||'').matchAll(/(?:\bHEAD\b|检查版本|巡检版本|检查提交|被审提交)\s*[:：=]?\s*[`"']?([\da-f]{7,40})\b/gi)]
  const versions=new Set(evidence.map(m=>m[1].toLowerCase()))
  const head=data.trees.find(w=>w.main)?.git?.head
  const checked=versions.size===1?[...versions][0]:''
  const prefix=checked?'检查版本 '+checked.slice(0,10):'检查版本未知'
  return prefix+(head?' · 当前主干 '+head.slice(0,8):' · 主干版本未知')+
    (head&&checked&&!head.startsWith(checked)?' · 版本不同':'')+' · 仅为当时记录，当前状态待复核'
}
function conclusion(raw){
  return truncateText(String(raw||'').replace(/^[#>*\s-]+/gm,'').replace(/\*\*|`/g,'').replace(/<\/?[a-z][^>]*>/gi,'').trim(),180)
}
function taskRow(t){
  const audit=auditContext(t)
  const source=word([t.spaceName,t.attempts.length>1?t.attempts.length+' 次派发':'',t.historical?'历史工作区':'',t.agentLinkInferred?'按标题推断关联':''])
  return btn('task',t.id,'<span class="record-head"><b>'+esc(t.name)+'</b>'+badge(t.status)+'</span>'+
    timeline(t)+(audit?'<small class="audit-note">'+esc(audit)+'</small>':'')+(source?'<small class="record-meta">'+source+'</small>':''),'row dated')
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
  return '<div class="milestone">'+btn('stage',s.id,'<span class="record-head"><b>'+esc(s.name)+'</b>'+
    stageLabel(s)+'</span>'+timeline(s)+
    '<small class="record-meta">'+word([s.origin,stats])+'</small>'+bar,'row dated')+moves+'</div>'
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
function memberPill(a,job){
  if(a.historyOnly)return '<span class="pill">历史会话</span>'
  return a.source==='group-chat'&&a.job&&!job?'<span class="pill">'+esc(truncateText(a.job,50))+'</span>':''
}
function agentRow(a,opts={}){
  const owner=agentOwner(a)
  const tree=treeById(a.workspace), jobs=jobsFor(a), tel=cohesiveTelemetry(a), primaryJob=tel.job, stage=primaryJob?stageFor(primaryJob.id):null
  const model=tel.model, dur=elapsed(a.stateStartedAt), reason=attentionText(a), liveInfo=describeLiveness(a)
  const pills=[memberPill(a,primaryJob)].filter(Boolean)
  if(opts.auxiliary) pills.push('<span class="pill">上下文（非命中）</span>')
  if(opts.missingParent) pills.push('<span class="pill warn">父节点缺失</span>')
  if(opts.cyclic) pills.push('<span class="pill warn">循环已截断</span>')
  if(liveInfo) pills.push('<span class="pill '+liveInfo.tone+'">连接: '+esc(liveInfo.text)+(liveInfo.detail?' · '+esc(liveInfo.detail):'')+'</span>')
  if(a.toolName) pills.push('<span class="pill live">工具 '+esc(a.toolName)+'</span>')
  else if(tel.stage) pills.push('<span class="pill">阶段 '+esc(labels[tel.stage]||tel.stage)+'</span>')
  if(dur) pills.push('<span class="pill">停留 '+esc(dur)+'</span>')
  if(reason) pills.push('<span class="pill warn">'+esc(reason)+'</span>')
  if(primaryJob&&!opts.hideJob){
    const taskLabel=truncateText(primaryJob.name,26)+(jobs.length>1?' +'+ (jobs.length-1):'')
    const msLabel=stage?' · '+truncateText(stage.name,18):''
    pills.push('<span class="pill">任务 '+esc(taskLabel+msLabel)+(primaryJob.agentLinkInferred?'（推断）':'')+'</span>')
  }
  const subline=[word([a.provider,tree?.name,model]),'更新 '+updateTime(a.updated)].filter(Boolean).join(' · ')
  const pinned=pinnedAgentIds.has(a.id)
  const selected=!opts.auxiliary&&selectedAgentId===a.id
  const cls=['row',selected?'is-selected':'',opts.auxiliary?'auxiliary':''].filter(Boolean).join(' ')
  const dataMark=opts.auxiliary?' data-auxiliary="true"':' data-matched="true"'
  const focusKey='row-agent:'+a.id
  const rowBtn='<button class="'+cls+'"'+attr('agent',a.id)+dataMark+' data-agent-id="'+esc(a.id)+'" data-focus-key="'+esc(focusKey)+'">'+avatarStamp(owner.bot)+'<span class="fill"><b>'+esc(memberTitle(a))+'</b>'+ownerLabel(owner)+'<small>'+
    subline+'</small>'+(pills.length?'<div class="meta-pills">'+pills.join('')+'</div>':'')+'</span>'+(hasReportedState(a.state)?badge(a.state):'')+'</button>'
  if(opts.compact) return rowBtn
  const pinBtn='<button class="pin-btn'+(pinned?' pinned':'')+'"'+attr('agent-pin',a.id)+' aria-pressed="'+(pinned?'true':'false')+'" aria-label="'+(pinned?'取消置顶':'置顶会话')+'" title="'+(pinned?'取消置顶':'置顶会话')+'">'+(pinned?'★':'☆')+'</button>'
  return '<div class="agent-item-wrap">'+rowBtn+pinBtn+'</div>'
}
function treeStatus(w){
  const state=hasReportedState(w.state)?stateText(w.state):''
  if(data.project.kind==='folder')return state
  if(w.main)return '主工作树'
  const g=w.git
  if(g?.localAhead==null||g.localBehind==null)return g?.divergenceUnavailable?'差异不可用':state
  if(g.localAhead)return '未合并'
  if(g.changes)return '未提交'
  return g.localBehind?'落后主干':'与主干一致'
}
function treeRow(w){
  const g=w.git
  const last=treeStatus(w)
  return btn('tree',w.id,icon('tree')+'<span class="fill"><b>'+esc(w.name)+'</b><small>'+
    word([w.branch,g?g.changes?g.changes+' 项改动':'干净':'',g?.ahead?'↑ '+g.ahead:'',g?.behind?'↓ '+g.behind:'',w.terminals?w.terminals+' 个终端':''])+
    '</small></span>'+(last?'<span class="badge '+(last==='与主干一致'?'ok':'neutral')+'">'+esc(last)+'</span>':'')+icon('right'),'row')
}
function todoRow(a){
  const record=a.op==='stage'?stageById(a.id):a.op==='task'&&a.kind!=='decision'?taskById(a.id):null
  const also=a.also.size?'<small>'+word([...a.also])+'</small>':''
  const next=a.tone==='warn'?'<small>'+esc(actionNote(a))+'</small>':''
  return btn(a.op,a.id,'<span class="badge '+a.tone+'"><span class="cue" aria-hidden="true">'+(a.tone==='warn'?'▲':'○')+'</span>'+esc(a.label)+'</span><span class="fill">'+esc(a.summary)+also+(record?timeline(record,a.kind!=='overdue'):'')+next+'</span>'+icon('right'),'row todo-row')
}
function deliverySummary(){
  const entries=[
    ...data.stages.filter(s=>s.outcome&&stageDone(s)).map(s=>({row:s,op:'stage',source:s.origin,result:s.outcome})),
    ...data.tasks.filter(t=>good(t.status)&&t.result).map(t=>{
      const owner=(data.items||[]).find(i=>t.ownerIds?.includes(i.id))
      return {row:t,op:'task',source:owner?owner.owner+' #'+owner.number+' · 任务结果':'派发任务结果',result:t.result}
    })
  ].sort((a,b)=>lastEvent(b.row)-lastEvent(a.row))
  const cards=entries.slice(0,3).map(({row,op,source,result})=>
    btn(op,row.id,'<small class="result-source">'+esc(source)+'</small><b>'+esc(row.name)+'</b>'+timeline(row)+
      '<span class="outcome">'+esc((op==='task'&&auditContext(row))||truncateText(conclusion(result),140))+'</span>','result-card')).join('')
  return '<section>'+title('近期事项与任务结论')+(cards||hint('暂无可核对的完成结论。'))+
    hint('仅展示可追溯到本项目的记录。任务完成不代表已验收或发布。')+'</section>'
}
const stackedHome=window.matchMedia?.('(max-width:679px)')
stackedHome?.addEventListener('change',()=>{if(data&&page==='home')render()})
function home(){
  const sorted=[...data.tasks].sort((a,b)=>lastEvent(b)-lastEvent(a))
  const more=(tab,label='全部')=>btn('goto',tab,label+icon('right'))
  const botFail=data.modules?.bots&&!data.modules.bots.ok
  const orchFail=data.modules?.orchestration&&!data.modules.orchestration.ok
  const stages='<section>'+title('里程碑',more('stage','整理与排序'))+
    (stageList()||(botFail?empty('机器人事项暂不可读，可新建本地里程碑','alert'):btn('new','','＋ 新建本地里程碑','callout')))+
    (unassigned().length?btn('unassigned','','未归组任务 · '+unassigned().length+icon('right'),'callout'):'')+'</section>'
  const tasks='<section>'+title('近期任务',more('task'))+
    (sorted.slice(0,4).map(taskRow).join('')||empty(orchFail?'编排任务读取失败，请点击重试':'暂无与项目关联的派发',orchFail?'alert':'task'))+'</section>'
  const team='<section>'+title('协作概况',more('agent'))+agentSummary()+usageSummary()+'</section>'
  if(currentPanel()){
    return projectOverview()+
      '<details class="more-home"'+foldAttr('more-home')+'><summary>里程碑、近期任务与协作概况</summary>'+stages+tasks+deliverySummary()+team+'</details>'+versionHints()
  }
  const intro=hero()+(data.coverage?sourceSummary():'')+workToday()+progressSummary()
  if(stackedHome?.matches)return intro+stages+tasks+deliverySummary()+team+versionHints()
  return intro+'<div class="columns"><div>'+stages+team+'</div><div>'+tasks+deliverySummary()+versionHints()+'</div></div>'
}
function projectOverview(){
  const {delivered,running}=overviewRows()
  const children=running.filter(a=>a.parent&&agentById(a.parent)).length
  const bots=new Map()
  for(const a of running){
    const id=agentOwner(a).bot?.id||a.id
    if(!bots.has(id)||!a.parent)bots.set(id,a)
  }
  const receipts='<section>'+title('今日交付',btn('deliveries','','交付时间线'+icon('right'),'link'))+
    (delivered.slice(0,3).map(s=>stageRow(s)).join('')||hint('今天暂无已记录交付。'))+'</section>'
  const team='<section>'+title('正在工作',btn('goto','agent','查看全部'+icon('right'),'link'))+
    ([...bots.values()].slice(0,4).map(a=>workButton(a)).join('')||hint('未观测到运行中会话。'))+
    hint((running.length?'主会话 '+num(running.length-children)+' · 子级 '+num(children)+'。':'')+
      '运行数仅统计可观测的主子会话，历史会话单列。同一 Bot 在此显示一次。')+'</section>'
  return '<div class="dashboard">'+hero()+sourceSummary()+receipts+team+'</div>'+progressSummary()
}
function agentSummary(){
  const all=[...dedupedAgents().values()]
  if(!all.length&&partialModule('agents'))return hint('会话数据不可用，无法确认运行数量。')
  const ended=all.filter(a=>good(a.state)||['failed','stopped','interrupted','cancelled','canceled'].includes(a.state)).length
  const live=all.filter(isLiveAgent).length
  const history=all.filter(a=>a.historyOnly).length
  return '<div class="agent-summary"><strong>'+live+' 运行中</strong><span>'+ended+' 已结束</span>'+(history?'<span>'+history+' 历史</span>':'')+'<span>'+all.length+' 个会话</span></div>'+
    hint('运行数仅统计可观测的主子会话，历史会话单列。')
}
function historyScopeNotes(){
  const notes=[]
  if(data.historyTruncated) notes.push('已触发 100 条/工作区上限，统计可能不完整。')
  if(data.workspaceListTruncated) notes.push('工作区索引列表不完整，部分工作区历史可能未计入。')
  if(!notes.length&&data.modules?.history&&!data.modules.history.ok&&data.modules.history.partial){
    notes.push('部分工作区历史不可读，仅统计可用工作区。')
  }
  return notes.length?(' '+notes.join(' ')):''
}
function usageSummary(){
  if(!data.usage.length&&partialModule('history'))return hint('历史用量未获取。'+historyScopeNotes())
  const records=data.usage.filter(s=>s.tokens!=null)
  const tokens=records.length?records.reduce((n,s)=>n+s.tokens,0):null
  const all=data.usage.reduce((n,s)=>n+s.count,0)
  const truncNote=historyScopeNotes()
  const uniqueAgents=[...dedupedAgents().values()]
  return '<details class="history-note"'+foldAttr('history')+'><summary>历史用量与覆盖范围</summary><div class="stats">'+
    '<div><strong>'+uniqueAgents.filter(a=>a.parent).length+'</strong><small>子会话</small></div>'+
    '<div><strong>'+data.dispatchCount+'</strong><small>派发次数</small></div>'+
    '<div><strong title="'+num(tokens)+'">'+compact(tokens)+'</strong><small>历史 Token</small></div></div>'+
    hint('共读取 '+all+' 个历史会话，'+records.reduce((n,s)=>n+s.recorded,0)+' 个有 Token 记录（未记录记为 —，不估算费用）。'+truncNote)+hint('每个工作区最多 100 个历史会话，不含 Antigravity 对话、子会话转录及 SSH 工作区。')+'</details>'
}
function stagePage(){
  return '<section>'+title('项目里程碑','<span>'+btn('sort-stages','',sortStages?'完成排序':'调整排序','secondary')+btn('new','',icon('plus')+'新建','primary')+'</span>')+
    linkButton()+hint('事项按派发或手动关联显示。计划和验收在本地里程碑维护，不回写原事项。')+
    (data.layoutCorrupt?'<div class="warning">'+icon('alert')+'<span>本地分组记录已损坏，当前已回退为自动归属。重新保存分组即可恢复。</span></div>':'')+
    (stageList(true)||empty('尚未设置里程碑','stage'))+
    btn('unassigned','','未归组任务 · '+unassigned().length+icon('right'),'callout')+'</section>'+
    hint('本地分组优先，移出后恢复自动归属。验收与任务完成率分别记录。')+
    '<section>'+title('通过 MCP 共享本地分组',btn('share','',data.shared?'关闭共享':'开启共享',data.shared?'secondary':'primary'))+
    sharingFacts()+hint('手动关联不共享，不会安装外部工具。')+
    hint(data.shared?'已允许读取本地分组、截止日和验收状态。关闭后删除共享副本。':
      '已关闭。MCP 只显示自动里程碑。开启后，分组、任务归属、截止日和验收状态将供本机 MCP 客户端读取。')+'</section>'
}

function dedupedAgents(){
  const map=new Map()
  for(const a of (data?.agents||[])){
    if(a&&a.id&&!map.has(a.id)) map.set(a.id,a)
  }
  return map
}

function hasActiveAgentFilters(){
  return Boolean(agentQuery.trim()||agentFilter!=='all'||agentProvider||agentTree)
}

function filterAgentsResult(){
  const allMap=dedupedAgents()
  const all=[...allMap.values()]
  const q=agentQuery.toLowerCase().trim()
  const matched=sortAgents(all.filter(a=>{
    if(agentFilter==='attention'&&!isAttentionAgent(a)) return false
    if(agentFilter==='live'&&!isLiveAgent(a)) return false
    if(agentFilter==='idle'&&!isIdleAgent(a)) return false
    if(agentFilter==='failed'&&!isFailedAgent(a)) return false
    if(agentFilter==='history'&&!a.historyOnly) return false
    if(agentFilter==='unknown'&&(a.historyOnly||!isUnknownState(a.state))) return false
    if(agentProvider&&a.provider!==agentProvider) return false
    if(agentTree&&a.workspace!==agentTree) return false
    if(q){
      const jobs=jobsFor(a)
      const tel=cohesiveTelemetry(a)
      const liveInfo=describeLiveness(a)
      const group=agentOwner(a)
      const hay=[a.name,a.id,a.provider,a.job,a.historyOnly?'历史会话':'',group?.role,group?.bot?.name,tel.model,a.toolName,tel.stage,tel.liveness,liveInfo?.text,attentionText(a),
        treeById(a.workspace)?.name,...jobs.map(j=>j.name),...jobs.map(j=>stageFor(j.id)?.name)].filter(Boolean).join(' ').toLowerCase()
      if(!hay.includes(q)) return false
    }
    return true
  }))
  const matchedIds=new Set(matched.map(a=>a.id))
  if(selectedAgentId&&!matchedIds.has(selectedAgentId)){
    selectedAgentId=''
    selectedGraphKey=''
  }
  return {allMap,matched,matchedIds,totalUnique:all.length,hasFilters:hasActiveAgentFilters()}
}

function collectContextAgents(allMap,matched,matchedIds){
  // Include non-matching ancestor agents only for structural context (never counted as hits).
  const contextIds=new Set()
  for(const a of matched){
    let cur=a.parent
    const seen=new Set([a.id])
    while(cur&&allMap.has(cur)&&!seen.has(cur)){
      seen.add(cur)
      if(!matchedIds.has(cur)) contextIds.add(cur)
      cur=allMap.get(cur).parent
    }
  }
  const combined=[...matched,...[...contextIds].map(id=>allMap.get(id))]
  return {combined,contextIds}
}

function renderEmptyAgents(totalUnique,hasFilters){
  if(totalUnique===0){
    return '<section data-empty-kind="no-data">'+empty(partialModule('agents')?'会话数据不可用':'当前项目暂无登记的智能体会话','agent')+'</section>'
  }
  return '<section data-empty-kind="no-match">'+empty('没有匹配的智能体会话','search',hasFilters?btn('agent-clear-filters','','清除筛选','secondary'):'')+'</section>'
}

function renderCoordinatorBadge(p){
  const parts=[]
  if(p.kind) parts.push('<span class="pill">'+esc(p.kind)+'</span>')
  if(p.paused) parts.push('<span class="pill warn">已暂停</span>')
  else if(hasReportedState(p.state)) parts.push('<span class="pill">'+esc(labels[p.state]||p.state)+'</span>')
  if(p.updated) parts.push('<small>更新 '+updateTime(p.updated)+'</small>')
  if(p.specialty) parts.push('<span class="pill">'+esc(truncateText(p.specialty,40))+'</span>')
  return parts.length?'<div class="coord-meta">'+parts.join('')+'</div>':''
}

function renderAgentCards(res){
  if(!res.matched.length) return renderEmptyAgents(res.totalUnique,res.hasFilters)
  const parentIds=new Set((data.parents||[]).map(p=>p.id))
  const cards=res.matched.map(a=>{
    const owner=agentOwner(a)
    const tree=treeById(a.workspace), tel=cohesiveTelemetry(a), primaryJob=tel.job, stage=primaryJob?stageFor(primaryJob.id):null
    const model=tel.model, dur=elapsed(a.stateStartedAt), reason=attentionText(a), liveInfo=describeLiveness(a)
    const missingParent=Boolean(a.parent&&!res.allMap.has(a.parent)&&!parentIds.has(a.parent))
    const pinned=pinnedAgentIds.has(a.id), selected=selectedAgentId===a.id
    const focusKey='card-agent:'+a.id
    const pills=[
      hasReportedState(a.state)?badge(a.state):'',
      memberPill(a,primaryJob),
      liveInfo?'<span class="pill '+liveInfo.tone+'">连接: '+esc(liveInfo.text)+'</span>':'',
      a.toolName?'<span class="pill live">工具 '+esc(a.toolName)+'</span>':(tel.stage?'<span class="pill">阶段 '+esc(labels[tel.stage]||tel.stage)+'</span>':''),
      dur?'<span class="pill">停留 '+esc(dur)+'</span>':'',
      missingParent?'<span class="pill warn">父节点缺失</span>':'',
      reason?'<span class="pill warn">'+esc(reason)+'</span>':'',
      primaryJob?btn('task',primaryJob.id,'任务 '+esc(truncateText(primaryJob.name,20))+(stage?' · '+esc(truncateText(stage.name,12)):'')+(primaryJob.agentLinkInferred?'（推断）':'')+icon('right'),'pill task-link'):''
    ].filter(Boolean).join('')
    return '<article class="agent-card'+(selected?' is-selected':'')+'" data-matched="true" data-agent-id="'+esc(a.id)+'">'+
      '<div class="agent-card-top">'+
        '<button class="agent-card-main"'+attr('agent',a.id)+' data-focus-key="'+esc(focusKey)+'">'+avatarStamp(owner.bot)+'<span class="fill"><b>'+esc(memberTitle(a))+'</b>'+ownerLabel(owner)+'<small>'+word([a.provider,tree?.name,model])+'</small></span></button>'+
        '<button class="pin-btn'+(pinned?' pinned':'')+'"'+attr('agent-pin',a.id)+' aria-pressed="'+(pinned?'true':'false')+'" aria-label="'+(pinned?'取消置顶':'置顶会话')+'">'+(pinned?'★':'☆')+'</button>'+
      '</div>'+
      (pills?'<div class="meta-pills">'+pills+'</div>':'')+
      '<small>更新 '+updateTime(a.updated)+(liveInfo?.detail?' · '+esc(liveInfo.detail):'')+'</small>'+
    '</article>'
  }).join('')
  return '<section>'+title('平铺卡片视图','<small>'+res.matched.length+' 个命中会话</small>')+'<div class="agent-cards">'+cards+'</div></section>'
}

function renderAgentTree(res,vertical=false){
  if(!res.matched.length) return renderEmptyAgents(res.totalUnique,res.hasFilters)
  const {combined,contextIds}=collectContextAgents(res.allMap,res.matched,res.matchedIds)
  const uniqueMap=new Map(combined.map(a=>[a.id,a]))
  const uniqueList=[...uniqueMap.values()]
  const rendered=new Set()
  const childrenOf=id=>{
    const seen=new Set()
    const out=[]
    for(const a of uniqueList){
      if(a.parent===id&&!seen.has(a.id)){seen.add(a.id);out.push(a)}
    }
    return out
  }
  const parentIds=new Set((data.parents||[]).map(p=>p.id))
  const branch=(a,ancestors,depth,opts={})=>{
    if(ancestors.has(a.id)){
      return '<div class="cycle-ref" data-cycle-truncated="true">↻ 已截断回边：'+esc(a.name)+'</div>'
    }
    if(rendered.has(a.id)) return ''
    rendered.add(a.id)
    const nextAnc=new Set(ancestors)
    nextAnc.add(a.id)
    const kids=childrenOf(a.id)
    const selfLoop=a.parent===a.id
    const rowOpts={
      auxiliary:contextIds.has(a.id),
      missingParent:opts.missingParent||Boolean(a.parent&&!res.allMap.has(a.parent)&&!parentIds.has(a.parent)),
      cyclic:opts.cyclic||selfLoop
    }
    const jobs=vertical&&!rowOpts.auxiliary?jobsFor(a):[]
    const node=agentRow(a,{...rowOpts,hideJob:jobs.length>0})+jobs.map(job=>btn('task',job.id,
      '<small>'+(job.agentLinkInferred?'按标题推断':'关联任务')+'</small>'+esc(job.name),'attached-job')).join('')
    if(!kids.length){
      return node+(selfLoop?'<div class="cycle-ref" data-cycle-truncated="true">↻ 自环回边已截断：'+esc(a.name)+'</div>':'')
    }
    const kidHtml=kids.map(k=>{
      if(nextAnc.has(k.id)) return '<div class="cycle-ref" data-cycle-truncated="true">↻ 检测到父子循环（回边已截断）：'+esc(k.name)+'</div>'
      return branch(k,nextAnc,depth+1)
    }).filter(Boolean).join('')
    const subCls=depth>=2?'sub capped':'sub'
    return node+(kidHtml?'<div class="'+subCls+'" data-depth="'+(depth+1)+'">'+kidHtml+'</div>':'')
  }

  let html=''
  for(const p of (data.parents||[])){
    const kids=childrenOf(p.id)
    if(!kids.length) continue
    const bot=botById(p.botId||p.id)
    const label=bot&&bot.name!==p.name?'协调方 · '+esc(bot.name):'协调会话'
    html+='<section>'+title(p.name,'<small>'+label+' · '+kids.length+' 个子会话</small>',bot?avatarStamp(bot):'')+
      renderCoordinatorBadge(p)+'<div class="sub" data-depth="1">'+kids.map(k=>branch(k,new Set([p.id]),1)).join('')+'</div></section>'
  }
  const roots=uniqueList.filter(a=>!a.parent&&!rendered.has(a.id))
  if(roots.length){
    html+='<section>'+title('独立及主会话','<small>'+roots.length+' 项</small>')+roots.map(a=>branch(a,new Set(),0)).join('')+'</section>'
  }
  const missingParentOrphans=uniqueList.filter(a=>a.parent&&!uniqueMap.has(a.parent)&&!parentIds.has(a.parent)&&!rendered.has(a.id))
  if(missingParentOrphans.length){
    html+='<section>'+title('孤立会话（父节点缺失）','<small>'+missingParentOrphans.length+' 项</small>')+
      missingParentOrphans.map(a=>branch(a,new Set(),0,{missingParent:true})).join('')+'</section>'
  }
  const cyclicLeftovers=uniqueList.filter(a=>!rendered.has(a.id))
  if(cyclicLeftovers.length){
    html+='<section>'+title('循环依赖会话（已自动断开）','<small>'+cyclicLeftovers.length+' 项</small>')+
      cyclicLeftovers.map(a=>branch(a,new Set(),0,{cyclic:true})).join('')+'</section>'
  }
  return html
}

function buildRelationshipGraph(res){
  const {combined,contextIds}=collectContextAgents(res.allMap,res.matched,res.matchedIds)
  const totalAgents=res.matched.length
  const capped=!graphShowAll&&totalAgents>MAX_GRAPH_AGENTS
  const visibleMatched=capped?res.matched.slice(0,MAX_GRAPH_AGENTS):res.matched
  const visibleMatchedIds=new Set(visibleMatched.map(a=>a.id))
  const visibleAgents=capped?collectContextAgents(res.allMap,visibleMatched,visibleMatchedIds).combined:combined
  const agentMap=new Map(visibleAgents.map(a=>[a.id,a]))
  const parentMetaMap=new Map((data.parents||[]).map(p=>[p.id,p]))

  const layerOf=new Map()
  const missingParentSet=new Set()
  const hasChildSet=new Set()
  for(const a of visibleAgents){
    if(a.parent&&a.parent!==a.id&&agentMap.has(a.parent)) hasChildSet.add(a.parent)
  }
  const brokenCycleEdges=[]
  const stateMap=new Map()

  function resolveLayer(id,chain){
    if(layerOf.has(id)) return layerOf.get(id)
    const a=agentMap.get(id)
    if(!a) return 1
    const p=a.parent
    if(!p){layerOf.set(id,1);return 1}
    if(p===id){
      brokenCycleEdges.push({from:opaqueGraphKey('agent:'+id),to:opaqueGraphKey('agent:'+id),kind:'cycle',label:'自环'})
      layerOf.set(id,1)
      return 1
    }
    if(!agentMap.has(p)){
      if(!parentMetaMap.has(p)) missingParentSet.add(id)
      layerOf.set(id,1)
      return 1
    }
    if(chain.has(p)){
      brokenCycleEdges.push({from:opaqueGraphKey('agent:'+p),to:opaqueGraphKey('agent:'+id),kind:'cycle',label:'循环边已断开'})
      layerOf.set(id,1)
      return 1
    }
    if(stateMap.get(id)===1){layerOf.set(id,1);return 1}
    stateMap.set(id,1)
    const nextChain=new Set(chain)
    nextChain.add(id)
    const parentLayer=resolveLayer(p,nextChain)
    stateMap.set(id,2)
    const myLayer=parentLayer>=1?2:1
    layerOf.set(id,myLayer)
    return myLayer
  }
  for(const a of visibleAgents) resolveLayer(a.id,new Set())

  const nodes=[]
  const nodeByKey=new Map()
  const edges=[]
  const edgeByPair=new Map()
  const lookup=new Map()
  const addNode=node=>{
    if(nodeByKey.has(node.opaqueKey)) return nodeByKey.get(node.opaqueKey)
    nodes.push(node)
    nodeByKey.set(node.opaqueKey,node)
    lookup.set(node.opaqueKey,{op:node.op,id:node.id,logicalKey:node.logicalKey})
    return node
  }
  const addEdge=(fromKey,toKey,kind='normal',extra={})=>{
    if(currentPanel()&&kind!=='spawn')return
    const pairKey=fromKey+'->'+toKey
    if(edgeByPair.has(pairKey)){
      const existing=edgeByPair.get(pairKey)
      if(kind==='cycle') existing.kind='cycle'
      return
    }
    const edge={from:fromKey,to:toKey,kind,...extra}
    edgeByPair.set(pairKey,edge)
    edges.push(edge)
  }

  for(const a of visibleAgents){
    const tree=treeById(a.workspace)
    const jobs=jobsFor(a)
    const tel=cohesiveTelemetry(a)
    const dur=elapsed(a.stateStartedAt)
    const liveInfo=describeLiveness(a)
    const isAux=contextIds.has(a.id)
    const missingParent=missingParentSet.has(a.id)
    const groupChat=a.source==='group-chat'
    const standaloneOrphan=!groupChat&&!a.parent&&!treeCoordinatorId(tree)&&!hasChildSet.has(a.id)&&(!jobs.length||isAux)
    const isOrphan=missingParent||standaloneOrphan
    const col=layerOf.get(a.id)||1
    const logicalKey='agent:'+a.id
    const agentOKey=opaqueGraphKey(logicalKey)
    const safeName=redactGraphText(memberTitle(a))
    const safeReason=redactGraphText(attentionText(a))
    const safeTool=redactGraphText(a.toolName)
    const safeTree=redactGraphText(tree?.name)
    const safeModel=redactGraphText(tel.model)
    const safeLiveText=liveInfo?redactGraphText(liveInfo.text):''
    const safeLiveDetail=liveInfo?.detail?redactGraphText(liveInfo.detail):''
    const safeStage=safeGraphStage(tel.stage)
    const owner=agentOwner(a),sessionBot=owner.bot
    const tipParts=[
      safeName,
      groupChat&&!sessionBot?'群聊关联':'',
      a.historyOnly?'历史会话':groupChat&&a.job?redactGraphText(a.job):'',
      sessionBot?owner.role+': '+redactGraphText(sessionBot.name):'',
      isAux?'非命中上下文祖先':'',
      hasReportedState(a.state)?'工作状态: '+safeGraphStateText(a.state):'',
      safeLiveText?'连接: '+safeLiveText+(safeLiveDetail?' ('+safeLiveDetail+')':''):'',
      a.provider?'提供方: '+redactGraphText(a.provider):'',
      safeModel?'模型: '+safeModel:'',
      safeTree?'工作区: '+safeTree:'',
      safeTool?'工具: '+safeTool:safeStage?'阶段: '+(labels[safeStage]||safeStage):'',
      dur?'停留: '+dur:'',
      safeReason?'关注: '+safeReason:'',
      missingParent?'父节点缺失':standaloneOrphan?'独立孤立会话':''
    ].filter(Boolean)
    addNode({
      opaqueKey:agentOKey,logicalKey,op:'agent',id:a.id,col,orphan:isOrphan,missingParent,auxiliary:isAux,
      title:safeName,bot:sessionBot,updated:eventDate(a.updated),
      sub:groupChat?word([a.historyOnly?'历史会话':'群聊关联',redactGraphText(sessionBot?.name),redactGraphText(a.provider)]):
        word([a.parent&&sessionBot&&!a.botId?owner.role+' · '+redactGraphText(sessionBot.name):'',redactGraphText(a.provider),safeTool?'工具:'+safeTool:safeLiveText,dur]),
      state:a.state,
      tone:agentTone(a),
      tip:tipParts.join(' · ')
    })

    // Coordinator / Bot parent (col 0) — never default missing state to 'active'; always sanitize state via safeGraphStateText
    const p=a.parent?parentMetaMap.get(a.parent):!groupChat&&parentById(treeCoordinatorId(tree))
    if(p){
      const bot=botById(p.botId||p.id)
      const cLogical='coord:'+p.id
      const cOKey=opaqueGraphKey(cLogical)
      const cState=p.paused===true?'paused':(p.state||'unknown')
      const safeCoordName=redactGraphText(p.name)
      const safeSpec=redactGraphText(p.specialty)
      const safeCState=safeGraphStateText(cState)
      addNode({
        opaqueKey:cOKey,logicalKey:cLogical,op:'coordinator',id:p.id,col:0,orphan:false,auxiliary:true,
        title:safeCoordName,bot,updated:eventDate(p.updated),
        sub:a.parent?redactGraphText(p.kind)||'协调会话':'工作区负责人',
        state:cState,
        tone:p.paused===true?'warn':color(cState),
        tip:[safeCoordName,bot?'协调方: '+redactGraphText(bot.name):'',p.kind?'类型: '+redactGraphText(p.kind):'',p.paused===true?'已暂停':hasReportedState(cState)?'状态: '+safeCState:'',safeSpec].filter(Boolean).join(' · ')
      })
      addEdge(cOKey,agentOKey,'coord')
    }else if(a.parent&&agentMap.has(a.parent)&&a.parent!==a.id){
      const parentOKey=opaqueGraphKey('agent:'+a.parent)
      const isBroken=brokenCycleEdges.some(e=>e.from===parentOKey&&e.to===agentOKey)
      if(!isBroken) addEdge(parentOKey,agentOKey,'spawn')
    }

    // Linked tasks (col 3) — strictly for matched agents only (never pull unrelated tasks onto non-matching ancestors!)
    if(!isAux){
      for(const j of jobs){
        const tLogical='task:'+j.id
        const tOKey=opaqueGraphKey(tLogical)
        const ms=stageFor(j.id)
        const safeTaskName=redactGraphText(j.name)
        const safeMs=redactGraphText(ms?.name)
        const safeSpace=redactGraphText(j.spaceName)
        addNode({
          opaqueKey:tOKey,logicalKey:tLogical,op:'task',id:j.id,col:3,orphan:false,auxiliary:true,
          title:safeTaskName,
          sub:word([safeMs||'未归组',safeSpace,j.agentLinkInferred?'推断':'']),
          state:j.status,
          tone:color(j.status),
          tip:[safeTaskName,'状态: '+safeGraphStateText(j.status),safeMs?'里程碑: '+safeMs:'未归组',safeSpace?'工作区: '+safeSpace:'',j.agentLinkInferred?'按标题推断关联':'ID 精确关联'].filter(Boolean).join(' · ')
        })
        addEdge(agentOKey,tOKey,j.agentLinkInferred?'inferred':'exec')
      }
    }
  }

  for(const cyc of brokenCycleEdges){
    addEdge(cyc.from,cyc.to,'cycle',{label:cyc.label})
  }

  const colOrder=[0,1,2,3].filter(c=>nodes.some(n=>n.col===c))
  const colIndexByCol=new Map(colOrder.map((c,i)=>[c,i]))
  const colNames={0:'协调方 / 机器人',1:'主会话 / 独立会话',2:'子会话 / Worker',3:'关联任务'}
  const vertical=currentPanel()&&narrowGraph?.matches
  const nodeW=graphCompact?154:192
  const nodeH=graphCompact?74:82
  const colGap=graphCompact?36:52
  const rowGap=vertical?8:graphCompact?10:14
  const padX=14, headerH=vertical?8:32, padY=16

  let maxNodesBottom=headerH+nodeH
  const colMeta=[]
  let orphanSeparatorY=null
  colOrder.forEach((col,idx)=>{
    const x=padX+idx*(nodeW+colGap)
    const normalNodes=nodes.filter(n=>n.col===col&&!n.orphan)
    const orphanNodes=nodes.filter(n=>n.col===col&&n.orphan)
    let y=headerH
    for(const n of normalNodes){
      n.x=x; n.y=y; n.w=nodeW; n.h=nodeH; n.colIdx=idx
      y+=nodeH+rowGap
    }
    if(orphanNodes.length){
      if(normalNodes.length){
        orphanSeparatorY=y+4
        y+=24
      }
      for(const n of orphanNodes){
        n.x=x; n.y=y; n.w=nodeW; n.h=nodeH; n.colIdx=idx
        y+=nodeH+rowGap
      }
    }
    maxNodesBottom=Math.max(maxNodesBottom,y)
    colMeta.push({col,x,title:colNames[col]})
  })

  // Count bypass edges (spanning across an intermediate column) to allocate clear routing lanes below all nodes.
  const bypassEdges=edges.filter(e=>{
    if(e.kind==='cycle') return false
    const a=nodeByKey.get(e.from), b=nodeByKey.get(e.to)
    return a&&b&&(b.colIdx-a.colIdx>1)
  })
  const bypassLaneBase=maxNodesBottom+12
  const bypassExtraH=bypassEdges.length?(16+bypassEdges.length*12):0
  if(vertical){
    const children=new Map()
    for(const edge of edges){
      if(!children.has(edge.from))children.set(edge.from,[])
      children.get(edge.from).push(nodeByKey.get(edge.to))
    }
    let index=0
    const placed=new Set()
    function place(n){
      if(!n||placed.has(n))return
      placed.add(n)
      n.x=32
      n.y=headerH+index++*(nodeH+rowGap)
      for(const child of children.get(n.opaqueKey)||[])place(child)
    }
    const childIds=new Set(edges.map(e=>e.to))
    for(const n of nodes)if(!childIds.has(n.opaqueKey))place(n)
    for(const n of nodes)place(n)
    orphanSeparatorY=null
    colMeta.length=0
  }
  const width=vertical?nodeW+40:Math.max(260,padX*2+colOrder.length*nodeW+Math.max(0,colOrder.length-1)*colGap)
  const height=vertical?headerH+nodes.length*(nodeH+rowGap):maxNodesBottom+padY+bypassExtraH
  graphNodeLookup=lookup
  return {nodes,nodeByKey,edges,colMeta,colIndexByCol,width,height,vertical,orphanSeparatorY,bypassLaneBase,capped,totalAgents,shownAgents:visibleMatched.length,cycleCount:brokenCycleEdges.length,missingParentCount:missingParentSet.size}
}

function renderRelationshipGraph(res){
  if(!res.matched.length){
    currentGraphState=null
    graphNodeLookup=new Map()
    return renderEmptyAgents(res.totalUnique,res.hasFilters)
  }
  const g=buildRelationshipGraph(res)
  currentGraphState=g
  const preferredKey=selectedGraphKey||(selectedAgentId?opaqueGraphKey('agent:'+selectedAgentId):'')
  const activeKey=preferredKey&&g.nodeByKey.has(preferredKey)?preferredKey:''
  const connectedNodes=new Set()
  if(activeKey){
    connectedNodes.add(activeKey)
    for(const e of g.edges){
      if(e.from===activeKey||e.to===activeKey){connectedNodes.add(e.from);connectedNodes.add(e.to)}
    }
  }
  let bypassIdx=0
  const edgeSvg=g.edges.map(e=>{
    const a=g.nodeByKey.get(e.from), b=g.nodeByKey.get(e.to)
    if(!a||!b) return ''
    const isActive=activeKey&&(e.from===activeKey||e.to===activeKey)
    const isDimmed=activeKey&&!isActive
    const cls=['g-edge',e.kind==='inferred'?'inferred':'',e.kind==='cycle'?'cycle':'',isActive?'active':'',isDimmed?'dimmed':''].filter(Boolean).join(' ')
    let d='', isBypass=false
    if(g.vertical){
      d='M '+a.x+' '+(a.y+a.h/2)+' H 14 V '+(b.y+b.h/2)+' H '+b.x
    }else if(a.opaqueKey===b.opaqueKey){
      const sx=a.x+a.w-8, sy=a.y+8
      d=`M ${sx} ${sy} C ${sx+26} ${sy-22}, ${sx+26} ${sy+a.h-4}, ${sx} ${sy+a.h-16}`
    }else if(e.kind==='cycle'){
      const x1=a.x+a.w/2, y1=a.y, x2=b.x+b.w/2, y2=b.y
      const lift=Math.max(8,Math.min(y1,y2)-24)
      d=`M ${x1} ${y1} C ${x1} ${lift}, ${x2} ${lift}, ${x2} ${y2}`
    }else if(a.x===b.x){
      const rx=a.x+a.w, y1=a.y+a.h/2, y2=b.y+b.h/2
      d=`M ${rx} ${y1} C ${rx+28} ${y1}, ${rx+28} ${y2}, ${rx} ${y2}`
    }else if(b.colIdx-a.colIdx>1){
      // Route bypass edge around intermediate column below all nodes so curves never cross behind child nodes!
      isBypass=true
      const laneY=g.bypassLaneBase+(bypassIdx++)*12
      const x1=a.x+a.w, y1=a.y+a.h/2, x2=b.x, y2=b.y+b.h/2
      const outX=x1+18, inX=x2-18
      d=`M ${x1} ${y1} C ${outX} ${y1}, ${outX} ${laneY}, ${outX+16} ${laneY} L ${inX-16} ${laneY} C ${inX} ${laneY}, ${inX} ${y2}, ${x2} ${y2}`
    }else{
      const x1=a.x+a.w, y1=a.y+a.h/2, x2=b.x, y2=b.y+b.h/2
      const cx=(x1+x2)/2
      d=`M ${x1} ${y1} C ${cx} ${y1}, ${cx} ${y2}, ${x2} ${y2}`
    }
    const marker=e.kind==='cycle'?'url(#arrow-warn)':isActive?'url(#arrow-accent)':'url(#arrow-std)'
    return '<path class="'+cls+'" data-from="'+esc(e.from)+'" data-to="'+esc(e.to)+'"'+(e.kind==='cycle'?' data-cycle="true"':'')+(e.kind==='inferred'?' data-inferred="true"':'')+(isBypass?' data-bypass="true"':'')+' d="'+d+'" marker-end="'+marker+'"/>'
  }).join('')

  const maxTitleUnits=graphCompact?16:21
  const maxSubUnits=graphCompact?20:25
  const nodeSvg=g.nodes.map(n=>{
    const isSel=activeKey===n.opaqueKey
    const isConn=activeKey&&connectedNodes.has(n.opaqueKey)
    const isDim=activeKey&&!isConn
    const cls=['g-node','tone-'+n.tone,n.auxiliary?'auxiliary':'',isSel?'selected':'',isConn?'connected':'',isDim?'dimmed':''].filter(Boolean).join(' ')
    const stateStr=[n.op==='task'||hasReportedState(n.state)?stateCue(n.state)+' '+safeGraphStateText(n.state):'',
      n.auxiliary&&n.op==='agent'?'上下文':n.missingParent?'父缺失':n.orphan?'独立':''].filter(Boolean).join(' · ')
    const matchAttr=n.op==='agent'?(n.auxiliary?' data-auxiliary="true"':' data-matched="true"'):''
    const avatar=n.bot?'<g class="g-avatar" aria-hidden="true" transform="translate(12,6)"'+avatarAttr(n.bot)+'><path transform="scale(.75)" d="'+symbols.agent+'"/></g>':''
    const stamp=n.op==='task'?'':n.updated?
      '更新 <tspan data-day="'+n.updated.getTime()+'">'+dayLabel(n.updated)+'</tspan> '+hm(n.updated):'更新时间未记录'
    const bottom=stamp?n.h-15:n.h
    // Opaque key only — zero raw orcaSessionId/paneKey/paths in SVG DOM attributes!
    return '<g class="'+cls+'" tabindex="0" role="button" data-graph-node="'+esc(n.opaqueKey)+'" data-node-kind="'+esc(n.op)+'"'+matchAttr+' data-tip="'+esc(n.tip)+'" aria-label="'+esc(n.tip)+'" transform="translate('+n.x+','+n.y+')">'+
      '<title>'+esc(n.tip)+'</title>'+
      '<rect class="g-node-box" width="'+n.w+'" height="'+n.h+'" rx="9"/>'+
      '<rect class="g-node-bar" x="0" y="0" width="5" height="'+n.h+'" rx="2"/>'+
      avatar+'<text class="g-node-title" x="'+(avatar?36:13)+'" y="20">'+esc(truncateVisual(n.title,maxTitleUnits-(avatar?4:0)))+'</text>'+
      (stateStr?'<text class="g-node-state" x="13" y="'+(bottom-22)+'">'+esc(truncateVisual(stateStr,maxSubUnits))+'</text>':'')+
      '<text class="g-node-sub" x="13" y="'+(bottom-8)+'">'+esc(truncateVisual(n.sub||'—',maxSubUnits))+'</text>'+
      (stamp?'<text class="g-node-sub g-update" x="13" y="'+(n.h-8)+'">'+stamp+'</text>':'')+
    '</g>'
  }).join('')

  const headersSvg=g.colMeta.map(c=>'<text class="g-col-title" x="'+c.x+'" y="18">'+esc(c.title)+'</text>').join('')
  const sepSvg=g.orphanSeparatorY?'<line class="g-sep" x1="12" y1="'+g.orphanSeparatorY+'" x2="'+(g.width-12)+'" y2="'+g.orphanSeparatorY+'"/><text class="g-col-title" x="14" y="'+(g.orphanSeparatorY+14)+'">孤立 / 独立会话</text>':''
  const selectedTip=activeKey?g.nodeByKey.get(activeKey)?.tip:'悬停、聚焦或点击节点可查看摘要、高亮连线并打开详情（支持 Tab / Enter / Space / Esc）。'
  const capBanner=g.capped?'<div class="graph-cap"><span>节点较多，已优先展示前 '+g.shownAgents+' / '+g.totalAgents+' 个命中会话（按置顶、需关注与活跃度排序）</span>'+btn('graph-expand','','展开全部','secondary')+'</div>':''
  const warnBanners=(g.cycleCount?'<div class="cycle-ref">检测到 '+g.cycleCount+' 条循环父子关系，已自动以虚线断开避免死循环。</div>':'')+
    (g.missingParentCount?'<div class="cycle-ref">检测到 '+g.missingParentCount+' 个会话父节点缺失，已隔离展示并标注「父缺失」。</div>':'')

  return '<div class="graph-wrap">'+capBanner+warnBanners+
    '<div class="graph-legend">'+
      '<span><strong>方向：父 → 子</strong></span><span class="warn">▲ 需关注</span><span class="live">● 运行中</span><span class="ok">✓ 已完成</span><span class="neutral">○ 空闲</span><span>┄ 推断/循环边</span>'+
    '</div>'+
    '<div class="graph-scroll'+(g.vertical?' vertical-detail':'')+'" role="region" aria-label="智能体关系图"><svg class="rel-graph" width="'+g.width+'" height="'+g.height+'" viewBox="0 0 '+g.width+' '+g.height+'" role="img" aria-label="协调方、会话与任务分层有向关系图（箭头方向由父指向子）">'+
      '<defs>'+
        '<clipPath id="g-avatar-circle"><circle cx="9" cy="9" r="9"/></clipPath>'+
        '<marker id="arrow-std" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="6" markerHeight="6" orient="auto-start-reverse"><path d="M0 1 L7 4 L0 7 z" fill="var(--secondary)"/></marker>'+
        '<marker id="arrow-accent" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="6" markerHeight="6" orient="auto-start-reverse"><path d="M0 1 L7 4 L0 7 z" fill="var(--accent)"/></marker>'+
        '<marker id="arrow-warn" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="6" markerHeight="6" orient="auto-start-reverse"><path d="M0 1 L7 4 L0 7 z" fill="var(--warn)"/></marker>'+
      '</defs>'+
      headersSvg+sepSvg+edgeSvg+nodeSvg+
    '</svg></div>'+
    '<div id="graphTip" class="graph-tip" role="status">'+esc(selectedTip)+'</div></div>'
}

const narrowGraph=window.matchMedia?.('(max-width:560px)')
narrowGraph?.addEventListener('change',()=>{
  if(data&&page==='agent'&&agentView==='graph')updateAgentBody()
})
const splitScreen=window.matchMedia?.('(min-width:960px)')
const bottomNav=window.matchMedia?.('(max-width:520px)')
const collapsedAgents=new Set()
const agentScroll=new Map()
const currentPanel=()=>Boolean(data?.coverage&&data.linkRevision!=null)
function memberMetrics(){
  const rows=[...dedupedAgents().values()]
  const bots=new Set(),working=new Set(),history=new Set(),present=new Set()
  let children=0,roots=0
  for(const a of rows){
    const bot=agentOwner(a).bot?.id
    if(bot)bots.add(bot)
    if(a.historyOnly){if(bot)history.add(bot);continue}
    if(bot)present.add(bot)
    if(a.parent&&agentById(a.parent))children++
    else roots++
    if(bot&&isLiveAgent(a))working.add(bot)
  }
  for(const id of present)history.delete(id)
  return {bots:bots.size,working:working.size,history:history.size,roots,children}
}
function memberTitle(a){
  if(a.parent&&currentPanel()){
    const task=jobTitle(a)
    if(task)return task
  }
  if(a.source!=='group-chat'&&!(currentPanel()&&a.id.startsWith('observed-')&&a.parent))return a.name
  if(!a.parent)return agentOwner(a).bot?.name||'主会话'
  const siblings=currentPanel()?data.agents.filter(c=>c.parent===a.parent):[]
  return siblings.length>1?'子智能体 '+(siblings.findIndex(c=>c.id===a.id)+1):'子智能体'
}
function jobTitle(a){
  const t=cohesiveTelemetry(a).job
  return (t?.agentLinkSource==='id'&&!t.agentLinkInferred?t.name:'')||a.job?.replace(/^会话中进行的事项 · /,'')||''
}
function confirmedWork(a){
  const ids=new Set(data.agentItems?.[a.id]||[])
  const tasks=jobsFor(a).filter(t=>t.agentLinkSource==='id'&&!t.agentLinkInferred)
  for(const task of tasks){
    const stage=stageFor(task.id)
    if(stage)ids.add(stage.id)
    for(const id of task.ownerIds||[])ids.add(id)
  }
  const records=[...ids].map(stageById).filter(Boolean).sort((a,b)=>lastEvent(b)-lastEvent(a))
  return {tasks,records}
}
function memberActions(a,compact=false,alerts=pending()){
  const {tasks,records}=confirmedWork(a)
  const actions=[],job=jobTitle(a)
  const attention=alerts.find(row=>row.op==='agent'&&row.id===a.id)
  for(const t of tasks){
    const gate=alerts.find(row=>row.op==='task'&&row.id===t.id)
    const label=gate?gate.label+' · '+gate.summary:job===t.name?'查看派发任务':t.name
    actions.push(btn('task',t.id,esc(label)+icon('right'),'card-action'))
  }
  if(compact&&attention&&!tasks.some(t=>alerts.some(row=>row.op==='task'&&row.id===t.id))){
    actions.push(btn('agent-more',a.id,esc(attention.label)+' · 查看待办'+icon('right'),'card-action'))
  }
  const ordered=[...records.filter(s=>!stageDone(s)),...records.filter(stageDone)]
  for(const s of ordered){
    const editable=s.editable&&(s.completed||s.accepted)
    const alert=alerts.find(row=>row.op==='stage'&&row.id===s.id)
    const action=editable?(s.accepted?'查看或撤回验收':'去验收'):alert?esc(alert.label)+' · 查看事项':awaiting(s)?'待验收 · 查看交付':stageDone(s)?'查看交付':'查看事项'
    const alreadyShown=job===s.name||job==='#'+s.origin?.split('#').at(-1)+' '+s.name
    const content=alreadyShown?action:'<span>'+esc(s.name)+'<small>'+action+'</small></span>'
    actions.push(btn(editable?'edit':'stage',s.id,content+icon('right'),'card-action'))
  }
  if(!actions.length)return ''
  const more=compact&&actions.length>3?btn('agent-more',a.id,'全部工作 · '+actions.length+icon('right'),'card-action'):''
  return '<div class="member-actions">'+(compact?actions.slice(0,3):actions).join('')+more+'</div>'
}
function localProgress(){
  const groups=data.stages.filter(s=>s.editable)
  if(!groups.length)return ''
  return '<small class="local-progress">本地里程碑已验收 '+groups.filter(s=>s.accepted).length+' / '+groups.length+'</small>'
}
function workButton(a,cls=''){
  const owner=agentOwner(a),child=a.parent&&agentById(a.parent)
  const label=memberTitle(a)
  const work=jobTitle(a)
  const recent=a.historyOnly&&confirmedWork(a).records[0]
  const info=a.historyOnly?['历史会话',recent?.name].filter(Boolean).join(' · '):(label!==work&&work)||[child?'子会话':'主会话',a.provider].filter(Boolean).join(' · ')
  const state=a.historyOnly?'':isLiveAgent(a)?'工作中':hasReportedState(a.state)?stateText(a.state):''
  const conflict=a.ownerSource==='归属冲突'
  const source=conflict?'归属冲突，未认定 Bot':a.ownerSource&&owner.bot?word([a.ownerSource,owner.bot.name]):''
  return '<button class="work-button '+cls+(a.id===selectedAgentId?' is-selected':'')+'"'+attr('agent',a.id)+
    ' data-agent-id="'+esc(a.id)+'" data-focus-key="work:'+esc(a.id)+'" aria-current="'+(a.id===selectedAgentId)+'">'+
    avatarStamp(owner.bot)+'<span class="fill"><b>'+esc(label)+'</b>'+
    (state?'<span class="work-state '+agentTone(a)+'">'+esc(state)+'</span>':'')+
    (info&&info!==label?'<small>'+esc(info)+'</small>':'')+
    (source?'<small class="'+(conflict?'needs-review':'')+'">'+source+'</small>':'')+
    (attentionText(a)?'<small class="needs-review">'+esc(attentionText(a))+'</small>':'')+'</span></button>'
}
// Measure the cards after layout. Parent and child rows can have different heights and wrap independently.
let connectorObserver
function connectMembers(){
  connectorObserver?.disconnect()
  const graph=view.querySelector('.members.graph')
  if(!graph)return
  const layer=graph.querySelector('.member-edges')
  function draw(){
    const origin=layer.getBoundingClientRect()
    const paths=[]
    for(const parent of graph.querySelectorAll('.member-line:has(+.branches)')){
      const kids=parent.nextElementSibling
      const box=parent.getBoundingClientRect()
      const column=getComputedStyle(kids).flexDirection==='column'
      const horizontal=splitScreen?.matches
      for(const child of kids.querySelectorAll(':scope > .branch > .member-line')){
        const b=child.getBoundingClientRect()
        const x=box.right-origin.left,y=(box.top+box.bottom)/2-origin.top
        const left=b.left-origin.left,cy=(b.top+b.bottom)/2-origin.top
        let path
        if(horizontal){
          const mid=(x+left)/2
          path='M '+x+' '+y+' H '+mid+' V '+cy+' H '+left
        }else{
          const center=(box.left+box.right)/2-origin.left,bottom=box.bottom-origin.top
          const mid=(bottom+kids.getBoundingClientRect().top-origin.top)/2
          const entry=column?left-9:(b.left+b.right)/2-origin.left
          path='M '+center+' '+bottom+' V '+mid+' H '+entry+
            (column?' V '+cy+' H '+left:' V '+(b.top-origin.top))
        }
        paths.push('<path d="'+path+'"/>')
      }
    }
    layer.innerHTML=paths.join('')
  }
  draw()
  if(typeof ResizeObserver==='function'){
    connectorObserver=new ResizeObserver(draw)
    connectorObserver.observe(graph)
    for(const node of graph.querySelectorAll('.member-line'))connectorObserver.observe(node)
  }
}
function memberList(res){
  const all=res.matched,live=all.filter(a=>!a.historyOnly)
  const alerts=agentView==='cards'?pending():[]
  const seen=new Set(),rows=new Map(live.map(a=>[a.id,a]))
  const kids=new Map()
  for(const a of live)if(a.parent!==a.id&&rows.has(a.parent)){
    if(!kids.has(a.parent))kids.set(a.parent,[])
    kids.get(a.parent).push(a)
  }
  function branch(a,depth=0){
    if(seen.has(a.id))return ''
    seen.add(a.id)
    const children=(kids.get(a.id)||[]).filter(c=>!seen.has(c.id))
    const folded=agentView==='tree'&&collapsedAgents.has(a.id)
    const toggle=children.length&&agentView==='tree'?'<button class="disclose"'+attr('fold-agent',a.id)+
      ' aria-expanded="'+(!folded)+'" aria-label="'+esc((folded?'展开':'收起')+memberTitle(a)+'的子会话')+'">'+icon(folded?'right':'down')+'</button>':''
    const parts=children.map(c=>branch(c,depth+1)).join('')
    const childList=parts?'<div class="branches"'+(folded?' hidden':'')+'>'+parts+'</div>':''
    const action=agentView==='cards'?memberActions(a,true,alerts):''
    return '<div class="branch'+(depth?' branch-child':'')+'"><div class="member-line">'+
      workButton(a,agentView==='cards'?'agent-card-main':'')+toggle+'</div>'+action+childList+'</div>'
  }
  const roots=live.filter(a=>!rows.has(a.parent)||a.parent===a.id)
  const first=rows.get(selectedAgentId)||all.find(a=>a.id===selectedAgentId)||roots[0]||live[0]
  if(first&&splitScreen?.matches&&agentView==='tree')selectedAgentId=first.id
  const content=roots.map(a=>branch(a)).join('')+live.filter(a=>!seen.has(a.id)).map(a=>branch(a)).join('')
  const grouped=new Map()
  for(const a of all.filter(a=>a.historyOnly)){
    const key=agentOwner(a).bot?.id||a.id
    if(!grouped.has(key))grouped.set(key,[])
    grouped.get(key).push(a)
  }
  const pastRow=a=>workButton(a)+(agentView==='cards'?memberActions(a,true,alerts):'')
  const history=[...grouped].map(([key,list])=>'<div class="past-member">'+pastRow(list[0])+
    (list.length>1?'<details'+foldAttr('past:'+key)+'><summary>另有 '+(list.length-1)+' 个历史会话</summary>'+list.slice(1).map(pastRow).join('')+'</details>':'')+'</div>').join('')
  const pastWaiting=new Set(all.filter(a=>a.historyOnly).flatMap(a=>confirmedWork(a).records.filter(awaiting).map(s=>s.id)))
  const archive=history?'<details class="past"'+foldAttr(res.hasFilters?'past-filtered':'past',res.hasFilters)+
    '><summary>历史成员　'+grouped.size+(pastWaiting.size?' · 待验收 '+pastWaiting.size:'')+'</summary>'+history+'</details>':''
  const advanced=agentView==='graph'?btn('full-graph','','展开会话与任务明细','secondary'):''
  const preview=previewOpen&&first&&splitScreen?.matches&&agentView==='tree'?memberPreview(first):''
  const layer=agentView==='graph'?'<svg class="member-edges" aria-hidden="true"></svg>':''
  const section=content?'<div class="members '+agentView+'">'+layer+content+'</div>':''
  return '<div class="member-layout'+(preview?' split':'')+'"><div>'+section+archive+advanced+'</div>'+preview+'</div>'
}
function memberPreview(a){
  const owner=agentOwner(a)
  const children=data.agents.filter(c=>c.parent===a.id&&c!==a)
  const work=jobTitle(a)
  const parent=agentById(a.parent),label=memberTitle(a)
  const state=a.historyOnly?'历史会话':isLiveAgent(a)?'工作中':hasReportedState(a.state)?stateText(a.state):''
  return '<aside id="agent-preview" aria-label="会话详情"><div class="person-head">'+avatarStamp(owner.bot)+'<div><h2>'+esc(label)+'</h2>'+
    (state?'<small>'+esc(state)+'</small>':'')+'</div></div>'+
    (work&&work!==label?'<div class="work-description"><small>'+(parent?'子会话':'主会话')+'</small><b>'+esc(work)+'</b></div>':'')+
    (a.ownerSource==='归属冲突'?hint('归属冲突，未认定 Bot。'):'')+
    (parent?btn('agent',parent.id,'父会话 · '+esc(memberTitle(parent))+icon('right'),'card-action'):'')+
    memberActions(a,true)+(owner.bot&&owner.bot.name!==label?hint([owner.role,owner.bot.name].filter(Boolean).join(' · ')):'')+
    (children.length?title('子智能体 · '+children.length)+children.map(c=>workButton(c)).join(''):'')+
    btn('agent-more',a.id,'查看详情与来源'+icon('right'),'card-action')+'</aside>'
}
function memberHeader(toggle){
  const m=memberMetrics()
  const count=partialModule('agents')||data.coverage?.partial?'已知 ':''
  const pane='<button class="pane-toggle"'+attr('toggle-preview')+' aria-expanded="'+previewOpen+'" title="'+(previewOpen?'收起详情':'展开详情')+'">'+icon('pane')+
    '<span>'+(previewOpen?'收起详情':'展开详情')+'</span></button>'
  return '<div class="member-heading"><div><h1 id="bot-summary">'+count+m.bots+' 个 Bot · '+m.working+' 个工作中 · '+m.children+
    ' 个子智能体</h1><small>'+m.roots+' 个主会话'+(m.history?' · '+m.history+' 个仅有历史的成员':'')+'</small>'+localProgress()+'</div>'+
    '<div class="member-switch">'+toggle+pane+'</div></div>'
}
splitScreen?.addEventListener('change',()=>{if(page==='agent')updateAgentBody()})
function renderAgentViewContent(res){
  if(currentPanel()&&!fullGraph){
    if(!res.matched.length)return renderEmptyAgents(res.totalUnique,res.hasFilters)
    return memberList(res)
  }
  if(agentView==='graph'){
    if(!res.matched.length) return renderEmptyAgents(res.totalUnique,res.hasFilters)
    const toggle=narrowGraph?.matches||currentPanel()?btn('full-graph','',fullGraph?(currentPanel()?'返回':'切回纵向关系'):'查看完整关系图','secondary'):''
    if(toggle&&!fullGraph){
      graphNodeLookup=new Map()
      currentGraphState=null
      return '<div class="vertical-graph">'+title('纵向关系',toggle)+renderAgentTree(res,true)+'</div>'
    }
    const controls='<div class="graph-controls">'+toggle+btn('graph-compact','',graphCompact?'标准缩放':'紧凑缩放','secondary')+'</div>'
    return '<section>'+title('协作关系图',controls)+renderRelationshipGraph(res)+'</section>'
  }
  if(agentView==='cards') return renderAgentCards(res)
  return renderAgentTree(res)
}

const shortSearch=window.matchMedia?.('(max-width:390px)')
const agentSearchHint=()=>shortSearch?.matches?'搜索会话、模型或任务':'搜索会话、提供方、模型、工具、任务、工作区'
shortSearch?.addEventListener('change',()=>{
  const input=el('agentQuery')
  if(input)input.placeholder=agentSearchHint()
})
function agents(){
  const res=filterAgentsResult()
  const providers=[...new Set([...res.allMap.values()].map(a=>a.provider).filter(Boolean))].sort()
  const filterChoices={all:'全部',attention:'需关注',live:'运行中',idle:'空闲',failed:'失败/中断',history:'历史会话',unknown:'未上报'}
  const toggle='<div class="view-toggle" role="group" aria-label="智能体视图切换">'+
    btn('agent-view','tree','层级',agentView==='tree'?'chosen':'')+
    btn('agent-view','graph','关系图',agentView==='graph'?'chosen':'')+
    btn('agent-view','cards','卡片',agentView==='cards'?'chosen':'')+
  '</div>'
  const modern=currentPanel()
  const controls='<div class="agent-filter-bar">'+(modern?'':title('智能体协作',toggle))+agentSummary()+
    '<div class="find">'+icon('search')+'<input type="search" id="agentQuery" aria-label="搜索智能体" placeholder="'+agentSearchHint()+'" value="'+esc(agentQuery)+'"></div>'+
    '<div class="chips">'+Object.entries(filterChoices).map(([k,v])=>btn('agent-filter',k,v,k===agentFilter?'chip chosen':'chip')).join('')+
      (res.hasFilters?btn('agent-clear-filters','','清除筛选','link'):'')+'</div>'+
    '<div class="agent-controls">'+
      '<select id="agentProvider" aria-label="按提供方筛选"><option value="">全部提供方</option>'+
        providers.map(p=>'<option value="'+esc(p)+'"'+(p===agentProvider?' selected':'')+'>'+esc(p)+'</option>').join('')+'</select>'+
      '<select id="agentTree" aria-label="按工作区筛选"><option value="">全部工作区</option>'+
        data.trees.map(w=>'<option value="'+esc(w.id)+'"'+(w.id===agentTree?' selected':'')+'>'+esc(w.name)+'</option>').join('')+'</select>'+
      '<small id="agentCount">'+res.matched.length+' / '+res.totalUnique+' 个会话</small>'+
    '</div></div>'
  const head=modern?memberHeader(toggle)+'<details class="agent-options"'+foldAttr('filters',res.hasFilters)+'><summary>搜索与筛选<span id="filter-count">'+(res.hasFilters?res.matched.length+' / '+res.totalUnique:'')+'</span></summary>'+controls+'</details>':sourceSummary()+controls
  return head+'<div id="agentBody">'+renderAgentViewContent(res)+'</div>'+(modern?sourceSummary():'')+
    '<section>'+title('工作区用量')+usageSummary()+data.usage.filter(u=>u.count||u.messages||u.tokens).map(u=>btn('tree',u.id,'<span class="fill">'+esc(treeById(u.id)?.name)+
      '<small>'+u.count+' 个历史会话 · '+num(u.messages)+' 条消息</small></span><b>'+num(u.tokens)+' Token</b>','row')).join('')+
    hint('每个工作区最多读取最近 100 个历史会话。没有记录时显示 —，不估算费用。'+historyScopeNotes())+'</section>'
}

function updateAgentBody(){
  const body=el('agentBody')
  if(!body||!data) return
  const res=filterAgentsResult()
  if(el('filter-count'))el('filter-count').textContent=res.hasFilters?res.matched.length+' / '+res.totalUnique:''
  const countEl=el('agentCount')
  if(countEl) countEl.textContent=res.matched.length+' / '+res.totalUnique+' 个会话'
  const clearBtn=view.querySelector('[data-op="agent-clear-filters"]')
  const chipsEl=view.querySelector('.chips')
  if(res.hasFilters&&!clearBtn&&chipsEl){
    chipsEl.insertAdjacentHTML('beforeend',btn('agent-clear-filters','','清除筛选','link'))
  }else if(!res.hasFilters&&clearBtn){
    clearBtn.remove()
  }
  const previous=capturePosition(body)
  body.innerHTML=renderAgentViewContent(res)
  syncPreviewToggle()
  connectMembers()
  loadAvatars(body)
  restorePosition(previous)
}

function syncPreviewToggle(){
  const button=view.querySelector('[data-op=toggle-preview]')
  if(!button)return
  button.hidden=agentView!=='tree'||!view.querySelector('.member-layout')
  button.setAttribute('aria-expanded',String(previewOpen))
  button.title=button.querySelector('span').textContent=previewOpen?'收起详情':'展开详情'
}

function highlightGraphSelection(opaqueKey){
  selectedGraphKey=opaqueKey||''
  const info=graphNodeLookup.get(selectedGraphKey)
  if(info&&info.op==='agent') selectedAgentId=info.id
  const svg=view.querySelector('.rel-graph')
  if(!svg||!currentGraphState) return
  const g=currentGraphState
  const connected=new Set()
  if(selectedGraphKey){
    connected.add(selectedGraphKey)
    for(const e of g.edges){
      if(e.from===selectedGraphKey||e.to===selectedGraphKey){connected.add(e.from);connected.add(e.to)}
    }
  }
  for(const edgeEl of svg.querySelectorAll('.g-edge')){
    const from=edgeEl.getAttribute('data-from'), to=edgeEl.getAttribute('data-to')
    const act=selectedGraphKey&&(from===selectedGraphKey||to===selectedGraphKey)
    edgeEl.classList.toggle('active',Boolean(act))
    edgeEl.classList.toggle('dimmed',Boolean(selectedGraphKey&&!act))
  }
  for(const nodeEl of svg.querySelectorAll('.g-node')){
    const k=nodeEl.getAttribute('data-graph-node')
    nodeEl.classList.toggle('selected',k===selectedGraphKey)
    nodeEl.classList.toggle('connected',Boolean(selectedGraphKey&&connected.has(k)))
    nodeEl.classList.toggle('dimmed',Boolean(selectedGraphKey&&!connected.has(k)))
  }
  const tipEl=el('graphTip')
  if(tipEl&&selectedGraphKey){
    const tip=g.nodeByKey.get(selectedGraphKey)?.tip
    if(tip) tipEl.textContent=tip
  }
}

function todo(){
  const rows=pending(), decisions=rows.filter(isDecision), rest=rows.filter(a=>!isDecision(a))
  return '<section>'+title('全部待办 '+rows.length)+hint('同一对象只计一次，需要你做决定的归入待拍板。')+
    title('待拍板','<small>'+decisions.length+' 项</small>')+(decisions.map(todoRow).join('')||empty('暂无待拍板事项'))+
    '</section><section>'+title('其余待跟进','<small>'+rest.length+' 项</small>')+(rest.map(todoRow).join('')||empty('暂无其他待办'))+
    '</section>'+versionHints()+hint('上游比较使用本机已有的跟踪记录。分支仅作提示，看板不会停止任务或删除工作树。')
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
function searchPage(){
  const tasks=page==='task'
  const toggles=tasks?'<div class="view-toggle task-tabs">'+btn('timeline','tasks','派发任务',deliveryView?'':'chosen')+
    btn('timeline','deliveries','交付时间线',deliveryView?'chosen':'')+'</div>':''
  const choices=tasks&&deliveryView?{all:'全部',waiting:'待验收',accepted:'已验收'}:tasks?{all:'全部',live:'进行中',warn:'需处理',ok:'已完成',free:'未归组'}:
    {all:'全部',dirty:'有改动',ahead:'未合并',idle:'闲置'}
  const amount='<small id="amount"></small>'
  const head=tasks?'<div class="section-title">'+toggles+amount+'</div>':title(data.project.kind==='git'?'工作树与分支':'本地工作区',amount)
  return '<section>'+head+
    '<div class="find">'+icon('search')+'<input type="search" id="query" aria-label="搜索" placeholder="'+
    (tasks?(deliveryView?'搜索交付、事项编号或负责人':'搜索任务、编号、里程碑、工作区'):'搜索名称、分支、路径')+'" value="'+esc(query)+'"></div>'+
    '<div class="chips">'+Object.entries(choices).filter(([k])=>tasks||data.project.kind==='git'||['all','idle'].includes(k))
      .map(([k,v])=>btn('filter',k,v,k===filter?'chip chosen':'chip')).join('')+'</div>'+
    (tasks?dateControls():'')+'<div id="rows"></div></section>'+hint(tasks?(deliveryView?'按实际完成、关闭或验收时间统计，补入时间不计入交付。':'仅统计派发到本项目的编排任务。多次派发的任务只计一次。'):
      data.project.kind==='git'?'「有改动」指尚未提交的文件。「未合并」指分支有本地主干未包含的提交。两种情况可以同时存在。':'点开工作区可查看会话。')
}
function updateRows(){
  const matches=values=>values.join(' ').toLowerCase().includes(query.toLowerCase().trim())
  const test=page==='task'&&taskMatcher()
  if(page==='task'&&deliveryView){
    const stages=data.stages.filter(stageDone)
    const matched=stages.filter(s=>filter==='all'||(filter==='waiting'?awaiting(s):s.accepted)).flatMap(stage=>{
      // Completion and acceptance can be on different days. Show one row at the latest matching event.
      const events=[stage.finished]
      if(stage.accepted&&stage.acceptedAt)events.push(stage.acceptedAt)
      const hits=events.filter(finished=>test({...stage,status:'done',finished}))
      if(!hits.length)return []
      return [{stage,latest:Math.max(...hits.map(value=>Number(eventDate(value))))}]
    }).sort((a,b)=>b.latest-a.latest)
    el('rows').innerHTML=matched.map(({stage})=>stageRow(stage)).join('')||empty('没有匹配的交付记录')
    el('amount').textContent='命中 '+matched.length+' / '+stages.length+' 项'
    return
  }
  const rows=page==='task'?[...data.tasks].reverse().filter(t=>
    (filter==='all'||filter===color(t.status)||filter==='free'&&!stageFor(t.id))&&
    test(t)).map(taskRow):
    data.trees.filter(w=>(filter==='all'||filter==='dirty'&&w.git?.changes||filter==='ahead'&&w.git?.localAhead||
      filter==='idle'&&w.state==='inactive')&&matches([w.name,w.path,w.branch])).map(treeRow)
  const hasFilter=Boolean(query.trim()||filter!=='all'||dates.range!=='all')
  el('rows').innerHTML=rows.join('')||empty(hasFilter?'没有匹配的记录':'当前项目暂无记录','search',hasFilter&&page!=='task'?btn('clear-search','','清除筛选','secondary'):'')
  el('amount').textContent=page==='task'?'命中 '+rows.length+' / '+data.tasks.length+' 项':rows.length+' 条'
}
function degradedModulesStrip(){
  if(!data?.modules) return ''
  const pills=[]
  for(const [key,status] of Object.entries(data.modules)){
    if(!status||(status.ok&&!status.partial)) continue
    const labelName=moduleNames[key]||key
    const lastOk=status.updatedAt||moduleLastSuccess[key]||0
    // Explicitly distinguish partial/incomplete vs completely unavailable.
    const statusLabel=status.ok?'部分数据':(status.partial?'部分不可用':'不可用')
    const isPartialTone=Boolean(status.ok||status.partial)
    const lastStr=lastOk?'上次成功 '+time(lastOk):'从未成功'
    pills.push('<span class="module-pill'+(isPartialTone?' partial':'')+'">'+esc(labelName+'：'+statusLabel+' · '+lastStr)+'</span>')
  }
  return pills.length?'<div class="module-strip" aria-label="模块健康状态">'+pills.join('')+'</div>':''
}
function notice(){
  const c=data?.coverage
  const warnings=[...new Set([alertText,...(data?.warnings||[]),
    portfolio?.partial?'部分数据未读全，缺失的数量显示为「—」。':'',
    portfolio?.conflicts?'已排除归属冲突的记录。':'',
    c?.partial?'部分来源读取不全，仅统计已核实记录。':'',
    c?.mixed?'来源涉及多个项目，请按事项编号核对。':'',
    c?.conflicts?c.conflicts+' 条事项归属冲突，已排除。':'',
    data?.agents?.some(a=>a.ownerSource==='归属冲突')?'部分会话归属冲突，未认定 Bot。':''
  ].filter(Boolean))]
  const strip=degradedModulesStrip()
  el('notice').innerHTML=(warnings.length||strip)
    ?'<div class="warning">'+icon('alert')+'<span>'+esc(warnings.join(' ')||'部分模块处于降级状态')+'</span>'+btn('retry','','重试')+strip+'</div>'
    :''
}

// The portfolio and report modules ship separately from the single-project worker response.
const canAggregate=typeof BoardData!=='undefined'
const reportPreview=typeof BoardReport!=='undefined'?BoardReport.createPreview():null
let allProjectsId='',portfolio=null,returnToPortfolio=null,report=null
const isPortfolio=()=>Boolean(allProjectsId&&activeProjectId===allProjectsId)
const aggregateNames={home:'项目汇总',agent:'Bot 负载',todo:'待办与风险'}
function renderNavigation(){
  const nav=el('nav'),all=isPortfolio()
  if(nav.dataset.scope!==String(all)){
    nav.dataset.scope=String(all)
    nav.innerHTML=Object.entries(all?aggregateNames:names).map(([id,label])=>
      btn('goto',id,icon(id)+'<span>'+label+'</span>','tab')).join('')
  }
  for(const button of nav.children)button.setAttribute('aria-current',button.dataset.id===page?'page':'false')
  el('inbox').setAttribute('aria-current',page==='todo'?'page':'false')
  el('top-links').hidden=el('inbox').hidden=all
  project.title=project.selectedOptions[0]?.textContent||''
}
function renderScopeTools(){
  const bar=el('scope-tools')
  const back=returnToPortfolio?btn('portfolio-back','','返回全部项目','link'):''
  const scope=isPortfolio()?'<span>本机只读汇总 · 不含 Git、用量及共享设置</span>':page==='home'&&lastSuccessAt?'<span>'+time(lastSuccessAt)+' 更新</span>':''
  const preview=reportPreview&&(portfolio||data&&page==='home')?btn('report','day',icon('report')+'日报与周报','secondary'):''
  bar.hidden=!(scope||back||preview)
  bar.innerHTML=scope+back+preview
}

const categories={risks:'待拍板与阻塞',review:'待验收',delivered:'今日交付',dispatchTotal:'派发任务',mainRecords:'主会话记录',childRecords:'子级记录'}
const known=(value,partial)=>partial&&!value?'—':num(value)
function dispatchLabel(s,partial,byBot=false){
  if(!s.dispatchTotal)return partial?'派发情况待核实':byBot?'暂无可确认归属的派发任务':'暂无派发任务'
  return '派发完成 '+num(s.dispatchDone)+' / '+num(s.dispatchTotal)+' · '+pct(s.dispatchDone,s.dispatchTotal)+'%'
}
function summaryLine(row){
  const s=row.summary
  const amount=key=>known(s[key],row.partial)
  return (row.partial?'已知 · ':'')+'主会话运行 '+amount('main')+' · 子级运行 '+amount('children')+
    ' · 待拍板 '+amount('decisions')+' · 阻塞 '+amount('blocked')+' · 待验收 '+amount('review')+' · 今日交付 '+amount('delivered')
}
function portfolioDetails(row,keys,scope='risks'){
  return keys.map(key=>{
    const records=row.details[key]
    if(!records.length)return ''
    return title(categories[key]+' · '+num(records.length))+records.map(r=>{
      const name=portfolio.projectNames.get(r.projectId)
      const kind=({overdue:'逾期',decision:'待拍板',review:'待验收'})[r.kind]||(isKnownState(r.kind)?stateText(r.kind):'')
      const label=[name,kind].filter(Boolean).join(' · ')
      const target=JSON.stringify([r.projectId,r.op,r.id])
      const focusKey=JSON.stringify([scope,key,target])
      return '<button class="row"'+attr('drill',target)+' data-focus-key="'+esc(focusKey)+'"><span class="fill"><b>'+esc(r.title)+'</b><small>'+esc(label)+'</small></span>'+icon('right')+'</button>'
    }).join('')
  }).join('')
}
function fillPortfolioEntry(entry){
  const content=entry.querySelector('.portfolio-records')
  if(!content||content.childElementCount)return
  const row=portfolio.model[entry.dataset.group][entry.dataset.index]
  content.innerHTML=hint('记录总量含运行中 · 主会话 '+known(row.summary.mainRecords,row.partial)+' · 子级 '+known(row.summary.childRecords,row.partial))+
    portfolioDetails(row,Object.keys(categories),entry.dataset.fold)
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
function portfolioPage(){
  const {model,partial}=portfolio
  const {projects,bots,summary}=model
  const total=key=>known(summary[key],partial)
  const totals='<section class="portfolio-summary">'+title((partial?'已知 · ':'')+(partial&&!summary.workingBots?'工作中 Bot 待核实':total('workingBots')+' 个 Bot 工作中'))+
    '<p>'+summaryLine(model)+'</p><p>'+dispatchLabel(summary,partial)+'</p>'+
    hint(total('projects')+' 个项目 · '+total('bots')+' 个不同的 Bot · 按项目计 '+total('memberships')+' 人次'+(summary.overdue?' · 阻塞中有 '+total('overdue')+' 条逾期':''))+'</section>'
  if(page==='todo'){
    const risks=portfolioDetails(model,['risks','review'])
    return totals+'<section>'+(risks||empty(partial?'读取不全，无法确认全部待办':'已读项目暂无待办'))+'</section>'
  }
  const byBot=page==='agent'
  const rows=byBot?bots:projects
  const status={working:'工作中',unknown:'状态未知',history:'仅历史',observed:'有观测记录'}
  const names=byBot?numberedNames(rows,'name','botId'):portfolio.projectNames
  const entries=rows.map((row,index)=>{
    const key=byBot?'bot:'+row.botId:'project:'+row.projectId
    const name=names.get(byBot?row.botId:row.projectId)
    const head=byBot?'<b>'+esc(name)+'</b>':btn('drill',JSON.stringify([row.projectId]),esc(name)+icon('right'),'link')
    const caption=byBot?status[row.activity]:row.error?'读取失败':'工作中 '+known(row.summary.workingBots,row.partial)
    const scope=byBot?hint(row.projectIds.map(id=>portfolio.projectNames.get(id)).join('、')):''
    const info=row.error?'<p class="needs-review">'+esc(row.error)+'</p>':
      scope+'<p>'+summaryLine(row)+'</p><details data-group="'+(byBot?'bots':'projects')+'" data-index="'+index+'"'+foldAttr(key)+'>'+
      '<summary>'+dispatchLabel(row.summary,row.partial,byBot)+' · 查看明细</summary><div class="portfolio-records"></div></details>'
    return '<article class="portfolio-entry"><div class="portfolio-head">'+head+'<b>'+esc(caption)+'</b></div>'+info+'</article>'
  }).join('')
  return totals+'<section>'+title(byBot?'Bot 负载与风险':'项目进度')+(entries||empty(partial?'仅显示已读记录，当前无数据':'暂无可汇总的记录'))+'</section>'
}
async function drill(target,trigger){
  const [projectId,op,id]=JSON.parse(target)
  if(!Array.from(project.options).some(option=>option.value===projectId)){
    alertText='项目列表已变化，请刷新全部项目。'
    return notice()
  }
  returnToPortfolio=viewState()
  returnToPortfolio.position.selector=stableSelectorFor(trigger)
  project.value=projectId
  resetProjectState(projectId)
  const current=await loadBoard()
  if(!current||!op||activeProjectId!==projectId)return
  const lookup={agent:agentById,stage:stageById,task:taskById}
  if(!Object.hasOwn(lookup,op)||!lookup[op](id)){
    alertText='该项目已无法核对这条记录，请返回汇总刷新。'
    return notice()
  }
  go(op)
  openDetail(op,id,false,el('scope-tools').querySelector('[data-op=portfolio-back]'))
}
async function portfolioBack(){
  const saved=returnToPortfolio
  returnToPortfolio=null
  project.value=allProjectsId
  resetProjectState(allProjectsId)
  if(await loadBoard()&&isPortfolio())resumeView(saved)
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
    const model=canAggregate?BoardData.build({projects,now,partial}):null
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
  const selector=root.contains(active)||root===view&&el('scope-tools').contains(active)?stableSelectorFor(active):null
  const scrollers=['#agent-preview','.graph-scroll'].flatMap(key=>{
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
function render(position=capturePosition()){
  notice()
  renderNavigation()
  renderScopeTools()
  if(portfolio){
    view.innerHTML=portfolioPage()
    for(const entry of view.querySelectorAll('details[open][data-group]'))fillPortfolioEntry(entry)
    syncHeaderOffset()
    restorePosition(position)
    return
  }
  if(!data){connectorObserver?.disconnect();syncHeaderOffset();return}
  const show={home,stage:stagePage,task:searchPage,agent:agents,tree:searchPage,todo}
  view.innerHTML=show[page]()
  for(const b of view.querySelectorAll('.view-toggle button,.chip'))b.setAttribute('aria-pressed',String(b.classList.contains('chosen')))
  syncPreviewToggle()
  connectMembers()
  loadAvatars(view)
  if(el('rows'))updateRows()
  syncHeaderOffset()
  restorePosition(position)
}
function go(tab,selected='all',deliveries=false){
  if(page==='agent'||tab==='agent')agentScroll.clear()
  dates=resetDates()
  page=tab
  deliveryView=deliveries
  if(deliveries)dates.basis='finished'
  filter=selected
  query=''
  render(null)
  document.documentElement.scrollTop=0
}

function viewState(){
  const position=capturePosition()
  return {page,query,filter,dates:{...dates},deliveryView,sortStages,agentView,agentFilter,agentQuery,agentProvider,agentTree,
    fullGraph,graphCompact,graphShowAll,selectedAgentId,selectedGraphKey,previewOpen,
    folds:new Map(foldState),collapsed:new Set(collapsedAgents),scrolls:new Map(agentScroll),position}
}
function resumeView(saved){
  ;({page,query,filter,dates,deliveryView,sortStages,agentView,agentFilter,agentQuery,agentProvider,agentTree,
    fullGraph,graphCompact,graphShowAll,selectedAgentId,selectedGraphKey,previewOpen}=saved)
  foldState.clear()
  for(const [key,open] of saved.folds)foldState.set(key,open)
  collapsedAgents.clear()
  for(const id of saved.collapsed)collapsedAgents.add(id)
  agentScroll.clear()
  for(const [key,top] of saved.scrolls)agentScroll.set(key,top)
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
const description=text=>text?'<p class="note">'+esc(text)+'</p>':''
const related=tasks=>tasks.map(taskRow).join('')||empty('未关联任务','task')
function stageInfo(s){
  const stageTasks=s.tasks.map(taskById).filter(Boolean)
  return title(s.origin,stageLabel(s))+(data.itemSources?.[s.id]?hint('归属依据 · '+data.itemSources[s.id]):'')+eventDetails(s,true)+
    (s.outcome?title('事项结论')+description(s.outcome):'')+description(s.detail)+
    (s.editable?'':hint('事项状态单独记录，验收和发布需另行核对。'))+(s.editable?btn('edit',s.id,icon('edit')+'编辑本地里程碑','primary'):'')+
    title('关联任务','<small>'+countDone(stageTasks)+' / '+stageTasks.length+' 已完成</small>')+related(stageTasks)
}
function taskInfo(t){
  const s=stageFor(t.id), a=agentById(t.agentId), w=treeById(t.space)
  const deps=t.deps.map(taskById).filter(Boolean), after=data.tasks.filter(job=>job.deps.includes(t.id))
  const linkHint=a?(t.agentLinkInferred?'（按标题推断）':'（ID 关联）'):''
  const sources=(t.ownerIds||[]).map(stageById).filter(o=>o&&o.id!==s?.id)
  const audit=auditContext(t)
  return title('任务结论',badge(t.status))+
    (audit?'<p class="audit-note">'+esc(audit)+'</p>':'')+
    (t.result?description(conclusion(t.result))+'<details class="original"><summary>查看结果原文'+(t.resultTruncated?'（节选）':'')+'</summary>'+
      description(t.result)+(t.resultTruncated?hint('仅展示前 500 个字符，请在原派发记录核对全文。'):'')+'</details>':hint('暂无结果记录。'))+
    hint('结果仅反映该次派发。当前版本和发布状态需另行核实。')+eventDetails(t)+
    (sources.length?title('关联事项')+sources.map(o=>btn('stage',o.id,esc(o.origin+' · '+o.name))).join(''):'')+
    '<dl>'+
    line('里程碑',s?btn('stage',s.id,esc(s.name)):'未归组')+
    field('协调方',t.coordinator)+line('执行会话',a?btn('agent',a.id,esc(a.name))+' <small style="display:inline">'+esc(linkHint)+'</small>':'未关联')+
    line('工作区',w?btn('tree',w.id,esc(w.name)):t.spaceName?esc(t.spaceName)+'（历史）':'未记录')+
    '</dl>'+
    data.gates.filter(g=>g.task===t.id).map(g=>description('决策 · '+(labels[g.state]||g.state)+' · '+g.title)).join('')+
    (deps.length?title('依赖任务')+related(deps):'')+(after.length?title('后续任务')+related(after):'')+
    '<details class="original"><summary>技术编号与派发记录 · '+t.attempts.length+' 次</summary><dl>'+
    field('编排',t.runName)+field('任务 ID',t.id)+'</dl>'+
    t.attempts.map(d=>'<div class="row">'+(t.attempts.length===1&&d.state===t.status?'':badge(d.state))+'<span class="fill">'+
      word([d.agent,d.model||'模型未记录',d.liveness?labels[d.liveness]||d.liveness:'',treeById(d.space)?.name||d.space.split(/[\\/]/).pop()])+'<small>'+esc(d.id)+'</small></span></div>').join('')+'</details>'
}
function agentInfo(a){
  const owner=agentOwner(a)
  const parent=agentById(a.parent), external=(data.parents||[]).find(p=>p.id===a.parent), w=treeById(a.workspace)
  const children=data.agents.filter(other=>other.parent===a.id&&other.id!==a.id), jobs=jobsFor(a)
  const tel=cohesiveTelemetry(a), dur=elapsed(a.stateStartedAt), reason=attentionText(a), liveInfo=describeLiveness(a)
  const detail=(name,value)=>!value?'':field(name,value)
  const updated=eventDate(a.updated)
  const otherTasks=currentPanel()?jobs.filter(t=>t.agentLinkInferred):jobs
  const tools=currentPanel()?btn('agent-pin',a.id,pinnedAgentIds.has(a.id)?'取消置顶':'置顶会话','secondary'):''
  return tools+'<dl>'+(hasReportedState(a.state)?line('工作状态',badge(a.state)):'')+
    (a.source==='group-chat'?line('来源',word([owner.role,owner.bot?.name,a.ownerSource,data.agentSources?.[a.parent||a.id],
      currentPanel()?'成员 '+(a.parent||a.id).slice(-6):''])):owner.bot?field(owner.role,owner.bot.name):'')+
    (a.ownerSource==='归属冲突'?field('身份核对','归属冲突，未认定 Bot。'):'')+
    (a.historyOnly?field('记录类型','历史会话'):'')+
    detail('当前工作',currentPanel()?(jobTitle(a)!==memberTitle(a)?jobTitle(a):''):tel.job?.name||a.job)+
    (liveInfo?field('连接/活跃观测',liveInfo.text+(liveInfo.detail?'（'+liveInfo.detail+'）':'')):'')+
    detail('智能体',a.provider)+detail('模型',tel.model)+
    (a.toolName?field('当前工具',a.toolName):'')+
    (tel.stage?field('执行阶段',labels[tel.stage]||tel.stage):'')+
    detail('状态停留',dur)+
    (a.mainOutcome?field('主结果',labels[a.mainOutcome]||a.mainOutcome):'')+
    (reason?field('关注说明',reason):'')+
    (!a.parent?'':line('父会话',parent?btn('agent',parent.id,esc(parent.source==='group-chat'?'主会话 · '+memberTitle(parent):parent.name)):external?btn('coordinator',external.id,esc(external.name)):'缺失父节点（孤立）'))+
    (w?line('工作区',btn('tree',w.id,esc(w.name))):'')+
    (updated?field('更新时间',fullTime(updated)):'')+'</dl>'+
    (currentPanel()?memberActions(a):'')+
    (children.length?title('子会话')+children.map(c=>agentRow(c,{compact:true})).join(''):'')+
    (otherTasks.length||(!currentPanel()&&!a.historyOnly)?title(currentPanel()?'按标题推断的任务':'关联任务')+related(otherTasks):'')
}
function coordinatorInfo(c){
  const kids=data.agents.filter(a=>a.parent===c.id||(!a.parent&&treeCoordinatorId(treeById(a.workspace))===c.id))
  const cState=c.paused?'paused':(c.state||'unknown')
  return '<dl>'+(hasReportedState(cState)?line('状态',badge(cState)):'')+
    field('类型',c.kind||c.agent||'协调会话')+
    field('暂停',c.paused===true?'是':c.paused===false?'否':'未知')+
    (c.specialty?field('专长',c.specialty):'')+
    (c.updated?line('更新时间',updateTime(c.updated,true)):'')+'</dl>'+
    title('关联子会话','<small>'+kids.length+' 个</small>')+(kids.map(k=>agentRow(k,{compact:true})).join('')||empty('暂无关联会话','agent'))
}
function treeInfo(w){
  const g=w.git, people=data.agents.filter(a=>a.workspace===w.id), tasks=data.tasks.filter(t=>t.attempts.some(d=>d.space===w.id))
  const usage=data.usage.find(u=>u.id===w.id)
  const folded=g&&g.changes>g.dirtyFiles.length?g.changes-g.dirtyFiles.length:0
  const updated=eventDate(w.updated)
  return '<dl>'+(hasReportedState(w.state)?line('工作区状态',badge(w.state)):'')+field('路径',w.path)+field('最近活跃',updated?fullTime(updated):'未记录')+
    field('活跃终端',num(w.terminals))+(w.branch?field('分支',w.branch):'')+
    (g?field('上游',g.upstream||'未设置')+(g.ahead!=null?field('对比上游','领先 '+g.ahead+' · 落后 '+g.behind):'')+
      (g.localAhead!=null?field('对比 '+g.base,'领先 '+g.localAhead+' · 落后 '+g.localBehind):g.divergenceUnavailable?field('对比 '+g.base,'不可用（已保留改动列表）'):'')+
      field('工作区改动',g.changes+' 项'):'')+
    (usage?field('历史 Token',usage.tokens==null?'未记录（—）':num(usage.tokens)):'')+'</dl>'+
    (g?.dirtyFiles.length?title('未提交路径','<small>前 '+g.dirtyFiles.length+' 项'+(folded?'，其余 '+folded+' 项已折叠':'')+'</small>')+description(g.dirtyFiles.join('\n')):'')+
    (people.length?title('智能体')+people.map(a=>agentRow(a,{compact:true})).join(''):'')+title('关联任务')+related(tasks)
}
function linkManager(pending){
  if(data.linkRevision==null)return hint('关联存储暂不可用，请刷新重试。')
  const c=data.coverage
  const warning=c?.mixed?'发现多项目来源，已暂停相应整群和成员范围。请按编号只选本项目事项。':''
  const jump=c&&!pending?'<div class="view-toggle link-jump" role="group" aria-label="快速定位">'+
    btn('source-section','group-name','按群查找')+btn('source-section','item-number','单条事项')+
    btn('source-section','linked-sources','已关联')+'</div>':''
  return '<div class="link-scroll">'+jump+hint('仅本机「'+data.project.name+'」，不进入共享或 MCP。')+
    (warning?'<div class="audit-note">'+esc(warning)+'</div>':'')+
    (c?.conflicts?hint('有 '+c.conflicts+' 条事项归属冲突，已排除。'):'')+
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
  return '<b>'+esc(o.label)+'</b><small>'+esc(summary)+(o.updated?' · 更新 '+updateTime(o.updated):'')+'</small>'+
    (o.roster?'<small>'+esc(o.roster.join('，'))+'</small>':'')+
    (o.records?.length?'<small>已覆盖 · '+esc(o.records.join('、'))+'</small>':'')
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
  const picks=members.map(o=>'<label class="pick member-pick"><input type="checkbox" data-member="'+esc(o.key)+'"'+(o.disabled?' disabled':'')+'><span>'+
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
  const trigger=pendingLink?.keys?'[data-op=add-members]':pendingLink?.key?'[data-id="'+cssEscapeAttr(pendingLink.key)+'"]':''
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
    rows.map(r=>'<p>'+esc(r.title)+' <small>#'+r.number+'</small></p>').join('')+'</section>'
  const delta=(n,label)=>n?(n>0?'新增 ':'减少 ')+Math.abs(n)+' 个'+label:label+'数不变'
  return '<div class="plan-scroll" tabindex="0" aria-label="影响清单"><strong>'+names.map(esc).join('、')+'</strong>'+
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
  const taskList=data.tasks.map(t=>'<label class="pick"><input name="task" type="checkbox" value="'+esc(t.id)+'" '+
    (group?.tasks.includes(t.id)?'checked':'')+'><span>'+esc(t.name)+'<small>'+esc(stageFor(t.id)?.name||'未归组')+'</small></span></label>').join('')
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
  const scope=src.closest('#agent-preview')?'#agent-preview ':view.contains(src)?'#view ':''
  const gNode=src.getAttribute('data-graph-node')
  if(gNode) return '[data-graph-node="'+cssEscapeAttr(gNode)+'"]'
  const fk=src.getAttribute('data-focus-key')
  if(fk) return scope+'[data-focus-key="'+cssEscapeAttr(fk)+'"]'
  const opAttr=src.getAttribute('data-op'), idAttr=src.getAttribute('data-id')
  if(opAttr) return scope+'button[data-op="'+cssEscapeAttr(opAttr)+'"]'+(idAttr?'[data-id="'+cssEscapeAttr(idAttr)+'"]':'')
  return null
}

function openDetail(op,id,back=false,triggerEl=null,presetFocusSelector=null){
  if(!sheet.open){
    const src=triggerEl||document.activeElement
    lastFocusElement=src&&src!==document.body?src:null
    lastFocusSelector=presetFocusSelector||stableSelectorFor(src)
  }
  if(!back) modalTrail.push({op,id})
  const info={stage:[stageById,stageInfo],task:[taskById,taskInfo],tree:[treeById,treeInfo],agent:[agentById,agentInfo],coordinator:[parentById,coordinatorInfo]}
  let heading,body,avatar=''
  if(op==='report'){
    heading=project.selectedOptions[0].textContent+' · 日报与周报'
    body=reportForm()
  }else if(op==='overview'){
    heading={running:'运行中',review:'待验收',delivered:'今日成果'}[id]
    body=overviewList(id)
  }else if(op==='links'){
    heading='管理本项目关联'
    body=linkManager(id==='pending')
  }else if(op==='edit'||op==='new'){
    heading=id?'编辑本地里程碑':'新建本地里程碑'
    body=editor(id)
    dirtyEdit=false
  }else{
    dirtyEdit=false
    const entry=info[op]
    if(!entry) return closeDetail()
    const [find,display]=entry, obj=find(id)
    if(!obj)return closeDetail()
    heading=op==='agent'?memberTitle(obj):obj.name
    if(op==='agent') avatar=avatarStamp(agentOwner(obj).bot)
    if(op==='coordinator') avatar=avatarStamp(botById(obj.botId||obj.id))
    body=display(obj)
    if(avatar)body='<p class="hint" role="status" data-avatar-note hidden></p>'+body
  }
  sheet.classList.toggle('milestone-editor',op==='edit'||op==='new')
  sheet.classList.toggle('link-manager',op==='links')
  sheet.classList.toggle('report-preview',op==='report')
  const backButton=modalTrail.length>1||op==='agent'&&!splitScreen?.matches?btn('back','','返回'):''
  sheet.innerHTML='<div class="dialog-top">'+backButton+avatar+'<h2 id="heading">'+esc(heading)+
    '</h2>'+small('close','','close','关闭')+'</div><div class="body">'+body+'<div id="saveError" role="alert"></div></div>'
  loadAvatars(sheet)
  if(!sheet.open)sheet.showModal()
  if(op==='report')generateReport()
  if(op==='links'&&id==='pending'&&el('link-results'))findLinks('members')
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
  const selected=Array.from(sheet.querySelectorAll('input[name=task]:checked'),box=>box.value)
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
  if(!targetId||targetId!==activeProjectId||(project.value&&project.value!==targetId)) return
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
    const msg=link?.lookup==='group'?'来源可能已变更或保存冲突，请刷新核对结果后重新选择。':String(err?.message||'')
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

function switchAgentView(button,keyboard=false){
  const {id}=button.dataset
  // A shorter card grid can clamp the list position. Remember when a shortcut originated below the switch.
  const bounds=button.getBoundingClientRect()
  const inView=keyboard&&button.contains(document.elementFromPoint?.(bounds.x+bounds.width/2,bounds.y+bounds.height/2))
  agentScroll.set(agentView,{top:document.documentElement.scrollTop,reading:keyboard&&!inView})
  fullGraph=false
  agentView=['tree','graph','cards'].includes(id)?id:'tree'
  for(const b of view.querySelectorAll('.view-toggle button')){
    b.classList.toggle('chosen',b===button)
    b.setAttribute('aria-pressed',String(b===button))
  }
  updateAgentBody()
  const saved=agentScroll.get(agentView)
  if(saved)document.documentElement.scrollTop=saved.top
  if(inView&&!saved?.reading)button.scrollIntoView?.({block:'nearest'})
}
async function handle(button,triggerEl=null){
  const {op,id}=button.dataset
  if(saving)return
  if(op==='retry')return loadBoard(true)
  if(op==='reload-conflict'){closeDetail(true);return loadBoard(false)}
  if(op==='portfolio-back'&&returnToPortfolio)return portfolioBack()
  if(!data&&!portfolio)return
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
  if(op==='full-graph'||op==='graph-compact'){
    if(op==='full-graph')fullGraph=!fullGraph
    else graphCompact=!graphCompact
    updateAgentBody()
    const control=el('agentBody').querySelector('[data-op="'+op+'"]')
    control?.focus({preventScroll:true})
    if(op==='full-graph'&&currentPanel()&&narrowGraph?.matches){
      control?.scrollIntoView?.({block:fullGraph?'start':'nearest'})
    }
    return
  }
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
    const keys=selectedMembers().map(el=>el.dataset.member)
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
  if(op==='filter'||op==='agent-filter'){
    for(const chip of view.querySelectorAll('.chip')){
      chip.classList.toggle('chosen',chip===button)
      chip.setAttribute('aria-pressed',String(chip===button))
    }
    if(op==='filter'){filter=id;return updateRows()}
    agentFilter=id
    return updateAgentBody()
  }
  if(op==='clear-search')return go(page)
  if(op==='agent-clear-filters'){
    agentFilter='all'
    agentProvider=''
    agentTree=''
    agentQuery=''
    if(el('agentQuery')) el('agentQuery').value=''
    if(el('agentProvider')) el('agentProvider').value=''
    if(el('agentTree')) el('agentTree').value=''
    return handle(view.querySelector('[data-op=agent-filter][data-id=all]'))
  }
  if(op==='toggle-preview'){
    previewOpen=!previewOpen
    return updateAgentBody()
  }
  if(op==='fold-agent'){
    if(collapsedAgents.has(id))collapsedAgents.delete(id)
    else collapsedAgents.add(id)
    updateAgentBody()
    ;[...view.querySelectorAll('[data-op=fold-agent]')].find(b=>b.dataset.id===id)?.focus({preventScroll:true})
    return
  }
  if(op==='agent-more')return openDetail('agent',id,false,button)
  if(op==='agent-pin'){
    if(pinnedAgentIds.has(id)) pinnedAgentIds.delete(id)
    else pinnedAgentIds.add(id)
    if(button.dataset.op==='agent-pin')button.textContent=pinnedAgentIds.has(id)?'取消置顶':'置顶会话'
    return updateAgentBody()
  }
  if(op==='agent-view')return switchAgentView(button)
  if(op==='graph-expand'){
    graphShowAll=true
    return updateAgentBody()
  }
  // Capture stable focus selector BEFORE any re-render replaces the trigger button!
  const stableSel=stableSelectorFor(triggerEl||button)
  if(op==='agent'&&id){
    selectedAgentId=id
    selectedGraphKey=opaqueGraphKey('agent:'+id)
    if(!sheet.open)previewOpen=true
    if(page==='agent') updateAgentBody()
  }
  if(op==='agent'&&page==='agent'&&agentView==='tree'&&splitScreen?.matches&&currentPanel()&&!sheet.open){
    const focus=[...el('agentBody').querySelectorAll('.work-button')].find(b=>b.dataset.id===id)
    focus?.focus({preventScroll:true})
    return
  }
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
  return openDetail(op,id,false,triggerEl||button,stableSel)
}

function resetProjectState(nextId){
  if(presentation)endPresentation()
  invalidateReport()
  portfolio=null
  data=null
  avatarRequests.clear()
  avatarThumbs.clear()
  activeProjectId=nextId||''
  deliveryView=false
  lastSuccessAt=0
  moduleLastSuccess={}
  alertText=''
  pendingRefresh=false
  page='home'
  dates=resetDates()
  filter='all'
  query=''
  agentFilter='all'
  agentProvider=''
  agentTree=''
  agentQuery=''
  selectedGraphKey=''
  selectedAgentId=''
  foldState.clear()
  previewOpen=true
  fullGraph=sortStages=false
  pinnedAgentIds.clear()
  collapsedAgents.clear()
  agentScroll.clear()
  graphShowAll=false
  graphNodeLookup=new Map()
  render(null)
  document.documentElement.scrollTop=0
  view.innerHTML=empty(nextId?'正在汇总项目…':'请先在 Orca 打开一个本机项目',nextId?'refresh':'home')
}

// Pure catalog fetch: NEVER mutates #project DOM before caller verifies monotonic seq & projectsSeq!
async function fetchCatalog(){
  const {projects,focused}=await api('projects')
  const storedLast=await window.orca.storage.get(prefsKey).catch(()=>'')
  return {projects,focused,storedLast}
}

function applyCatalog({projects,focused,storedLast}){
  const keepPortfolio=isPortfolio()
  const last=activeProjectId||project.value||storedLast
  const choice=projects.find(p=>p.id===last)||projects.find(p=>p.id===focused)||projects[0]
  project.innerHTML=projects.map(p=>'<option value="'+esc(p.id)+'" title="'+esc(p.path)+'">'+esc(p.name)+'</option>').join('')
  if(!choice){
    project.innerHTML='<option value="">暂无项目</option>'
    project.value=''
    return ''
  }
  if(canAggregate){
    allProjectsId='__all__'
    while(projects.some(p=>p.id===allProjectsId))allProjectsId+='_'
    project.insertAdjacentHTML('afterbegin','<option value="'+allProjectsId+'">全部项目</option>')
  }
  project.value=keepPortfolio?allProjectsId:choice.id
  return project.value
}

function recordModuleSuccess(next){
  if(!next?.modules) return
  for(const [k,m] of Object.entries(next.modules)){
    if(m&&m.ok&&m.updatedAt) moduleLastSuccess[k]=m.updatedAt
  }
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
    let id=project.value
    if(reload){
      const cat=await fetchCatalog()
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
    if(token!==seq||id!==activeProjectId||project.value!==id)return
    if(!all&&next.project?.id!==id)throw Error('项目不匹配')
    const typing=document.activeElement===el('query')||document.activeElement===el('agentQuery')||document.activeElement?.dataset.date
    if(sheet.open||(background&&typing)){
      pendingRefresh=true
      el('stamp').textContent=data?time(data.updated)+' 待更新':''
      return
    }
    pendingRefresh=false
    avatarRequests.clear()
    invalidateReport()
    if(all){
      const model=BoardData.build({projects:next.projects,now:Date.now(),partial:next.partial})
      portfolio={projects:next.projects,model,partial:model.partial,projectNames:numberedNames(model.projects,'projectName','projectId'),
        conflicts:next.projects.some(p=>p.snapshot?.coverage?.conflicts||p.snapshot?.agents?.some(a=>a.ownerSource==='归属冲突'))}
    }else{
      data=next
      recordModuleSuccess(next)
    }
    lastSuccessAt=next.updated||Date.now()
    el('stamp').textContent=time(lastSuccessAt)+' 更新'
    render()
    return true
  }catch(err){
    if(token!==seq)return
    const sameProject=Boolean((portfolio||data?.project?.id===activeProjectId)&&activeProjectId===project.value)
    if(sameProject){
      const stampTime=time(lastSuccessAt)
      el('stamp').textContent=stampTime+' 缓存'
      alertText='刷新失败，当前显示上次结果（上次成功 '+stampTime+'）'
      notice()
    }else{
      data=null
      el('stamp').textContent='读取失败'
      const detail=String(err?.message||'')
      alertText=/Orca CLI|超时|版本|不兼容/.test(detail)?detail:'无法读取本机数据，请检查 Orca 和插件状态'
      view.innerHTML='<div class="empty error-state" role="alert">'+icon('alert')+'<strong>项目数据暂不可用</strong><small>'+esc(alertText)+'</small>'+btn('retry','','重试','secondary')+'</div>'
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
  const nextId=project.value
  if(sheet.open&&dirtyEdit){
    const ok=typeof window.confirm==='function'?window.confirm('当前里程碑有未保存的修改，切换项目将丢失更改，是否继续？'):false
    if(!ok){
      project.value=activeProjectId
      return
    }
    closeDetail(true)
  }else if(sheet.open){
    closeDetail(true)
  }
  ++projectsSeq
  returnToPortfolio=null
  resetProjectState(nextId)
  if(!isPortfolio())window.orca.storage.set(prefsKey,nextId).catch(()=>{})
  loadBoard()
})
el('refresh').addEventListener('mousedown',event=>{if(view.contains(document.activeElement))event.preventDefault()})
el('refresh').onclick=()=>loadBoard(true)

function activateGraphNode(gNode){
  const key=gNode.getAttribute('data-graph-node')
  highlightGraphSelection(key)
  const info=graphNodeLookup.get(key)
  if(info&&info.op&&info.id) openDetail(info.op,info.id,false,gNode,stableSelectorFor(gNode))
}

document.addEventListener('click',event=>{
  const gNode=event.target.closest?.('.g-node[data-graph-node]')
  if(gNode){
    activateGraphNode(gNode)
    return
  }
  const button=event.target.closest?.('button[data-op]')
  if(button)handle(button)
})
document.addEventListener('keydown',event=>{
  if(event.key==='Escape'&&presentation&&!sheet.open){
    event.preventDefault()
    return endPresentation()
  }
  const inNav=el('nav').contains(event.target)
  if((inNav||event.target.dataset?.op==='agent-view')&&['ArrowLeft','ArrowRight','Home','End'].includes(event.key)){
    event.preventDefault()
    const choices=inNav?[...el('nav').children]:[...view.querySelectorAll('[data-op=agent-view]')]
    const index=event.key==='Home'?0:event.key==='End'?choices.length-1:(choices.indexOf(event.target)+(event.key==='ArrowLeft'?-1:1)+choices.length)%choices.length
    const button=choices[index]
    button.focus({preventScroll:!inNav})
    if(inNav)button.click()
    else if(!saving)switchAgentView(button,true)
    return
  }
  if(['group-name','item-number'].includes(event.target.id)&&event.key==='Enter'&&!event.isComposing&&event.keyCode!==229&&!saving){
    event.preventDefault()
    return findLinks(event.target.id==='item-number'?'item':'group')
  }
  const gNode=event.target.closest?.('.g-node[data-graph-node]')
  if(gNode&&(event.key==='Enter'||event.key===' ')){
    event.preventDefault()
    activateGraphNode(gNode)
  }
})
document.addEventListener('mouseover',event=>{
  const gNode=event.target.closest?.('.g-node[data-graph-node]')
  if(gNode){
    const tip=gNode.getAttribute('data-tip')
    const tipEl=el('graphTip')
    if(tip&&tipEl) tipEl.textContent=tip
  }
})
document.addEventListener('focusin',event=>{
  const gNode=event.target.closest?.('.g-node[data-graph-node]')
  if(gNode){
    highlightGraphSelection(gNode.getAttribute('data-graph-node'))
  }
})
document.addEventListener('focusout',event=>{
  if(event.target&&(event.target.id==='query'||event.target.id==='agentQuery'||event.target.dataset?.date)){
    setTimeout(flushPendingRefresh,0)
  }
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
  if(event.target.id==='agentQuery'){agentQuery=event.target.value;updateAgentBody();return}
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
  if(event.target.id==='agentProvider'){agentProvider=event.target.value;updateAgentBody();return}
  if(event.target.id==='agentTree'){agentTree=event.target.value;updateAgentBody();return}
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

el('inbox').innerHTML=icon('todo')+'<span>待办</span>'
el('refresh').innerHTML=icon('refresh')
el('top-links').innerHTML=icon('link')+'<span>关联</span>'
el('fullscreen').innerHTML=icon('expand')
el('fullscreen').onclick=()=>presentation?endPresentation():startPresentation()
el('chevron').innerHTML=icon('down')
document.addEventListener('visibilitychange',refreshCalendar)
view.addEventListener('toggle',({target})=>{
  if(!target.dataset.fold||!target.isConnected)return
  foldState.set(target.dataset.fold,target.open)
  if(portfolio&&target.open&&target.dataset.group)fillPortfolioEntry(target)
},true)
project.options[0].value=''
render()
loadBoard(true)
setInterval(()=>{
  refreshCalendar()
  if(!document.hidden&&!refreshing&&!saving&&data)loadBoard(false,true)
},30000)
