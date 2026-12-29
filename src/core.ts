export const LAYOUT_SCHEMA_VERSION = 1

export type Project = { id:string; name:string; path:string; kind:string; remote:string }
export type AgentAttention = {
  requiresAction:boolean
  categories:string[]
  reason?:string
}
export type Agent = {
  id:string; parent:string; name:string; provider:string; state:string
  session:string; workspace:string; updated:number; job:string
  source?:'group-chat'
  projectMember?:boolean
  nativeChild?:boolean
  issuedBy?:string
  issuerBotId?:string
  historyOnly?:boolean
  activityUnknown?:boolean
  botId?:string
  ownerId?:string
  ownerSource?:'来自主会话'|'派发来源'|'群聊父会话'|'归属冲突'
  address?:string
  dispatchId?:string
  taskId?:string
  stateStartedAt?:number
  toolName?:string
  interrupted?:boolean
  mainOutcome?:string
  role?:string
  assignmentRole?:string
  model?:string
  primaryTaskId?:string
  liveness?:string
  livenessObservedAt?:number
  livenessSource?:string
  stage?:string
  attention?:AgentAttention
  nextAction?:string
}
export type BotInfo = {
  id:string; name:string; agent:string; kind:string; state:string; paused:boolean|null; specialty:string
}
export type ParentInfo = {
  id:string; name:string; kind?:string; state?:string; paused?:boolean|null; specialty?:string; updated?:number
  botId?:string
}
export type Space = {
  id:string; name:string; branch:string; path:string; main:boolean; state:string
  updated:number; terminals:number; agents:Agent[]; bot:string; botId?:string; parent:string
}
export type GitInfo = {
  changes:number; ahead:number|null; behind:number|null; upstream:string; base:string
  localAhead:number|null; localBehind:number|null; dirtyFiles:string[]
  head?:string
  divergenceUnavailable?:boolean
}
export type Assignment = {
  id:string; run:string; task:string; space:string; agent:string; model:string; state:string
  agentId?:string
  sessionId?:string
  terminalHandle?:string
  role?:string
  liveness?:string
  livenessObservedAt?:number
  livenessSource?:string
  stage?:string
  attention?:AgentAttention
  nextAction?:string
}
export type Task = {
  id:string; run:string; name:string; status:string; deps:string[]; result:string; resultTruncated?:boolean
  created:string; updated?:string; finished:string; current:string; parent:string
}
export type Item = {
  id:string; number:number; owner:string; title:string; state:string; dispatches:string[]; projectId?:string
  urls:string[]; created:number; updated?:number; finished?:number; outcome?:string; detail:string
}
export type Gate = { task:string; title:string; state:string }
export type Group = { originalDue?:string; finished?:number; completed?:boolean; created?:number; updated?:number; acceptedAt?:number; id:string; name:string; due:string; accepted:boolean; tasks:string[] }
export type Layout = { schemaVersion?:number; revision?:number; groups:Group[]; order:string[] }
export type Session = { sessionId:string; agent:string; workspaceId:string|null; totalTokens:number; messageCount:number }
export type ModuleName = 'worktrees'|'agents'|'orchestration'|'bots'|'git'|'history'|'sharing'
export type ModuleStatus = { ok:boolean; partial?:boolean; updatedAt:number|null; error?:string }
export type ModuleMap = Partial<Record<ModuleName, ModuleStatus>>
export type Inputs = {
  project:Project; spaces:Space[]; people:Map<string,string>; assignments:Assignment[]
  tasks:Task[]; items:Item[]; gates:Gate[]; runs:Map<string,string>
  peopleMeta?:Map<string,Partial<ParentInfo>>
  bots?:BotInfo[]
}

export const shortPath = (id:string) => id.replaceAll('\\','/').split('/').pop() || '未知工作区'
export const keyPath = (id:string) => id.replaceAll('\\','/').toLowerCase()

