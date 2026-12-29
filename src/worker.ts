import type { OrcaWorkerApi, PanelRequestContext } from 'orca/worker'
import { randomUUID } from 'node:crypto'
import { catalog, collect, execOrcaCli, parallel, parseStage, readCatalog, recentProject, type Row } from './reader.ts'
import {observedId,type LinkOption,type LinkRequest} from './sources.ts'
import { alerts, SAFE_ALERT_KINDS, sanitizeAlertKind } from './alerts.ts'
import { createAvatarReader } from './avatars.ts'
import {branchCounts,branchKey,readBranches,type BranchReport} from './board85-branches.ts'
import { publishLayout, readSharedLayout, readSharedRaw, restoreSharedRaw } from './sharing.ts'
import {
  LAYOUT_SCHEMA_VERSION,
  keyPath,
  makeStages,
  matchesWorktree,
  parseTimestampMs,
  readLayout,
  stampGroups,
  usageFor,
  type Layout,
  type ModuleMap,
  type Project,
  type Session
} from './core.ts'

type Snapshot=Awaited<ReturnType<typeof collect>>

const SESSION_CALL_TIMEOUT_MS=12000

// Per-project async mutex queue serializes layout & share mutations so concurrent
// writes cannot overwrite each other and in-flight saves cannot resurrect deleted shares.
const projectLocks=new Map<string,Promise<void>>()

export async function withProjectLock<T>(projectId:string,fn:()=>Promise<T>):Promise<T>{
  const prev=projectLocks.get(projectId)??Promise.resolve()
  let release!:()=>void
  const next=new Promise<void>(resolve=>{release=resolve})
  const chained=prev.then(()=>next)
  projectLocks.set(projectId,chained)
  await prev
  try{
    return await fn()
  }finally{
    release()
    if(projectLocks.get(projectId)===chained) projectLocks.delete(projectId)
  }
}

async function withTimeout<T>(fn:(signal:AbortSignal)=>Promise<T>,timeoutMs:number,parentSignal?:AbortSignal):Promise<T>{
  if(parentSignal?.aborted) throw Object.assign(new Error('请求已取消'),{code:'cancelled'})
  const controller=new AbortController()
  const onAbort=()=>controller.abort()
  parentSignal?.addEventListener('abort',onAbort,{once:true})
  const timer=setTimeout(()=>controller.abort(),timeoutMs)
  try{
    return await Promise.race([
      fn(controller.signal),
      new Promise<never>((_,reject)=>{
        controller.signal.addEventListener('abort',()=>{
          reject(Object.assign(new Error(parentSignal?.aborted?'请求已取消':'读取超时'),{code:parentSignal?.aborted?'cancelled':'timeout'}))
        },{once:true})
      })
    ])
  }finally{
    clearTimeout(timer)
    parentSignal?.removeEventListener('abort',onAbort)
  }
}

export async function history(orca:OrcaWorkerApi,board:Snapshot,signal?:AbortSignal,projectId?:string){
  const data:Session[]=[]
  let sessionCapTruncated=false
  let workspaceListTruncated=false
  let missingTrees=0
  let ok=true
  let partial=false
  let error=''
  let succeededTrees=0
  let failedTrees=0
  try{
    const list=await withTimeout(
      sig=>orca.host.call('workspace.list',{},{signal:sig}),
      SESSION_CALL_TIMEOUT_MS,
      signal
    )
    const ids=new Map(list.workspaces.filter(w=>(!w.hostId||w.hostId==='local')&&
      (!projectId||matchesWorktree(projectId,w.id,w.path))).map(w=>[keyPath(w.path),w.id]))
    workspaceListTruncated=Boolean(list.truncated)
    const results=await parallel(board.trees,async tree=>{
      if(signal?.aborted) throw Object.assign(new Error('请求已取消'),{code:'cancelled'})
      const workspaceId=ids.get(keyPath(tree.path))
      if(!workspaceId) return {missing:true,failed:false,truncated:false,sessions:[] as Session[]}
      try{
        const h=await withTimeout(
          sig=>orca.host.call('agent.listSessions',{workspaceId,limit:100},{signal:sig}),
          SESSION_CALL_TIMEOUT_MS,
          signal
        )
        const matched:Session[]=h.sessions
          .filter(s=>s.workspaceId===workspaceId)
          .map(s=>({...s,workspaceId:tree.id}))
        return {missing:false,failed:false,truncated:Boolean(h.truncated),sessions:matched}
      }catch(treeErr){
        if((treeErr as {code?:string})?.code==='cancelled') throw treeErr
        return {missing:false,failed:true,truncated:false,sessions:[] as Session[]}
      }
    },3)
    for(const r of results){
      if(r.failed){
        failedTrees++
        continue
      }
      if(r.missing){
        missingTrees++
        continue
      }
      succeededTrees++
      if(r.truncated) sessionCapTruncated=true
      data.push(...r.sessions)
    }
    if(failedTrees>0){
      ok=false
      partial=succeededTrees>0
      error=succeededTrees>0?'部分工作区会话用量读取失败':'会话用量暂不可读'
      board.warnings.push(error)
    }
    if(sessionCapTruncated){
      partial=true
      board.warnings.push('会话统计范围不完整（单工作区最多读取 100 条）')
    }
    if(workspaceListTruncated){
      partial=true
      board.warnings.push('工作区索引列表不完整，部分工作区历史统计可能缺失')
    }
    if(!sessionCapTruncated&&!workspaceListTruncated&&missingTrees>0&&failedTrees===0){
      partial=true
      board.warnings.push('部分工作区未匹配到历史会话索引')
    }
  }catch(err){
    ok=false
    partial=false
    const code=(err as {code?:string})?.code
    error=code==='timeout'?'会话用量读取超时':'会话用量暂不可读'
    board.warnings.push(error)
  }
  const modules:ModuleMap=board.modules||{}
  modules.history=ok
    ? {ok:true,partial,updatedAt:Date.now()}
    : {ok:false,partial,updatedAt:partial?Date.now():null,error}
  board.modules=modules
  return {usage:usageFor(board.trees,data),truncated:sessionCapTruncated,workspaceListTruncated}
}

