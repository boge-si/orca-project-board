// Only raw host, CLI, Git, storage and bot-home inputs are synthetic.
// The panel, JSON transport, identity resolver, avatar decoder and MCP query code are shipped code.
import {buildSync} from 'esbuild'
import {createHash} from 'node:crypto'
import {existsSync,readFileSync} from 'node:fs'
import {createRequire} from 'node:module'
import {join,resolve} from 'node:path'
import {promisify} from 'node:util'
import {runInNewContext} from 'node:vm'
import {crc32,deflateSync} from 'node:zlib'
import {gitBridge} from './vcs.mjs'

process.env.TZ='Asia/Shanghai'
export const now=Date.parse('2026-12-29T12:00:00+08:00')
export const midnight=now-43200000
export const sha256=b=>createHash('sha256').update(b).digest('hex')
export const root=resolve(process.env.BOARD85_SOURCE||'.')
export const bundle=join(root,'dist/project-board')
export const manifest=JSON.parse(readFileSync(join(bundle,'orca-plugin.json'),'utf8'))
const branchFile=join(root,'src/board85-branches.ts')
export const profile=existsSync(branchFile)&&sha256(readFileSync(branchFile,'utf8').replaceAll('\r',''))===
  '8727394669ff424f9822e49671ec2d56280a1db27ea4173b2036427b8edf84a9'?'m1':'r1'
export const canary=/SECRET85|(?:\/home\/|[a-z]:[\\/]+users[\\/])|bot-group-member-|recordKey|executionKey/i
const require=createRequire(import.meta.url)
const compiled=new Map()
const colors={a:'2563aa',b:'b34026',c:'12603f',d:'6144ba'}

function pixel(hex){
  const uint=n=>{const b=Buffer.alloc(4);b.writeUInt32BE(n);return b}
  function chunk(key,data){
    const b=Buffer.concat([Buffer.from(key),data])
    return Buffer.concat([uint(data.length),b,uint(crc32(b))])
  }
  return Buffer.concat([Buffer.from('89504e470d0a1a0a','hex'),chunk('IHDR',Buffer.from('00000001000000010802000000','hex')),
    chunk('IDAT',deflateSync(Buffer.from('00'+hex,'hex'))),chunk('IEND',Buffer.alloc(0))])
}
export const pixels=Object.fromEntries(Object.entries(colors).map(([k,color])=>[k,pixel(color)]))
export const dataUrls=Object.fromEntries(Object.entries(pixels).map(([k,b])=>[k,'data:image/png;base64,'+b.toString('base64')]))

const pathFor=(p,key)=>'/home/SECRET85_USER/'+p+'/'+key
const bot=k=>'bot85-'+k
const work=(key,botKey,state='working')=>({paneKey:key,orcaSessionId:'sid85-'+key,agentType:'codex',
  displayName:key,state,updatedAt:now-9000,...(botKey?{botId:bot(botKey)}:{}),lastMessage:'SECRET85_CHAT'})
function tree(p,key,branch,agents=[],main=false){
  return {repoId:p,worktreeId:p+'::'+key,path:pathFor(p,key),displayName:key,branch,
    isMainWorktree:main,workspaceKind:'git',hostId:'local',status:agents.length?'active':'inactive',
    lastActivityAt:now-(agents.length?2000:45*86400000),liveTerminalCount:0,agents}
}

