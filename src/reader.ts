import {execFile} from 'node:child_process'
import {promisify} from 'node:util'
import {existsSync} from 'node:fs'
import {join} from 'node:path'
import {belongsTo, linkBoard, shortPath, type Space, type Agent, type Task, type Project,
  type GitInfo, type Item, type Assignment, type Gate} from './core.ts'

const runFile=promisify(execFile)
const installed=join(process.env.LOCALAPPDATA||'', 'Programs','orca','resources','bin','orca.exe')
const executable=process.env.ORCA_CLI_COMMAND || (existsSync(installed)?installed:'orca')
const options={windowsHide:true,encoding:'utf8' as const,timeout:18000,maxBuffer:32*1024*1024}
type Row=Record<string,any>
const text=(s:unknown)=>typeof s==='string'?s.trim():''
const list=(a:unknown):Row[]=>Array.isArray(a)?a.filter(i=>i&&typeof i==='object'):[]
const rows=(a:unknown):Row[]=>{if(!Array.isArray(a))throw Error('数据格式变化');return list(a)}
function parsed(s:unknown){
  if(typeof s!=='string') return s
  try{return JSON.parse(s)} catch{return s}
}

async function cli(...args:string[]):Promise<Row>{
  const {stdout}=await runFile(executable,[...args,'--environment','local','--json'],options)
  const value=JSON.parse(stdout)
  if(!value.ok||!value.result) throw Error('Orca 数据读取失败')
  return value.result
}

async function parallel<T,R>(items:T[],fn:(item:T)=>Promise<R>,width=3){
  const result:R[]=[]
  let next=0
  await Promise.all(Array.from({length:Math.min(width,items.length)},async()=>{
    while(next<items.length){const n=next++;result[n]=await fn(items[n])}
  }))
  return result
}

function normalizeAgents(data:unknown,workspace:string,parent=''):Agent[]{
  return list(data).flatMap(a=>{
    const id=text(a.paneKey)||text(a.orcaSessionId)
    if(!id) return []
    return [{id,workspace,parent:text(a.parentPaneKey)||parent,name:text(a.displayName)||text(a.taskTitle)||text(a.conversationName)||text(a.agentType)||'未命名会话',
      provider:text(a.agentType),job:text(a.taskTitle),state:text(a.state)||'unknown',session:text(a.orcaSessionId),updated:Number(a.updatedAt)||0},
      ...normalizeAgents(a.children,workspace,id)]
  })
}

function space(w:Row):Space{
  const id=text(w.worktreeId)
  return {id,name:text(w.displayName)||shortPath(id),state:text(w.status)||'unknown',branch:text(w.branch).replace(/^refs\/heads\//,''),
    path:text(w.path),main:!!w.isMainWorktree,updated:Number(w.lastActivityAt)||0,terminals:Number(w.liveTerminalCount)||0,
    bot:text(w.bot),parent:text(w.parentWorktreeId),agents:normalizeAgents(w.agents,id)}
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
    created:text(row.created_at),finished:text(row.completed_at),result:outcome.slice(0,500)}
}

function item(i:Row,owner:string):Item{
  const links=list(i.links)
  return {id:'item-'+owner+'-'+i.number,owner,number:i.number,title:text(i.title),state:text(i.status),created:Number(i.createdAt)||0,
    dispatches:links.filter(l=>l.kind==='dispatch').flatMap(l=>[text(l.ref).replace(/^dispatch:/,''),text(l.latest)]).filter(Boolean),
    urls:links.filter(l=>l.kind==='url'||l.kind==='pr').map(l=>text(l.ref||l.pr?.url)),
    detail:(text(i.question?.text)||text(i.wait?.note)||text(i.doneMeans)||text(i.description)).slice(0,380)}
}

async function assignments():Promise<Assignment[]>{
  const out:Assignment[]=[]
  let cursor=''
  do{
    const data=await cli('orchestration','worker-list','--full','--limit','100',...(cursor?['--cursor',cursor]:[]))
    for(const row of rows(data.workers)){
      const p=row.projection, id=text(p?.workspace?.id)||text(row.resource?.worktreeId)
      if(!row.runId||!row.taskId||!id||p?.host?.kind&&p.host.kind!=='local') continue
      out.push({id:row.dispatchId,task:row.taskId,space:id,run:row.runId,agent:text(p?.provider?.id),
        model:text(p?.provider?.model),state:text(p?.outcome)||text(row.workerState)||'unknown'})
    }
    cursor=text(data.nextCursor)
  }while(cursor)
  return out
}

