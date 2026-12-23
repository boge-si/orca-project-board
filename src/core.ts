export type Project = { id:string; name:string; path:string; kind:string; remote:string }
export type Agent = {
  id:string; parent:string; name:string; provider:string; state:string
  session:string; workspace:string; updated:number; job:string
}
export type Space = {
  id:string; name:string; branch:string; path:string; main:boolean; state:string
  updated:number; terminals:number; agents:Agent[]; bot:string; parent:string
}
export type GitInfo = {
  changes:number; ahead:number|null; behind:number|null; upstream:string; base:string
  localAhead:number|null; localBehind:number|null; dirtyFiles:string[]
}
export type Assignment = {
  id:string; run:string; task:string; space:string; agent:string; model:string; state:string
}
export type Task = {
  id:string; run:string; name:string; status:string; deps:string[]; result:string
  created:string; finished:string; current:string; parent:string
}
export type Item = {
  id:string; number:number; owner:string; title:string; state:string; dispatches:string[]
  urls:string[]; created:number; detail:string
}
export type Gate = { task:string; title:string; state:string }
export type Group = { id:string; name:string; due:string; accepted:boolean; tasks:string[] }
export type Layout = { groups:Group[]; order:string[] }
export type Session = { sessionId:string; agent:string; workspaceId:string|null; totalTokens:number; messageCount:number }
export type Inputs = {
  project:Project; spaces:Space[]; people:Map<string,string>; assignments:Assignment[]
  tasks:Task[]; items:Item[]; gates:Gate[]; runs:Map<string,string>
}
export const shortPath = (id:string) => id.replaceAll('\\','/').split('/').pop() || '未知工作区'
export const keyPath = (id:string) => id.replaceAll('\\','/').toLowerCase()

export function belongsTo(id:string, project:Project, spaces:Space[]) {
  // 工作树清理后仍可通过 Orca 的仓库 UUID 还原历史派发。
  return id.startsWith(project.id + '::') || spaces.some(w=>keyPath(w.id)===keyPath(id))
}

function sameRemote(url:string, project:Project) {
  if (!project.remote) return false
  try {
    const parsed = new URL(url)
    const path = (parsed.hostname + parsed.pathname).toLowerCase().replace(/\/$/, '').replace(/\.git$/, '')
    const repo = project.remote.toLowerCase().replace(/\.git$/, '')
    return path === repo || path.startsWith(repo + '/')
  } catch { return false }
}

export function linkBoard(input:Inputs) {
  const {project,spaces,people,runs}=input
  const assignments=input.assignments.filter(d=>belongsTo(d.space,project,spaces))
  const byTask=new Map<string,Assignment[]>()
  const dispatches=new Map<string,Assignment>()
  for(const d of assignments) {
    dispatches.set(d.id,d)
    if(!byTask.has(d.task)) byTask.set(d.task,[])
    byTask.get(d.task)!.push(d)
  }
  const items=input.items.filter(i=>i.dispatches.some(k=>dispatches.has(k)) || i.urls.some(url=>sameRemote(url,project)))
    .sort((a,b)=>a.created-b.created)
    .map(({dispatches:ids,urls,...item})=>({
      ...item, tasks:[...new Set(ids.map(id=>dispatches.get(id)?.task).filter((v):v is string=>!!v))]
    }))
  const agents=spaces.flatMap(w=>w.agents)
  const tasks=input.tasks.filter(t=>byTask.has(t.id)).map(t=>{
    const attempts=byTask.get(t.id)!
    const latest=attempts.find(a=>a.id===t.current) || attempts[0]
    const space=spaces.find(w=>keyPath(w.id)===keyPath(latest.space))
    const matches=space?.agents.filter(a=>a.job===t.name)
    const agent=matches?.length===1?matches[0]:undefined
    const owners=items.filter(i=>i.tasks.includes(t.id))
    return {...t,current:latest.id,runName:runs.get(t.run)||'编排运行',space:space?.id||latest.space,
      spaceName:space?.name||shortPath(latest.space), historical:!space, attempts,
      agentId:agent?.id||'', coordinator:people.get(agent?.parent||'')||space?.bot||owners[0]?.owner||'',
      ownerIds:owners.map(i=>i.id), deps:t.deps.filter(id=>byTask.has(id))}
  }).sort((a,b)=>a.created.localeCompare(b.created))
  const taskIds=new Set(tasks.map(t=>t.id))
  const known=new Set(agents.map(a=>a.id))
  const parents=[...new Set(agents.map(a=>a.parent).filter(p=>p&&!known.has(p)))]
    .map(id=>({id,name:people.get(id)||'外部协调会话'}))
  const gates=input.gates.filter(g=>taskIds.has(g.task))
  return {tasks,items,parents,gates,agents,dispatchCount:assignments.length}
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

export function readLayout(input:unknown):Layout {
  const {groups,order}=(input||{}) as Layout
  if(!Array.isArray(groups)||!Array.isArray(order)||order.some(id=>typeof id!=='string')) throw Error('分组格式错误')
  const ids=new Set<string>(), assigned=new Set<string>()
  for(const g of groups){
    if(!g||typeof g.id!=='string'||!g.id.startsWith('local-')||ids.has(g.id)||
      typeof g.name!=='string'||!g.name.trim()||g.name.length>70||typeof g.accepted!=='boolean'||
      typeof g.due!=='string'||(g.due&&!/^\d{4}-\d{2}-\d{2}$/.test(g.due))||!Array.isArray(g.tasks)) throw Error('里程碑格式错误')
    ids.add(g.id)
    for(const id of g.tasks){
      if(typeof id!=='string'||assigned.has(id)) throw Error('任务重复归组')
      assigned.add(id)
    }
  }
  return {groups:groups.map(g=>({id:g.id,name:g.name.trim(),accepted:g.accepted,due:g.due,tasks:g.tasks})), order:[...new Set(order)]}
}

export function makeStages(items:ReturnType<typeof linkBoard>['items'],tasks:ReturnType<typeof linkBoard>['tasks'],layout:Layout) {
  const local=new Map(layout.groups.flatMap(g=>g.tasks.map(t=>[t,g.id] as const)))
  const auto=items.map(i=>({id:i.id,name:i.title,origin:i.owner+' #'+i.number,
    state:i.state,accepted:i.state==='done',due:'',editable:false,detail:i.detail}))
  const groups=layout.groups.map(g=>({...g,origin:'本地',state:g.accepted?'done':'local',editable:true,detail:''}))
  const stages=[...auto,...groups].map(g=>{
    const ids=tasks.filter(t=>(local.get(t.id) || t.ownerIds.at(-1))===g.id).map(t=>t.id)
    return {...g,tasks:ids}
  })
  const rank=(id:string)=>layout.order.indexOf(id)<0?Infinity:layout.order.indexOf(id)
  return stages.sort((a,b)=>rank(a.id)-rank(b.id))
}
