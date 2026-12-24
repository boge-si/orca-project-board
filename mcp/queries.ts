import {createHash} from 'node:crypto'
import {catalog,collect} from '../src/reader.ts'
import {makeStages,type Layout,type ModuleMap,type Project} from '../src/core.ts'
import {alerts} from '../src/alerts.ts'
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
type PresentExtra={sharingCorrupt?:boolean}

// Orca workspace keys can contain an absolute path. Give clients stable, project-local references.
const ref=(value:string)=>createHash('sha256').update(value).digest('hex').slice(0,24)

// Redact filesystem paths and path-traversal segments while keeping API-route titles like "/api/v1/users".
const OS_PATH_RE=/(?:^|[\s"'(=])\/(?:Users|home|etc|var|tmp|opt|root|proc|sys|mnt|srv|usr|bin|sbin|dev|lib|boot|run|media|Library|Volumes|Applications|System|private)(?:\/|$)/
const UNSAFE_PATH_RE=/(?:[A-Za-z]:[\\/]|\\\\[^\s\\]+|file:\/\/|(?:^|[\s"'(=])~[\\/]|(?:^|[\s"'(=/\\])\.\.(?:[\\/]|$))/i
export const label=(s:string)=>UNSAFE_PATH_RE.test(s)||OS_PATH_RE.test(s)?'[path omitted]':s.slice(0,200)

const projectInfo=(p:Project)=>({projectId:ref(p.id),name:label(p.name),kind:p.kind})
const need=(s:string)=>['needs_you','needs-you','permission','blocked','waiting','failed','interrupted'].includes(s)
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
  return present(name,args,project,board,shared.layout,{sharingCorrupt:shared.corrupt})
}

function sanitizeModules(raw:ModuleMap|undefined,sharingCorrupt:boolean){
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
  const stages=makeStages(b.items,b.tasks,layout??{groups:[],order:[]})
  const done=new Set(b.tasks.filter(t=>['completed','done','succeeded'].includes(t.status)).map(t=>t.id))
  const pending=alerts(b,stages)
  const id=(value:string)=>ref(p.id+'\0'+value)
  const sharingCorrupt=Boolean(extra.sharingCorrupt)
  const {modules,degradedModules}=sanitizeModules(b.modules,sharingCorrupt)
  const warningCount=(b.warnings?.length||0)+(sharingCorrupt?1:0)
  const degraded=Boolean(b.degraded||b.partial||warningCount>0||degradedModules.length>0)
  const meta={
    project:projectInfo(p),
    updatedAt:new Date(b.updated).toISOString(),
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
        dispatches:b.dispatchCount,agents:b.agents.length,subagents:b.agents.filter(a=>a.parent).length,
        worktrees:b.trees.length,milestones:stages.length,alerts:pending.length,
        needsAttention:pending.filter(a=>a.tone==='warn').length}
    case 'list_milestones':
      return rows(stages.map(s=>({id:id(s.id),name:label(s.name),state:label(s.state),
        source:s.editable?'local':'automatic',accepted:s.accepted,due:s.due||null,
        tasks:s.tasks.length,completed:s.tasks.filter(t=>done.has(t)).length})))
    case 'list_tasks':{
      const membership=new Map(stages.flatMap(s=>s.tasks.map(t=>[t,id(s.id)] as const)))
      return rows(b.tasks.map(t=>({id:id(t.id),title:label(t.name),state:label(t.status),dependencies:t.deps.map(id),
        milestoneId:membership.get(t.id)??null,agentId:t.agentId?id(t.agentId):null,
        agentLinkInferred:Boolean(t.agentLinkInferred),worktreeId:id(t.space),
        historical:t.historical,dispatches:t.attempts.length})))
    }
    case 'list_agents':
      return rows(b.agents.map(a=>{
        const jobs=b.tasks.filter(t=>t.agentId===a.id)
        const current=jobs.map(t=>t.attempts.find(d=>d.id===t.current)||t.attempts[0]).find(Boolean)
        const needsAttention=Boolean(a.attention?.requiresAction||a.interrupted||need(a.state))
        const categories=(a.attention?.categories||[]).map(label)
        return {
          id:id(a.id),
          provider:label(a.provider),
          model:current?.model?label(current.model):null,
          state:label(a.state),
          updatedAt:isoOrNull(a.updated),
          stateStartedAt:isoOrNull(a.stateStartedAt),
          liveness:a.liveness?label(a.liveness):null,
          livenessObservedAt:isoOrNull(a.livenessObservedAt),
          livenessSource:a.livenessSource?label(a.livenessSource):null,
          stage:a.stage?label(a.stage):null,
          toolName:a.toolName?label(a.toolName):null,
          interrupted:Boolean(a.interrupted),
          outcome:a.mainOutcome?label(a.mainOutcome):null,
          needsAttention,
          attentionCategories:categories,
          nextAction:a.nextAction?label(a.nextAction):null,
          worktreeId:id(a.workspace),
          taskIds:jobs.map(t=>id(t.id)),
          parentId:a.parent?id(a.parent):null,
          externalParent:b.parents.some(x=>x.id===a.parent)
        }
      }))
    case 'list_worktrees':
      return rows(b.trees.map(w=>({id:id(w.id),name:label(w.name),branch:label(w.branch)||null,
        main:w.main,state:label(w.state),terminals:w.terminals,git:w.git?{
          changes:w.git.changes,ahead:w.git.ahead,behind:w.git.behind,
          base:label(w.git.base),localAhead:w.git.localAhead,localBehind:w.git.localBehind}:null})))
    case 'get_project_alerts':
      return rows(pending.map(a=>({target:a.op,targetId:id(a.id),kind:a.kind,needsAttention:a.tone==='warn'})))
  }
}