export function input(){
  const repos=['red','blue'].map((id,i)=>({id,displayName:i?'海蓝计划':'红杉计划',kind:'git',path:pathFor(id,'base')}))
  const bots=['a','b','c','d','e','f','g'].map((k,i)=>({id:bot(k),name:['青松','文竹','白桦','白桦','无图','旧成员','内置图'][i],
    agent:'codex',specialty:i===0?'长期协调':i===1?'界面设计':''}))
  const chats=['a','f'].map(k=>({id:'bot-group-member-'+k,botId:bot(k),groupId:'room85',repoId:'red',
    closed:k==='f',title:'SECRET85_ROOM',lastActivityAt:now-10000}))
  const lead={...work('root','a'),orcaSessionId:chats[0].id,displayName:'SECRET85_GROUP',prompt:'SECRET85_CHAT'}
  const retired={...work('old','f'),orcaSessionId:chats[1].id,displayName:'SECRET85_GROUP'}
  const first={...work('layout','b'),displayName:'布局执行',parentPaneKey:'root',dispatchId:'pass-1',taskId:'same',
    subagentObservation:'live',children:[
      {id:'native',kind:'agent',state:'working',membership:'live',observedAt:now-800,description:'SECRET85_CHILD'},
      {id:'past',kind:'agent',state:'done',membership:'live',observedAt:now-400},
      {id:'ghost',kind:'agent',state:'working',membership:'historical',observedAt:now-200}]}
  const second={...work('review','c'),displayName:'复验执行',parentPaneKey:'layout',dispatchId:'pass-2',taskId:'check'}
  const trees=[tree('red','base','main',[lead,retired],true),
    tree('red','desk','topic/layout',[first,{...first,paneKey:'layout-alias'}]),
    tree('red','lab','topic/check',[second]),tree('red','local','topic/local',[work('solo','e')]),
    tree('red','dust','topic/dust'),tree('red','ahead','topic/ahead'),tree('red','behind','topic/behind'),
    tree('red','blank','topic/blank'),tree('red','gone','topic/gone',[work('archived','f','done')]),
    tree('blue','base','main',[work('blue-self','d'),work('share','b')],true),
    tree('blue','desk','topic/layout')]
  const tasks=[
    ['red','same','pass-1','desk','红杉布局','working','layout','root'],
    ['red','check','pass-2','lab','红杉复验','working','review','layout'],
    ['red','finish','pass-3','gone','红杉零点','success','archived'],
    ['red','prior','pass-4','gone','红杉昨夜','success'],
    ['blue','same','blue-1','base','海蓝阻塞','blocked','blue-self']
  ].map(([p,id,dispatch_id,key,display_name,status,agent,parent],i)=>({
    p,key,agent,parent,row:{id,dispatch_id,display_name,run_id:p+'-run',status,
      created_at:[now-30000,'2026-12-29 03:59:40',midnight-7000,midnight-8000,midnight][i],
      completed_at:[null,null,'2026-12-28 16:00:00',midnight-1,null][i],
      result:JSON.stringify({subject:'完成',body:'SECRET85_RESULT'})}
  }))
  const workers=tasks.map(({p,key,agent,row})=>({taskId:row.id,dispatchId:row.dispatch_id,runId:row.run_id,
    resource:{worktreeId:p+'::'+key},...(agent?{orcaSessionId:'sid85-'+agent,paneKey:agent}:{}),
    dispatchStatus:row.status==='success'?'settled':'dispatched',workerState:row.status}))
  workers.push({taskId:'same',dispatchId:'previous',runId:'red-run',resource:{worktreeId:'red::desk'},workerState:'failed'})
  const gates=[{task_id:'same',run_id:'red-run',state:'pending',question:'SECRET85_GATE'}]
  const items=[{uid:'SECRET85_UID',number:85,owner:{botId:bot('a')},chat:{id:chats[0].id},title:'红杉交付',
    status:'done',createdAt:midnight-5000,closedAt:midnight,description:'SECRET85_DETAIL',closeNote:'SECRET85_OUTCOME',
    links:[{kind:'dispatch',ref:'dispatch:pass-3'}]},
    {uid:'SECRET85_FREE',number:91,owner:{botId:bot('e')},title:'补录样本',status:'open',createdAt:midnight,links:[]}]
  return {repos,bots,chats,trees,tasks,workers,gates,items}
}

export const fingerprint=sha256(JSON.stringify(input()))
export function embeddedPaths(consistent=false){
  const d=input(),desk=d.trees.find(w=>w.worktreeId==='red::desk'),old=desk.worktreeId
  const path='C:/Users/SECRET85_USER/repo/desk'
  desk.worktreeId='red::'+path
  if(consistent)desk.path=path
  for(const w of d.workers)if(w.resource.worktreeId===old)w.resource.worktreeId=desk.worktreeId
  return d
}

export function conflictInput(){
  const d=input(),lab=d.trees.find(w=>w.displayName==='lab')
  lab.agents.push({paneKey:'unknown',agentType:'codex',displayName:'白桦',state:'working',updatedAt:now-20},
    {paneKey:'conflict',botId:'bot85-c',botOwner:{botId:'bot85-b'},state:'working',updatedAt:now-10},
    {paneKey:'conflict-child',parentPaneKey:'conflict',agentType:'codex',state:'running',updatedAt:now})
  return d
}

export function remoteInput(remote){
  const d=dispatchInput()
  d.trees=d.trees.filter(t=>t.displayName!=='blank')
  d.trees.push({...tree('red','merged','topic/merged'),lastActivityAt:now-60000})
  d.remote=remote
  return d
}
// A dispatch chain exists at the CLI boundary. There is no native parent
// relationship between the three Bot sessions. Keep only one native child.
export function dispatchInput(){
  const d=input()
  d.workers=d.workers.filter(w=>w.dispatchId!=='previous')
  d.workers.find(w=>w.dispatchId==='blue-1').taskId='blue-only'
  d.tasks.find(t=>t.p==='blue').row.id='blue-only'
  for(const t of d.trees){
    t.agents=t.agents.filter(a=>a.paneKey!=='layout-alias')
    for(const a of t.agents)delete a.parentPaneKey
  }
  d.workers.find(w=>w.dispatchId==='pass-2').projection={role:'本次复验'}
  return d
}

