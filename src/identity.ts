import type {Agent,Assignment,Space} from './core.ts'
import {groupSession} from './sources.ts'
import type {Row,parallel} from './reader.ts'

type Input={
  spaces:Space[];agents:Row[];local:Row[];owners:Map<string,string>
  dispatch:Assignment[];liveDispatches:Set<string>;incomplete:boolean
  cliFn:(...args:string[])=>Promise<Row>;parallel:typeof parallel
}
const id=(value:unknown)=>typeof value==='string'?value.trim():''
const unique=(values:string[])=>[...new Set(values.filter(Boolean))]

// A pane is a host-local alias. Session identity survives a pane change, but it cannot
// reconcile contradictory owners, workspace assignments or different projects.
function indexSessions(input:Input){
  const aliases=new Map<string,Agent>(),unsafe=new Set<string>()
  const groupPanes=new Map<string,string>()
  const inProject=new Set(input.spaces.map(s=>s.id))
  const home=new Set(input.local.filter(w=>w.botHome&&w.workspaceKind==='folder-workspace').map(w=>w.worktreeId))
  const mark=(alias:string,a:Agent)=>{
    if(!alias)return
    const prev=aliases.get(alias)
    if(prev&&prev!==a){unsafe.add(alias);unsafe.add(prev.id);unsafe.add(a.id)}
    aliases.set(alias,a)
  }
  const differentParents=(a:string,b:string)=>a&&b&&a!==b&&(!aliases.has(a)||aliases.get(a)!==aliases.get(b))
  for(const space of input.spaces){
    const entries:Agent[]=[]
    for(const a of space.agents){
      const prev=aliases.get(a.session)||aliases.get(a.id)
      if(prev&&prev.workspace===a.workspace){
        if((prev.session&&a.session&&prev.session!==a.session)||(prev.botId&&a.botId&&prev.botId!==a.botId)||
          differentParents(prev.parent,a.parent)||a.ownerSource==='归属冲突')unsafe.add(prev.id)
        if(a.botId&&!prev.botId)prev.botId=a.botId
        prev.parent||=a.parent
        prev.session||=a.session
        mark(a.id,prev)
        mark(a.session,prev)
        continue
      }
      entries.push(a)
      mark(a.id,a)
      mark(a.session,a)
    }
    space.agents=entries
  }
  function observe(row:Row,workspace:string){
    const session=id(row.orcaSessionId),pane=id(row.paneKey)
    const bot=id(row.botId),owner=id(row.botOwner?.botId)
    const foreign=(row.hostId&&row.hostId!=='local')||(workspace&&!inProject.has(workspace)&&!home.has(workspace))
    if(row.kind==='terminal')return
    if(foreign||(bot&&owner&&bot!==owner)){
      if(session)unsafe.add(session)
      if(pane)unsafe.add(pane)
      return
    }
    if(groupSession(session)){
      if(pane&&(aliases.has(pane)||groupPanes.has(pane)&&groupPanes.get(pane)!==session))unsafe.add(pane)
      if(pane)groupPanes.set(pane,session)
      if((bot||owner)&&input.owners.get(session)!==(bot||owner))unsafe.add(session)
      return
    }
    const a=aliases.get(pane)||aliases.get(session)
    if(!a||!inProject.has(workspace))return
    if(a.workspace!==workspace||(a.session&&session&&session!==a.session))unsafe.add(a.id)
    mark(pane,a)
    mark(session,a)
    const parent=id(row.parentPaneKey)
    if(differentParents(parent,a.parent))unsafe.add(a.id)
    a.parent||=parent
    if(bot||owner){
      if(a.botId&&a.botId!==(bot||owner))unsafe.add(a.id)
      a.botId||=bot||owner
    }
  }
  for(const tree of input.local)for(const row of tree.agents)observe(row,tree.worktreeId)
  for(const row of input.agents)observe(row,id(row.worktreeId))
  for(const alias of unsafe){
    const a=aliases.get(alias)
    if(a)unsafe.add(a.id)
  }
  return {aliases,unsafe,groupPanes}
}

