import {createHash} from 'node:crypto'
import {lstat,readFile,readdir} from 'node:fs/promises'
import {homedir} from 'node:os'
import {isAbsolute,join,resolve} from 'node:path'
import {crc32} from 'node:zlib'

const MAX_BYTES=2*1024*1024
// Whole base64 groups, comfortably below Orca's 1 MiB JSON limit per reply.
const PART_BYTES=480*1024
const PNG_HEADER=Buffer.from('89504e470d0a1a0a0000000d49484452','hex')
type Owner={id:string;dir:string;avatar:unknown}
type Request={botId?:unknown;part?:unknown;version?:unknown;known?:unknown}

export function createAvatarReader(homes:string[],root=join(homedir(),'.orca','bots')){
  // A new board read replaces this index. The panel never supplies a filesystem path.
  let index:ReturnType<typeof indexOwners>|undefined
  return async(input:unknown)=>{
    const {botId,part=0,version,known}=(input??{}) as Request
    if(typeof botId!=='string'||!botId.trim()||typeof part!=='number'||!Number.isInteger(part)||
      part<0||part>=Math.ceil(MAX_BYTES/PART_BYTES))return {reason:'request'}
    try{
      const {owners,incomplete}=await (index??=indexOwners(homes,root))
      const matches=owners.filter(o=>o.id===botId)
      if(!matches.length)return {reason:incomplete?'config':'home'}
      if(matches.length>1)return {reason:'ambiguous'}
      const {dir,avatar}=matches[0]
      if(avatar==null||avatar==='')return {reason:'default'}
      if(typeof avatar!=='string'||!/^upload:[0-9a-f]{16}$/.test(avatar))return {reason:'source'}
      const revision=avatar.slice(7)
      if(part&&version!==revision)return {reason:'changed'}
      const path=join(dir,'avatar.png')
      const info=await lstat(path)
      if(!info.isFile())return {reason:'file'}
      if(info.size>MAX_BYTES)return {reason:'size'}
      const png=await readFile(path)
      if(png.length>MAX_BYTES)return {reason:'size'}
      if(createHash('sha256').update(png).digest('hex').slice(0,16)!==revision)return {reason:'changed'}
      if(!part&&known===revision)return {unchanged:true,version:revision}
      const clean=imageOnly(png)
      if(!clean)return {reason:'format'}
      const parts=Math.ceil(clean.length/PART_BYTES)
      if(part>=parts)return {reason:'request'}
      return {version:revision,parts,data:clean.subarray(part*PART_BYTES,(part+1)*PART_BYTES).toString('base64')}
    }catch(e){
      return {reason:(e as NodeJS.ErrnoException).code==='ENOENT'?'missing':'access'}
    }
  }
}

async function indexOwners(homes:string[],root:string){
  const dirs=new Set(homes.filter(isAbsolute).map(d=>resolve(d)))
  // Older hosts may not mark bot homes. Never mix a discovered profile with a different default profile.
  if(!dirs.size){
    const entries=await readdir(root,{withFileTypes:true}).catch(()=>null)
    if(!entries)return {owners:[],incomplete:true}
    for(const entry of entries)if(entry.isDirectory())dirs.add(join(root,entry.name))
  }
  const owners:Owner[]=[]
  let incomplete=false
  for(const dir of dirs){
    try{
      if(!(await lstat(dir)).isDirectory()){incomplete=true;continue}
      const path=join(dir,'bot.json')
      const info=await lstat(path)
      if(!info.isFile()||info.size>64*1024){incomplete=true;continue}
      const config=JSON.parse((await readFile(path,'utf8')).replace(/^\uFEFF/,''))
      if(typeof config?.id==='string')owners.push({dir,id:config.id,avatar:config.avatar})
      else incomplete=true
    }catch{incomplete=true}
  }
  return {owners,incomplete}
}

// Verify the original upload first. Send only the chunks needed for the pixels,
// never text, EXIF, profiles or other private ancillary metadata.
function imageOnly(png:Buffer){
  if(!png.subarray(0,PNG_HEADER.length).equals(PNG_HEADER))return null
  const chunks=[png.subarray(0,8)]
  let hasImage=false
  for(let i=8;i+12<=png.length;){
    const size=png.readUInt32BE(i),end=i+size+12
    if(end>png.length||crc32(png.subarray(i+4,end-4))!==png.readUInt32BE(end-4))return null
    const type=png.toString('latin1',i+4,i+8)
    if(type==='IHDR'){
      if(i!==8||size!==13)return null
      const width=png.readUInt32BE(i+8),height=png.readUInt32BE(i+12)
      if(!width||width!==height||width>2000)return null
    }
    if(type==='IDAT')hasImage=true
    if(['IHDR','PLTE','tRNS','IDAT','IEND'].includes(type))chunks.push(png.subarray(i,end))
    else if(!/^[a-z][a-zA-Z]{3}$/.test(type))return null
    if(type==='IEND')return hasImage&&size===0&&end===png.length?Buffer.concat(chunks):null
    i=end
  }
  return null
}