// Some host versions use a short opaque suffix, others put the absolute
// checkout path after the repository ID. Registered checkouts may live outside
// the repository root. Only compare paths when both fields describe a path.
export function matchesWorktree(projectId:string,id:string,path:string){
  if(!id)return false
  if(!id.includes('::'))return true
  if(!id.startsWith(projectId+'::'))return false
  const suffix=id.slice(projectId.length+2)
  if(!/^(?:[a-z]:)?[/\\]/i.test(suffix))return true
  return typeof process!=='undefined'&&process.platform==='win32'?keyPath(suffix)===keyPath(path):suffix===path
}

export const isCompletedStatus = (s:string) => ['completed','done','succeeded','success'].includes(s)
export const isActiveStatus = (s:string) => ['working','running','dispatched','active','in_progress','live'].includes(s)
export const isAttentionStatus = (s:string) =>
  ['needs_you','needs-you','permission','blocked','waiting','failed','interrupted','failure'].includes(s)

export function dedupeAgents<T extends {id:string}>(agents:T[]):T[] {
  const seen=new Set<string>()
  const out:T[]=[]
  for(const a of agents){
    if(a&&a.id&&!seen.has(a.id)){seen.add(a.id);out.push(a)}
  }
  return out
}

export const currentAttemptOf = <T extends {id:string}>(attempts:T[], currentId:string):T|undefined =>
  attempts.find(a=>a.id===currentId) || attempts[0]

export function calendarDay(value:unknown):string {
  if(typeof value!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(value)||value.startsWith('0000'))return ''
  const d=new Date(value+'T00:00:00Z')
  return Number.isFinite(d.getTime())&&d.toISOString().slice(0,10)===value?value:''
}

export function parseTimestampMs(raw:string|undefined):number {
  if(typeof raw!=='string'||!raw)return 0
  const m=raw.match(/^(\d{4}-\d{2}-\d{2})(?:([ T])(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d(?:\.\d+)?)?(Z|[+-]\d{2}:?\d{2})?)?$/)
  if(!m||!calendarDay(m[1]))return 0
  // Only the space-separated SQLite form defaults to UTC. Unzoned ISO T stays local.
  if(!m[2])raw+='T00:00:00'
  else if(m[2]===' ')raw=raw.replace(' ','T')+(m[3]?'':'Z')
  const ms=Date.parse(raw)
  return Number.isFinite(ms)?ms:0
}

export function selectWinningTask<T extends {
  id:string; status:string; created:string; finished:string; current:string; attempts:Assignment[]
}>(tasks:T[]):{task:T;attempt:Assignment|undefined}|null {
  if(!tasks.length) return null
  const ranked=tasks.map(t=>{
    const attempt=currentAttemptOf(t.attempts,t.current)
    const activeOrAttn=
      isActiveStatus(t.status) ||
      isAttentionStatus(t.status) ||
      isActiveStatus(attempt?.state||'') ||
      isAttentionStatus(attempt?.state||'') ||
      attempt?.liveness==='live' ||
      Boolean(attempt?.attention?.requiresAction)
    const tier=activeOrAttn?0:(!isCompletedStatus(t.status)?1:2)
    const created=parseTimestampMs(t.created)
    const ts=Math.max(attempt?.livenessObservedAt||0,parseTimestampMs(t.finished),created)
    return {task:t,attempt,tier,ts,created}
  })
  ranked.sort((a,b)=>{
    if(a.tier!==b.tier) return a.tier-b.tier
    if(a.ts!==b.ts) return b.ts-a.ts
    const dc=b.created-a.created
    if(dc!==0) return dc
    return String(a.task.id).localeCompare(String(b.task.id))
  })
  return {task:ranked[0].task,attempt:ranked[0].attempt}
}

export function belongsTo(id:string, project:Project, spaces:Space[]) {
  // 工作树清理后仍可通过 Orca 的仓库 UUID 还原历史派发。
  return id.startsWith(project.id + '::') || spaces.some(w=>keyPath(w.id)===keyPath(id))
}

export function sameRemote(url:string, project:Project) {
  if (!project.remote) return false
  try {
    const parsed = new URL(url)
    const path = (parsed.hostname + parsed.pathname).toLowerCase().replace(/\/$/, '').replace(/\.git$/, '')
    const repo = project.remote.toLowerCase().replace(/\.git$/, '')
    return path === repo || path.startsWith(repo + '/')
  } catch { return false }
}

