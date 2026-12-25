import {createHash} from 'node:crypto'
import {catalog,collect} from '../src/reader.ts'
import {
  dedupeAgents,
  isAttentionStatus,
  isCompletedStatus,
  parseTimestampMs,
  makeStages,
  selectWinningTask,
  type Layout,
  type ModuleMap,
  type Project
} from '../src/core.ts'
import {alerts,sanitizeAlertKind} from '../src/alerts.ts'
import {readSharedLayout} from '../src/sharing.ts'

export const tools={
  list_projects:'List visible local Orca projects. Use a returned projectId in the other tools.',
  get_project_overview:'Get task completion, dispatch, agent, workspace, milestone and alert totals for one local project.',
  list_milestones:'List automatic milestones and, only when shared by the user, local groups and deadlines.',
  list_tasks:'List project tasks, statuses, dependencies, milestone, worktree, assignment and dispatch count. No prompts or results.',
  list_agents:'List registered agent sessions with parent relationships, provider, telemetry, liveness, attention and associated tasks. No chat content.',
  list_worktrees:'List project workspaces and Git status counts, branches and divergence. No file lists or paths.',
  get_project_alerts:'List pending decisions, blocked items, overdue milestones and Git or inactivity reminders by target ID.'
}
export type Tool=keyof typeof tools
type Board=Awaited<ReturnType<typeof collect>>
type Query={projectId?:string;limit?:number;offset?:number}
type PresentExtra={sharingCorrupt?:boolean;layoutUpdatedAt?:number|null;now?:number}

// Orca workspace keys can contain an absolute path. Give clients stable, project-local references.
const ref=(value:string)=>createHash('sha256').update(value).digest('hex').slice(0,24)

// Redact filesystem paths (drive, Unix root, traversal, home including after underscore like log_/home/...,
// log_../..., log_~/..., backslash/forward-slash UNC, file://, CJK/curly-quote adjacent)
// while keeping API routes like "/api/v1/users" and http(s):// URLs intact.
const OS_ROOTS='Users|home|etc|var|tmp|opt|root|proc|sys|mnt|srv|usr|bin|sbin|dev|lib|boot|run|media|Library|Volumes|Applications|System|private|workspace|workspaces|data|repos|projects'
const OS_PATH_RE=new RegExp(`(?:^|[^A-Za-z0-9.\\-/])\\/(?:${OS_ROOTS})(?:\\/|$)`)
const TRAVERSAL_RE=/(?:^|[^A-Za-z0-9.])\.\.(?:[\\/]|$)/
const HOME_REL_RE=/(?:^|[^A-Za-z0-9.\-/])~[\\/]/
const UNC_SLASH_RE=/(?<!:)\/\/[^\s/]+\/[^\s/]+/
const DRIVE_OR_FILE_RE=/(?:(?:^|[^A-Za-z])[A-Za-z]:[\\/]|\\\\[^\s\\]+|file:\/\/)/i

export const label=(s:string)=>
  DRIVE_OR_FILE_RE.test(s)||UNC_SLASH_RE.test(s)||HOME_REL_RE.test(s)||TRAVERSAL_RE.test(s)||OS_PATH_RE.test(s)
    ? '[path omitted]'
    : s.slice(0,200)

const SAFE_STAGE_VALUES=new Set([
  'working','ready','dispatched','completed','failed','settled','input_accepted',
  'waiting','blocked','idle','running','starting','stopping','released','cancelled',
  'canceled','done','succeeded','in_progress','pending','paused','active','inactive'
])

function safeStage(raw:string|undefined):string|null{
  if(!raw) return null
  const v=raw.trim().toLowerCase()
  return SAFE_STAGE_VALUES.has(v)?v:null
}

const projectInfo=(p:Project)=>({projectId:ref(p.id),name:label(p.name),kind:p.kind})
const isoOrNull=(ms:number|null|undefined)=>typeof ms==='number'&&ms>0?new Date(ms).toISOString():null

function page<T>(items:T[],{offset=0,limit=50}:Query){
  return {total:items.length,items:items.slice(offset,offset+limit),nextOffset:offset+limit<items.length?offset+limit:null}
}

// Short-TTL single-flight snapshot cache (justified by Step 1 benchmark: 4-call MCP burst >3s).
const SNAPSHOT_TTL_MS=5000
type CacheEntry<T>={at:number;value:T}
let catalogCache:CacheEntry<Project[]>|null=null
let catalogInFlight:Promise<Project[]>|null=null
const boardCache=new Map<string,CacheEntry<Board>>()
const boardInFlight=new Map<string,Promise<Board>>()

export function clearQueryCache(){
  catalogCache=null
  catalogInFlight=null
  boardCache.clear()
  boardInFlight.clear()
}

