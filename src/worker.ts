import type { OrcaWorkerApi, PanelRequestContext } from 'orca/worker'
import { catalog, collect, parallel, recentProject } from './reader.ts'
import { alerts } from './alerts.ts'
import { publishLayout, readSharedLayout } from './sharing.ts'
import {
  LAYOUT_SCHEMA_VERSION,
  keyPath,
  makeStages,
  readLayout,
  usageFor,
  type Layout,
  type ModuleMap,
  type Project,
  type Session
} from './core.ts'

type Snapshot=Awaited<ReturnType<typeof collect>>

const SESSION_CALL_TIMEOUT_MS=12000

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
  let truncated=false
  let ok=true
  let error=''
  try{
    const list=await withTimeout(
      sig=>orca.host.call('workspace.list',{},{signal:sig}),
      SESSION_CALL_TIMEOUT_MS,
      signal
    )
    const ids=new Map(list.workspaces.filter(w=>!w.hostId||w.hostId==='local').map(w=>[keyPath(w.path),w.id]))
    truncated=Boolean(list.truncated)
    const results=await parallel(board.trees,async tree=>{
      if(signal?.aborted) throw Object.assign(new Error('请求已取消'),{code:'cancelled'})
      const workspaceId=ids.get(keyPath(tree.path))
      if(!workspaceId) return {missing:true,truncated:false,sessions:[] as Session[]}
      const h=await withTimeout(
        sig=>orca.host.call('agent.listSessions',{workspaceId,limit:100},{signal:sig}),
        SESSION_CALL_TIMEOUT_MS,
        signal
      )
      const matched:Session[]=h.sessions
        .filter(s=>s.workspaceId===workspaceId)
        .map(s=>({...s,workspaceId:tree.id}))
      return {missing:false,truncated:Boolean(h.truncated),sessions:matched}
    },3)
    for(const r of results){
      if(r.missing||r.truncated) truncated=true
      data.push(...r.sessions)
    }
    if(truncated) board.warnings.push('会话统计范围不完整（单工作区最多读取 100 条）')
  }catch(err){
    ok=false
    const code=(err as {code?:string})?.code
    error=code==='timeout'?'会话用量读取超时':'会话用量暂不可读'
    board.warnings.push(error)
  }
  const modules:ModuleMap=board.modules||{}
  modules.history=ok
    ? {ok:true,partial:truncated,updatedAt:Date.now()}
    : {ok:false,updatedAt:null,error}
  board.modules=modules
  return {usage:usageFor(board.trees,data),truncated}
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
  const existing=await readStoredLayout(storage,projectId)
  const currentRevision=existing.corrupt?0:(existing.layout.revision??0)
  if(expectedRevision!==undefined && expectedRevision!==currentRevision){
    throw Object.assign(
      new Error('本地分组已在其他窗口更新，原数据未覆盖，请刷新后重试'),
      {code:'conflict',currentRevision}
    )
  }
  const nextLayout:Layout={
    schemaVersion:LAYOUT_SCHEMA_VERSION,
    revision:currentRevision+1,
    groups:parsed.groups,
    order:parsed.order
  }
  const isShared=(await storage.get(sharingKey(projectId)))===true
  await storage.set(storageKey(projectId),nextLayout)
  if(isShared){
    try{
      await publishFn(projectId,nextLayout)
    }catch(error){
      // 回滚本地存储以保留原始记录，防止两份数据不一致
      if(existing.raw===undefined||existing.raw===null) await storage.delete(storageKey(projectId)).catch(()=>{})
      else await storage.set(storageKey(projectId),existing.raw as Parameters<OrcaWorkerApi['storage']['set']>[1]).catch(()=>{})
      throw error
    }
  }
  return {saved:true,revision:nextLayout.revision!,layout:nextLayout}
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

  orca.panels.handle('projects',async()=>{
    const [all,focused]=await Promise.all([catalog(),orca.host.call('workspace.readContext',{}).catch(()=>null)])
    projects=all
    const current=all.find(p=>focused?.workspaceId?.startsWith(p.id+'::'))
    return {projects:all,focused:current?.id||await recentProject(all).catch(()=>'')}
  })
  orca.panels.handle('board',async(raw,context?:PanelRequestContext)=>{
    const req=raw&&typeof raw==='object'&&!Array.isArray(raw)?(raw as {id?:unknown}):{}
    const p=await known(req.id)
    if(context?.signal?.aborted) throw Object.assign(new Error('请求已取消'),{code:'cancelled'})
    const board=await collect(p)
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
    if(shared){
      const disk=await readSharedLayout(p.id)
      if(disk.corrupt&&disk.warning){
        board.warnings.push(disk.warning)
        board.modules.sharing={ok:false,updatedAt:null,error:disk.warning}
      }else if(!stored.corrupt){
        board.modules.sharing={ok:true,updatedAt:Date.now()}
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
      usage:hist.usage,
      historyTruncated:hist.truncated,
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
    if(req.enabled){
      const stored=await readStoredLayout(orca.storage,p.id)
      if(stored.corrupt) throw Object.assign(new Error('本地分组记录已损坏，请先重新保存后再开启共享'),{code:'conflict'})
      await orca.storage.set(sharingKey(p.id),true)
      try{await publishLayout(p.id,stored.layout)}
      catch(error){await orca.storage.set(sharingKey(p.id),false);throw error}
    }else{
      await publishLayout(p.id,null)
      await orca.storage.set(sharingKey(p.id),false)
    }
    return {shared:req.enabled}
  })
  orca.panels.handle('organize',async raw=>{
    const req=raw&&typeof raw==='object'&&!Array.isArray(raw)
      ?(raw as {id?:unknown;layout?:unknown;expectedRevision?:unknown})
      :{}
    const p=await known(req.id)
    const expectedRevision=req.expectedRevision===undefined?undefined:(req.expectedRevision as number)
    return saveOrganizedLayout(orca.storage,p.id,req.layout,expectedRevision)
  })
}
