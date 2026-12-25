import type {collect} from './reader.ts'
import {calendarDay,type makeStages} from './core.ts'

type Snapshot=Pick<Awaited<ReturnType<typeof collect>>,'gates'|'agents'|'tasks'|'trees'>
export interface Alert {
  op:'stage'|'agent'|'task'|'tree'
  id:string
  kind:string
  summary:string
  tone:'warn'|'neutral'
}
const need=(s:string)=>['needs_you','needs-you','permission','blocked','waiting','failed','interrupted'].includes(s)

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

export function alerts(data:Snapshot,stages:ReturnType<typeof makeStages>){
  const rows:Alert[]=[]
  const now=new Date()
  const today=[now.getFullYear(),String(now.getMonth()+1).padStart(2,'0'),String(now.getDate()).padStart(2,'0')].join('-')
  const add=(op:Alert['op'],id:string,kind:string,summary:string,tone:Alert['tone']='warn')=>
    rows.push({op,id,kind:sanitizeAlertKind(kind),summary,tone})
  for(const s of stages){
    if(need(s.state))add('stage',s.id,s.state,s.name)
    const due=calendarDay(s.due)
    if(due && due<today && !s.accepted && !['completed','done','success','succeeded','closed','accepted','canceled','cancelled'].includes(s.state))
      add('stage',s.id,'overdue',s.name)
  }
  for(const g of data.gates) if(!['resolved','closed','approved','rejected','canceled','cancelled'].includes(g.state))add('task',g.task,'decision',g.title)
  for(const a of data.agents){
    if(need(a.state))add('agent',a.id,a.state,a.name)
    else if(a.mainOutcome==='failure')add('agent',a.id,'failure',a.name)
    else if(a.interrupted)add('agent',a.id,'interrupted',a.name)
    else if(a.attention?.requiresAction)add('agent',a.id,sanitizeAlertKind(a.attention.categories?.[0],'attention'),a.name)
  }
  for(const t of data.tasks) if(need(t.status))add('task',t.id,t.status,t.name)
  for(const w of data.trees){
    if(w.git?.changes)add('tree',w.id,'dirty',w.name+' · '+w.git.changes+' 项改动','neutral')
    if(w.git?.localAhead)add('tree',w.id,'unmerged',w.name+' · '+w.git.localAhead+' 个独有提交','neutral')
    if(w.git?.behind)add('tree',w.id,'behind',w.name+' · '+w.git.behind+' 个提交')
    if(w.git?.ahead)add('tree',w.id,'ahead',w.name+' · '+w.git.ahead+' 个提交','neutral')
    if(!w.main&&w.state==='inactive'&&w.updated&&Date.now()-w.updated>86400000)add('tree',w.id,'idle_24h',w.name,'neutral')
  }
  return rows
}