// worker-list exposes a terminal handle, which isn't necessarily a pane or session ID.
// Only the matching dispatch can connect that execution to its creator. No dispatch payload
// or raw group identifier is copied into the board.
export async function traceOwners(input:Input){
  const {spaces,owners,dispatch,liveDispatches,cliFn,parallel}=input
  const {aliases,unsafe,groupPanes}=indexSessions(input)
  const agents=spaces.flatMap(s=>s.agents)
  const creators=new Map<Agent,Set<string>>()
  const sessionOf=(key:string)=>groupPanes.get(key)||key
  const active=dispatch.filter(d=>d.id&&agents.some(a=>a.workspace===d.space&&!a.botId&&(
    liveDispatches.has(d.id)||a.dispatchId===d.id||a.taskId===d.task||a.session&&a.session===d.sessionId)))
  if(!input.incomplete)await parallel(active,async d=>{
    try{
      const {dispatch:row}=await cliFn('orchestration','dispatch-show','--task',d.task)
      if(!row||row.id!==d.id||row.run_id!==d.run||row.task_id!==d.task)return
      const ids=unique([id(row.assignee_orca_session_id),id(row.assignee_pane_key),d.sessionId||'',d.agentId||''])
      const matches=new Set(ids.map(k=>aliases.get(k)).filter((a):a is Agent=>!!a))
      if(matches.size!==1){for(const a of matches)unsafe.add(a.id);return}
      const [a]=matches
      const assignee=id(row.assignee_orca_session_id)
      if(a.workspace!==d.space||unique([a.session,assignee,d.sessionId||'']).length>1||
        (a.dispatchId&&a.dispatchId!==d.id)||(a.taskId&&a.taskId!==d.task)){
        unsafe.add(a.id)
        return
      }
      const creator=id(row.creator_orca_session_id),pane=id(row.creator_pane_key)
      if(creator&&pane&&groupPanes.has(pane)&&sessionOf(pane)!==creator){unsafe.add(a.id);return}
      if(!d.sessionId&&assignee&&a.session===assignee)d.sessionId=assignee
      if(a.botId||(!creator&&!pane))return
      if(!creators.has(a))creators.set(a,new Set())
      creators.get(a)!.add(creator||pane)
    }catch{
      // A missing optional dispatch lookup supplies no evidence. Never infer from a task title.
    }
  },3)
  for(const a of agents){
    if(a.parent&&unsafe.has(a.parent)&&!a.botId)unsafe.add(a.id)
    if(aliases.has(a.parent))a.parent=aliases.get(a.parent)!.id
  }

  // Resolve after joining every dispatch. A worker may in turn dispatch its own child.
  const traced=new Map<Agent,string>()
  function owner(a:Agent):string{
    if(traced.has(a))return traced.get(a)!
    traced.set(a,'') // Stop cycles before consulting a parent.
    if(unsafe.has(a.id)){a.ownerSource='归属冲突';return ''}
    if(a.botId){traced.set(a,a.botId);return a.botId}
    const keys=new Set(creators.get(a))
    const group=groupSession(sessionOf(a.parent))
    if(group||aliases.has(a.parent))keys.add(a.parent)
    if(!keys.size)return ''
    const ids=new Set<string>()
    for(const key of keys){
      const session=sessionOf(key),parent=aliases.get(key)
      if(unsafe.has(key)||unsafe.has(session))ids.add('')
      else if(groupSession(session))ids.add(input.incomplete?'':owners.get(session)||'')
      else ids.add(parent?owner(parent):'')
    }
    if(ids.size!==1||ids.has('')){
      if(group||creators.has(a)||ids.size>1)a.ownerSource='归属冲突'
      return ''
    }
    const [bot]=ids
    traced.set(a,bot)
    if(group||creators.has(a)){
      a.ownerId=bot
      a.ownerSource=group?'群聊父会话':'派发来源'
    }
    return bot
  }
  for(const a of agents)owner(a)
}