const storageKey=(id:string)=>'layout-'+encodeURIComponent(id)
const sharingKey=(id:string)=>'share-'+encodeURIComponent(id)

export type StoredLayoutState={
  layout:Layout
  corrupt:boolean
  warning?:string
  raw?:unknown
}

export async function readStoredLayout(storage:OrcaWorkerApi['storage'],id:string):Promise<StoredLayoutState>{
  const raw=await storage.get(storageKey(id))
  if(raw===undefined||raw===null){
    return {
      layout:{schemaVersion:LAYOUT_SCHEMA_VERSION,revision:0,groups:[],order:[]},
      corrupt:false,
      raw
    }
  }
  try{
    const parsed=readLayout(raw)
    return {
      layout:{
        schemaVersion:parsed.schemaVersion??LAYOUT_SCHEMA_VERSION,
        revision:parsed.revision??0,
        groups:parsed.groups,
        order:parsed.order
      },
      corrupt:false,
      raw
    }
  }catch{
    return {
      layout:{schemaVersion:LAYOUT_SCHEMA_VERSION,revision:0,groups:[],order:[]},
      corrupt:true,
      warning:'本地分组记录已损坏，已回退为自动分组（原记录未覆盖，重新保存可恢复）',
      raw
    }
  }
}

export async function saveOrganizedLayout(
  storage:OrcaWorkerApi['storage'],
  projectId:string,
  inputLayout:unknown,
  expectedRevision?:number,
  publishFn:typeof publishLayout=publishLayout
){
  if(expectedRevision!==undefined && (typeof expectedRevision!=='number'||!Number.isInteger(expectedRevision)||expectedRevision<0)){
    throw Object.assign(new Error('修订号参数无效'),{code:'invalid_params'})
  }
  const parsed=readLayout(inputLayout)
  return withProjectLock(projectId,async()=>{
    const existing=await readStoredLayout(storage,projectId)
    const currentRevision=existing.corrupt?0:(existing.layout.revision??0)
    if(expectedRevision!==undefined && expectedRevision!==currentRevision){
      throw Object.assign(
        new Error('本地分组已在其他窗口更新，原数据未覆盖，请刷新后重试'),
        {code:'conflict',currentRevision}
      )
    }
    // Read current share state BEFORE mutating local storage (protected by per-project mutex)
    // so a storage.get failure never advances local revision or leaves partial writes.
    const isShared=(await storage.get(sharingKey(projectId)))===true
    const nextLayout:Layout={
      schemaVersion:LAYOUT_SCHEMA_VERSION,
      revision:currentRevision+1,
      groups:stampGroups(existing.layout.groups,parsed.groups,Date.now()),
      order:parsed.order
    }
    await storage.set(storageKey(projectId),nextLayout)
    if(isShared){
      try{
        await publishFn(projectId,nextLayout)
      }catch(error){
        if(existing.raw===undefined||existing.raw===null) await storage.delete(storageKey(projectId)).catch(()=>{})
        else await storage.set(storageKey(projectId),existing.raw as Parameters<OrcaWorkerApi['storage']['set']>[1]).catch(()=>{})
        throw error
      }
    }
    return {saved:true,revision:nextLayout.revision!,layout:nextLayout}
  })
}

export type SharedSnapshotHooks={
  readRaw?:(id:string)=>Promise<string|null>
  restoreRaw?:(id:string,raw:string)=>Promise<void>
}

export async function setProjectSharing(
  storage:OrcaWorkerApi['storage'],
  projectId:string,
  enabled:boolean,
  publishFn:typeof publishLayout=publishLayout,
  snapshotHooks?:SharedSnapshotHooks
){
  return withProjectLock(projectId,async()=>{
    if(enabled){
      const stored=await readStoredLayout(storage,projectId)
      if(stored.corrupt) throw Object.assign(new Error('本地分组记录已损坏，请先重新保存后再开启共享'),{code:'conflict'})
      await publishFn(projectId,stored.layout)
      try{
        await storage.set(sharingKey(projectId),true)
      }catch(error){
        await publishFn(projectId,null).catch(()=>{})
        throw error
      }
    }else{
      // Read current share flag and existing shared bytes BEFORE deleting.
      // readRaw returns null ONLY on ENOENT (real read errors propagate).
      // NEVER read or publish private layout during unshare recovery!
      const currentShared=(await storage.get(sharingKey(projectId)))===true
      const readRaw=snapshotHooks?.readRaw ?? (publishFn===publishLayout ? readSharedRaw : undefined)
      const restoreRaw=snapshotHooks?.restoreRaw ?? (publishFn===publishLayout ? restoreSharedRaw : undefined)
      const prevRaw=readRaw ? await readRaw(projectId) : null
      if(!currentShared && prevRaw===null){
        return {shared:false}
      }
      if(prevRaw!==null || publishFn!==publishLayout){
        await publishFn(projectId,null)
      }
      try{
        await storage.set(sharingKey(projectId),false)
      }catch(error){
        if(prevRaw!==null && restoreRaw) await restoreRaw(projectId,prevRaw).catch(()=>{})
        throw error
      }
    }
    return {shared:enabled}
  })
}

