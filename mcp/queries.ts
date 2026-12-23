import {createHash} from 'node:crypto'
import {catalog,collect} from '../src/reader.ts'
import {makeStages,type Layout,type Project} from '../src/core.ts'
import {alerts} from '../src/alerts.ts'
import {sharedLayout} from '../src/sharing.ts'

export const tools={
  list_projects:'List visible local Orca projects. Use a returned projectId in the other tools.',
  get_project_overview:'Get task completion, dispatch, agent, workspace, milestone and alert totals for one local project.',
  list_milestones:'List automatic milestones and, only when shared by the user, local groups and deadlines.',
  list_tasks:'List project tasks, statuses, dependencies, milestone, worktree, assignment and dispatch count. No prompts or results.',
  list_agents:'List registered agent sessions with parent relationships, provider, state and associated tasks. No chat content.',
  list_worktrees:'List project workspaces and Git status counts, branches and divergence. No file lists or paths.',
  get_project_alerts:'List pending decisions, blocked items, overdue milestones and Git or inactivity reminders by target ID.'
}
export type Tool=keyof typeof tools
type Board=Awaited<ReturnType<typeof collect>>
type Query={projectId?:string;limit?:number;offset?:number}

// Orca workspace keys can contain an absolute path. Give clients stable, project-local references.
const ref=(value:string)=>createHash('sha256').update(value).digest('hex').slice(0,24)
const label=(s:string)=>/(?:[A-Za-z]:[\\/]|\\\\|(?:^|[\s"'(=])\/[^\s/]|file:\/\/)/.test(s)?'[path omitted]':s.slice(0,200)
const projectInfo=(p:Project)=>({projectId:ref(p.id),name:label(p.name),kind:p.kind})

function page<T>(items:T[],{offset=0,limit=50}:Query){
  return {total:items.length,items:items.slice(offset,offset+limit),nextOffset:offset+limit<items.length?offset+limit:null}
}

export async function query(name:Tool,args:Query){
  const projects=await catalog()
  if(name==='list_projects')return page(projects.map(projectInfo),args)
  const project=projects.find(p=>ref(p.id)===args.projectId)
  if(!project)return null
  const [board,layout]=await Promise.all([collect(project),sharedLayout(project.id)])
  return present(name,args,project,board,layout)
}

export function present(name:Exclude<Tool,'list_projects'>,args:Query,p:Project,b:Board,layout:Layout|null){
  const stages=makeStages(b.items,b.tasks,layout??{groups:[],order:[]})
  const done=new Set(b.tasks.filter(t=>['completed','done','succeeded'].includes(t.status)).map(t=>t.id))
  const pending=alerts(b,stages)
  const id=(value:string)=>ref(p.id+'\0'+value)
  const meta={project:projectInfo(p),updatedAt:new Date(b.updated).toISOString(),
    milestoneSource:layout?'shared':'automatic',partial:b.warnings.length>0,warningCount:b.warnings.length}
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
        milestoneId:membership.get(t.id)??null,agentId:t.agentId?id(t.agentId):null,worktreeId:id(t.space),
        historical:t.historical,dispatches:t.attempts.length})))
    }
    case 'list_agents':
      return rows(b.agents.map(a=>{
        const jobs=b.tasks.filter(t=>t.agentId===a.id)
        const current=jobs.flatMap(t=>t.attempts.filter(d=>d.id===t.current))[0]
        return {id:id(a.id),provider:label(a.provider),model:current?.model?label(current.model):null,
          state:label(a.state),worktreeId:id(a.workspace),taskIds:jobs.map(t=>id(t.id)),
          parentId:a.parent?id(a.parent):null,externalParent:b.parents.some(x=>x.id===a.parent)}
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
