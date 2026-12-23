'use strict'
const el = id => document.getElementById(id)
const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[c])
const names = {home:'总览',stage:'里程碑',task:'任务',agent:'智能体',tree:'工作树',todo:'待办'}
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
  more:'M4 8h16M4 16h16'
}
const icon = key => '<svg aria-hidden="true" viewBox="0 0 24 24"><path d="'+symbols[key]+'"/></svg>'
const labels = {working:'工作中',dispatched:'已派发',blocked:'阻塞',waiting:'等待中',needs_you:'待你处理',
  'needs-you':'待你处理',permission:'等待授权',ready:'就绪',pending:'待处理',planned:'计划中',
  active:'活跃',inactive:'闲置',running:'执行中',in_progress:'进行中',done:'已完成',completed:'已完成',
  succeeded:'成功',failed:'失败',canceled:'已取消',cancelled:'已取消',skipped:'跳过',unknown:'未知',
  stopped:'已停止',idle:'空闲',local:'本地整理',accepted:'已验收',closed:'已关闭',unconfirmed:'未确认',interrupted:'已中断'}
const good = s => ['completed','done','succeeded'].includes(s)
const busy = s => ['working','running','dispatched','active','in_progress'].includes(s)
const need = s => ['needs_you','needs-you','permission','blocked','waiting','failed','interrupted'].includes(s)
const color = s => good(s)||s==='accepted'?'ok':busy(s)?'live':need(s)?'warn':'neutral'
const badge = s => '<span class="badge '+color(s)+'">'+esc(labels[s]||s||'未知')+'</span>'
const attr = (op,id='') => ' type="button" data-op="'+op+'" data-id="'+esc(id)+'"'
const btn = (op,id,label,cls='link') => '<button class="'+cls+'"'+attr(op,id)+'>'+label+'</button>'
const small = (op,id,symbol,title) => '<button class="square" aria-label="'+esc(title)+'" title="'+esc(title)+'"'+attr(op,id)+'>'+icon(symbol)+'</button>'
const title = (name,extra='') => '<div class="section-title"><h2>'+esc(name)+'</h2>'+extra+'</div>'
const hint = str => '<p class="hint">'+esc(str)+'</p>'
const empty = (message,symbol='check') => '<div class="empty">'+icon(symbol)+esc(message)+'</div>'
const num = n => n == null?'—':n.toLocaleString('zh-CN')
const pct = (n,d) => d?Math.round(n/d*100):0
const time = n => new Date(n).toLocaleTimeString('zh-CN',{hour12:false})
const date = n => n?new Date(n).toLocaleString('zh-CN',{month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit',hour12:false}):'未记录'
const shortDate = s => s?date(Date.parse(s.replace(' ','T')+(/Z|[+-]\d\d:\d\d$/.test(s)?'':'Z'))):'—'
const compact = n => n==null?'—':n>=1e6?(n/1e6).toFixed(1)+'M':n>=1000?(n/1000).toFixed(1)+'K':String(n)
const word = parts => parts.filter(Boolean).map(esc).join(' · ')
const countDone = tasks => tasks.filter(t=>good(t.status)).length
const api = (method,payload={}) => window.orca.plugin.request(method,payload,{timeoutMs:60000})
const prefsKey = 'activeProject'
let data, page='home', query='', filter='all', seq=0, refreshing=false, alertText='', modalTrail=[]
const view=el('view'), sheet=el('sheet'), project=el('project')
const taskById=id=>data.tasks.find(t=>t.id===id)
const stageById=id=>data.stages.find(s=>s.id===id)
const treeById=id=>data.trees.find(w=>w.id===id)
const agentById=id=>data.agents.find(a=>a.id===id)
const stageFor=id=>data.stages.find(s=>s.tasks.includes(id))
const unassigned=()=>data.tasks.filter(t=>!stageFor(t.id))
const jobFor=a=>data.tasks.find(t=>t.agentId===a.id)
const metric = (value,label,op,id) => btn(op,id,'<strong>'+value+'</strong><span>'+label+'</span>','metric')

function pending(){
  const rows=[]
  const add=(op,id,label,summary,tone='warn')=>rows.push({op,id,label,summary,tone})
  for(const s of data.stages){
    if(need(s.state))add('stage',s.id,labels[s.state],s.name)
    if(!s.accepted&&s.due&&Date.parse(s.due+'T23:59:59')<Date.now())add('stage',s.id,'已过期',s.name)
  }
  for(const g of data.gates) if(!['resolved','closed','approved','rejected','canceled'].includes(g.state))add('task',g.task,'待决策',g.title)
  for(const a of data.agents) if(need(a.state))add('agent',a.id,labels[a.state],a.name)
  for(const t of data.tasks) if(need(t.status))add('task',t.id,labels[t.status],t.name)
  for(const w of data.trees){
    if(w.git?.changes)add('tree',w.id,'未提交',w.name+' · '+w.git.changes+' 项改动','neutral')
    if(w.git?.localAhead)add('tree',w.id,'未合并',w.name+' · '+w.git.localAhead+' 个独有提交','neutral')
    if(w.git?.behind)add('tree',w.id,'落后上游',w.name+' · '+w.git.behind+' 个提交')
    if(w.git?.ahead)add('tree',w.id,'领先上游',w.name+' · '+w.git.ahead+' 个提交','neutral')
    if(!w.main && w.state==='inactive' && w.updated && Date.now()-w.updated>86400000)add('tree',w.id,'闲置超 24 小时',w.name,'neutral')
  }
  return rows
}

function hero(){
  const total=data.tasks.length, done=countDone(data.tasks), n=pct(done,total)
  const open=data.tasks.filter(t=>busy(t.status)).length
  const actions=pending().filter(a=>a.tone==='warn').length
  const current=data.stages.find(s=>busy(s.state)||need(s.state))||data.stages.find(s=>!s.accepted&&!['closed','canceled','cancelled'].includes(s.state))
  const ring='<div class="ring"><svg viewBox="0 0 80 80" aria-hidden="true"><circle cx="40" cy="40" r="34"/><circle cx="40" cy="40" r="34" pathLength="100" stroke-dasharray="'+n+' 100"/></svg><b>'+(total?n+'<small>%</small>':'—')+'</b></div>'
  const headline=total?done+' <span>/ '+total+'</span>':'暂无任务'
  return '<section class="hero"><div class="hero-top">'+ring+'<div><span class="caption">任务完成率</span><div class="score">'+headline+'</div><div class="summary">'+
    open+' 进行中 <i></i> '+actions+' 需处理</div></div><div class="hero-art" aria-hidden="true"></div></div>'+
    (current?btn('stage',current.id,icon('stage')+'<span>'+esc(current.name)+'</span>'+icon('right'),'current'):'')+
    '<div class="metrics">'+metric(data.tasks.length,'任务','goto','task')+metric(data.agents.length,'项目会话','goto','agent')+
    metric(data.trees.length,data.project.kind==='git'?'工作树':'工作区','goto','tree')+
    metric(data.stages.length,'里程碑','goto','stage')+'</div></section>'
}

function taskRow(t){
  return btn('task',t.id,'<span class="status-dot '+color(t.status)+'"></span><span class="fill"><b>'+esc(t.name)+'</b><small>'+
    word([t.spaceName,t.attempts.length>1?t.attempts.length+' 次派发':'',t.historical?'历史工作区':''])+'</small></span>'+badge(t.status),'row')
}
function stageRow(s,editing=false){
  const n=s.tasks.length,done=countDone(s.tasks.map(taskById)), state=s.editable&&s.accepted?'accepted':s.state
  const stats=n?done+'/'+n+' 任务':'未关联任务'
  const bar=n?'<progress value="'+done+'" max="'+n+'" aria-label="完成任务数"></progress>':''
  const move = editing?'<div class="moves">'+small('up',s.id,'up','上移')+small('down',s.id,'down','下移')+'</div>':''
  return '<div class="milestone">'+btn('stage',s.id,'<span class="pin '+color(state)+'">'+icon(s.accepted?'check':'stage')+'</span>'+
    '<span class="fill"><b>'+esc(s.name)+'</b><small>'+word([s.origin,stats,s.due?'截止 '+s.due:''])+'</small>'+bar+'</span>'+
    badge(state),'row')+move+'</div>'
}
function agentRow(a){
  const tree=treeById(a.workspace), job=jobFor(a)
  return btn('agent',a.id,'<span class="stamp">'+icon('agent')+'</span><span class="fill"><b>'+esc(a.name)+'</b><small>'+
    word([a.provider,tree?.name,job?.attempts[0]?.model])+'</small></span>'+badge(a.state),'row')
}
function treeRow(w){
  const g=w.git
  const last=data.project.kind==='folder'?labels[w.state]:w.main?'主工作树':g?.localAhead!=null?(g.localAhead?'未合并':'已合并'):labels[w.state]
  return btn('tree',w.id,icon('tree')+'<span class="fill"><b>'+esc(w.name)+'</b><small>'+
    word([w.branch,g?g.changes?g.changes+' 项改动':'干净':'',g?.ahead?'↑ '+g.ahead:'',g?.behind?'↓ '+g.behind:'',w.terminals?w.terminals+' 个终端':''])+
    '</small></span><span class="badge '+(g?.localAhead?'neutral':g&&!w.main?'ok':'neutral')+'">'+esc(last||'未知')+'</span>'+icon('right'),'row')
}
function todoRow(a){
  return btn(a.op,a.id,'<span class="badge '+a.tone+'">'+esc(a.label)+'</span><span class="fill">'+esc(a.summary)+'</span>'+icon('right'),'row')
}

function home(){
  const sorted=[...data.tasks].reverse().sort((a,b)=>Number(good(a.status))-Number(good(b.status)))
  const pendingList=pending(), urgent=pendingList.filter(x=>x.tone==='warn')
  const more=(tab,label='全部')=>btn('goto',tab,label+icon('right'))
  const stats=usageSummary()
  return hero()+'<div class="columns"><div><section>'+title('里程碑',more('stage','整理'))+
    (data.stages.map(s=>stageRow(s)).join('')||btn('new','','＋ 新建本地里程碑','callout'))+
    (unassigned().length?btn('unassigned','','未归组任务 · '+unassigned().length+icon('right'),'callout'):'')+'</section>'+
    '<section>'+title('协作概况',more('agent'))+stats+'</section></div><div><section>'+
    title('近期任务',more('task'))+(sorted.slice(0,4).map(taskRow).join('')||empty('暂无与项目关联的派发','task'))+
    '</section><section>'+title('关注事项',more('todo',pendingList.length+' 项'))+
    (urgent.length||data.warnings.length?'':hint('当前没有待决策或阻塞的事项。'))+
    (pendingList.slice(0,3).map(todoRow).join('')||empty('暂无提醒'))+'</section></div></div>'
}
function usageSummary(){
  const records=data.usage.filter(s=>s.tokens!=null)
  const tokens=records.length?records.reduce((n,s)=>n+s.tokens,0):null
  const all=data.usage.reduce((n,s)=>n+s.count,0)
  return '<div class="stats">'+
    '<div><strong>'+data.agents.filter(a=>a.parent).length+'</strong><small>子会话</small></div>'+
    '<div><strong>'+data.dispatchCount+'</strong><small>派发次数</small></div>'+
    '<div><strong title="'+num(tokens)+'">'+compact(tokens)+'</strong><small>历史 Token</small></div></div>'+
    hint('共读取 '+all+' 个历史会话，'+records.reduce((n,s)=>n+s.recorded,0)+' 个有 Token 记录。')
}
function stagePage(){
  return '<section>'+title('项目里程碑',btn('new','',icon('plus')+'新建','primary'))+
    hint('事项按关联派发自动归组。可上下排序，或新建本地分组调整任务归属。')+
    (data.stages.map(s=>stageRow(s,true)).join('')||empty('尚未设置里程碑','stage'))+
    btn('unassigned','','未归组任务 · '+unassigned().length+icon('right'),'callout')+'</section>'+
    hint('本地分组优先，移出后恢复自动归属。验收与任务完成率分别记录。')
}
function agents(){
  const children=id=>data.agents.filter(a=>a.parent===id)
  const branch=a=>agentRow(a)+(children(a.id).length?'<div class="sub">'+children(a.id).map(branch).join('')+'</div>':'')
  const parents=data.parents.map(p=>'<section>'+title(p.name,'<small>协调会话 · '+children(p.id).length+' 个子会话</small>')+
    '<div class="sub">'+children(p.id).map(branch).join('')+'</div></section>').join('')
  const other=children('')
  return '<section>'+title('智能体协作','<small>'+data.agents.length+' 个项目内会话</small>')+usageSummary()+'</section>'+
    parents+(other.length?'<section>'+title('独立及主会话')+other.map(branch).join('')+'</section>':'')+
    (!data.agents.length?empty('当前没有登记的智能体会话','agent'):'')+
    '<section>'+title('工作区用量')+data.usage.map(u=>btn('tree',u.id,'<span class="fill">'+esc(treeById(u.id)?.name)+
      '<small>'+u.count+' 个历史会话 · '+num(u.messages)+' 条消息</small></span><b>'+num(u.tokens)+' Token</b>','row')).join('')+
    hint('每个工作区最多读取最近 100 个历史会话。没有记录时显示 —，不估算费用。')+'</section>'
}
function todo(){
  const rows=pending(), focus=rows.filter(a=>a.tone==='warn'), git=rows.filter(a=>a.tone!=='warn')
  return '<section>'+title('待你处理','<small>'+focus.length+' 项</small>')+(focus.map(todoRow).join('')||empty('尚无待决策或阻塞事项'))+
    '</section><section>'+title('工作树提醒','<small>'+git.length+' 项</small>')+(git.map(todoRow).join('')||empty('暂无工作树提醒'))+
    '</section>'+hint('上游比较使用本机已有的跟踪记录。分支仅作提示，看板不会停止任务或删除工作树。')
}

function searchPage(){
  const tasks=page==='task'
  const choices=tasks?{all:'全部',live:'进行中',warn:'需处理',ok:'已完成',free:'未归组'}:
    {all:'全部',dirty:'有改动',ahead:'未合并',idle:'闲置'}
  return '<section>'+title(tasks?'编排任务':data.project.kind==='git'?'工作树与分支':'本地工作区','<small id="amount"></small>')+
    '<div class="find">'+icon('search')+'<input type="search" id="query" aria-label="搜索" placeholder="'+
    (tasks?'搜索任务、编号、里程碑、工作区':'搜索名称、分支、路径')+'" value="'+esc(query)+'"></div>'+
    '<div class="chips">'+Object.entries(choices).filter(([k])=>tasks||data.project.kind==='git'||['all','idle'].includes(k))
      .map(([k,v])=>btn('filter',k,v,k===filter?'chip chosen':'chip')).join('')+'</div>'+
    '<div id="rows"></div></section>'+hint(tasks?'仅统计派发到本项目的编排任务。多次派发的任务只计一次。':
      '合并状态按当前主工作树的本地分支判断。点开工作树可查看改动和会话。')
}
function updateRows(){
  const matches=values=>values.join(' ').toLowerCase().includes(query.toLowerCase().trim())
  const rows=page==='task'?[...data.tasks].reverse().filter(t=>
    (filter==='all'||filter===color(t.status)||filter==='free'&&!stageFor(t.id))&&
    matches([t.name,t.id,t.spaceName,t.coordinator,t.runName,stageFor(t.id)?.name,...t.attempts.map(d=>d.id)])).map(taskRow):
    data.trees.filter(w=>(filter==='all'||filter==='dirty'&&w.git?.changes||filter==='ahead'&&w.git?.localAhead||
      filter==='idle'&&w.state==='inactive')&&matches([w.name,w.path,w.branch])).map(treeRow)
  el('rows').innerHTML=rows.join('')||empty(query||filter!=='all'?'没有匹配的记录':'当前项目暂无记录','search')
  el('amount').textContent=rows.length+' 条'
}
function notice(){
  const warnings=[...new Set([alertText,...(data?.warnings||[])].filter(Boolean))]
  el('notice').innerHTML=warnings.length?'<div class="warning">'+icon('alert')+'<span>'+esc(warnings.join('，'))+'</span>'+btn('retry','','重试')+'</div>':''
}
function render(){
  notice()
  el('nav').innerHTML=Object.entries(names).map(([id,label])=>'<button'+attr('goto',id)+' aria-current="'+(page===id?'page':'false')+'">'+
    icon(id)+label+'</button>').join('')
  if(!data)return
  const show={home,stage:stagePage,task:searchPage,agent:agents,tree:searchPage,todo}
  view.innerHTML=show[page]()
  if(el('rows'))updateRows()
}
function go(tab,selected='all'){
  page=tab
  filter=selected
  query=''
  render()
  document.documentElement.scrollTop=0
}

const line=(name,value)=>'<div class="pair"><dt>'+esc(name)+'</dt><dd>'+value+'</dd></div>'
const field=(name,value)=>line(name,esc(value||'—'))
const description=text=>text?'<p class="note">'+esc(text)+'</p>':''
const related=tasks=>tasks.map(taskRow).join('')||empty('未关联任务','task')
function stageInfo(s){
  return title(s.origin,badge(s.editable&&s.accepted?'accepted':s.state))+description(s.detail)+
    (s.due?hint('截止日期 '+s.due):'')+(s.editable?btn('edit',s.id,icon('edit')+'编辑本地里程碑','primary'):'')+
    title('关联任务','<small>'+countDone(s.tasks.map(taskById))+' / '+s.tasks.length+' 已完成</small>')+related(s.tasks.map(taskById))
}
function taskInfo(t){
  const s=stageFor(t.id), a=agentById(t.agentId), w=treeById(t.space)
  const deps=t.deps.map(taskById).filter(Boolean), after=data.tasks.filter(job=>job.deps.includes(t.id))
  return '<dl>'+line('任务状态',badge(t.status))+field('编排',t.runName)+
    line('里程碑',s?btn('stage',s.id,esc(s.name)):'未归组')+
    field('协调方',t.coordinator)+line('执行会话',a?btn('agent',a.id,esc(a.name)):'未关联')+
    line('工作区',w?btn('tree',w.id,esc(w.name)):esc(t.spaceName)+'（历史）')+
    field('创建',shortDate(t.created))+field('结束',shortDate(t.finished))+field('任务 ID',t.id)+'</dl>'+
    data.gates.filter(g=>g.task===t.id).map(g=>description('决策 · '+(labels[g.state]||g.state)+' · '+g.title)).join('')+
    (deps.length?title('依赖任务')+related(deps):'')+(after.length?title('后续任务')+related(after):'')+
    title('派发记录','<small>'+t.attempts.length+' 次</small>')+
    t.attempts.map(d=>'<div class="row">'+badge(d.state)+'<span class="fill">'+
      word([d.agent,d.model||'模型未记录',treeById(d.space)?.name||d.space.split(/[\\/]/).pop()])+'<small>'+esc(d.id)+'</small></span></div>').join('')+
    (t.result?title('结果摘要')+description(t.result):'')
}
function agentInfo(a){
  const parent=agentById(a.parent), external=data.parents.find(p=>p.id===a.parent), w=treeById(a.workspace)
  const children=data.agents.filter(other=>other.parent===a.id), jobs=data.tasks.filter(t=>t.agentId===a.id)
  return '<dl>'+line('会话状态',badge(a.state))+field('智能体',a.provider)+
    field('模型',jobs[0]?.attempts.find(d=>d.id===jobs[0].current)?.model||'未记录')+
    line('父会话',parent?btn('agent',parent.id,esc(parent.name)):esc(external?.name||'无'))+
    (w?line('工作区',btn('tree',w.id,esc(w.name))):'')+field('更新时间',date(a.updated))+field('会话 ID',a.session)+'</dl>'+
    (children.length?title('子会话')+children.map(agentRow).join(''):'')+title('关联任务')+related(jobs)
}
function treeInfo(w){
  const g=w.git, people=data.agents.filter(a=>a.workspace===w.id), tasks=data.tasks.filter(t=>t.attempts.some(d=>d.space===w.id))
  const usage=data.usage.find(u=>u.id===w.id)
  return '<dl>'+line('工作区状态',badge(w.state))+field('路径',w.path)+field('最近活跃',date(w.updated))+
    field('活跃终端',num(w.terminals))+(w.branch?field('分支',w.branch):'')+
    (g?field('上游',g.upstream||'未设置')+(g.ahead!=null?field('对比上游','领先 '+g.ahead+' · 落后 '+g.behind):'')+
      (g.localAhead!=null?field('对比 '+g.base,'领先 '+g.localAhead+' · 落后 '+g.localBehind):'')+
      field('工作区改动',g.changes+' 项'):'')+
    (usage?field('历史 Token',num(usage.tokens)):'')+'</dl>'+
    (g?.dirtyFiles.length?title('未提交路径','<small>前 12 项</small>')+description(g.dirtyFiles.join('\n')):'')+
    (people.length?title('智能体')+people.map(agentRow).join(''):'')+title('关联任务')+related(tasks)
}
function editor(id){
  const group=data.layout.groups.find(s=>s.id===id)
  const taskList=data.tasks.map(t=>'<label class="pick"><input name="task" type="checkbox" value="'+esc(t.id)+'" '+
    (group?.tasks.includes(t.id)?'checked':'')+'><span>'+esc(t.name)+'<small>'+esc(stageFor(t.id)?.name||'未归组')+'</small></span></label>').join('')
  return '<label class="form">名称<input id="name" maxlength="70" required placeholder="例如 联调验收" value="'+esc(group?.name)+'"></label>'+
    '<label class="form">截止日期（可选）<input id="due" type="date" value="'+esc(group?.due)+'"></label>'+
    '<label class="pick"><input id="accepted" type="checkbox" '+(group?.accepted?'checked':'')+'>已验收</label>'+
    title('选择任务')+hint('选中的任务会移入本组。取消勾选后恢复自动归属。')+
    '<div class="choices">'+(taskList||empty('可以先创建空里程碑','stage'))+'</div>'+
    '<div class="actions">'+(group?btn('delete',id,'删除分组','danger'):'')+btn('back','','取消','secondary')+btn('save',id,'保存','primary')+'</div>'
}

function openDetail(op,id,back=false){
  if(!back) modalTrail.push({op,id})
  const info={stage:[stageById,stageInfo],task:[taskById,taskInfo],tree:[treeById,treeInfo],agent:[agentById,agentInfo]}
  let heading,body
  if(op==='edit'||op==='new'){
    heading=id?'编辑本地里程碑':'新建本地里程碑'
    body=editor(id)
  }else{
    const [find,display]=info[op], obj=find(id)
    if(!obj)return closeDetail()
    heading=obj.name
    body=display(obj)
  }
  sheet.innerHTML='<div class="dialog-top">'+(modalTrail.length>1?btn('back','','返回'):'')+'<h2 id="heading">'+esc(heading)+
    '</h2>'+small('close','','close','关闭')+'</div><div class="body">'+body+'<div id="saveError" role="alert"></div></div>'
  if(!sheet.open)sheet.showModal()
  sheet.scrollTop=0
  if(el('name'))el('name').focus()
}
function closeDetail(){
  modalTrail=[]
  sheet.close()
}
function back(){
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
  groups.push({id:groupId,name:el('name').value.trim(),due:el('due').value,accepted:el('accepted').checked,tasks:[...selected,...hidden]})
  return {groups,order:id?order():[groupId,...order()]}
}
let saving=false
async function save(layout){
  if(saving)return
  saving=true
  project.disabled=true
  el('refresh').disabled=true
  sheet.setAttribute('aria-busy','true')
  try{
    await api('organize',{id:data.project.id,layout})
    closeDetail()
    await loadBoard(false)
  }catch{
    if(sheet.open)el('saveError').textContent='未能保存本地分组，请检查输入后重试。'
    else{alertText='未能保存排序，请重试';notice()}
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

async function handle(button){
  const {op,id}=button.dataset
  if(saving)return
  if(op==='retry')return loadBoard(true)
  if(!data)return
  if(op==='goto')return go(id)
  if(op==='unassigned')return go('task','free')
  if(op==='filter'){
    filter=id
    for(const chip of document.querySelectorAll('.chip'))chip.classList.toggle('chosen',chip===button)
    return updateRows()
  }
  if(op==='close')return closeDetail()
  if(op==='back')return back()
  if(op==='save'){
    if(!el('name').value.trim()){el('name').value='';el('name').reportValidity();return}
    if(!el('due').reportValidity())return
    return save(edited(id))
  }
  if(op==='delete'){
    button.dataset.op='confirm'
    button.textContent='确认删除分组'
    return
  }
  if(op==='confirm')return save({groups:data.layout.groups.filter(g=>g.id!==id),order:order().filter(k=>k!==id)})
  if(op==='up'||op==='down')return move(id,op==='up'?-1:1)
  return openDetail(op,id)
}

async function catalog(){
  const {projects,focused}=await api('projects')
  const last=project.value||await window.orca.storage.get(prefsKey).catch(()=>'')
  const choice=projects.find(p=>p.id===last)||projects.find(p=>p.id===focused)||projects[0]
  project.innerHTML=projects.map(p=>'<option value="'+esc(p.id)+'" title="'+esc(p.path)+'">'+esc(p.name)+'</option>').join('')
  if(!choice){
    project.innerHTML='<option value="">暂无项目</option>'
    return ''
  }
  project.value=choice.id
  return choice.id
}
async function loadBoard(reload=false,background=false){
  const token=++seq
  refreshing=true
  el('refresh').disabled=true
  project.disabled=reload
  el('stamp').textContent='更新中…'
  if(!data)view.innerHTML=empty('正在读取本机数据…','refresh')
  try{
    const id=reload?await catalog():project.value
    if(token!==seq)return
    alertText=''
    project.disabled=!id||saving
    if(id!==data?.project.id){
      data=null
      notice()
      view.innerHTML=empty(id?'正在汇总项目…':'请先在 Orca 打开一个本机项目',id?'refresh':'home')
    }
    if(!id){el('stamp').textContent='暂无项目';return}
    const next=await api('board',{id})
    if(token!==seq)return
    if(sheet.open||background&&document.activeElement===el('query')){
      el('stamp').textContent=data?time(data.updated):''
      return
    }
    data=next
    el('stamp').textContent=time(data.updated)+' 更新'
    render()
  }catch{
    if(token!==seq)return
    el('stamp').textContent=data?time(data.updated)+' 缓存':'读取失败'
    alertText=data?'刷新失败，当前显示上次结果':'无法读取本机数据，请检查 Orca 和插件状态'
    if(!data)view.innerHTML=empty('项目数据暂不可用','alert')
    notice()
  }finally{
    if(token===seq){
      refreshing=false
      el('refresh').disabled=saving
      project.disabled=!project.value||saving
    }
  }
}
project.addEventListener('change',()=>{
  page='home'
  filter='all'
  query=''
  window.orca.storage.set(prefsKey,project.value).catch(()=>{})
  loadBoard()
})
el('refresh').onclick=()=>loadBoard(true)
document.addEventListener('click',event=>{
  const button=event.target.closest('button[data-op]')
  if(button)handle(button)
})
document.addEventListener('input',event=>{
  if(event.target.id==='query'){query=event.target.value;updateRows()}
})
sheet.addEventListener('cancel',event=>{
  if(saving)event.preventDefault()
  else modalTrail=[]
})
el('refresh').innerHTML=icon('refresh')
el('mark').innerHTML=icon('home')
el('chevron').innerHTML=icon('down')
project.options[0].value=''
render()
loadBoard(true)
setInterval(()=>{
  if(!document.hidden&&!sheet.open&&!refreshing&&!saving&&data&&document.activeElement!==el('query'))loadBoard(false,true)
},30000)
