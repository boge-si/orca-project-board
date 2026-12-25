import {execFile} from 'node:child_process'
import {createHash} from 'node:crypto'
import {promisify} from 'node:util'
import {existsSync} from 'node:fs'
import {win32 as win32Path} from 'node:path'
import {belongsTo, isActiveStatus, linkBoard, shortPath, type Space, type Agent, type AgentAttention, type BotInfo,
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

const groupSession=(id:string)=>/^bot-group-member-[\w-]+$/.test(id)
const observedId=(...keys:string[])=>'observed-'+createHash('sha256').update(JSON.stringify(keys)).digest('hex').slice(0,24)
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
    const id=observedId(parent.id,key)
    const model=publicToken(child.model)
    const botId=botIdentity(child).botId||parent.botId
    return [{id,parent:parent.id,name:'子智能体 '+id.slice(-6),provider:parent.provider,
      session:'',job:'',workspace:parent.workspace,state:child.state,updated:timestamp(child.observedAt),
      ...(parent.source?{source:parent.source}:{}),...(botId?{botId}:{}),...(model?{model}:{})}]
  })
}

// Resolve the whole local snapshot before narrowing to one repository. An empty owner
// marks a conflicting or incomplete association, even if more matching trees follow.
function groupChats(worktrees:Row[],projectId:string,complete:boolean,installationId:string){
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
  for(const [session,{row,workspace}] of sources){
    const owner=owners.get(session), explicit=botIdentity(row).botId
    if(!workspace&&(!owner||(explicit&&owner!==explicit))) continue
    if(!activeOrWaiting(row)) continue
    const id=observedId(session), botId=explicit||owner
    aliases.set(session,id)
    if(text(row.paneKey)) aliases.set(text(row.paneKey),id)
    const started=timestamp(row.stateStartedAt)||timestamp(row.mainAgent?.stateStartedAt)
    // Session titles, messages, tool input, child descriptions and folder paths stay out of the snapshot.
    const root:Agent={id,source:'group-chat',parent:'',name:'主会话 '+id.slice(-6),
      provider:publicToken(row.agentType),session:'',workspace,job:'',state:row.state,updated:timestamp(row.updatedAt),
      ...(botId?{botId}:{}),...(started?{stateStartedAt:started}:{})}
    agents.push(root,...observedChildren(row,root))
  }
  return {agents,aliases}
}