export async function inspectSharedHealth(
  projectId:string,
  shared:boolean,
  storedCorrupt:boolean,
  readFn:typeof readSharedLayout=readSharedLayout
){
  if(!shared) return null
  const disk=await readFn(projectId)
  if(disk.corrupt&&disk.warning){
    return {ok:false,updatedAt:null,warning:disk.warning}
  }
  if(!disk.layout){
    const warning='已开启共享但本机共享副本缺失，请重新开关共享或保存分组以重建'
    return {ok:false,updatedAt:null,warning}
  }
  if(!storedCorrupt){
    return {ok:true,updatedAt:disk.updatedAt||Date.now(),warning:undefined}
  }
  return null
}

const linksKey=(id:string)=>'sources-'+encodeURIComponent(id)
type Links={revision:number;keys:string[];hidden?:string[]}
const validKey=(k:unknown):k is string=>typeof k==='string'&&/^(item|member|room)-[a-f0-9]{24}$/.test(k)
const validAuto=(k:unknown):k is string=>typeof k==='string'&&k.startsWith('auto-')&&validKey(k.slice(5))
function lookupKey(value:unknown){
  if(value==='group')return value
  if(typeof value!=='string'||!/^(members|[1-9]\d{0,14})$/.test(value))throw Error('请输入有效的事项编号')
  return value
}

export async function storedLinks(storage:OrcaWorkerApi['storage'],id:string):Promise<Links>{
  const value=await storage.get(linksKey(id)) as Links|null
  if(value==null)return {revision:0,keys:[]}
  if(!Number.isSafeInteger(value.revision)||value.revision<0||!Array.isArray(value.keys)||!value.keys.every(validKey)||
    (value.hidden!==undefined&&(!Array.isArray(value.hidden)||!value.hidden.every(validAuto))))
    throw Error('关联记录无法识别，原记录已保留')
  return {revision:value.revision,keys:[...new Set(value.keys)],...(value.hidden?.length?{hidden:[...new Set(value.hidden)]}:{})}
}

// One consistent source index for a read. Hidden projects can still own links.
async function sourceIndex(storage:OrcaWorkerApi['storage'],peers:Project[],current?:string){
  const ids=new Set<string>()
  let partial=false
  const store=storage as typeof storage & {keys?:()=>Promise<string[]>}
  if(store.keys){
    for(const k of await store.keys())if(k.startsWith('sources-')){
      try{ids.add(decodeURIComponent(k.slice(8)))}catch{partial=true}
    }
  }else for(const p of peers)ids.add(p.id)
  if(current)ids.add(current)
  const records=new Map<string,Links>()
  const claims=new Map<string,Set<string>>()
  await parallel([...ids],async id=>{
    try{
      const entry=await storedLinks(storage,id)
      records.set(id,entry)
      if(entry.keys.length)claims.set(id,new Set(entry.keys))
    }catch{/* Missing entries remain unavailable, never an empty set of claims. */}
  })
  return (project:Project,lookup?:string):LinkRequest&Links=>{
    const entry=ids.has(project.id)?records.get(project.id):{revision:0,keys:[]}
    if(!entry)throw Error('关联记录无法识别，原记录已保留')
    const others=new Map(claims)
    others.delete(project.id)
    return {...entry,peers,others,othersPartial:partial||records.size<ids.size,lookup}
  }
}

export async function sourceRequest(storage:OrcaWorkerApi['storage'],project:Project,peers:Project[],lookup?:string):Promise<LinkRequest&Links>{
  const index=await sourceIndex(storage,peers,project.id)
  return index(project,lookup)
}

type LinkEdit={id?:unknown;key?:unknown;keys?:unknown;remove?:unknown;revision?:unknown;lookup?:unknown;groupName?:unknown;review?:unknown}
function groupQuery(edit:LinkEdit){
  if(edit.lookup!=='group')return
  if(typeof edit.groupName!=='string'||!edit.groupName.trim())throw Error('请输入完整群名')
  return edit.groupName
}
function editKeys(edit:LinkEdit){
  if(edit.lookup!=='group'&&edit.keys===undefined&&(validKey(edit.key)||validAuto(edit.key)))return [edit.key]
  if(!edit.remove&&edit.key===undefined&&(edit.lookup==='members'||edit.lookup==='group')&&
    Array.isArray(edit.keys)&&edit.keys.length&&edit.keys.every(k=>validKey(k)&&k.startsWith('member-')))
    return [...new Set<string>(edit.keys)]
  throw Error('关联参数错误')
}