export function linkBoard(input:Inputs) {
  const {project,spaces,people,runs,peopleMeta,bots=[]}=input
  const assignments=input.assignments.filter(d=>belongsTo(d.space,project,spaces))
  const byTask=new Map<string,Assignment[]>()
  const dispatches=new Map<string,Assignment>()
  for(const d of assignments) {
    dispatches.set(d.id,d)
    if(!byTask.has(d.task)) byTask.set(d.task,[])
    byTask.get(d.task)!.push(d)
  }
  const items=input.items.filter(i=>i.projectId?i.projectId===project.id:
    i.dispatches.some(k=>dispatches.has(k))||i.urls.some(url=>sameRemote(url,project)))
    .sort((a,b)=>a.created-b.created)
    .map(({dispatches:ids,urls,projectId,...item})=>({
      ...item, tasks:[...new Set(ids.map(id=>dispatches.get(id)?.task).filter((v):v is string=>!!v))]
    }))
  const agents=dedupeAgents(spaces.flatMap(w=>w.agents.map(a=>({...a}))))
  const agentById=new Map(agents.map(a=>[a.id,a]))
  // Equal-priority alerts and equally recent results inherit this project-local order.
  const ordered=input.tasks.filter(t=>byTask.has(t.id))
    .map(task=>({task,created:parseTimestampMs(task.created)}))
    .sort((a,b)=>a.created-b.created||a.task.id.localeCompare(b.task.id))
  const tasks=ordered.map(({task:t})=>{
    const attempts=byTask.get(t.id)!
    const latest=currentAttemptOf(attempts,t.current)!
    const space=spaces.find(w=>keyPath(w.id)===keyPath(latest.space))
    const pool=space?dedupeAgents(space.agents.map(a=>agentById.get(a.id)!).filter(Boolean)):agents
    const idMatches=pool.filter(a=>
      (latest.agentId && a.id===latest.agentId) ||
      (latest.sessionId && (a.session===latest.sessionId || a.address===latest.sessionId || a.address==='orca_session_id:'+latest.sessionId)) ||
      (latest.terminalHandle && a.id===latest.terminalHandle) ||
      (a.dispatchId && a.dispatchId===latest.id) ||
      (a.taskId && a.taskId===t.id)
    )
    let agent:Agent|undefined
    let agentLinkSource:'id'|'title_inferred'|'none'='none'
    if(idMatches.length===1){
      agent=idMatches[0]
      agentLinkSource='id'
    }else if(space){
      const titleMatches=space.agents.filter(a=>a.job&&a.job===t.name)
      if(titleMatches.length===1){
        agent=agentById.get(titleMatches[0].id)
        agentLinkSource='title_inferred'
      }
    }
    const owners=items.filter(i=>i.tasks.includes(t.id))
    // A title or a recycled terminal can aid navigation, but cannot prove
    // the assignee or role of the current attempt.
    const verifiedAgent=!!(agent&&space&&agentLinkSource==='id'&&(!t.current||t.current===latest.id)&&
      (!agent.dispatchId||agent.dispatchId===latest.id)&&(!agent.taskId||agent.taskId===t.id)&&
      (!agent.session||!latest.sessionId||agent.session===latest.sessionId)&&
      (agent.dispatchId===latest.id||agent.session&&agent.session===latest.sessionId||agent.id===latest.agentId||
        agent.taskId===t.id&&attempts.length===1))
    return {...t,current:latest.id,runName:runs.get(t.run)||'编排运行',space:space?.id||latest.space,
      spaceName:space?.name||shortPath(latest.space), historical:!space, attempts,
      agentId:agent?.id||'', agentLinkSource, agentLinkInferred:agentLinkSource==='title_inferred',verifiedAgent,
      coordinator:people.get(agent?.parent||'')||space?.bot||owners[0]?.owner||'',
      ownerIds:owners.map(i=>i.id), deps:t.deps.filter(id=>byTask.has(id))}
  })

  // Deterministically pick ONE winning task/dispatch per agent and apply its cohesive telemetry tuple.
  for(const agent of agents){
    const botId=peopleMeta?.get(agent.id)?.botId
    if(!agent.botId&&botId) agent.botId=botId
    const linkedTasks=tasks.filter(t=>t.agentId===agent.id)
    const winner=selectWinningTask(linkedTasks)
    if(!winner) continue
    agent.primaryTaskId=winner.task.id
    const attempt=winner.attempt
    if(attempt){
      if(winner.task.verifiedAgent&&attempt.role&&isActiveStatus(winner.task.status)){
        agent.assignmentRole=attempt.role
      }
      // Orca validates the raw response. Omit missing fields and clear any stale telemetry.
      for(const key of ['model','role','liveness','livenessObservedAt','livenessSource','stage','attention','nextAction'] as const){
        const value=attempt[key]
        if(value===undefined||value==='') delete agent[key]
        else Object.assign(agent,{[key]:value})
      }
    }
  }

  const taskIds=new Set(tasks.map(t=>t.id))
  const known=new Set(agents.map(a=>a.id))
  const botById=new Map(bots.map(b=>[b.id,b]))
  // Only build external parents backed by known agent-list / bot records; never fabricate active parents for missing IDs.
  const parents:ParentInfo[]=[...new Set(agents.map(a=>a.parent).filter(p=>p&&!known.has(p)))]
    .filter(id=>people.has(id)||Boolean(peopleMeta?.has(id))||botById.has(id))
    .map(id=>{
      const matchedById=botById.get(id)
      const name=people.get(id)||matchedById?.name||'外部协调会话'
      const meta=peopleMeta?.get(id)
      const matchedBot=meta?.botId?botById.get(meta.botId):matchedById
      const entry:ParentInfo={id,name}
      if(meta?.botId) entry.botId=meta.botId
      const kind=meta?.kind||matchedBot?.kind
      const state=meta?.state||matchedBot?.state
      const paused=meta?.paused ?? matchedBot?.paused
      const specialty=meta?.specialty||matchedBot?.specialty
      const updated=meta?.updated
      if(kind) entry.kind=kind
      if(state) entry.state=state
      if(typeof paused==='boolean'||paused===null) entry.paused=paused
      if(specialty) entry.specialty=specialty
      if(typeof updated==='number'&&updated>0) entry.updated=updated
      return entry
    })
  const gates=input.gates.filter(g=>taskIds.has(g.task))
  return {tasks,items,parents,gates,agents,bots,dispatchCount:assignments.length}
}