async function botItems(bot:string){
  let cursor=''
  const out:Item[]=[]
  do{
    const data=await cli('bot','item','list','--all','--bot',bot,'--limit','100',...(cursor?['--cursor',cursor]:[]))
    out.push(...rows(data.items).map(i=>item(i,bot)))
    cursor=text(data.nextCursor)
  }while(cursor)
  return out
}

export async function readGit(w:Space,base:string):Promise<GitInfo>{
  const git=async(...args:string[])=>(await runFile('git',['--no-optional-locks','-C',w.path,...args],
    {...options,env:{...process.env,GIT_TERMINAL_PROMPT:'0',GIT_OPTIONAL_LOCKS:'0',GIT_NO_LAZY_FETCH:'1'}})).stdout
  const status=await git('status','--porcelain=v2','--branch','-z','--untracked-files=normal')
  const records=status.split('\0')
  const dirtyFiles:string[]=[]
  let upstream='',ahead=null,behind=null,localAhead=null,localBehind=null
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
    const counts=await git('rev-list','--left-right','--count','refs/heads/'+base+'...HEAD','--')
    ;[localBehind,localAhead]=counts.trim().split(/\s+/).map(Number)
  }
  return {base,ahead,behind,upstream,localAhead,localBehind,changes:dirtyFiles.length,dirtyFiles:dirtyFiles.slice(0,12)}
}

export async function collect(project:Project){
  const warnings:string[]=[]
  async function optional<T>(label:string,fn:()=>Promise<T>,fallback:T):Promise<T>{
    try{return await fn()}catch{warnings.push(label+'读取失败');return fallback}
  }
  const [state,agents,workers,botNames,runList]=await Promise.all([
    cli('worktree','ps','--limit','10000'),
    optional('父会话',async()=>rows((await cli('agent','list')).agents),[]),
    assignments(),optional('机器人',async()=>rows((await cli('bot','list')).bots).map(b=>text(b.name)).filter(Boolean),[]),
    optional('运行名称',async()=>rows((await cli('orchestration','run-list','--limit','100')).runs),[])])
  if(state.truncated)warnings.push('工作区列表不完整')
  const spaces=rows(state.worktrees).filter(w=>w.repoId===project.id&&(!w.hostId||w.hostId==='local')).map(space)
    .sort((a,b)=>Number(b.main)-Number(a.main)||a.name.localeCompare(b.name))
  const dispatch=workers.filter(d=>belongsTo(d.space,project,spaces))
  const runIds=[...new Set(dispatch.map(d=>d.run))]
  const runs=new Map<string,string>(runList.map(r=>[r.id,text(r.objective)]))
  const people=new Map<string,string>(agents.filter(a=>a.paneKey&&a.title).map(a=>[a.paneKey,a.title]))
  const base=spaces.find(w=>w.main)?.branch||''
  const [trees,items,batches]=await Promise.all([
    parallel(spaces,async w=>{
      const git=project.kind==='git'?await optional(w.name+' Git ',()=>readGit(w,base),null):null
      const {agents,...rest}=w
      return {...rest,git}
    }),
    parallel(botNames,bot=>optional(bot+' 事项',()=>botItems(bot),[]),2),
    parallel(runIds,async id=>{
      const [tasks,gates]=await Promise.all([
        optional('编排任务',async()=>rows((await cli('orchestration','task-list','--run',id,'--full')).tasks).map(task),[]),
        optional('决策',async()=>rows((await cli('orchestration','gate-list','--run',id,'--full')).gates).map((g):Gate=>({
          task:text(g.task_id||g.taskId),state:text(g.status||g.state),title:text(g.question||g.title||g.prompt)||'待处理决策'
        })),[])])
      return {tasks,gates}
    },2)
  ])
  const linked=linkBoard({project,spaces,people,assignments:dispatch,runs,items:items.flat(),
    tasks:batches.flatMap(b=>b.tasks),gates:batches.flatMap(b=>b.gates)})
  return {...linked,trees,warnings:[...new Set(warnings)],updated:Date.now()}
}
