import {execFile} from 'node:child_process'
import {endedExecution,traceOwners} from './identity.ts'
import {groupSession,observedId,resolveSources,type ItemSource,type Member,type TreeEvidence,type LinkRequest} from './sources.ts'
export type {LinkRequest,LinkOption} from './sources.ts'
import {promisify} from 'node:util'
import {existsSync} from 'node:fs'
import {win32 as win32Path} from 'node:path'
import {belongsTo, isActiveStatus, linkBoard, matchesWorktree, shortPath, type Space, type Agent, type AgentAttention, type BotInfo,
  type ParentInfo, type Task, type Project, type GitInfo, type Item, type Assignment, type Gate,
  type ModuleMap} from './core.ts'

const runFile=promisify(execFile)
const options={windowsHide:true,encoding:'utf8' as const,timeout:18000,maxBuffer:32*1024*1024}
const MAX_PAGES=50
export type Row=Record<string,any>
const text=(s:unknown)=>typeof s==='string'?s.trim():''
const list=(a:unknown):Row[]=>Array.isArray(a)?a.filter(i=>i&&typeof i==='object'):[]
const listStrings=(a:unknown):string[]=>Array.isArray(a)?a.map(text).filter(Boolean):[]
const rows=(a:unknown):Row[]=>{if(!Array.isArray(a))throw Error('数据格式变化');return list(a)}
function parsed(s:unknown){
  if(typeof s!=='string') return s
  try{return JSON.parse(s)} catch{return s}
}

export function resolveOrcaCli(
  env:NodeJS.ProcessEnv=process.env,
  platform:NodeJS.Platform=process.platform,
  exists:(path:string)=>boolean=existsSync
){
  const explicit=text(env.ORCA_CLI_COMMAND)
  if(explicit) return [explicit]
  if(platform==='win32'){
    // Always use Windows path semantics when resolving win32 shims so cross-platform tests & builds match on Linux.
    const binDir=win32Path.join(env.LOCALAPPDATA||'','Programs','orca','resources','bin')
    const exe=win32Path.join(binDir,'orca.exe')
    if(exists(exe)) return [exe]
    const cmd=win32Path.join(binDir,'orca.cmd')
    if(exists(cmd)) return [cmd]
    return ['orca','orca.cmd']
  }
  return ['orca']
}

const isCmdShim=(command:string,platform:NodeJS.Platform=process.platform)=>
  platform==='win32' && /\.(cmd|bat)$/i.test(command)