function transition(current:Links,edit:LinkEdit,batch:string[]){
  if(current.revision!==edit.revision)throw Error('关联已变更，请刷新后重试')
  const keys=new Set(current.keys),hidden=new Set(current.hidden)
  const key=batch[0]
  if(validAuto(key)){
    if(edit.remove){
      if(hidden.has(key))throw Error('该来源已停用')
      hidden.add(key)
    }else if(!hidden.delete(key))throw Error('该来源未停用，请刷新')
  }else if(edit.remove){
    if(!keys.delete(key))throw Error('关联已移除，请刷新')
  }else{
    if(batch.some(k=>keys.has(k)))throw Error('已关联，无需重复添加')
    for(const k of batch)keys.add(k)
  }
  return {keys:[...keys],hidden:[...hidden],batch}
}
function checkBatch(batch:string[],found:LinkOption[]){
  const choices=new Set(found.filter(o=>!o.disabled).map(o=>o.key))
  if(batch.some(k=>!choices.has(k)))throw Error('来源已变化或不属于本项目，本次全部未保存，请重新核实')
}

export async function changeLink(storage:OrcaWorkerApi['storage'],p:Project,edit:LinkEdit,
  discover?:(lookup:string,groupName?:string)=>Promise<LinkOption[]>,
  verify?:(proposal:ReturnType<typeof transition>)=>Promise<void>){
  if(edit.id!==p.id||typeof edit.remove!=='boolean')throw Error('关联参数错误')
  const batch=editKeys(edit)
  return withProjectLock('sources:all',async()=>{
    const current=await storedLinks(storage,p.id)
    const proposal=transition(current,edit,batch)
    if(verify)await verify(proposal)
    else if(!edit.remove&&!validAuto(batch[0])){
      const lookup=lookupKey(edit.lookup),groupName=groupQuery(edit)
      checkBatch(batch,discover?await discover(lookup,groupName):
        checkedChoices(await collect(p,{links:await sourceRequest(storage,p,[p],lookup),lookupOnly:true,groupName})))
    }
    const next={revision:current.revision+1,keys:proposal.keys,...(proposal.hidden.length?{hidden:proposal.hidden}:{})}
    if((await storedLinks(storage,p.id)).revision!==current.revision)throw Error('关联已在其他窗口更新，请刷新')
    await storage.set(linksKey(p.id),next)
    return {revision:next.revision,count:batch.length}
  })
}

// Compare the two source sets against one fetch. On confirmation re-read under
// the writer lock, including other projects, so a changed plan is never committed.
export async function reviewLink(storage:OrcaWorkerApi['storage'],p:Project,edit:LinkEdit,peers:Project[],
  cliFn?:NonNullable<Parameters<typeof collect>[1]>['cliFn']){
  if(edit.id!==p.id||typeof edit.remove!=='boolean')throw Error('关联参数错误')
  const batch=editKeys(edit)
  const lookup=edit.remove||validAuto(batch[0])?undefined:lookupKey(edit.lookup)
  const links=await sourceRequest(storage,p,peers,lookup)
  const proposal=transition(links,edit,batch)
  const result=await collect(p,{links,lookupOnly:true,proposal,cliFn,groupName:groupQuery(edit)})
  const choices=checkedChoices(result)
  if(lookup)checkBatch(batch,choices)
  const impact=result.impact!
  return {id:publicId(p.id),impact:panelImpact(impact),review:observedId('review',JSON.stringify([p.id,links.revision,batch,edit.remove,impact]))}
}

export async function commitReviewedLink(storage:OrcaWorkerApi['storage'],p:Project,edit:LinkEdit,
  peers:Project[],cliFn?:NonNullable<Parameters<typeof collect>[1]>['cliFn']){
  return changeLink(storage,p,edit,undefined,async()=>{
    const fresh=await reviewLink(storage,p,edit,peers,cliFn)
    if(fresh.review!==edit.review)throw Error('影响范围已变化，本次全部未保存，请刷新后重新核对')
  })
}

export function checkedChoices(result:Pick<Snapshot,'choices'|'choicesPartial'|'ambiguous'>){
  if(result.choicesPartial)throw Error('来源读取不完整，本次全部未保存，请刷新后重试')
  if(result.ambiguous)throw Error('群会话无法唯一区分，本次全部未保存，请按事项编号核对')
  return result.choices
}

export function lookupResult(id:string,lookup:string,{choices,choicesPartial,ambiguous,hiddenLinks}:Snapshot){
  const restore=hiddenLinks.filter(o=>o.number!=null&&String(o.number)===lookup)
  return {id:publicId(id),choices:panelOptions(choices),partial:choicesPartial,ambiguous,restore:panelOptions(restore)}
}

type ReadCli=(...args:string[])=>Promise<Row>
type PortfolioOptions={cliFn?:ReadCli;now?:()=>number;onBotHomes?:(homes:string[])=>void}

// The CLI budget spans project reads and even an invalidated batch unwinding.
function limitCli(read:ReadCli){
  const waiting:(()=>void)[]=[]
  let active=0
  return async(...args:string[])=>{
    if(active===3)await new Promise<void>(resume=>waiting.push(resume))
    else active++
    try{return await read(...args)}
    finally{
      const resume=waiting.shift()
      if(resume)resume()
      else active--
    }
  }
}

// Identical reads share one promise (including failures) only within this batch.
function batchCli(read:ReadCli){
  const calls=new Map<string,Promise<Row>>()
  return (...args:string[])=>{
    const key=JSON.stringify(args)
    if(!calls.has(key))calls.set(key,read(...args))
    return calls.get(key)!
  }
}