export async function cachedCatalog(fetchFn:()=>Promise<Project[]>=catalog,nowFn=Date.now):Promise<Project[]>{
  const now=nowFn()
  if(catalogCache && now-catalogCache.at<SNAPSHOT_TTL_MS) return catalogCache.value
  if(catalogInFlight) return catalogInFlight
  const p=fetchFn().then(value=>{
    catalogCache={at:nowFn(),value}
    return value
  }).finally(()=>{catalogInFlight=null})
  catalogInFlight=p
  return p
}

export async function cachedCollect(project:Project,fetchFn:(p:Project)=>Promise<Board>=collect,nowFn=Date.now):Promise<Board>{
  const now=nowFn()
  const hit=boardCache.get(project.id)
  if(hit && now-hit.at<SNAPSHOT_TTL_MS) return hit.value
  const pending=boardInFlight.get(project.id)
  if(pending) return pending
  const p=fetchFn(project).then(value=>{
    boardCache.set(project.id,{at:nowFn(),value})
    return value
  }).finally(()=>{boardInFlight.delete(project.id)})
  boardInFlight.set(project.id,p)
  return p
}

export async function query(name:Tool,args:Query){
  const projects=await cachedCatalog()
  if(name==='list_projects')return page(projects.map(projectInfo),args)
  const project=projects.find(p=>ref(p.id)===args.projectId)
  if(!project)return null
  const [board,shared]=await Promise.all([cachedCollect(project),readSharedLayout(project.id)])
  return present(name,args,project,board,shared.layout,{
    sharingCorrupt:shared.corrupt,
    layoutUpdatedAt:shared.updatedAt
  })
}

function sanitizeModules(raw:ModuleMap|undefined,sharingCorrupt:boolean,layoutUpdatedAt:number|null){
  const out:Record<string,{ok:boolean;partial:boolean;updatedAt:string|null}>={}
  const degradedModules:string[]=[]
  if(raw){
    for(const [name,status] of Object.entries(raw)){
      if(!status) continue
      const ok=Boolean(status.ok)
      const partial=Boolean(status.partial)
      out[name]={ok,partial,updatedAt:isoOrNull(status.updatedAt)}
      if(!ok||partial) degradedModules.push(name)
    }
  }
  if(sharingCorrupt){
    out.sharing={ok:false,partial:false,updatedAt:null}
    if(!degradedModules.includes('sharing')) degradedModules.push('sharing')
  }else if(layoutUpdatedAt){
    out.sharing={ok:true,partial:false,updatedAt:isoOrNull(layoutUpdatedAt)}
  }
  return {modules:out,degradedModules}
}

