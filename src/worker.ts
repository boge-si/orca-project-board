import type { OrcaWorkerApi, PanelRequestContext } from 'orca/worker'
import { randomUUID } from 'node:crypto'
import { catalog, collect, execOrcaCli, parallel, readCatalog, recentProject, type Row } from './reader.ts'
import {observedId,type LinkOption,type LinkRequest} from './sources.ts'
import { alerts } from './alerts.ts'
import { createAvatarReader } from './avatars.ts'
import { publishLayout, readSharedLayout, readSharedRaw, restoreSharedRaw } from './sharing.ts'
import {
  LAYOUT_SCHEMA_VERSION,
  keyPath,
  makeStages,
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

export async function history(orca:OrcaWorkerApi,board:Snapshot,signal?:AbortSignal){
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
    const ids=new Map(list.workspaces.filter(w=>!w.hostId||w.hostId==='local').map(w=>[keyPath(w.path),w.id]))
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
  return {id:p.id,impact,review:JSON.stringify([p.id,links.revision,batch,edit.remove,impact])}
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
  return {id,choices,partial:choicesPartial,ambiguous,restore}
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

// Keep the IDs required for drill-down. Results, item descriptions, unselected
// sources, workspace paths and the global roster are not portfolio data.
function portfolioSnapshot(p:Project,board:Snapshot,stored:StoredLayoutState,batch:string,now:Date){
  const {items,tasks,agents,agentItems,itemOwners,modules,coverage,updated,updatedAt}=board
  const stages=makeStages(items,tasks,stored.layout)
  const owners=new Set([...Object.values(itemOwners||{}),...agents.flatMap(a=>[a.ownerId,a.botId]),...board.parents.map(p=>p.botId)])
  const partial=board.partial||stored.corrupt||coverage.partial||coverage.conflicts>0||
    agents.some(a=>a.ownerSource==='归属冲突'||a.activityUnknown||a.state==='unknown'&&!a.historyOnly)
  const taskNames=new Map(tasks.map(t=>[t.id,t.name]))
  return {
    project:{id:p.id,name:p.name,kind:p.kind},partial,updated,updatedAt,modules,coverage,
    stages:stages.map(({detail,...s})=>{
      const {outcome,...stage}=s as typeof s&{outcome?:string}
      const key=board.recordKeys?.[s.id]
      return key?{...stage,recordKey:key}:stage
    }),
    items:items.map(({detail,outcome,...item})=>item),
    tasks:tasks.map(({id,run,name,status,created,finished,updated,agentId,agentLinkSource,agentLinkInferred,ownerIds,historical,current})=>({
      id,run,name,status,created,finished,agentId,agentLinkSource,agentLinkInferred,ownerIds,historical,current,...(updated?{updated}:{})
    })),
    agents:agents.map(({session,address,workspace,job,toolName,provider,model,attention,nextAction,...a})=>({
      ...a,...(session?{executionKey:observedId(batch,'execution',session)}:{}),
      ...(attention?{attention:{requiresAction:attention.requiresAction,categories:attention.categories}}:{})
    })),
    bots:board.bots.filter(b=>owners.has(b.id)).map(({id,name})=>({id,name})),
    parents:board.parents.filter(p=>p.botId).map(({id,botId})=>({id,botId})),
    gates:board.gates.map(({task,state})=>({task,state})),
    alerts:alerts({...board,trees:[]},stages,now).map(a=>a.kind==='decision'?{...a,summary:taskNames.get(a.id)||'待决定'}:a),
    agentItems:agentItems||{},itemOwners:itemOwners||{},dispatchCount:board.dispatchCount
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
    const project={projectId:p.id,projectName:p.name}
    try{
      const request=links(p)
      const stored=await readStoredLayout(storage,p.id)
      const board=await collect(p,{cliFn,links:request,portfolio,onBotHomes:homes=>{onBotHomes?.(homes);onBotHomes=undefined}})
      const snapshot=portfolioSnapshot(p,board,stored,batch,now)
      return {...project,snapshot,partial:snapshot.partial,error:''}
    }catch{
      return {...project,snapshot:null,partial:true,error:'项目记录暂不可读'}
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
  let projects:Project[]=[]
  const known=async(id:unknown)=>{
    if(typeof id!=='string'||!id.trim()) throw Object.assign(new Error('项目标识无效'),{code:'invalid_params'})
    if(!projects.length) projects=await catalog()
    let project=projects.find(p=>p.id===id)
    if(!project){
      projects=await catalog()
      project=projects.find(p=>p.id===id)
    }
    if(!project) throw Object.assign(new Error('请重新选择本机项目'),{code:'invalid_params'})
    return project
  }

  let avatar=createAvatarReader([])
  const portfolio=createPortfolioReader(orca.storage,{onBotHomes:homes=>{avatar=createAvatarReader(homes)}})
  orca.panels.handle('portfolio',portfolio.read)
  orca.panels.handle('avatar',raw=>avatar(raw))
  orca.panels.handle('projects',async()=>{
    const [all,focused]=await Promise.all([catalog(),orca.host.call('workspace.readContext',{}).catch(()=>null)])
    if(projects.length&&JSON.stringify(projects)!==JSON.stringify(all))portfolio.invalidate()
    projects=all
    const current=all.find(p=>focused?.workspaceId?.startsWith(p.id+'::'))
    return {projects:all,focused:current?.id||await recentProject(all).catch(()=>'')}
  })
  orca.panels.handle('findLinks',async raw=>{
    const req=(raw||{}) as LinkEdit
    const p=await known(req.id)
    const lookup=lookupKey(req.lookup)
    const links=await sourceRequest(orca.storage,p,projects,lookup)
    return lookupResult(p.id,lookup,await collect(p,{links,lookupOnly:true,groupName:groupQuery(req)}))
  })
  orca.panels.handle('previewLink',async raw=>{
    const req=(raw||{}) as LinkEdit
    return reviewLink(orca.storage,await known(req.id),req,projects)
  })
  orca.panels.handle('link',async raw=>{
    const req=(raw||{}) as LinkEdit
    const result=await commitReviewedLink(orca.storage,await known(req.id),req,projects)
    portfolio.invalidate()
    return result
  })
  orca.panels.handle('board',async(raw,context?:PanelRequestContext)=>{
    const req=raw&&typeof raw==='object'&&!Array.isArray(raw)?(raw as {id?:unknown}):{}
    const p=await known(req.id)
    if(context?.signal?.aborted) throw Object.assign(new Error('请求已取消'),{code:'cancelled'})
    const links=await sourceRequest(orca.storage,p,projects).catch(()=>null)
    const board=await collect(p,{links:links??{keys:[],unavailable:true},onBotHomes:homes=>{avatar=createAvatarReader(homes)}})
    if(!links)board.warnings.push('关联记录读取失败，已保留原数据')
    const [hist,stored,share]=await Promise.all([
      history(orca,board,context?.signal),
      readStoredLayout(orca.storage,p.id),
      orca.storage.get(sharingKey(p.id))
    ])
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
    const stages=makeStages(board.items,board.tasks,stored.layout)
    return {
      project:p,
      ...board,
      linkRevision:links?.revision??null,
      shareFile:!shared?'disabled':shareHealth?.ok?'ok':shareHealth?'error':'unknown',
      usage:hist.usage,
      historyTruncated:hist.truncated,
      workspaceListTruncated:hist.workspaceListTruncated,
      layout:stored.layout,
      layoutCorrupt:stored.corrupt,
      stages,
      shared,
      alerts:alerts(board,stages)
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
    const result=await saveOrganizedLayout(orca.storage,p.id,req.layout,expectedRevision)
    portfolio.invalidate()
    return result
  })
}