export function usageFor(spaces:Pick<Space,'id'>[], rows:Session[]) {
  const allowed=new Set(spaces.map(w=>keyPath(w.id)))
  const unique=new Map<string,Session>()
  for(const s of rows) {
    if(s.sessionId && s.workspaceId && allowed.has(keyPath(s.workspaceId))) unique.set(s.agent+':'+s.sessionId,s)
  }
  const sessions=[...unique.values()]
  return spaces.map(w=>{
    const match=sessions.filter(s=>keyPath(s.workspaceId!)===keyPath(w.id))
    const recorded=match.filter(s=>s.totalTokens>0)
    return {id:w.id,count:match.length,recorded:recorded.length,
      messages:match.reduce((n,s)=>n+s.messageCount,0),
      tokens:recorded.length ? recorded.reduce((n,s)=>n+s.totalTokens,0) : null}
  })
}

function storedTimes(g:Group){
  const times:Pick<Group,'created'|'updated'|'acceptedAt'|'finished'>={}
  for(const key of ['created','updated','acceptedAt','finished'] as const){
    const n=g[key]
    if(n && Number.isSafeInteger(n) && n>0 && n<=8640000000000000) times[key]=n
  }
  return times
}

// Creation belongs to the stored group. Reordering or editing a sibling must not reset it.
export function stampGroups(before:Group[],groups:Group[],now:number):Group[]{
  const previous=new Map(before.map(g=>[g.id,g]))
  return groups.map(({id,name,due,originalDue,completed,accepted,tasks})=>{
    const old=previous.get(id)
    const changed=old && (old.name!==name || old.due!==due || old.originalDue!==originalDue || !!old.completed!==!!completed || old.accepted!==accepted ||
      old.tasks.length!==tasks.length || tasks.some((task,i)=>old.tasks[i]!==task))
    const created=old?old.created:now
    const updated=changed?now:old?.updated
    const acceptedAt=accepted?(old?.accepted?old.acceptedAt:now):0
    const finished=completed?(old?.completed?old.finished:now):0
    return {id,name,due,accepted,tasks,...(originalDue?{originalDue}:{}),...(completed?{completed:true}:{}),
      ...(finished?{finished}:{}),...(created?{created}:{}),...(updated?{updated}:{}),...(acceptedAt?{acceptedAt}:{})}
  })
}

