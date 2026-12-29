import type {collect} from './reader.ts'
import {calendarDay,isActiveStatus,type Agent,type makeStages} from './core.ts'

type Snapshot=Pick<Awaited<ReturnType<typeof collect>>,'gates'|'agents'|'tasks'|'trees'>
export interface Alert {
  op:'stage'|'agent'|'task'|'tree'
  id:string
  kind:string
  summary:string
  tone:'warn'|'neutral'
}
const request=(s:string)=>['needs_you','needs-you','permission','approval_needed','input_required'].includes(s)
const issue=(s:string)=>['blocked','waiting','failed','interrupted'].includes(s)

export const SAFE_ALERT_KINDS=new Set([
  'needs_you','needs-you','permission','blocked','waiting','failed','interrupted',
  'overdue','decision','dirty','unmerged','behind','ahead','idle_24h',
  'attention','failure','approval_needed','timeout','stale','stalled','error',
  'conflict','rate_limited','cancelled','canceled','root_completion','input_required','review_required'
])

export function sanitizeAlertKind(raw:string|undefined,fallback='attention'):string{
  const k=typeof raw==='string'?raw.trim().toLowerCase():''
  return SAFE_ALERT_KINDS.has(k)?k:fallback
}

export function alerts(data:Snapshot,stages:ReturnType<typeof makeStages>,now=new Date()){
  return projectAlerts(data,stages,now).alerts
}

export function projectAlerts(data:Snapshot,stages:ReturnType<typeof makeStages>,now=new Date()){
  const rows:Alert[]=[]
  const today=[now.getFullYear(),String(now.getMonth()+1).padStart(2,'0'),String(now.getDate()).padStart(2,'0')].join('-')
  const add=(op:Alert['op'],id:string,kind:string,summary:string,tone:Alert['tone']='warn')=>
    rows.push({op,id,kind:sanitizeAlertKind(kind),summary,tone})
  for(const s of stages){
    if(request(s.state)||issue(s.state))add('stage',s.id,s.state,s.name)
    const due=calendarDay(s.due)
    if(due && due<today && !s.accepted && !['completed','done','success','succeeded','closed','accepted','canceled','cancelled'].includes(s.state))
      add('stage',s.id,'overdue',s.name)
  }
  // A pending task is ordinary work. Only gate-list supplies decision gates.
  // Keep all source records, but show one pending target until its last gate closes.
  const gates:Snapshot['gates']=[]
  const pending=new Set<string>()
  for(const g of data.gates){
    if((g.state!=='pending'&&g.state!=='open')||pending.has(g.task))continue
    pending.add(g.task)
    gates.push(g)
    add('task',g.task,'decision',g.title)
  }
  for(const a of data.agents){
    const kind=agentAlert(a)
    if(kind)add('agent',a.id,kind,a.name)
  }
  for(const t of data.tasks) if(request(t.status)||issue(t.status))add('task',t.id,t.status,t.name)
  for(const w of data.trees){
    if(w.git?.changes)add('tree',w.id,'dirty',w.name+' · '+w.git.changes+' 项改动','neutral')
    if(w.git?.localAhead)add('tree',w.id,'unmerged',w.name+' · '+w.git.localAhead+' 个独有提交','neutral')
    if(w.git?.behind)add('tree',w.id,'behind',w.name+' · '+w.git.behind+' 个提交')
    if(w.git?.ahead)add('tree',w.id,'ahead',w.name+' · '+w.git.ahead+' 个提交','neutral')
    if(!w.main&&w.state==='inactive'&&w.updated&&now.getTime()-w.updated>86400000)add('tree',w.id,'idle_24h',w.name,'neutral')
  }
  return {alerts:rows,gates}
}

function agentAlert(a:Agent){
  if(a.mainOutcome==='failure')return 'failure'
  if(a.interrupted)return 'interrupted'
  const ordinary=issue(a.state)?a.state:undefined
  if(a.historyOnly||a.activityUnknown||['exited','dead','stale'].includes(a.liveness||''))return ordinary
  if(request(a.state))return a.state
  if(!a.attention?.requiresAction||!isActiveStatus(a.state)&&!['waiting','blocked'].includes(a.state))return ordinary
  const kinds=a.attention.categories.map(k=>sanitizeAlertKind(k))
  return kinds.find(k=>request(k)||k==='decision')||ordinary||kinds[0]||'attention'
}
