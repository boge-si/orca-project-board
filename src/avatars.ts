import {createHash} from 'node:crypto'
import {lstat,readFile,readdir} from 'node:fs/promises'
import {homedir} from 'node:os'
import {join} from 'node:path'

// Leave room for base64 encoding and the host's 1 MiB JSON response envelope.
const MAX_AVATAR_BYTES=700*1024
const PNG_HEADER=Buffer.from('89504e470d0a1a0a0000000d49484452','hex')

export async function readBotAvatar(input:unknown,root=join(homedir(),'.orca','bots')){
  const botId=(input as {botId?:unknown}|null)?.botId
  if(typeof botId!=='string'||!botId.trim()) return null
  try{
    // Folder names and display names can change. Only bot.json identifies the owner.
    const dirs=await readdir(root,{withFileTypes:true})
    const matches=await Promise.all(dirs.filter(d=>d.isDirectory()).map(async d=>{
      const dir=join(root,d.name)
      const config=await readConfig(dir)
      return config?.id===botId?{dir,avatar:config.avatar}:null
    }))
    const owners=matches.filter(m=>m!==null)
    if(owners.length!==1) return null
    const {dir,avatar}=owners[0]
    if(typeof avatar!=='string'||!/^upload:[0-9a-f]{16}$/.test(avatar)) return null
    const png=await localFile(join(dir,'avatar.png'),MAX_AVATAR_BYTES)
    if(!png||!isAvatarPng(png)) return null
    const hash=createHash('sha256').update(png).digest('hex')
    if(avatar!=='upload:'+hash.slice(0,16)) return null
    return 'data:image/png;base64,'+png.toString('base64')
  }catch{
    return null
  }
}

// Orca's uploaded PNGs contain only image chunks. Never forward embedded notes or EXIF.
function isAvatarPng(png:Buffer){
  if(!png.subarray(0,PNG_HEADER.length).equals(PNG_HEADER)) return false
  let hasImage=false
  for(let i=8;i+12<=png.length;){
    const type=png.toString('latin1',i+4,i+8)
    const size=png.readUInt32BE(i)
    i+=size+12
    if(type==='IEND') return hasImage&&size===0&&i===png.length
    if(type==='IDAT') hasImage=true
    else if(!['IHDR','PLTE','tRNS','sRGB','gAMA','cHRM','pHYs'].includes(type)) return false
  }
  return false
}

async function readConfig(dir:string){
  try{
    const raw=await localFile(join(dir,'bot.json'),64*1024)
    return raw?JSON.parse(raw.toString('utf8')):null
  }catch{
    return null
  }
}

async function localFile(path:string,maxBytes:number){
  const info=await lstat(path)
  return info.isFile()&&info.size<=maxBytes?readFile(path):null
}
