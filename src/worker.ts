import type { OrcaWorkerApi } from 'orca/worker'
import { catalog, collect, recentProject } from './reader.ts'
import { alerts } from './alerts.ts'
import { publishLayout } from './sharing.ts'
import { keyPath, makeStages, readLayout, usageFor, type Layout, type Project, type Session } from './core.ts'

type Snapshot=Awaited<ReturnType<typeof collect>>

async function history(orca:OrcaWorkerApi,board:Snapshot){
  const data:Session[]=[]
  try{
    const list=await orca.host.call('workspace.list',{})
    const ids=new Map(list.workspaces.filter(w=>!w.hostId||w.hostId==='local').map(w=>[keyPath(w.path),w.id]))
    let partial=list.truncated
    for(const tree of board.trees){
      const workspaceId=ids.get(keyPath(tree.path))
      if (!workspaceId){partial=true;continue}
      const h=await orca.host.call('agent.listSessions',{workspaceId,limit:100})
      partial ||= h.truncated
      for(const s of h.sessions){
        if(s.workspaceId===workspaceId) data.push({...s,workspaceId:tree.id})
      }
    }
    if(partial) board.warnings.push('会话统计范围不完整')
  }catch{board.warnings.push('会话用量暂不可读')}
  return usageFor(board.trees,data)
}

const storageKey=(id:string)=>'layout-'+encodeURIComponent(id)
const sharingKey=(id:string)=>'share-'+encodeURIComponent(id)
export default function activate(orca:OrcaWorkerApi){
  let projects:Project[]=[]
  const known=async(id:unknown)=>{
    if(!projects.length) projects=await catalog()
    const project=projects.find(p=>p.id===id)
    if(!project) throw Error('请重新选择本机项目')
    return project
  }
  const getLayout=async(id:string):Promise<Layout>=>{
    const stored=await orca.storage.get(storageKey(id))
    return stored?readLayout(stored):{groups:[],order:[]}
  }

  orca.panels.handle('projects',async()=>{
    const [all,focused]=await Promise.all([catalog(),orca.host.call('workspace.readContext',{}).catch(()=>null)])
    projects=all
    const current=all.find(p=>focused?.workspaceId?.startsWith(p.id+'::'))
    return {projects:all,focused:current?.id||await recentProject(all).catch(()=>'')}
  })
  orca.panels.handle('board',async raw=>{
    const p=await known((raw as {id?:string})?.id)
    const board=await collect(p)
    const [usage,layout,share]=await Promise.all([history(orca,board),getLayout(p.id),orca.storage.get(sharingKey(p.id))])
    const stages=makeStages(board.items,board.tasks,layout)
    return {project:p,...board,usage,layout,stages,shared:share===true,alerts:alerts(board,stages)}
  })
  orca.panels.handle('share',async raw=>{
    const req=raw as {id:string;enabled:boolean}
    const p=await known(req?.id)
    if(typeof req.enabled!=='boolean')throw Error('请选择共享状态')
    if(req.enabled){
      await orca.storage.set(sharingKey(p.id),true)
      try{await publishLayout(p.id,await getLayout(p.id))}
      catch(error){await orca.storage.set(sharingKey(p.id),false);throw error}
    }else{
      await publishLayout(p.id,null)
      await orca.storage.set(sharingKey(p.id),false)
    }
    return {shared:req.enabled}
  })
  orca.panels.handle('organize',async raw=>{
    const req=raw as {id:string;layout:unknown}
    const p=await known(req?.id)
    const layout=readLayout(req.layout)
    await orca.storage.set(storageKey(p.id),layout)
    if(await orca.storage.get(sharingKey(p.id))===true)await publishLayout(p.id,layout)
    return {saved:true}
  })
}
