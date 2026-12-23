import {createHash} from 'node:crypto'
import {homedir} from 'node:os'
import {join} from 'node:path'
import {readFile} from 'node:fs/promises'
import {writeFile,mkdir,rm,rename} from 'node:fs/promises'
import {readLayout,type Layout} from './core.ts'

const location=()=>join(homedir(),'.orca-project-board','shared')
function file(id:string){
  return join(location(),createHash('sha256').update(id).digest('hex')+'.json')
}

export async function sharedLayout(id:string):Promise<Layout|null>{
  try{
    return readLayout(JSON.parse(await readFile(file(id),'utf8')))
  }catch(error){
    if((error as NodeJS.ErrnoException).code==='ENOENT')return null
    throw error
  }
}

// 仅看板调用写入方法。MCP 只读完整快照，不访问 Orca 的私有存储。
export async function publishLayout(id:string,layout:Layout|null){
  const target=file(id)
  if(!layout)return rm(target,{force:true})
  await mkdir(location(),{recursive:true,mode:0o700})
  const tmp=target+'.tmp'
  await writeFile(tmp,JSON.stringify(layout),{mode:0o600})
  await rename(tmp,target)
}