// A consumer contract fixture only. Never claim project appointments were
// supplied by a real host or synthesized by the production reader.
export const appointment={projectId:'red',botId:'bot85-a',role:'调度本项目',lead:true}
export function appointedHost(){
  const h=host(dispatchInput()),request=h.request
  h.request=async(op,args)=>{
    const value=await request(op,args)
    if(op==='board'&&value.project.id==='red')value.projectAppointments=[appointment]
    if(op==='portfolio'){
      const p=value.projects.find(p=>p.projectId==='red')
      p.snapshot.projectAppointments=[appointment]
    }
    return value
  }
  return h
}

// Neither worktree ps nor a dispatch exposes the second active execution.
// The independent agent list is the only positive evidence on "behind".
export function occupancyInput(){
  const data=input()
  data.agents=[{...work('supplement','b'),worktreeId:'red::behind',hostId:'local'}]
  const occupied=data.trees.find(t=>t.worktreeId==='red::gone')
  occupied.agents.push(work('no-owner'))
  const uncertain=data.trees.find(t=>t.worktreeId==='red::blank')
  uncertain.agents.push(work('uncertain',null,'unknown'))
  return data
}

export function host(data=input()){
  const {repos,bots,chats,trees,tasks,workers,gates,items}=data
  const calls=[],attempts=[],unexpected=[],writes=[],fail=new Set(),handlers={}
  const storage=new Map(data.layouts||[['layout-red',{groups:[{id:'local-stage',name:'红杉里程碑',accepted:false,due:'',tasks:['finish']}],
    order:['local-stage']} ]])
  const time=data.now||now
  const clock=class extends Date {
    constructor(...args){super(...(args.length?args:[time]))}
    static now(){return time}
  }
  function reject(op){
    unexpected.push(op)
    throw Error('Unexpected operation '+op)
  }
  function cli(args){
    const op=args.slice(0,2).join(' '),arg=key=>args[args.indexOf(key)+1]
    if(!cliReads.has(JSON.stringify(args.slice(0,-3))))return reject('cli argv '+op)
    calls.push(op)
    if(fail.has(op))throw Error('SECRET85_ERROR')
    switch(op){
      case 'repo list':return {repos:[...repos,{id:'remote',hostId:'away',path:'/away'},{id:'hidden',path:'/hidden',hidden:true}]}
      case 'project list':return {projects:[]}
      case 'worktree ps':return {worktrees:trees,truncated:!!data.truncated}
      case 'agent list':return {agents:data.agents||[]}
      case 'bot list':return {bots}
      case 'bot chats':return {chats:chats.filter(c=>c.botId===arg('--bot'))}
      case 'bot item':{
        const rows=items.filter(i=>i.owner.botId===arg('--bot'))
        const offset=args.includes('--cursor')?Number(arg('--cursor')):0
        const end=offset+Number(arg('--limit'))
        return {items:rows.slice(offset,end),nextCursor:end<rows.length?String(end):''}
      }
      case 'orchestration worker-list':return {workers}
      case 'orchestration run-list':return {runs:repos.map(p=>({id:p.id+'-run'}))}
      case 'orchestration gate-list':return {gates:gates.filter(g=>g.run_id===arg('--run'))}
      case 'orchestration task-list':return {tasks:tasks.map(t=>t.row).filter(r=>r.run_id===arg('--run'))}
      case 'orchestration dispatch-show':{
        const t=tasks.find(t=>t.row.id===arg('--task')&&t.parent)
        return {dispatch:t?{id:t.row.dispatch_id,run_id:t.row.run_id,task_id:t.row.id,
          assignee_orca_session_id:'sid85-'+t.agent,creator_orca_session_id:t.parent==='root'?chats[0].id:'sid85-'+t.parent}:null}
      }
      default:return reject(op)
    }
  }
  const cliReads=new Set([
    ['repo','list'],['project','list'],['worktree','ps','--limit','10000'],['agent','list'],['bot','list'],
    ['orchestration','worker-list','--full','--limit','100'],['orchestration','run-list','--limit','100'],
    ...repos.flatMap(p=>['task-list','gate-list'].map(op=>['orchestration',op,'--run',p.id+'-run','--full'])),
    ...tasks.map(t=>['orchestration','dispatch-show','--task',t.row.id])
  ].map(r=>JSON.stringify(r)))
  for(const b of bots){
    cliReads.add(JSON.stringify(['bot','chats','--bot',b.id,'--all']))
    const count=items.filter(i=>i.owner.botId===b.id).length
    for(let start=0;start<Math.max(1,count);start+=100)
      cliReads.add(JSON.stringify(['bot','item','list','--all','--bot',b.id,'--limit','100',...(start?['--cursor',String(start)]:[])]))
  }
  const vcs=gitBridge(data,fail,calls,reject,profile)
  const execFile=()=>reject('callback exec')
  execFile[promisify.custom]=async(exe,args)=>{
    attempts.push({exe,args:[...args]})
    if(exe==='git'||exe==='gh')return {stdout:vcs(exe,args)}
    if(exe!=='offline85'||JSON.stringify(args.slice(-3))!==JSON.stringify(['--environment','local','--json']))return reject('exec')
    return {stdout:JSON.stringify({ok:true,result:cli(args)})}
  }
  function missing(){throw Object.assign(Error('fixture absent'),{code:'ENOENT'})}
  const files=new Map(),dir=resolve('empty85','.orca','bots')
  for(const {id} of bots){
    const k=id.at(-1),bytes=pixels[k],avatar=bytes?'upload:'+sha256(bytes).slice(0,16):k==='g'?'builtin:unverified':undefined
    files.set(join(dir,k,'bot.json'),Buffer.from(JSON.stringify({id,avatar})))
    if(bytes)files.set(join(dir,k,'avatar.png'),bytes)
  }
  const fs={
    readdir:async p=>p===dir?bots.map(b=>({name:b.id.at(-1),isDirectory:()=>true})):missing(),
    lstat:async p=>({isDirectory:()=>!files.has(p),isFile:()=>files.has(p),size:files.get(p)?.length||0}),
    stat:async()=>missing(),
    readFile:async(p,enc)=>{
      if(!files.has(p)||fail.has('avatar')&&p.endsWith('avatar.png'))return missing()
      return enc?files.get(p).toString(enc):files.get(p)
    }
  }
  function offline(id){
    if(['node:crypto','node:path','node:util','node:zlib'].includes(id))return require(id)
    if(id==='node:fs/promises')return fs
    if(id==='node:fs')return {existsSync:()=>false}
    if(id==='node:os')return {homedir:()=>resolve('empty85')}
    if(id==='node:child_process')return {execFile}
    return reject('import '+id)
  }
  function load(entry){
    if(!compiled.has(entry))compiled.set(entry,buildSync({entryPoints:[entry],bundle:true,write:false,
      platform:'node',format:'cjs'}).outputFiles[0].text)
    const module={exports:{}}
    runInNewContext(compiled.get(entry),{module,Date:clock,require:offline,process:{env:{ORCA_CLI_COMMAND:'offline85'},platform:process.platform},
      setTimeout,clearTimeout,URL,AbortController,structuredClone,Buffer},{filename:entry})
    return module.exports
  }
  load(join(bundle,manifest.main)).default({
    panels:{handle:(op,fn)=>{handlers[op]=fn}},
    storage:{keys:async()=>[...storage.keys()],get:async k=>structuredClone(storage.get(k)),
      set:async(k,v)=>{writes.push(k);storage.set(k,structuredClone(v))},delete:async k=>reject('delete '+k)},
    host:{call:async(op,args)=>{
      attempts.push({exe:op,args:structuredClone(args)})
      calls.push(op)
      if(op==='workspace.readContext')return {workspaceId:trees[0].worktreeId}
      if(op==='workspace.list')return {workspaces:trees.map(w=>({id:w.worktreeId,path:w.path}))}
      if(op==='agent.listSessions')return {sessions:data.sessions?.(args.workspaceId)||[]}
      return reject(op)
    }}
  })
  const boards=new Map()
  async function request(op,args={}){
    calls.push('panel.'+op)
    if(!handlers[op])return reject('panel.'+op)
    const value=JSON.parse(JSON.stringify(await handlers[op](structuredClone(args),{signal:new AbortController().signal})))
    if(op==='board')boards.set(args.id,value)
    return value
  }
  // Only for the missing-module negative case. Start with actual collected facts.
  async function withoutGitModule(){
    const {catalog,collect}=load(join(root,'src/reader.ts'))
    const {readBranches}=load(join(root,'src/board85-branches.ts'))
    const p=(await catalog()).find(row=>row.id==='red')
    const facts=await collect(p)
    const original=structuredClone(facts.modules.git)
    delete facts.modules.git
    return {original,report:structuredClone(await readBranches(p,facts))}
  }
  return {request,fail,calls,attempts,writes,unexpected,storage,data,boards,withoutGitModule,mcp:()=>load(join(root,'mcp/queries.ts'))}
}