export function present(
  name:Exclude<Tool,'list_projects'>,
  args:Query,
  p:Project,
  b:Board,
  layout:Layout|null,
  extra:PresentExtra={}
){
  const agents=dedupeAgents(b.agents)
  const normalizedBoard={...b,agents}
  const stages=makeStages(b.items,b.tasks,layout??{groups:[],order:[]})
  const done=new Set(b.tasks.filter(t=>isCompletedStatus(t.status)).map(t=>t.id))
  const pending=alerts(normalizedBoard,stages)
  const id=(value:string)=>ref(p.id+'\0'+value)
  const sharingCorrupt=Boolean(extra.sharingCorrupt)
  const layoutUpdatedAt=extra.layoutUpdatedAt??null
  const {modules,degradedModules}=sanitizeModules(b.modules,sharingCorrupt,layoutUpdatedAt)
  const warningCount=(b.warnings?.length||0)+(sharingCorrupt?1:0)
  const degraded=Boolean(b.degraded||b.partial||warningCount>0||degradedModules.length>0)
  const evaluatedAtMs=extra.now??Date.now()
  const effectiveUpdatedMs=Math.max(b.updated||0,layoutUpdatedAt||0)
  const meta={
    project:projectInfo(p),
    updatedAt:new Date(effectiveUpdatedMs).toISOString(),
    collectedAt:new Date(b.updated).toISOString(),
    layoutUpdatedAt:isoOrNull(layoutUpdatedAt),
    evaluatedAt:new Date(evaluatedAtMs).toISOString(),
    milestoneSource:layout?'shared':'automatic',
    partial:degraded,
    degraded,
    warningCount,
    degradedModules,
    modules
  }
  const rows=<T>(items:T[])=>({...meta,...page(items,args)})
  switch(name){
    case 'get_project_overview':
      return {...meta,tasks:b.tasks.length,completed:done.size,
        percent:b.tasks.length?Math.round(100*done.size/b.tasks.length):null,
        dispatches:b.dispatchCount,agents:agents.length,subagents:agents.filter(a=>a.parent).length,
        worktrees:b.trees.length,milestones:stages.length,alerts:pending.length,
        needsAttention:pending.filter(a=>a.tone==='warn').length}
    case 'list_milestones':
      return rows(stages.map(s=>({id:id(s.id),name:label(s.name),state:label(s.state),
        source:s.editable?'local':'automatic',accepted:s.accepted,due:s.due||null,
        createdAt:isoOrNull(s.created),updatedAt:isoOrNull(s.updated),
        closedAt:isoOrNull('finished' in s?s.finished:null),acceptedAt:isoOrNull('acceptedAt' in s?s.acceptedAt:null),
        tasks:s.tasks.length,completed:s.tasks.filter(t=>done.has(t)).length})))
    case 'list_tasks':{
      const membership=new Map(stages.flatMap(s=>s.tasks.map(t=>[t,id(s.id)] as const)))
      return rows(b.tasks.map(t=>({id:id(t.id),title:label(t.name),state:label(t.status),dependencies:t.deps.map(id),
        milestoneId:membership.get(t.id)??null,agentId:t.agentId?id(t.agentId):null,
        agentLinkInferred:Boolean(t.agentLinkInferred),worktreeId:id(t.space),
        createdAt:isoOrNull(parseTimestampMs(t.created)),updatedAt:isoOrNull(parseTimestampMs(t.updated)),
        completedAt:isoOrNull(parseTimestampMs(t.finished)),historical:t.historical,dispatches:t.attempts.length})))
    }
    case 'list_agents':{
      const knownAgentIds=new Set(agents.map(a=>a.id))
      const knownParentIds=new Set(b.parents.map(x=>x.id))
      return rows(agents.map(a=>{
        const jobs=b.tasks.filter(t=>t.agentId===a.id)
        const winner=selectWinningTask(jobs)
        const att=winner?.attempt
        const hasAttLiveness=Boolean(att&&(att.liveness!==undefined||att.livenessObservedAt!==undefined||att.livenessSource!==undefined))
        const canFallbackToAgent=!att||(!a.primaryTaskId||winner?.task.id===a.primaryTaskId)
        const model=(att&&att.model)||(canFallbackToAgent?a.model:undefined)
        const liveness=hasAttLiveness?att!.liveness:(canFallbackToAgent?a.liveness:undefined)
        const livenessObservedAt=hasAttLiveness?att!.livenessObservedAt:(canFallbackToAgent?a.livenessObservedAt:undefined)
        const livenessSource=hasAttLiveness?att!.livenessSource:(canFallbackToAgent?a.livenessSource:undefined)
        const stage=(att&&att.stage)||(canFallbackToAgent?a.stage:undefined)
        const attention=(att&&att.attention)||(canFallbackToAgent?a.attention:undefined)
        const nextAction=(att&&att.nextAction)||(canFallbackToAgent?a.nextAction:undefined)
        const needsAttention=Boolean(attention?.requiresAction||a.interrupted||isAttentionStatus(a.state))
        const categories=[...new Set((attention?.categories||[]).map(c=>sanitizeAlertKind(c,'attention')))]
        const externalParent=Boolean(a.parent&&knownParentIds.has(a.parent))
        const missingParent=Boolean(a.parent&&!knownAgentIds.has(a.parent)&&!externalParent)
        return {
          id:id(a.id),
          provider:label(a.provider),
          model:model?label(model):null,
          state:label(a.state),
          updatedAt:isoOrNull(a.updated),
          stateStartedAt:isoOrNull(a.stateStartedAt),
          liveness:liveness?label(liveness):null,
          livenessObservedAt:isoOrNull(livenessObservedAt),
          livenessSource:livenessSource?label(livenessSource):null,
          stage:safeStage(stage),
          toolName:a.toolName?label(a.toolName):null,
          interrupted:Boolean(a.interrupted),
          outcome:a.mainOutcome?label(a.mainOutcome):null,
          needsAttention,
          attentionCategories:categories,
          nextAction:nextAction?label(nextAction):null,
          ...(a.source==='group-chat'?{source:a.source}:{}),
          worktreeId:a.workspace?id(a.workspace):null,
          taskIds:jobs.map(t=>id(t.id)),
          parentId:a.parent?id(a.parent):null,
          externalParent,
          missingParent
        }
      }))
    }
    case 'list_worktrees':
      return rows(b.trees.map(w=>({id:id(w.id),name:label(w.name),branch:label(w.branch)||null,
        main:w.main,state:label(w.state),terminals:w.terminals,git:w.git?{
          changes:w.git.changes,ahead:w.git.ahead,behind:w.git.behind,
          base:label(w.git.base),localAhead:w.git.localAhead,localBehind:w.git.localBehind}:null})))
    case 'get_project_alerts':
      return rows(pending.map(a=>({target:a.op,targetId:id(a.id),kind:sanitizeAlertKind(a.kind),needsAttention:a.tone==='warn'})))
  }
}