function quoteCmdArg(arg:string){
  if(/[\r\n&|<>^%!]/.test(arg)) throw Error('CLI 参数包含不安全字符')
  return /[\s"]/ .test(arg) ? '"'+arg.replaceAll('"','""')+'"' : arg
}

export function classifyCliError(error:unknown){
  const err=error as NodeJS.ErrnoException & {killed?:boolean;signal?:string;stderr?:string}
  const code=err?.code||''
  const msg=String(err?.message||'')+' '+String(err?.stderr||'')
  if(code==='ENOENT') return '未找到 Orca CLI，请确认已安装 Orca 或配置 ORCA_CLI_COMMAND'
  if(code==='ETIMEDOUT'||err?.killed||err?.signal==='SIGTERM') return 'Orca CLI 读取超时，请稍后重试'
  if(/unknown command|unrecognized|unknown option|数据格式变化/i.test(msg))
    return 'Orca CLI 版本或输出格式不兼容，请确认 Orca 版本 >= 1.4.318'
  return 'Orca 数据读取失败'
}

export type ExecRunner=(file:string,args:string[],opts:typeof options)=>Promise<{stdout:string}>

export async function execOrcaCli(
  args:string[],
  deps:{
    candidates?:string[]
    platform?:NodeJS.Platform
    env?:NodeJS.ProcessEnv
    runner?:ExecRunner
  }={}
):Promise<Row>{
  const env=deps.env??process.env
  const platform=deps.platform??process.platform
  const candidates=deps.candidates??resolveOrcaCli(env,platform)
  const runner=deps.runner??((file,argv,opts)=>runFile(file,argv,opts))
  const fullArgs=[...args,'--environment','local','--json']
  let lastError:unknown
  for(let i=0;i<candidates.length;i++){
    const cmd=candidates[i]
    try{
      const {stdout}=isCmdShim(cmd,platform)
        ? await runner(env.ComSpec||'cmd.exe',['/d','/s','/c',[quoteCmdArg(cmd),...fullArgs.map(quoteCmdArg)].join(' ')],options)
        : await runner(cmd,fullArgs,options)
      const value=JSON.parse(stdout)
      if(!value.ok||!value.result) throw Error('Orca 数据读取失败')
      return value.result
    }catch(error){
      lastError=error
      const code=(error as NodeJS.ErrnoException)?.code
      if((code==='ENOENT'||code==='EINVAL') && i<candidates.length-1) continue
      throw Object.assign(new Error(classifyCliError(error)),{cause:error,code})
    }
  }
  throw Object.assign(new Error(classifyCliError(lastError)),{cause:lastError})
}

async function cli(...args:string[]):Promise<Row>{
  return execOrcaCli(args)
}

export async function parallel<T,R>(items:T[],fn:(item:T)=>Promise<R>,width=3){
  const result:R[]=[]
  let next=0
  await Promise.all(Array.from({length:Math.min(width,items.length)},async()=>{
    while(next<items.length){const n=next++;result[n]=await fn(items[n])}
  }))
  return result
}

export async function paginate<T>(
  fetchPage:(cursor:string)=>Promise<Row>,
  extract:(data:Row)=>T[],
  maxPages=MAX_PAGES
):Promise<{items:T[];incomplete:boolean;partialError?:boolean}>{
  const out:T[]=[]
  const seen=new Set<string>()
  let cursor=''
  let pages=0
  let incomplete=false
  let partialError=false
  do{
    if(pages>=maxPages){incomplete=true;break}
    pages++
    let data:Row
    let extracted:T[]
    try{
      data=await fetchPage(cursor)
      extracted=extract(data)
    }catch(error){
      // Keep already-fetched pages if a later cursor page fails or is malformed; only throw if page 1 itself failed.
      if(pages===1) throw error
      incomplete=true
      partialError=true
      break
    }
    out.push(...extracted)
    const next=text(data.nextCursor)||text(data.page?.nextCursor)
    if(data.truncated===true) incomplete=true
    if(data.page?.hasMore===true&&!next) incomplete=true
    if(next){
      if(seen.has(next)){incomplete=true;break}
      seen.add(next)
    }
    cursor=next
  }while(cursor)
  return {items:out,incomplete,...(partialError?{partialError:true}:{})}
}

function botIdentity(row:Row){
  const botId=text(row.botId)||text(row.botOwner?.botId)
  return botId?{botId}:{}
}

const publicToken=(v:unknown)=>/^[\w.+-]{1,100}$/.test(text(v))?text(v):''
const timestamp=(v:unknown)=>typeof v==='number'&&v>0&&v<=8.64e15?v:0
const activeOrWaiting=(row:Row)=>!row.interrupted&&(isActiveStatus(row.state)||
  ['needs_you','needs-you','permission','blocked','waiting'].includes(row.state))

function newerObservation(row:Row,previous:Row,field:'updatedAt'|'observedAt'){
  const delta=timestamp(row[field])-timestamp(previous[field])
  // Prefer the end of an observation when two reports have the same timestamp.
  return delta?delta>0:!activeOrWaiting(row)||(field==='observedAt'&&row.membership!=='live')
}

// Native child IDs are scoped to their parent. Only live observations describe current work.
function observedChildren(row:Row,parent:Agent):Agent[]{
  if(row.subagentObservation!=='live'||!activeOrWaiting(row)) return []
  const children=new Map<string,Row>()
  for(const child of list(row.children)){
    const key=text(child.id)
    if(!key||child.kind!=='agent'||(!parent.source&&(child.paneKey||child.orcaSessionId))) continue
    const prior=children.get(key)
    if(!prior||newerObservation(child,prior,'observedAt')) children.set(key,child)
  }
  return [...children].flatMap(([key,child]):Agent[]=>{
    if(child.membership!=='live'||!activeOrWaiting(child)) return []
    // The same execution can be reported under multiple pane aliases.
    const id=observedId(parent.session||parent.id,key)
    const model=publicToken(child.model)
    // Keep project ownership on the parent so the panel can distinguish it from the child's own ID.
    const own=botIdentity(child).botId
    const conflict=!!(own&&child.botOwner?.botId&&own!==child.botOwner.botId)
    const botId=own||(parent.source==='group-chat'&&parent.ownerSource!=='归属冲突'?parent.botId:undefined)
    const entry:Agent={id,parent:parent.id,nativeChild:true,name:'子智能体 '+id.slice(-6),provider:parent.provider,
      session:'',job:'',workspace:parent.workspace,state:child.state,updated:timestamp(child.observedAt),
      ...(parent.source?{source:parent.source}:{}),...(botId?{botId}:{}),
      ...(conflict?{ownerSource:'归属冲突' as const}:botId&&!own?{ownerSource:'来自主会话' as const}:{}),
      ...(model?{model}:{})}
    return [entry,...observedChildren(child,entry)]
  })
}

// Resolve the whole local snapshot before narrowing to one repository. An empty owner
// marks a conflicting or incomplete association, even if more matching trees follow.
function groupChats(worktrees:Row[],projectId:string,complete:boolean,installationId:string,selected?:Map<string,Member>){
  const owners=new Map<string,string>()
  const sources=new Map<string,{row:Row;workspace:string}>()
  const aliases=new Map<string,string>()
  for(const w of worktrees){
    const owner=w.botOwner, origin=text(owner?.originChatSessionId)
    if(groupSession(origin)){
      const botId=text(owner.botId)
      const valid=complete&&w.repoId===projectId&&text(w.worktreeId)&&
        (!installationId||!owner.installationId||owner.installationId===installationId)&&
        (!owners.has(origin)||owners.get(origin)===botId)
      owners.set(origin,valid?botId:'')
    }
    const workspace=w.repoId===projectId?text(w.worktreeId):''
    const home=w.workspaceKind==='folder-workspace'&&w.botHome===true&&text(w.worktreeId)
    for(const row of list(w.agents)){
      const session=text(row.orcaSessionId)
      if(!groupSession(session)||row.kind==='terminal') continue
      if(!workspace&&!home){
        owners.set(session,'')
        continue
      }
      const prev=sources.get(session)
      if(!prev||(!prev.workspace&&workspace)||(!!prev.workspace===!!workspace&&newerObservation(row,prev.row,'updatedAt'))){
        sources.set(session,{row,workspace})
      }
    }
  }
  const agents:Agent[]=[]
  for(const [session,member] of selected||[]){
    if(!owners.has(session))owners.set(session,member.botId)
    if(!sources.has(session))agents.push({id:observedId(session),source:'group-chat',parent:'',name:'主会话 '+observedId(session).slice(-6),
      provider:'',session:'',workspace:'',job:'',state:'unknown',updated:member.updated,botId:member.botId,historyOnly:true,
      ...(!member.closed&&!member.evidenceOnly?{activityUnknown:true,projectMember:true}:{})})
  }
  for(const [session,{row,workspace}] of sources){
    const linked=selected?.get(session)
    if(selected&&!linked)continue
    const owner=owners.get(session), explicit=botIdentity(row).botId
    if(!workspace&&(!owner||(explicit&&owner!==explicit))) continue
    const live=activeOrWaiting(row)
    if(!linked&&!live)continue
    const historyOnly=!!linked&&(linked.closed||linked.evidenceOnly===true||!live)
    const state=live&&!historyOnly?row.state:'unknown'
    const id=observedId(session), botId=explicit||owner
    const conflict=explicit&&((linked&&explicit!==linked.botId)||(row.botOwner?.botId&&explicit!==row.botOwner.botId))
    aliases.set(session,id)
    if(text(row.paneKey)) aliases.set(text(row.paneKey),id)
    const started=timestamp(row.stateStartedAt)||timestamp(row.mainAgent?.stateStartedAt)
    // Session titles, messages, tool input, child descriptions and folder paths stay out of the snapshot.
    const root:Agent={id,source:'group-chat',parent:'',name:'主会话 '+id.slice(-6),
      provider:publicToken(row.agentType),session:'',workspace,job:'',state,updated:linked?.evidenceOnly?0:timestamp(row.updatedAt)||linked?.updated||0,
      ...(linked&&!linked.closed&&!linked.evidenceOnly?{projectMember:true}:{}),
      ...(conflict?{ownerSource:'归属冲突' as const}:{}),
      ...(historyOnly?{historyOnly:true}:{}),
      ...(historyOnly&&!linked?.closed&&!linked?.evidenceOnly&&(!row.state||row.state==='unknown')?{activityUnknown:true}:{}),
      ...(botId?{botId}:{}),...(started&&!historyOnly?{stateStartedAt:started}:{})}
    agents.push(root)
    if(live&&!historyOnly)agents.push(...observedChildren(row,root))
  }
  return {agents,aliases}
}

export function normalizeAgents(data:unknown,workspace:string,parent=''):Agent[]{
  return list(data).flatMap(a=>{
    const id=text(a.paneKey)||text(a.orcaSessionId)
    if(!id||a.kind==='terminal'||groupSession(text(a.orcaSessionId))) return []
    if(!parent&&!text(a.orcaSessionId)&&!text(a.agentType)&&!text(a.dispatchId)&&!text(a.taskId)&&!botIdentity(a).botId) return []
    const entry:Agent={
      id,
      workspace,
      ...botIdentity(a),
      parent:text(a.parentPaneKey)||parent,
      name:text(a.displayName)||text(a.taskTitle)||publicToken(a.agentType)||'未命名会话',
      provider:text(a.agentType),
      job:text(a.taskTitle),
      state:text(a.state)||'unknown',
      session:text(a.orcaSessionId),
      updated:Number(a.updatedAt)||0
    }
    if(entry.botId&&a.botOwner?.botId&&entry.botId!==a.botOwner.botId)entry.ownerSource='归属冲突'
    const address=text(a.address)
    if(address) entry.address=address
    const dispatchId=text(a.dispatchId)
    if(dispatchId) entry.dispatchId=dispatchId
    const taskId=text(a.taskId)
    if(taskId) entry.taskId=taskId
    const stateStartedAt=Number(a.stateStartedAt)||Number(a.mainAgent?.stateStartedAt)||0
    if(stateStartedAt>0) entry.stateStartedAt=stateStartedAt
    const toolName=text(a.toolName)
    if(toolName) entry.toolName=toolName
    if(a.interrupted===true) entry.interrupted=true
    const mainOutcome=text(a.mainAgent?.outcome)
    if(mainOutcome) entry.mainOutcome=mainOutcome
    return [entry,...normalizeAgents(a.children,workspace,id),...observedChildren(a,entry)]
  })
}

function space(w:Row):Space{
  const id=text(w.worktreeId)
  return {id,name:text(w.displayName)||shortPath(id),state:text(w.status)||'unknown',branch:text(w.branch).replace(/^refs\/heads\//,''),
    path:text(w.path),main:!!w.isMainWorktree,updated:Number(w.lastActivityAt)||0,terminals:Number(w.liveTerminalCount)||0,
    bot:text(w.bot),...botIdentity(w),parent:text(w.parentWorktreeId),agents:normalizeAgents(w.agents,id)}
}

export async function readCatalog(cliFn=cli){
  const repos=await cliFn('repo','list')
  const entries=rows(repos.repos)
  const projects=entries.filter(r=>text(r.id)&&text(r.path)&&!r.sshConnectionId&&(!r.hostId||r.hostId==='local')&&!r.hidden)
    .map((r):Project=>({id:r.id,name:text(r.displayName)||shortPath(r.path),path:r.path,
      kind:r.kind==='folder'?'folder':'git',remote:text(r.gitRemoteIdentity?.canonicalKey)}))
  const partial=Boolean(repos.truncated||repos.nextCursor||repos.page?.hasMore||entries.length!==repos.repos.length||
    entries.some(r=>!text(r.id)||!text(r.path)))
  return {projects,partial}
}

export async function catalog(cliFn=cli){
  return (await readCatalog(cliFn)).projects
}

export async function recentProject(projects:Project[],cliFn=cli){
  const state=await cliFn('worktree','ps','--limit','10000')
  return rows(state.worktrees).filter(w=>projects.some(p=>p.id===w.repoId))
    .sort((a,b)=>b.lastActivityAt-a.lastActivityAt)[0]?.repoId || ''
}

// Called once per project and run. Compare repeated IDs before task() drops
// fields or truncates results. Distinct attempts and conflicting rows survive.
function uniqueTasks(input:Row[]):Task[]{
  const seen=new Map<string,Row|Set<string>>()
  return input.filter(row=>{
    const id=text(row.id)
    if(!id)return true
    const first=seen.get(id)
    if(!first){seen.set(id,row);return true}
    const variants=first instanceof Set?first:new Set([JSON.stringify(first)])
    seen.set(id,variants)
    const raw=JSON.stringify(row)
    if(variants.has(raw))return false
    variants.add(raw)
    return true
  }).map(task)
}

// Task dates stay strings. Numeric CLI values are milliseconds, and the
// board's calendar parser accepts only four-digit years.
function taskTime(raw:unknown):string{
  if(typeof raw!=='number')return text(raw)
  if(!Number.isSafeInteger(raw)||raw<=0||raw>=Date.UTC(10000,0,1))return ''
  return new Date(raw).toISOString()
}

function task(row:Row):Task{
  const result=parsed(row.result), deps=parsed(row.deps)
  const outcome=typeof result==='string'?result:[text(result?.subject),text(result?.body)].filter(Boolean).join('\n')
  const updated=taskTime(row.updated_at)
  return {id:text(row.id),run:text(row.run_id),name:text(row.display_name)||text(row.task_title)||'未命名任务',
    parent:text(row.parent_id),status:text(row.status)||'unknown',current:text(row.dispatch_id),
    deps:Array.isArray(deps)?deps.map(v=>text(v?.id||v)).filter(Boolean):[],
    created:taskTime(row.created_at),finished:taskTime(row.completed_at),
    ...(updated?{updated}:{}),
    result:outcome.slice(0,500),...(outcome.length>500?{resultTruncated:true}:{})}
}

function item(i:Row,owner:string):Item{
  const links=list(i.links)
  return {id:'item-'+owner+'-'+i.number,owner,number:i.number,title:text(i.title),state:text(i.status),created:timestamp(i.createdAt),
    ...(timestamp(i.updatedAt)?{updated:timestamp(i.updatedAt)}:{}),
    ...(timestamp(i.closedAt)?{finished:timestamp(i.closedAt)}:{}),
    ...(text(i.closeNote)?{outcome:text(i.closeNote).slice(0,380)}:{}),
    dispatches:links.filter(l=>l.kind==='dispatch').flatMap(l=>[text(l.ref),text(l.latest)])
      .map(id=>id.replace(/^dispatch:/,'')).filter(Boolean),
    urls:links.filter(l=>l.kind==='url'||l.kind==='pr').map(l=>text(l.pr?.url)||text(l.ref)),
    detail:(text(i.question?.text)||text(i.wait?.note)||text(i.doneMeans)||text(i.description)).slice(0,380)}
}

function parseAttention(raw:Row|undefined):AgentAttention|undefined{
  if(!raw||typeof raw!=='object') return undefined
  const categories=listStrings(raw.categories)
  const requiresAction=raw.requiresAction===true
  const reason=text(raw.reason)
  if(!requiresAction&&!categories.length&&!reason) return undefined
  return {requiresAction,categories,...(reason?{reason}:{})}
}

function readGate(row:Row):Gate{
  const status=text(row.status),state=text(row.state)
  return {task:text(row.task_id||row.taskId),state:status&&state&&status!==state?'unknown':status||state,
    title:text(row.question||row.title||row.prompt)||'待处理决策'}
}

const KNOWN_STAGE_VALUES=new Set([
  'working','ready','dispatched','completed','failed','settled','input_accepted',
  'waiting','blocked','idle','running','starting','stopping','released','cancelled',
  'canceled','done','succeeded','in_progress','pending','paused','active','inactive'
])

export function parseStage(raw:Row|string|undefined):string{
  if(!raw||typeof raw!=='object'){
    const v=text(raw).toLowerCase()
    return KNOWN_STAGE_VALUES.has(v)?v:''
  }
  const candidates=[
    text(raw.activity)&&text(raw.activity)!=='unknown'?text(raw.activity):'',
    text(raw.worker),
    text(raw.dispatch),
    text(raw.detail)
  ]
  for(const c of candidates){
    const v=c.toLowerCase()
    if(v&&KNOWN_STAGE_VALUES.has(v)) return v
  }
  return ''
}

export async function fetchAssignments(cliFn:(...args:string[])=>Promise<Row>=cli,maxPages=MAX_PAGES,live?:Set<string>,conflicts?:Set<string>){
  const scopes=new Map<string,string>()
  return paginate<Assignment>(
    cursor=>cliFn('orchestration','worker-list','--full','--limit','100',...(cursor?['--cursor',cursor]:[])),
    data=>{
      const out:Assignment[]=[]
      for(const row of rows(data.workers)){
        const p=row.projection, id=text(p?.workspace?.id)||text(row.resource?.worktreeId)
        if(!row.runId||!row.taskId||!id||(p?.host?.kind&&p.host.kind!=='local')) continue
        const entry:Assignment={
          id:row.dispatchId,task:row.taskId,space:id,run:row.runId,
          agent:text(p?.provider?.id),model:text(p?.provider?.model),
          state:text(p?.outcome)||text(row.workerState)||'unknown'
        }
        if(row.dispatchStatus==='dispatched'||row.terminalState==='active'||row.workerState==='ready')live?.add(entry.id)
        const terminalHandle=text(row.agentTerminalHandle)||text(row.resource?.terminalHandle)
        if(terminalHandle) entry.terminalHandle=terminalHandle
        const sessionId=text(row.orcaSessionId)||text(p?.sessionId)
        if(sessionId&&!groupSession(sessionId)) entry.sessionId=sessionId
        const agentId=text(row.paneKey)||text(p?.paneKey)
        if(agentId) entry.agentId=agentId
        if(conflicts){
          const scope=JSON.stringify([entry.run,entry.task,entry.space,entry.sessionId,entry.agentId])
          if((p?.workspace?.id&&row.resource?.worktreeId&&p.workspace.id!==row.resource.worktreeId)||
            (p?.sessionId&&row.orcaSessionId&&p.sessionId!==row.orcaSessionId)||
            (p?.dispatchId&&p.dispatchId!==entry.id)||(p?.taskId&&p.taskId!==entry.task)||(p?.runId&&p.runId!==entry.run)||
            (scopes.has(entry.id)&&scopes.get(entry.id)!==scope))conflicts.add(entry.id)
          scopes.set(entry.id,scope)
        }
        const role=text(p?.role)
        if(role) entry.role=role
        const liveness=text(p?.liveness?.verdict)
        if(liveness) entry.liveness=liveness
        const livenessObservedAt=Number(p?.liveness?.observedAt)||0
        if(livenessObservedAt>0) entry.livenessObservedAt=livenessObservedAt
        const livenessSource=text(p?.liveness?.source)
        if(livenessSource) entry.livenessSource=livenessSource
        const stage=parseStage(p?.stage)
        if(stage) entry.stage=stage
        const attention=parseAttention(p?.attention)
        if(attention) entry.attention=attention
        const nextAction=text(p?.nextAction?.kind)
        if(nextAction&&nextAction!=='none') entry.nextAction=nextAction
        out.push(entry)
      }
      return out
    },
    maxPages
  )
}

export async function fetchRunList(cliFn:(...args:string[])=>Promise<Row>=cli,maxPages=MAX_PAGES){
  return paginate<{id:string;objective:string}>(
    cursor=>cliFn('orchestration','run-list','--limit','100',...(cursor?['--cursor',cursor]:[])),
    data=>rows(data.runs).map(r=>({id:text(r.id),objective:text(r.objective)})).filter(r=>r.id),
    maxPages
  )
}

const projectIds=(r:Row)=>[text(r.repoId),text(r.projectId)].filter(Boolean)
// A durable project may aggregate repositories. Only a unique mapping can establish a board identity.
async function resolveProjectIds(cliFn:typeof cli,project:Project,members:Map<string,Member|null>,items:ItemSource[]){
  const scopes=items.map(i=>i.projects)
  for(const m of members.values())if(m)scopes.push(m.projects,m.roomProjects)
  if(!scopes.some(ids=>ids.some(id=>id!==project.id)))return
  const {projects}=await cliFn('project','list')
  const aliases=new Set(rows(projects).filter(p=>p.sourceRepoIds?.length===1&&p.sourceRepoIds[0]===project.id)
    .map(p=>text(p.id)))
  for(const ids of scopes)for(let i=0;i<ids.length;i++)if(aliases.has(ids[i]))ids[i]=project.id
}

function treeEvidence(w:Row,installationId:string):TreeEvidence{
  const owner=w.botOwner, origin=text(owner?.originChatSessionId)
  const sessions=list(w.agents).filter(a=>a.kind!=='terminal'&&groupSession(text(a.orcaSessionId)))
    .map(a=>({session:text(a.orcaSessionId),bot:botIdentity(a).botId||'',origin:false,invalid:false}))
  if(groupSession(origin)){
    const bot=text(owner.botId)
    const invalid=!bot||!!(installationId&&owner.installationId&&owner.installationId!==installationId)
    sessions.push({session:origin,bot,origin:true,invalid})
  }
  return {id:text(w.worktreeId),project:text(w.repoId),home:w.botHome===true&&w.workspaceKind==='folder-workspace',
    sessions,itemUids:list(w.linkedItems).map(i=>text(i.uid)).filter(Boolean)}
}

// During an explicit review only, reduce the public title to a comparison result at the boundary.
function compareTitle(c:Row,query:string|undefined,previous?:Member['titleMatch']):Member['titleMatch']{
  if(query===undefined)return
  const title=c.title
  const match=typeof title!=='string'||!title.trim()?'missing':title===query?'yes':'no'
  return previous&&previous!==match?'missing':match
}

async function memberIndex(bots:BotInfo[],cliFn:typeof cli,warnings:string[],query?:string){
  const index=new Map<string,Member|null>()
  await parallel(bots.filter(b=>b.id),async bot=>{
    try{
      const data=await cliFn('bot','chats','--bot',bot.id,'--all')
      if(data.truncated||data.nextCursor||data.page?.hasMore)warnings.push('部分群成员清单不完整')
      for(const c of rows(data.chats)){
        const session=text(c.id)
        if(!groupSession(session)) continue
        const prev=index.get(session)
        const group=text(c.groupId)||text(c.group?.id)
        const room=groupSession(group)?'':group
        const invalid=(c.botId&&bot.id!==c.botId)||(c.groupId&&c.group?.id&&c.groupId!==c.group.id)
        if(invalid||prev===null||(prev&&(prev.botId!==bot.id||prev.room!==room))){
          index.set(session,null)
          continue
        }
        const updated=timestamp(c.lastActivityAt)
        index.set(session,{session,botId:bot.id,room,titleMatch:compareTitle(c,query,prev?.titleMatch),updated:Math.max(updated,prev?.updated||0),
          closed:c.closed===true||!!prev?.closed,projects:[...projectIds(c),...prev?.projects||[]],
          roomProjects:[text(c.groupProjectId),...projectIds(c.group||{}),...prev?.roomProjects||[]].filter(Boolean)})
      }
    }catch{warnings.push('部分群成员清单无法核实')}
  },2)
  return index
}

async function botItems(bot:BotInfo,label:string,cliFn:typeof cli){
  if(!bot.id)throw Error('缺少机器人标识')
  let unmatched=false
  const batch=await paginate<ItemSource>(
    cursor=>cliFn('bot','item','list','--all','--bot',bot.id,'--limit','100',...(cursor?['--cursor',cursor]:[])),
    data=>rows(data.items).flatMap(i=>{
      // An ambiguous response must not enter either automatic or manual project matching.
      if(i.owner?.botId!==bot.id){unmatched=true;return []}
      return [{entry:item(i,label),bot:bot.id,session:text(i.chat?.id),uid:text(i.uid),projects:projectIds(i),
        unscoped:i.links==null||(Array.isArray(i.links)&&i.links.every((l:Row)=>l?.kind==='file'))}]
    })
  )
  return {...batch,incomplete:batch.incomplete||unmatched}
}

function parseBots(data:Row):BotInfo[]{
  return rows(data.bots).map(b=>{
    const paused=typeof b.paused==='boolean'?b.paused:null
    const state=text(b.state)||(paused===true?'paused':'unknown')
    return {
      id:text(b.id),
      name:text(b.name),
      agent:text(b.agent),
      kind:text(b.kind)||text(b.agent)||'bot',
      state,
      paused,
      specialty:text(b.specialty)
    }
  }).filter(b=>b.name)
}

export async function readGit(
  w:Pick<Space,'path'|'main'>,
  base:string,
  gitRunner?:(...args:string[])=>Promise<string>
):Promise<GitInfo>{
  const git=gitRunner??(async(...args:string[])=>(await runFile('git',['--no-optional-locks','-C',w.path,...args],
    {...options,env:{...process.env,GIT_TERMINAL_PROMPT:'0',GIT_OPTIONAL_LOCKS:'0',GIT_NO_LAZY_FETCH:'1'}})).stdout)
  const status=await git('status','--porcelain=v2','--branch','-z','--untracked-files=normal')
  const records=status.split('\0')
  const dirtyFiles:string[]=[]
  const head=records.find(s=>/^# branch\.oid [\da-f]{40,64}$/.test(s))?.split(' ').pop()
  let upstream='',ahead=null,behind=null,localAhead:number|null=null,localBehind:number|null=null
  let divergenceUnavailable=false
  for(let i=0;i<records.length;i++){
    const s=records[i]
    if(s.startsWith('# branch.upstream ')) upstream=s.slice(18)
    const count=s.match(/^# branch\.ab \+(\d+) -(\d+)$/)
    if(count){ahead=Number(count[1]);behind=Number(count[2])}
    if(!s||s.startsWith('#'))continue
    const fields=s[0]==='1'?8:s[0]==='2'?9:s[0]==='u'?10:1
    dirtyFiles.push(s.split(' ').slice(fields).join(' '))
    if(s[0]==='2')i++
  }
  if(base&&!w.main){
    try{
      const counts=await git('rev-list','--left-right','--count','refs/heads/'+base+'...HEAD','--')
      const [behindNum,aheadNum]=counts.trim().split(/\s+/).map(Number)
      if(Number.isFinite(behindNum)&&Number.isFinite(aheadNum)){
        localBehind=behindNum
        localAhead=aheadNum
      }else{
        divergenceUnavailable=true
      }
    }catch{
      localBehind=null
      localAhead=null
      divergenceUnavailable=true
    }
  }
  return {
    ...(head?{head}:{}),base,ahead,behind,upstream,localAhead,localBehind,changes:dirtyFiles.length,
    dirtyFiles:dirtyFiles.slice(0,12),
    ...(divergenceUnavailable?{divergenceUnavailable:true}:{})
  }
}

type SlotResult<T>={ok:boolean;value:T;updatedAt:number|null;error?:string}

async function captureSlot<T>(label:string,fn:()=>Promise<T>,fallback:T):Promise<SlotResult<T>>{
  try{
    const value=await fn()
    return {ok:true,value,updatedAt:Date.now()}
  }catch{
    return {ok:false,value:fallback,updatedAt:null,error:label+'读取失败'}
  }
}

type Resolved=ReturnType<typeof resolveSources>

// A task-list response covers a whole run, which can span many projects.
// Restrict both decisions and tasks to the verified (run, task) pairs.
function portfolioDispatches(scoped:Assignment[],all:Assignment[],foreign:Set<string>,conflicts:Set<string>,peers:Project[]=[]){
  const here=new Set(scoped),repos=new Set(peers.map(p=>p.id))
  const runs=new Map<string,string>()
  for(const d of all){
    // A task ID is local to a project. Ignore only verified other workspaces
    // (including retired trees of known repos). Unresolved evidence still counts.
    const invalid=!d.id||conflicts.has(d.id)
    if(!invalid&&!here.has(d)){
      const separator=d.space.indexOf('::')
      if(foreign.has(d.space)||separator>0&&repos.has(d.space.slice(0,separator)))continue
    }
    if(invalid||(runs.has(d.task)&&runs.get(d.task)!==d.run))runs.set(d.task,'')
    else runs.set(d.task,d.run)
  }
  return scoped.filter(d=>!foreign.has(d.space)&&runs.get(d.task)===d.run)
}

function sourceImpact(before:Resolved,after:Resolved,batch:string[],agents:Agent[],observations:(r:Resolved)=>Agent[],bots:BotInfo[]){
  const ids=batch.map(key=>key.replace(/^auto-/,'')),targets=new Set(ids.flatMap(k=>before.targets.get(k)||[]))
  const affected=(r:Resolved)=>[...r.visible].filter(([key,item])=>ids.includes(key)||
    (!ids[0].startsWith('item-')&&targets.has(item.bot)))
  const current=affected(before),next=affected(after)
  const registered=new Set(bots.map(b=>b.id))
  const describe=([key,row]:typeof current[number])=>({key,number:row.number,title:row.title})
  const people=(r:Resolved)=>new Set([...agents,...observations(r)].map(a=>
    a.ownerSource==='归属冲突'?'':a.botId||a.ownerId).filter(id=>id&&registered.has(id)))
  const labels=[...before.choices,...before.links,...before.hiddenLinks,...before.autoLinks]
  return {
    names:batch.flatMap(key=>{
      const row=labels.find(o=>o.key===key)
      return row?[row.label,...[...row.roster||[]].sort()]:['来源待核实']
    }),
    added:next.filter(([k])=>!before.visible.has(k)).map(describe),
    removed:current.filter(([k])=>!after.visible.has(k)).map(describe),
    kept:next.filter(([k])=>before.visible.has(k)).map(describe),
    bots:people(after).size-people(before).size,
    sessions:after.selectedMembers.size-before.selectedMembers.size,
    followed:after.coverage.followed-before.coverage.followed
  }
}

export async function collect(
  project:Project,
  deps:{
    cliFn?:(...args:string[])=>Promise<Row>
    gitFn?:(w:Space,base:string)=>Promise<GitInfo>
    links?:LinkRequest
    lookupOnly?:boolean
    portfolio?:{recordKey:(bot:string,uid:string)=>string}
    proposal?:{keys:string[];hidden:string[];batch:string[]}
    groupName?:string
    onBotHomes?:(homes:string[])=>void
  }={}
){
  const cliFn=deps.cliFn??cli
  const gitFn=deps.gitFn??((w,base)=>readGit(w,base))
  const warnings:string[]=[]
  const now=()=>Date.now()
  const modules:ModuleMap={}

  const liveDispatches=new Set<string>(),dispatchConflicts=new Set<string>()
  const readGitStatus=project.kind==='git'&&!deps.lookupOnly&&!deps.portfolio
  let botListPartial=false,agentListPartial=false
  // Independent slots prevent completion-order races from altering module partial/updatedAt state.
  const [state,agentsSlot,workersSlot,botsSlot,runsSlot]=await Promise.all([
    cliFn('worktree','ps','--limit','10000'),
    captureSlot('父会话',async()=>{
      const data=await cliFn('agent','list')
      const agents=rows(data.agents)
      agentListPartial=!!(data.truncated||data.nextCursor||data.page?.hasMore||data.agents.length!==agents.length)
      return agents
    },[] as Row[]),
    captureSlot('派发',()=>fetchAssignments(cliFn,MAX_PAGES,liveDispatches,dispatchConflicts),{items:[] as Assignment[],incomplete:false}),
    captureSlot('机器人',async()=>{
      const data=await cliFn('bot','list')
      const bots=parseBots(data)
      botListPartial=!!(data.truncated||data.nextCursor||data.unreachable?.length||
        data.bots.length!==bots.length||bots.some(b=>!b.id))
      return bots
    },[] as BotInfo[]),
    captureSlot('运行名称',async()=>deps.portfolio?{items:[],incomplete:false}:fetchRunList(cliFn),{items:[] as {id:string;objective:string}[],incomplete:false})
  ])

  const worktrees=rows(state.worktrees)
  const incomplete=Boolean(state.truncated)||state.totalCount>worktrees.length||worktrees.length!==state.worktrees.length||
    listStrings(state.hostScope?.omittedHostIds).includes('local')
  modules.worktrees={ok:true,partial:incomplete,updatedAt:now()}
  if(incomplete) warnings.push('工作区列表不完整')

  modules.agents=agentsSlot.ok
    ? {ok:true,partial:agentListPartial,updatedAt:agentsSlot.updatedAt}
    : {ok:false,partial:false,updatedAt:null,error:agentsSlot.error}
  if(!agentsSlot.ok&&agentsSlot.error) warnings.push(agentsSlot.error)
  if(agentListPartial)warnings.push('父会话列表不完整')

  if(!workersSlot.ok&&workersSlot.error) warnings.push(workersSlot.error)
  if(workersSlot.value.incomplete) warnings.push('派发列表不完整')
  if(!runsSlot.ok&&runsSlot.error) warnings.push(runsSlot.error)
  if(runsSlot.value.incomplete) warnings.push('运行列表不完整')
  if(!botsSlot.ok&&botsSlot.error) warnings.push(botsSlot.error)

  if(botListPartial)warnings.push('机器人清单不完整')
  const local:Row[]=worktrees.filter(w=>!w.hostId||w.hostId==='local').map(w=>({...w,agents:list(w.agents)}))
  const request=deps.links
  const foreignTrees=new Set<string>(worktrees.filter(w=>w.repoId&&w.repoId!==project.id&&!w.botHome).map(w=>w.worktreeId).filter(Boolean))
  const scopedPanel=!!(deps.portfolio||request?.peers&&!deps.lookupOnly)
  // Keep contradictory rows as negative evidence, but exclude their folders
  // before any Git read, workspace history lookup or participant projection.
  if(readGitStatus||deps.portfolio||request?.peers)for(const w of local){
    if(w.repoId!==project.id)continue
    const id=text(w.worktreeId)
    if(!foreignTrees.has(id)&&matchesWorktree(project.id,id,text(w.path)))continue
    w.repoId=''
    w.botHome=false
    modules.worktrees.partial=true
    warnings.push('部分工作区归属冲突')
  }
  // agent list can retain a finished session after its terminal disappears from worktree ps.
  // Only supplement a known local project workspace with an explicit session and state.
  // Restrict the projection to observation fields, without copying conversation titles.
  for(const a of agentsSlot.value){
    const group=groupSession(text(a.orcaSessionId))
    if(!a.orcaSessionId||!a.worktreeId||a.kind==='terminal'||(a.hostId&&a.hostId!=='local'))continue
    const tree=local.find(w=>w.worktreeId===a.worktreeId)
    if(!tree||list(tree.agents).some(row=>row.orcaSessionId===a.orcaSessionId))continue
    if(!group&&(!deps.links||tree.repoId!==project.id||(!activeOrWaiting(a)&&!endedExecution(a.state))))continue
    tree.agents=[...list(tree.agents),{orcaSessionId:a.orcaSessionId,paneKey:a.paneKey,agentType:publicToken(a.agent)||publicToken(a.agentType),
      ...(!group?{parentPaneKey:a.parentPaneKey,taskId:a.taskId,dispatchId:a.dispatchId}:{}),
      state:a.state,updatedAt:a.updatedAt,...botIdentity(a)}]
  }
  deps.onBotHomes?.(local.filter(w=>w.botHome===true&&w.workspaceKind==='folder-workspace')
    .map(w=>text(w.path)).filter(Boolean))
  const memberWarnings:string[]=[]
  if(request?.othersPartial)memberWarnings.push('其他项目的部分关联暂不可核实，已暂停新增')
  const query=request?.lookup==='group'?deps.groupName:request?.lookup==='members'?'':undefined
  const members=request?await memberIndex(botsSlot.value,cliFn,memberWarnings,query):new Map<string,Member|null>()
  if([...members.values()].includes(null))memberWarnings.push('部分成员归属冲突，已隐藏')
  warnings.push(...memberWarnings)
  const spaces=local.filter(w=>w.repoId===project.id).map(space)
    .sort((a,b)=>Number(b.main)-Number(a.main)||a.name.localeCompare(b.name))
  const allDispatches=workersSlot.value.items
  const scopedDispatches=allDispatches.filter(d=>belongsTo(d.space,project,spaces))
  const dispatch=scopedPanel?portfolioDispatches(scopedDispatches,allDispatches,foreignTrees,dispatchConflicts,request?.peers):scopedDispatches
  const tasksByRun=new Map<string,Set<string>>()
  if(!deps.lookupOnly)for(const d of dispatch){
    if(!tasksByRun.has(d.run))tasksByRun.set(d.run,new Set())
    tasksByRun.get(d.run)!.add(d.task)
  }
  const runs=new Map<string,string>(runsSlot.value.items.map(r=>[r.id,r.objective]))
  const peopleRows=agentsSlot.value.filter(a=>a.paneKey&&!groupSession(text(a.orcaSessionId))&&
    (!a.hostId||a.hostId==='local')&&!foreignTrees.has(a.worktreeId))
  const people=new Map<string,string>(peopleRows.filter(a=>a.title).map(a=>[a.paneKey,a.title]))
  const peopleMeta=new Map<string,Partial<ParentInfo>>(peopleRows.map(a=>[a.paneKey,{
    ...(!request||spaces.some(w=>w.id===a.worktreeId)?botIdentity(a):{}),
    kind:text(a.kind)||undefined,
    state:text(a.state)||undefined,
    updated:Number(a.updatedAt)||undefined
  }]))
  const base=spaces.find(w=>w.main)?.branch||''

  let gitOk=0, gitFailed=0, gitPartial=false
  let botItemOk=0, botItemFailed=0, botItemsIncomplete=false
  let runDetailOk=0, runDetailFailed=0
  let runPartial=dispatch.length<scopedDispatches.length

  const [trees,itemBatches,batches]=await Promise.all([
    parallel(spaces,async w=>{
      let git:GitInfo|null=null
      if(readGitStatus){
        const slot=await captureSlot(w.name+' Git ',()=>gitFn(w,base),null as GitInfo|null)
        if(slot.ok&&slot.value){
          git=slot.value
          gitOk++
          if(git.divergenceUnavailable) gitPartial=true
        }else{
          gitFailed++
          if(slot.error) warnings.push(slot.error)
        }
      }
      const {agents,...rest}=w
      return {...rest,git}
    }),
    parallel(botsSlot.value,async bot=>{
      const sameName=botsSlot.value.some(b=>b.id!==bot.id&&b.name===bot.name)
      const label=sameName?bot.name+' · '+observedId(bot.id).slice(-6):bot.name
      const slot=await captureSlot(label+' 事项',()=>botItems(bot,label,cliFn),{items:[] as ItemSource[],incomplete:false})
      if(slot.ok){
        botItemOk++
        if(slot.value.incomplete) botItemsIncomplete=true
        return slot.value.items
      }
      botItemFailed++
      if(slot.error) warnings.push(slot.error)
      return [] as ItemSource[]
    },2),
    parallel([...tasksByRun],async ([id,expected])=>{
      function scoped(data:Row,field:'tasks'|'gates'){
        const all=rows(data[field])
        if(deps.portfolio&&(data.truncated||data.nextCursor||data.page?.hasMore||all.length!==data[field].length))runPartial=true
        return all.filter(row=>{
          const run=text(row.run_id||row.runId)
          if(run&&run!==id){runPartial=true;return false}
          // Even one board can read several shared runs. Match before linkBoard
          // joins tasks to attempts and gates by project-local task ID.
          if(!expected.has(text(field==='tasks'?row.id:row.task_id||row.taskId)))return false
          return true
        })
      }
      const [taskSlot,gateSlot]=await Promise.all([
        captureSlot('编排任务',async()=>uniqueTasks(scoped(await cliFn('orchestration','task-list','--run',id,'--full'),'tasks')),[] as Task[]),
        captureSlot('决策',async()=>scoped(await cliFn('orchestration','gate-list','--run',id,'--full'),'gates').map(readGate),[] as Gate[])
      ])
      if(deps.portfolio&&gateSlot.value.some(g=>!g.state||g.state==='unknown'))runPartial=true
      if(deps.portfolio&&new Set(taskSlot.value.map(t=>t.id)).size<expected.size)runPartial=true
      if(taskSlot.ok) runDetailOk++; else {runDetailFailed++; if(taskSlot.error) warnings.push(taskSlot.error)}
      if(gateSlot.ok) runDetailOk++; else {runDetailFailed++; if(gateSlot.error) warnings.push(gateSlot.error)}
      return {tasks:taskSlot.value,gates:gateSlot.value}
    },2)
  ])

  // Deterministic module aggregation (independent of Promise completion order).
  const orchSuccesses=[workersSlot.ok?1:0,runsSlot.ok&&!deps.portfolio?1:0,runDetailOk].reduce((a,b)=>a+b,0)
  const orchFailures=[workersSlot.ok?0:1,runsSlot.ok?0:1,runDetailFailed].reduce((a,b)=>a+b,0)
  const orchIncomplete=workersSlot.value.incomplete||runsSlot.value.incomplete||runPartial
  const orchUpdatedAt=orchSuccesses>0
    ? Math.max(workersSlot.updatedAt||0,deps.portfolio?0:runsSlot.updatedAt||0,runDetailOk>0?now():0)
    : null
  modules.orchestration={
    ok:orchFailures===0,
    partial:(orchSuccesses>0&&orchFailures>0)||orchIncomplete,
    updatedAt:orchUpdatedAt,
    ...(orchFailures>0?{error:orchSuccesses>0?'部分编排数据读取失败':'编排数据读取失败'}:{})
  }

  const botsAnyOk=botsSlot.ok||botItemOk>0
  const botsAnyFail=!botsSlot.ok||botItemFailed>0
  if(botItemsIncomplete) warnings.push('机器人事项列表不完整')
  modules.bots={
    ok:!botsAnyFail,
    partial:(botsAnyOk&&botsAnyFail)||botItemsIncomplete||botListPartial||memberWarnings.length>0,
    updatedAt:botsAnyOk?Math.max(botsSlot.updatedAt||0,botItemOk>0?now():0):null,
    ...(botsAnyFail?{error:botsAnyOk?'部分机器人事项读取失败':botsSlot.error||'机器人读取失败'}:{})
  }

  if(readGitStatus){
    modules.git=gitFailed>0
      ? {ok:false,partial:gitOk>0||gitPartial,updatedAt:gitOk>0?now():null,error:gitOk>0?'部分工作树 Git 状态不可读':'Git 状态不可读'}
      : {ok:true,partial:gitPartial,updatedAt:now()}
  }

  const sources=itemBatches.flat().filter(s=>!scopedPanel||!s.entry.dispatches.some(d=>dispatchConflicts.has(d)))
  const projectsSlot=await captureSlot('项目归属',()=>resolveProjectIds(cliFn,project,members,sources),undefined)
  if(!projectsSlot.ok)warnings.push('部分项目标识无法核实')
  const choicesPartial=incomplete||botListPartial||!!request?.unavailable||!projectsSlot.ok||botsAnyFail||botItemsIncomplete||memberWarnings.length>0||
    !workersSlot.ok||workersSlot.value.incomplete
  const installationId=text(state.installationId)
  const sourceInput={project,request,sources,members,bots:botsSlot.value,recordKey:deps.portfolio?.recordKey,
    assignments:workersSlot.value.items,trees:local.map(w=>treeEvidence(w,installationId)),complete:!incomplete&&!request?.unavailable,partial:choicesPartial}
  const resolved=resolveSources(sourceInput)
  const input={project,spaces,people,peopleMeta,bots:botsSlot.value,assignments:dispatch,runs,items:resolved.automatic,
    tasks:batches.flatMap(b=>b.tasks),gates:batches.flatMap(b=>b.gates)}
  if(request&&(!deps.lookupOnly||deps.proposal)){
    // Include other attempts when judging whether a task alias is unique. Only executors
    // in these project spaces can trigger a lookup or receive a resolved owner.
    await traceOwners({spaces,agents:agentsSlot.value,local,owners:resolved.eligibleOwners,
      dispatch:workersSlot.value.items,liveDispatches,dispatchConflicts,incomplete:choicesPartial,cliFn,parallel})
  }
  const linked=linkBoard(input)
  const proposal=deps.proposal
  const impact=proposal?sourceImpact(resolved,resolveSources({...sourceInput,request:{...request,keys:proposal.keys,hidden:proposal.hidden}}),
    proposal.batch,linked.agents,r=>groupChats(local,project.id,!incomplete,installationId,r.selectedMembers).agents,botsSlot.value):undefined
  const chats=groupChats(local,project.id,!incomplete,installationId,request?resolved.selectedMembers:undefined)
  const groupPanes=new Set(local.flatMap(w=>list(w.agents).filter(a=>groupSession(text(a.orcaSessionId))).map(a=>a.paneKey)))
  for(const a of linked.agents){
    const groupParent=groupSession(a.parent)||groupPanes.has(a.parent)
    a.parent=chats.aliases.get(a.parent)||(groupParent?observedId(a.parent):a.parent)
  }
  linked.parents=linked.parents.filter(p=>!chats.aliases.has(p.id))
  linked.items.push(...resolved.additions.map(({dispatches,urls,...item})=>({...item,tasks:[]})))
  for(const [session,titles] of resolved.work){
    const root=chats.agents.find(a=>a.id===observedId(session))
    if(root&&!root.historyOnly&&root.state!=='unknown')root.job='会话中进行的事项 · '+titles.join('、').slice(0,180)
  }
  if(resolved.missing)warnings.push('部分手动关联暂不可核实，请检查关联来源')
  // Group chats are project observations only. Never feed them into dispatch matching.
  linked.agents.push(...chats.agents)
  const uniqueWarnings=[...new Set(warnings)]
  const updated=Date.now()
  const degraded=uniqueWarnings.length>0||Object.values(modules).some(m=>m&&(!m.ok||m.partial))
  return {
    ...linked,
    ...(impact?{impact}:{}),
    links:resolved.links,choices:resolved.choices,itemSources:resolved.itemSources,agentSources:resolved.agentSources,
    ...(request?{agentItems:resolved.agentItems,itemOwners:resolved.itemOwners}:{}),
    ...(deps.portfolio?{recordKeys:resolved.recordKeys}:{}),
    choicesPartial,ambiguous:resolved.ambiguous,autoLinks:resolved.autoLinks,hiddenLinks:resolved.hiddenLinks,coverage:resolved.coverage,
    trees,
    warnings:uniqueWarnings,
    modules,
    degraded,
    partial:degraded,
    updated,
    updatedAt:new Date(updated).toISOString()
  }
}