const pathInText=/(?:[A-Za-z]:[\\/]|\\\\|file:\/|(?:^|[\s=：:"'(|#\[【])\/[^\s/])/i
const addressInText=/orca_session_id:|bot-group-member-/i
const label=(s:string)=>pathInText.test(s)?'已隐藏路径':addressInText.test(s)?'已隐藏会话标识':s
const publicId=(s:string)=>s&&(/[\\/]|::/.test(s)||addressInText.test(s))?(s.startsWith('local-')?'local-':'')+observedId('id',s):s
const projectInfo=(p:Project)=>({id:publicId(p.id),name:label(p.name),kind:p.kind})
const panelOptions=(rows:LinkOption[])=>rows.map(({label:name,records,roster,...rest})=>({...rest,label:label(name),
  ...(records?{records:records.map(label)}:{}),...(roster?{roster:roster.map(label)}:{})}))
function panelImpact(impact:NonNullable<Snapshot['impact']>){
  const clean=(rows:typeof impact.added)=>rows.map(r=>({...r,title:label(r.title)}))
  return {...impact,names:impact.names.map(label),added:clean(impact.added),removed:clean(impact.removed),kept:clean(impact.kept)}
}

const treeKey=(p:Project,key:string)=>key?branchKey(p.id,key):''
const taskDate=(value:string)=>/^\d+$/.test(value)||parseTimestampMs(value)?value:''
const states=new Set([...SAFE_ALERT_KINDS,'local','success','live','exited','skipped','planned','stopped',
  'open','resolved','approved','rejected','accepted','closed','unconfirmed','cancellation','interruption'])
const panelState=(value:string)=>value&&(states.has(value)||parseStage(value)===value)?value:'unknown'

// Pane keys can change between the portfolio read and a click. A unique session
// stays identifiable even if its owner becomes uncertain, independently of
// the batch-only execution key used to count a session shared by two projects.
function panelAgentIds(p:Project,agents:Snapshot['agents']){
  const sessions=new Map<string,string>(),keys=new Map<string,string>()
  for(const a of agents){
    if(a.session)sessions.set(a.session,sessions.has(a.session)?'':a.id)
  }
  for(const [session,id] of sessions)if(id)keys.set(id,observedId('agent-session',p.id,session))
  return (key:string)=>keys.get(key)||(!key||/^observed-[a-f0-9]{24}$/.test(key)?key:observedId('agent',p.id,key))
}

function panelLayout(layout:Layout):Layout{
  return {...layout,order:layout.order.map(publicId),groups:layout.groups.map(g=>({...g,id:publicId(g.id),
    name:label(g.name),tasks:g.tasks.map(publicId)}))}
}

// Older projects can have display names and compound keys in their local
// layout. A round-trip through the redacted view must preserve those entries.
function layoutDecoder(layout:Layout,board:Snapshot){
  const ids=new Map<string,string>(),names=new Map<string,string>()
  function remember(key:string){
    const safe=publicId(key)
    if(key!==safe)ids.set(safe,key)
  }
  layout.order.forEach(remember)
  for(const g of layout.groups){
    remember(g.id)
    g.tasks.forEach(remember)
    if(label(g.name)!==g.name)names.set(g.id,g.name)
  }
  for(const row of [...board.items,...board.tasks])remember(row.id)
  if(!ids.size&&!names.size)return
  const decode=(key:string)=>ids.get(key)||key
  return (next:Layout)=>({...next,order:next.order.map(decode),groups:next.groups.map(g=>{
    const id=decode(g.id),name=names.get(id)
    return {...g,id,name:name&&g.name===label(name)?name:g.name,tasks:g.tasks.map(decode)}
  })})
}

// Both panel routes use the same public IDs. Batch-only keys still de-duplicate
// executions across repositories without exposing those session IDs to the panel.
export function panelSnapshot(p:Project,board:Snapshot & {branches?:BranchReport|null},stored:StoredLayoutState,batch='',now=new Date()){
  const {items,tasks,agents,agentItems,itemOwners,modules,coverage,updated,updatedAt}=board
  const stages=makeStages(items,tasks,stored.layout)
  const verifiedOwners=agents.flatMap(a=>a.ownerSource==='归属冲突'?[]:[a.ownerId,a.botId,a.issuerBotId])
  const owners=new Set([...Object.values(itemOwners||{}),...verifiedOwners,...board.parents.map(p=>p.botId)])
  const partial=board.partial||stored.corrupt||coverage.partial||coverage.conflicts>0||
    agents.some(a=>a.ownerSource==='归属冲突'||a.activityUnknown||a.state==='unknown'&&!a.historyOnly)
  const botId=(id?:string)=>id&&publicId(id)===id?id:''
  const bots=board.bots.filter(b=>botId(b.id)&&owners.has(b.id)).map(({id,name})=>({id,name:label(name)}))
  const names=new Map(bots.map(b=>[b.id,b.name]))
  const agentId=panelAgentIds(p,agents)
  const main=new Set(board.trees.filter(t=>t.main).map(t=>t.id))
  const worktrees=new Map(board.trees.map(t=>[t.id,treeKey(p,t.id)]))
  const locate=(id:string)=>worktrees.get(id)||''
  const gates=board.gates.map(g=>({...g,state:panelState(g.state)}))
  const alertRows=alerts({...board,trees:batch?[]:board.trees,gates:gates.filter(g=>g.state!=='unknown')},stages,now)
  const panelAgents=agents.map(a=>{
    const trusted=a.ownerSource!=='归属冲突'
    const name=trusted&&names.get(a.botId||a.ownerId||'')
    return {
      id:agentId(a.id),parent:agentId(a.parent),name:a.nativeChild?'子智能体':name||'执行会话',
      state:panelState(a.state),updated:a.updated,
      ...(trusted&&a.botId?{botId:botId(a.botId)}:{}),...(trusted&&a.ownerId?{ownerId:botId(a.ownerId)}:{}),
      ...(a.ownerSource?{ownerSource:a.ownerSource}:{}),...(a.source?{source:a.source}:{}),
      ...(trusted&&a.issuedBy?{issuedBy:agentId(a.issuedBy),issuerBotId:botId(a.issuerBotId)}:{}),
      ...(a.nativeChild?{nativeChild:true}:{}),...(a.projectMember?{projectMember:true}:{}),
      ...(a.historyOnly?{historyOnly:true}:{}),...(a.activityUnknown?{activityUnknown:true}:{}),
      ...(a.interrupted?{interrupted:true}:{}),...(a.mainOutcome==='failure'?{mainOutcome:a.mainOutcome}:{}),
      ...(a.liveness&&['live','stale','dead','exited'].includes(a.liveness)?{liveness:a.liveness}:{}),
      ...(a.livenessObservedAt?{livenessObservedAt:a.livenessObservedAt}:{}),
      ...(trusted&&a.assignmentRole&&label(a.assignmentRole)===a.assignmentRole?{assignmentRole:a.assignmentRole}:{}),
      ...(a.taskId||a.dispatchId?{assigned:true}:{}),
      ...(a.primaryTaskId?{primaryTaskId:publicId(a.primaryTaskId)}:{}),
      ...(a.session?{executionKey:observedId(batch||p.id,'execution',a.session)}:{}),
      ...(!batch&&a.workspace?{workspace:locate(a.workspace)}:{}),...(main.has(a.workspace)?{onMain:true}:{}),
      ...(a.attention?{attention:{requiresAction:a.attention.requiresAction,categories:a.attention.categories.map(k=>sanitizeAlertKind(k))}}:{})
    }
  })
  const titles={
    agent:new Map(panelAgents.map(a=>[a.id,a.name])),
    task:new Map(tasks.map(t=>[t.id,label(t.name)])),
    stage:new Map(stages.map(s=>[s.id,label(s.name)]))
  }
  const common={
    project:projectInfo(p),partial,updated,updatedAt,coverage,
    modules:Object.fromEntries(Object.entries(modules).map(([key,value])=>[key,value.error?{...value,error:label(value.error)}:value])),
    stages:stages.map(({detail,...s})=>{
      const {outcome,...stage}=s as typeof s&{outcome?:string}
      const key=board.recordKeys?.[s.id]
      return {...stage,id:publicId(s.id),name:label(s.name),origin:label(s.origin),state:panelState(s.state),
        tasks:s.tasks.map(publicId),...(key?{recordKey:key}:{})}
    }),
    items:items.map(({detail,outcome,...item})=>({...item,id:publicId(item.id),title:label(item.title),owner:label(item.owner),
      state:panelState(item.state),tasks:item.tasks.map(publicId)})),
    tasks:tasks.map(t=>({
      id:publicId(t.id),run:publicId(t.run),name:label(t.name),status:panelState(t.status),created:taskDate(t.created),finished:taskDate(t.finished),
      agentId:agentId(t.agentId),agentLinkSource:t.agentLinkSource,agentLinkInferred:t.agentLinkInferred,verifiedAgent:t.verifiedAgent,
      ownerIds:t.ownerIds.map(publicId),historical:t.historical,current:publicId(t.current),...(t.updated?{updated:taskDate(t.updated)}:{}),
      ...(!batch?{space:locate(t.space),spaceName:t.historical?'':label(t.spaceName),deps:t.deps.map(publicId),
        attempts:t.attempts.map(d=>({id:publicId(d.id),space:locate(d.space),state:panelState(d.state)}))}:{})
    })),
    agents:panelAgents,bots,
    parents:board.parents.filter(row=>botId(row.botId)).map(row=>({id:agentId(row.id),botId:row.botId})),
    gates:gates.map(({task,state})=>({task:publicId(task),state})),
    alerts:alertRows.map(a=>{
      const id=a.op==='agent'?agentId(a.id):a.op==='tree'?locate(a.id):publicId(a.id)
      return {...a,id,summary:a.op==='tree'?label(a.summary):titles[a.op].get(a.op==='agent'?id:a.id)||'待处理'}
    }),
    agentItems:Object.fromEntries(Object.entries(agentItems||{}).map(([k,v])=>[agentId(k),v.map(publicId)])),
    itemOwners:Object.fromEntries(Object.entries(itemOwners||{}).map(([k,v])=>[publicId(k),botId(v)])),
    dispatchCount:board.dispatchCount
  }
  if(batch)return common
  return {...common,
    ...(board.branches?{branches:board.branches}:{}),
    layout:panelLayout(stored.layout),layoutCorrupt:stored.corrupt,
    trees:board.trees.map(w=>({id:locate(w.id),name:label(w.name),main:w.main,branch:label(w.branch),
      updated:w.updated,state:panelState(w.state),parent:locate(w.parent)})),
    choices:panelOptions(board.choices),links:panelOptions(board.links),autoLinks:panelOptions(board.autoLinks),
    hiddenLinks:panelOptions(board.hiddenLinks),choicesPartial:board.choicesPartial,ambiguous:board.ambiguous,
    agentSources:Object.fromEntries(Object.entries(board.agentSources).map(([k,v])=>[agentId(k),v])),
    itemSources:Object.fromEntries(Object.entries(board.itemSources).map(([k,v])=>[publicId(k),v])),
    degraded:board.degraded,warnings:board.warnings.map(label)
  }
}

async function collectPortfolio(storage:OrcaWorkerApi['storage'],cliFn:ReadCli,options:PortfolioOptions){
  const {projects:catalog,partial}=await readCatalog(cliFn)
  const peers=[...new Map(catalog.map(p=>[p.id,p])).values()]
  const batch=randomUUID()
  const updated=(options.now??Date.now)()
  if(!peers.length)return {batch,data:{projects:[],updated,partial},chunks:[] as string[]}
  const links=await sourceIndex(storage,peers)
  const now=new Date(updated)
  const portfolio={recordKey:(bot:string,uid:string)=>observedId(batch,'item',bot,uid)}
  let onBotHomes=options.onBotHomes
  const projects=await parallel(peers,async p=>{
    const project={projectId:publicId(p.id),projectName:label(p.name)}
    try{
      const request=links(p)
      const stored=await readStoredLayout(storage,p.id)
      const board=await collect(p,{cliFn,links:request,portfolio,onBotHomes:homes=>{onBotHomes?.(homes);onBotHomes=undefined}})
      const snapshot=panelSnapshot(p,board,stored,batch,now)
      return {...project,snapshot,branchSummary:branchCounts(p,board),partial:snapshot.partial,error:''}
    }catch{
      return {...project,snapshot:null,branchSummary:null,partial:true,error:'项目记录暂不可读'}
    }
  },2)
  const data={projects,updated,partial:partial||peers.length!==catalog.length||projects.some(p=>p.partial)}
  const json=JSON.stringify(data)
  // The host limits one JSON reply to 1 MiB. The already serialized JSON
  // needs at most three UTF-8 bytes per UTF-16 unit when quoted again.
  if(Buffer.byteLength(json)<900*1024)return {batch,data,chunks:[] as string[]}
  const chunks:string[]=[],step=256*1024
  for(let offset=0;offset<json.length;offset+=step)chunks.push(json.slice(offset,offset+step))
  return {batch,data:null,chunks}
}

const PORTFOLIO_TTL_MS=60_000
export function createPortfolioReader(storage:OrcaWorkerApi['storage'],options:PortfolioOptions={}){
  const readCli=limitCli(options.cliFn??((...args)=>execOrcaCli(args)))
  let cache:Awaited<ReturnType<typeof collectPortfolio>>|undefined
  let flight:ReturnType<typeof collectPortfolio>|undefined
  let savedAt=0
  const now=options.now??Date.now
  function invalidate(){cache=flight=undefined}
  async function current(force:boolean){
    if(flight)return flight
    const time=now()
    if(!force&&cache&&time>=savedAt&&time-savedAt<PORTFOLIO_TTL_MS&&new Date(time).toDateString()===new Date(savedAt).toDateString())return cache
    cache=undefined
    const pending=collectPortfolio(storage,batchCli(readCli),options).catch(()=>{throw Error('本机项目读取失败')})
    flight=pending
    try{
      const batch=await pending
      if(flight===pending){cache=batch;savedAt=time}
      return batch
    }finally{if(flight===pending)flight=undefined}
  }
  async function read(raw?:unknown,context?:PanelRequestContext){
    const req=(raw??{}) as {batch?:unknown;part?:unknown;force?:unknown}
    const more=req.batch!==undefined||req.part!==undefined
    const check=()=>{
      if(context?.signal?.aborted)throw Object.assign(new Error('请求已取消'),{code:'cancelled'})
    }
    check()
    const result=more?cache:await current(req.force===true)
    check()
    if(!result||result!==cache||more&&req.batch!==result.batch)throw Error('汇总已更新，请重新读取')
    if(!more&&result.data)return result.data
    const part=more?req.part:0
    if(typeof part!=='number'||!Number.isInteger(part)||part<0||part>=result.chunks.length)throw Error('汇总分段无效')
    return {batch:result.batch,part,parts:result.chunks.length,chunk:result.chunks[part]}
  }
  return {read,invalidate}
}

export default function activate(orca:OrcaWorkerApi){
  registerPanels(orca,(...args)=>execOrcaCli(args))
}

type ReadTransports={
  gitFn?:NonNullable<Parameters<typeof collect>[1]>['gitFn']
  branchRunner?:Parameters<typeof readBranches>[2]
}
export function registerPanels(orca:OrcaWorkerApi,cliFn:ReadCli,transport:ReadTransports={}){
  let projects:Project[]=[]
  const decodeLayouts=new Map<string,(layout:Layout)=>Layout>()
  const known=async(id:unknown)=>{
    if(typeof id!=='string'||!id.trim()) throw Object.assign(new Error('项目标识无效'),{code:'invalid_params'})
    if(!projects.length) projects=await catalog(cliFn)
    let project=projects.find(p=>publicId(p.id)===id)
    if(!project){
      projects=await catalog(cliFn)
      project=projects.find(p=>publicId(p.id)===id)
    }
    if(!project) throw Object.assign(new Error('请重新选择本机项目'),{code:'invalid_params'})
    return project
  }

  let avatar=createAvatarReader([])
  const portfolio=createPortfolioReader(orca.storage,{cliFn,onBotHomes:homes=>{avatar=createAvatarReader(homes)}})
  orca.panels.handle('portfolio',portfolio.read)
  orca.panels.handle('avatar',raw=>avatar(raw))
  orca.panels.handle('projects',async()=>{
    const [all,focused]=await Promise.all([catalog(cliFn),orca.host.call('workspace.readContext',{}).catch(()=>null)])
    if(projects.length&&JSON.stringify(projects)!==JSON.stringify(all))portfolio.invalidate()
    projects=all
    const current=all.find(p=>focused?.workspaceId?.startsWith(p.id+'::'))
    return {projects:all.map(projectInfo),focused:publicId(current?.id||await recentProject(all,cliFn).catch(()=>''))}
  })
  orca.panels.handle('findLinks',async raw=>{
    const req=(raw||{}) as LinkEdit
    const p=await known(req.id)
    const lookup=lookupKey(req.lookup)
    const links=await sourceRequest(orca.storage,p,projects,lookup)
    return lookupResult(p.id,lookup,await collect(p,{cliFn,links,lookupOnly:true,groupName:groupQuery(req)}))
  })
  orca.panels.handle('previewLink',async raw=>{
    const req=(raw||{}) as LinkEdit
    const p=await known(req.id)
    return reviewLink(orca.storage,p,{...req,id:p.id},projects,cliFn)
  })
  orca.panels.handle('link',async raw=>{
    const req=(raw||{}) as LinkEdit
    const p=await known(req.id)
    const result=await commitReviewedLink(orca.storage,p,{...req,id:p.id},projects,cliFn)
    portfolio.invalidate()
    return result
  })
  orca.panels.handle('board',async(raw,context?:PanelRequestContext)=>{
    const req=raw&&typeof raw==='object'&&!Array.isArray(raw)?(raw as {id?:unknown}):{}
    const p=await known(req.id)
    if(context?.signal?.aborted) throw Object.assign(new Error('请求已取消'),{code:'cancelled'})
    const links=await sourceRequest(orca.storage,p,projects).catch(()=>null)
    const board=await collect(p,{cliFn,gitFn:transport.gitFn,links:links??{keys:[],unavailable:true},onBotHomes:homes=>{avatar=createAvatarReader(homes)}})
    if(!links)board.warnings.push('关联记录读取失败，已保留原数据')
    const [hist,stored,share,branches]=await Promise.all([
      history(orca,board,context?.signal,p.id),
      readStoredLayout(orca.storage,p.id),
      orca.storage.get(sharingKey(p.id)),
      readBranches(p,board,transport.branchRunner).catch(()=>null)
    ])
    if(!branches)board.warnings.push('分支数据暂不可读')
    const shared=share===true
    if(stored.corrupt&&stored.warning){
      board.warnings.push(stored.warning)
      board.modules.sharing={ok:false,updatedAt:null,error:stored.warning}
    }
    const shareHealth=await inspectSharedHealth(p.id,shared,stored.corrupt)
    if(shareHealth){
      if(!shareHealth.ok&&shareHealth.warning){
        board.warnings.push(shareHealth.warning)
        board.modules.sharing={ok:false,updatedAt:null,error:shareHealth.warning}
      }else if(shareHealth.ok){
        board.modules.sharing={ok:true,updatedAt:shareHealth.updatedAt}
      }
    }
    board.warnings=[...new Set(board.warnings)]
    const degraded=board.warnings.length>0||Object.values(board.modules).some(m=>m&&(!m.ok||m.partial))
    board.degraded=degraded
    board.partial=degraded
    const decode=layoutDecoder(stored.layout,board)
    if(decode)decodeLayouts.set(p.id,decode)
    else decodeLayouts.delete(p.id)
    return {
      ...panelSnapshot(p,{...board,branches},stored),
      linkRevision:links?.revision??null,
      shareFile:!shared?'disabled':shareHealth?.ok?'ok':shareHealth?'error':'unknown',
      usage:hist.usage.map(w=>({...w,id:treeKey(p,w.id)})),
      historyTruncated:hist.truncated,
      workspaceListTruncated:hist.workspaceListTruncated,
      shared
    }
  })
  orca.panels.handle('share',async raw=>{
    const req=raw&&typeof raw==='object'&&!Array.isArray(raw)?(raw as {id?:unknown;enabled?:unknown}):{}
    const p=await known(req.id)
    if(typeof req.enabled!=='boolean') throw Object.assign(new Error('请选择共享状态'),{code:'invalid_params'})
    return setProjectSharing(orca.storage,p.id,req.enabled)
  })
  orca.panels.handle('organize',async raw=>{
    const req=raw&&typeof raw==='object'&&!Array.isArray(raw)
      ?(raw as {id?:unknown;layout?:unknown;expectedRevision?:unknown})
      :{}
    const p=await known(req.id)
    const expectedRevision=req.expectedRevision===undefined?undefined:(req.expectedRevision as number)
    const decode=decodeLayouts.get(p.id)
    const result=await saveOrganizedLayout(orca.storage,p.id,decode?decode(readLayout(req.layout)):req.layout,expectedRevision)
    portfolio.invalidate()
    return {...result,layout:panelLayout(result.layout)}
  })
}