export function normalizeAgents(data:unknown,workspace:string,parent=''):Agent[]{
  return list(data).flatMap(a=>{
    const id=text(a.paneKey)||text(a.orcaSessionId)
    if(!id||groupSession(text(a.orcaSessionId))) return []
    if(!parent&&!text(a.orcaSessionId)&&!text(a.agentType)&&!text(a.dispatchId)&&!text(a.taskId)&&!botIdentity(a).botId) return []
    const entry:Agent={
      id,
      workspace,
      ...botIdentity(a),
      parent:text(a.parentPaneKey)||parent,
      name:text(a.displayName)||text(a.taskTitle)||text(a.conversationName)||text(a.agentType)||'未命名会话',
      provider:text(a.agentType),
      job:text(a.taskTitle),
      state:text(a.state)||'unknown',
      session:text(a.orcaSessionId),
      updated:Number(a.updatedAt)||0
    }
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

export async function catalog(){
  const repos=await cli('repo','list')
  return rows(repos.repos).filter(r=>r.id&&r.path&&!r.sshConnectionId&&(!r.hostId||r.hostId==='local')&&!r.hidden)
    .map((r):Project=>({id:r.id,name:text(r.displayName)||shortPath(r.path),path:r.path,
      kind:r.kind==='folder'?'folder':'git',remote:text(r.gitRemoteIdentity?.canonicalKey)}))
}

export async function recentProject(projects:Project[]){
  const state=await cli('worktree','ps','--limit','10000')
  return rows(state.worktrees).filter(w=>projects.some(p=>p.id===w.repoId))
    .sort((a,b)=>b.lastActivityAt-a.lastActivityAt)[0]?.repoId || ''
}

function task(row:Row):Task{
  const result=parsed(row.result), deps=parsed(row.deps)
  const outcome=typeof result==='string'?result:[text(result?.subject),text(result?.body)].filter(Boolean).join('\n')
  return {id:text(row.id),run:text(row.run_id),name:text(row.display_name)||text(row.task_title)||'未命名任务',
    parent:text(row.parent_id),status:text(row.status)||'unknown',current:text(row.dispatch_id),
    deps:Array.isArray(deps)?deps.map(v=>text(v?.id||v)).filter(Boolean):[],
    created:text(row.created_at),finished:text(row.completed_at),
    ...(text(row.updated_at)?{updated:text(row.updated_at)}:{}),
    result:outcome.slice(0,500),...(outcome.length>500?{resultTruncated:true}:{})}
}

function item(i:Row,owner:string):Item{
  const links=list(i.links)
  return {id:'item-'+owner+'-'+i.number,owner,number:i.number,title:text(i.title),state:text(i.status),created:timestamp(i.createdAt),
    ...(timestamp(i.updatedAt)?{updated:timestamp(i.updatedAt)}:{}),
    ...(timestamp(i.closedAt)?{finished:timestamp(i.closedAt)}:{}),
    ...(text(i.closeNote)?{outcome:text(i.closeNote).slice(0,380)}:{}),
    dispatches:links.filter(l=>l.kind==='dispatch').flatMap(l=>[text(l.ref).replace(/^dispatch:/,''),text(l.latest)]).filter(Boolean),
    urls:links.filter(l=>l.kind==='url'||l.kind==='pr').map(l=>text(l.ref||l.pr?.url)),
    detail:(text(i.question?.text)||text(i.wait?.note)||text(i.doneMeans)||text(i.description)).slice(0,380)}
}

function parseAttention(raw:Row|undefined):AgentAttention|undefined{
  if(!raw||typeof raw!=='object') return undefined
  const categories=listStrings(raw.categories)
  const requiresAction=Boolean(raw.requiresAction)
  const reason=text(raw.reason)
  if(!requiresAction&&!categories.length&&!reason) return undefined
  return {requiresAction,categories,...(reason?{reason}:{})}
}

const KNOWN_STAGE_VALUES=new Set([
  'working','ready','dispatched','completed','failed','settled','input_accepted',
  'waiting','blocked','idle','running','starting','stopping','released','cancelled',
  'canceled','done','succeeded','in_progress','pending','paused','active','inactive'
])

export function parseStage(raw:Row|undefined):string{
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

export async function fetchAssignments(cliFn:(...args:string[])=>Promise<Row>=cli,maxPages=MAX_PAGES){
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
        const terminalHandle=text(row.agentTerminalHandle)||text(row.resource?.terminalHandle)
        if(terminalHandle) entry.terminalHandle=terminalHandle
        const sessionId=text(row.orcaSessionId)||text(p?.sessionId)
        if(sessionId&&!groupSession(sessionId)) entry.sessionId=sessionId
        const agentId=text(row.paneKey)||text(p?.paneKey)
        if(agentId) entry.agentId=agentId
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

async function botItems(bot:string,cliFn:(...args:string[])=>Promise<Row>=cli){
  return paginate<Item>(
    cursor=>cliFn('bot','item','list','--all','--bot',bot,'--limit','100',...(cursor?['--cursor',cursor]:[])),
    data=>rows(data.items).map(i=>item(i,bot))
  )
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
    base,ahead,behind,upstream,localAhead,localBehind,changes:dirtyFiles.length,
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

export async function collect(
  project:Project,
  deps:{
    cliFn?:(...args:string[])=>Promise<Row>
    gitFn?:(w:Space,base:string)=>Promise<GitInfo>
  }={}
){
  const cliFn=deps.cliFn??cli
  const gitFn=deps.gitFn??((w,base)=>readGit(w,base))
  const warnings:string[]=[]
  const now=()=>Date.now()
  const modules:ModuleMap={}

  // Independent slots prevent completion-order races from altering module partial/updatedAt state.
  const [state,agentsSlot,workersSlot,botsSlot,runsSlot]=await Promise.all([
    cliFn('worktree','ps','--limit','10000'),
    captureSlot('父会话',async()=>rows((await cliFn('agent','list')).agents),[] as Row[]),
    captureSlot('派发',()=>fetchAssignments(cliFn),{items:[] as Assignment[],incomplete:false}),
    captureSlot('机器人',async()=>parseBots(await cliFn('bot','list')),[] as BotInfo[]),
    captureSlot('运行名称',()=>fetchRunList(cliFn),{items:[] as {id:string;objective:string}[],incomplete:false})
  ])

  const worktrees=rows(state.worktrees)
  const incomplete=Boolean(state.truncated)||state.totalCount>worktrees.length||worktrees.length!==state.worktrees.length||
    listStrings(state.hostScope?.omittedHostIds).includes('local')
  modules.worktrees={ok:true,partial:incomplete,updatedAt:now()}
  if(incomplete) warnings.push('工作区列表不完整')

  modules.agents=agentsSlot.ok
    ? {ok:true,partial:false,updatedAt:agentsSlot.updatedAt}
    : {ok:false,partial:false,updatedAt:null,error:agentsSlot.error}
  if(!agentsSlot.ok&&agentsSlot.error) warnings.push(agentsSlot.error)

  if(!workersSlot.ok&&workersSlot.error) warnings.push(workersSlot.error)
  if(workersSlot.value.incomplete) warnings.push('派发列表不完整')
  if(!runsSlot.ok&&runsSlot.error) warnings.push(runsSlot.error)
  if(runsSlot.value.incomplete) warnings.push('运行列表不完整')
  if(!botsSlot.ok&&botsSlot.error) warnings.push(botsSlot.error)

  const local=worktrees.filter(w=>!w.hostId||w.hostId==='local')
  const chats=groupChats(local,project.id,!incomplete,text(state.installationId))
  const spaces=local.filter(w=>w.repoId===project.id).map(space)
    .sort((a,b)=>Number(b.main)-Number(a.main)||a.name.localeCompare(b.name))
  for(const w of spaces) for(const a of w.agents) a.parent=chats.aliases.get(a.parent)||a.parent
  const dispatch=workersSlot.value.items.filter(d=>belongsTo(d.space,project,spaces))
  const runIds=[...new Set(dispatch.map(d=>d.run))]
  const runs=new Map<string,string>(runsSlot.value.items.map(r=>[r.id,r.objective]))
  const peopleRows=agentsSlot.value.filter(a=>a.paneKey&&!groupSession(text(a.orcaSessionId)))
  const people=new Map<string,string>(peopleRows.filter(a=>a.title).map(a=>[a.paneKey,a.title]))
  const peopleMeta=new Map<string,Partial<ParentInfo>>(peopleRows.map(a=>[a.paneKey,{
    ...botIdentity(a),
    kind:text(a.kind)||undefined,
    state:text(a.state)||undefined,
    updated:Number(a.updatedAt)||undefined
  }]))
  const base=spaces.find(w=>w.main)?.branch||''

  let gitOk=0, gitFailed=0, gitPartial=false
  let botItemOk=0, botItemFailed=0, botItemsIncomplete=false
  let runDetailOk=0, runDetailFailed=0

  const [trees,itemBatches,batches]=await Promise.all([
    parallel(spaces,async w=>{
      let git:GitInfo|null=null
      if(project.kind==='git'){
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
      const slot=await captureSlot(bot.name+' 事项',()=>botItems(bot.name,cliFn),{items:[] as Item[],incomplete:false})
      if(slot.ok){
        botItemOk++
        if(slot.value.incomplete) botItemsIncomplete=true
        return slot.value.items
      }
      botItemFailed++
      if(slot.error) warnings.push(slot.error)
      return [] as Item[]
    },2),
    parallel(runIds,async id=>{
      const [taskSlot,gateSlot]=await Promise.all([
        captureSlot('编排任务',async()=>rows((await cliFn('orchestration','task-list','--run',id,'--full')).tasks).map(task),[] as Task[]),
        captureSlot('决策',async()=>rows((await cliFn('orchestration','gate-list','--run',id,'--full')).gates).map((g):Gate=>({
          task:text(g.task_id||g.taskId),state:text(g.status||g.state),title:text(g.question||g.title||g.prompt)||'待处理决策'
        })),[] as Gate[])
      ])
      if(taskSlot.ok) runDetailOk++; else {runDetailFailed++; if(taskSlot.error) warnings.push(taskSlot.error)}
      if(gateSlot.ok) runDetailOk++; else {runDetailFailed++; if(gateSlot.error) warnings.push(gateSlot.error)}
      return {tasks:taskSlot.value,gates:gateSlot.value}
    },2)
  ])

  // Deterministic module aggregation (independent of Promise completion order).
  const orchSuccesses=[workersSlot.ok?1:0,runsSlot.ok?1:0,runDetailOk].reduce((a,b)=>a+b,0)
  const orchFailures=[workersSlot.ok?0:1,runsSlot.ok?0:1,runDetailFailed].reduce((a,b)=>a+b,0)
  const orchIncomplete=workersSlot.value.incomplete||runsSlot.value.incomplete
  const orchUpdatedAt=orchSuccesses>0
    ? Math.max(workersSlot.updatedAt||0,runsSlot.updatedAt||0,runDetailOk>0?now():0)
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
    partial:(botsAnyOk&&botsAnyFail)||botItemsIncomplete,
    updatedAt:botsAnyOk?Math.max(botsSlot.updatedAt||0,botItemOk>0?now():0):null,
    ...(botsAnyFail?{error:botsAnyOk?'部分机器人事项读取失败':botsSlot.error||'机器人读取失败'}:{})
  }

  if(project.kind==='git'){
    modules.git=gitFailed>0
      ? {ok:false,partial:gitOk>0||gitPartial,updatedAt:gitOk>0?now():null,error:gitOk>0?'部分工作树 Git 状态不可读':'Git 状态不可读'}
      : {ok:true,partial:gitPartial,updatedAt:now()}
  }

  const linked=linkBoard({project,spaces,people,peopleMeta,bots:botsSlot.value,assignments:dispatch,runs,items:itemBatches.flat(),
    tasks:batches.flatMap(b=>b.tasks),gates:batches.flatMap(b=>b.gates)})
  // Group chats are project observations only. Never feed them into dispatch matching.
  linked.agents.push(...chats.agents)
  const uniqueWarnings=[...new Set(warnings)]
  const updated=Date.now()
  const degraded=uniqueWarnings.length>0||Object.values(modules).some(m=>m&&(!m.ok||m.partial))
  return {
    ...linked,
    trees,
    warnings:uniqueWarnings,
    modules,
    degraded,
    partial:degraded,
    updated,
    updatedAt:new Date(updated).toISOString()
  }
}
