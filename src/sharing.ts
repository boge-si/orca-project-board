import {createHash,randomBytes} from 'node:crypto'
import {homedir} from 'node:os'
import {join} from 'node:path'
import {readFile,writeFile,mkdir,rm,rename,stat} from 'node:fs/promises'
import {readLayout,type Layout} from './core.ts'

const location=()=>join(homedir(),'.orca-project-board','shared')
function file(id:string){
  return join(location(),createHash('sha256').update(id).digest('hex')+'.json')
}

export type SharedLayoutRead={
  layout:Layout|null
  corrupt:boolean
  updatedAt:number|null
  warning?:string
}

export type PublishHooks={
  renameFn?:(from:string,to:string)=>Promise<void>
  retryDelayMs?:number
  maxRetries?:number
}

const RETRYABLE_RENAME=new Set(['EPERM','EACCES','EBUSY'])
const sleep=(ms:number)=>new Promise(resolve=>setTimeout(resolve,ms))

export async function readSharedLayout(id:string):Promise<SharedLayoutRead>{
  const target=file(id)
  let mtimeMs:number|null=null
  try{
    const [text,info]=await Promise.all([readFile(target,'utf8'),stat(target).catch(()=>null)])
    mtimeMs=info?.mtimeMs?Math.round(info.mtimeMs):null
    return {layout:readLayout(JSON.parse(text)),corrupt:false,updatedAt:mtimeMs}
  }catch(error){
    const code=(error as NodeJS.ErrnoException)?.code
    if(code==='ENOENT') return {layout:null,corrupt:false,updatedAt:null}
    if(mtimeMs==null){
      const info=await stat(target).catch(()=>null)
      mtimeMs=info?.mtimeMs?Math.round(info.mtimeMs):null
    }
    return {layout:null,corrupt:true,updatedAt:mtimeMs,warning:'共享里程碑文件已损坏或版本不兼容，已回退为自动里程碑'}
  }
}

export async function sharedLayout(id:string):Promise<Layout|null>{
  return (await readSharedLayout(id)).layout
}

export async function readSharedRaw(id:string):Promise<string|null>{
  try{
    return await readFile(file(id),'utf8')
  }catch(error){
    if((error as NodeJS.ErrnoException)?.code==='ENOENT') return null
    throw error
  }
}

export async function restoreSharedRaw(id:string,raw:string,hooks?:PublishHooks){
  const target=file(id)
  await mkdir(location(),{recursive:true,mode:0o700})
  const tmp=`${target}.${process.pid}.${randomBytes(8).toString('hex')}.tmp`
  const doRename=hooks?.renameFn??rename
  const baseDelay=hooks?.retryDelayMs??25
  const maxRetries=hooks?.maxRetries??5
  let renamed=false
  try{
    await writeFile(tmp,raw,{mode:0o600})
    let lastError:unknown
    for(let attempt=0;attempt<maxRetries;attempt++){
      try{
        await doRename(tmp,target)
        renamed=true
        return
      }catch(error){
        lastError=error
        const code=(error as NodeJS.ErrnoException)?.code
        if(!code||!RETRYABLE_RENAME.has(code)||attempt===maxRetries-1) throw error
        await sleep(baseDelay*(1<<attempt))
      }
    }
    throw lastError
  }finally{
    if(!renamed) await rm(tmp,{force:true}).catch(()=>{})
  }
}

// 仅看板调用写入方法。MCP 只读完整快照，不访问 Orca 的私有存储。
// 注意：POSIX 权限位 0o700 / 0o600 仅在 Unix/macOS 生效；Windows NTFS 会忽略它们，访问控制由 Windows 用户目录 ACL 管理。
export async function publishLayout(id:string,layout:Layout|null,hooks?:PublishHooks){
  const target=file(id)
  if(!layout) return rm(target,{force:true})
  const normalized=readLayout(layout)
  // The private source index is panel-only, including references used for local sorting.
  normalized.order=normalized.order.filter(id=>!id.startsWith('link-'))
  await mkdir(location(),{recursive:true,mode:0o700})
  const tmp=`${target}.${process.pid}.${randomBytes(8).toString('hex')}.tmp`
  const doRename=hooks?.renameFn??rename
  const baseDelay=hooks?.retryDelayMs??25
  const maxRetries=hooks?.maxRetries??5
  let renamed=false
  try{
    await writeFile(tmp,JSON.stringify(normalized),{mode:0o600})
    let lastError:unknown
    for(let attempt=0;attempt<maxRetries;attempt++){
      try{
        await doRename(tmp,target)
        renamed=true
        return
      }catch(error){
        lastError=error
        const code=(error as NodeJS.ErrnoException)?.code
        if(!code||!RETRYABLE_RENAME.has(code)||attempt===maxRetries-1) throw error
        await sleep(baseDelay*(1<<attempt))
      }
    }
    throw lastError
  }finally{
    if(!renamed) await rm(tmp,{force:true}).catch(()=>{})
  }
}