export function readLayout(input:unknown):Layout {
  if(!input||typeof input!=='object'||Array.isArray(input)) throw Error('分组格式错误')
  const raw=input as Record<string,unknown>
  const {groups,order,schemaVersion,revision}=raw
  if(schemaVersion!==undefined){
    if(typeof schemaVersion!=='number'||!Number.isInteger(schemaVersion)||schemaVersion<1||schemaVersion>LAYOUT_SCHEMA_VERSION)
      throw Error('不支持的里程碑存储版本')
  }
  if(revision!==undefined){
    if(typeof revision!=='number'||!Number.isInteger(revision)||revision<0)
      throw Error('里程碑版本修订号格式错误')
  }
  if(!Array.isArray(groups)||!Array.isArray(order)||order.some(id=>typeof id!=='string')) throw Error('分组格式错误')
  const ids=new Set<string>(), assigned=new Set<string>()
  for(const g of groups as Group[]){
    if(!g||typeof g.id!=='string'||!g.id.startsWith('local-')||ids.has(g.id)||
      typeof g.name!=='string'||!g.name.trim()||g.name.length>70||typeof g.accepted!=='boolean'||
      !Array.isArray(g.tasks)) throw Error('里程碑格式错误')
    ids.add(g.id)
    for(const id of g.tasks){
      if(typeof id!=='string'||assigned.has(id)) throw Error('任务重复归组')
      assigned.add(id)
    }
  }
  const out:Layout={
    groups:(groups as Group[]).map(g=>{
      const due=calendarDay(g.due), originalDue=calendarDay(g.originalDue)
      const times=storedTimes(g)
      if(g.completed!==true)delete times.finished
      return {id:g.id,name:g.name.trim(),accepted:g.accepted,due,tasks:[...g.tasks],...times,
        ...(originalDue&&due>originalDue?{originalDue}:{}),...(g.completed===true?{completed:true}:{})}
    }),
    order:[...new Set(order as string[])]
  }
  if(schemaVersion!==undefined) out.schemaVersion=schemaVersion as number
  if(revision!==undefined) out.revision=revision as number
  return out
}

export function makeStages(items:ReturnType<typeof linkBoard>['items'],tasks:ReturnType<typeof linkBoard>['tasks'],layout:Layout) {
  const local=new Map(layout.groups.flatMap(g=>g.tasks.map(t=>[t,g.id] as const)))
  const auto=items.map(i=>({id:i.id,name:i.title,origin:i.owner+' #'+i.number,
    state:i.state,accepted:false,due:'',editable:false,detail:i.detail,created:i.created||0,
    ...(i.updated?{updated:i.updated}:{}),...(i.finished?{finished:i.finished}:{}),...(i.outcome?{outcome:i.outcome}:{})}))
  const groups=layout.groups.map(g=>({...g,due:calendarDay(g.due),origin:'本地',state:g.accepted||g.completed?'done':'local',editable:true,detail:''}))
  const stages=[...auto,...groups].map(g=>{
    const ids=tasks.filter(t=>(local.get(t.id) || t.ownerIds.at(-1))===g.id).map(t=>t.id)
    return {...g,tasks:ids}
  })
  const rank=new Map(layout.order.map((id,index)=>[id,index]))
  // Read the old display-name keys for ordering only. Membership never depends on these keys.
  for(const item of items){
    if(!item.id.startsWith('record-')||rank.has(item.id))continue
    const index=rank.get('item-'+item.owner+'-'+item.number)
    if(index!==undefined)rank.set(item.id,index)
  }
  return stages.sort((a,b)=>(rank.get(a.id)??Infinity)-(rank.get(b.id)??Infinity))
}
