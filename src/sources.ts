import {createHash} from 'node:crypto'
import {isActiveStatus,sameRemote,type Assignment,type BotInfo,type Item,type Project} from './core.ts'

export const groupSession=(id:string)=>/^bot-group-member-[\w-]+$/.test(id)
export const observedId=(...keys:string[])=>'observed-'+createHash('sha256').update(JSON.stringify(keys)).digest('hex').slice(0,24)
const sourceKey=(type:string,...parts:string[])=>observedId(...parts).replace('observed-',type+'-')

export type LinkRequest={
  keys:string[]; hidden?:string[]; lookup?:string
  others?:Map<string,Set<string>>; peers?:Project[]; unavailable?:boolean; othersPartial?:boolean
}
export type LinkOption={
  key:string;label:string;updated:number;count:number
  scope?:string; number?:number; examples?:number[]; size?:number; unavailable?:boolean; roster?:string[]; records?:string[]; disabled?:boolean; disabledReason?:string
}
export type ItemSource={
  entry:Item;bot:string;uid:string;session:string;unscoped:boolean;projects:string[]
}
export type Member={
  session:string;botId:string;updated:number;closed:boolean
  room:string; projects:string[]; roomProjects:string[]; evidenceOnly?:boolean
  titleMatch?:'yes'|'no'|'missing'
}
export type TreeEvidence={
  id:string; project:string; home:boolean
  sessions:{session:string;bot:string;origin:boolean;invalid:boolean}[]
  itemUids:string[]
}
type Input={
  project:Project; trees:TreeEvidence[]; complete:boolean; partial:boolean; bots:BotInfo[]
  request?:LinkRequest; members:Map<string,Member|null>; assignments:Assignment[]; sources:ItemSource[]
  recordKey?:(bot:string,uid:string)=>string
}

function addScope(scopes:Map<string,Set<string>>,key:string,id:string){
  if(!key||!id)return
  if(!scopes.has(key))scopes.set(key,new Set())
  scopes.get(key)!.add(id)
}

// Save the existing project-salted keys. A different project's choices can be
// checked without copying raw identities or another project's settings.
function claimed(request:LinkRequest|undefined,type:string,...parts:string[]){
  for(const [id,keys] of request?.others||[]){
    if(keys.has(sourceKey(type,id,...parts)))return true
  }
  return false
}

function classifyItems({project,trees,request,assignments,sources}:Input){
  const workspaces=new Map(trees.map(t=>[t.id,t.home?'':t.project]))
  const dispatches=new Map<string,Set<string>>(), attached=new Map<string,Set<string>>()
  for(const d of assignments){
    const id=workspaces.get(d.space)??(d.space.includes('::')?d.space.split('::')[0]:'')
    addScope(dispatches,d.id,id)
  }
  for(const t of trees)for(const uid of t.itemUids)addScope(attached,uid,t.project)
  const records=new Map<string,ItemSource>(), conflicts=new Set<string>()
  const numbers=new Map<string,string>()
  for(const s of sources){
    const key=s.uid?sourceKey('item',project.id,s.bot,s.uid):s.entry.id
    const sameNumber=numbers.get(s.entry.id)
    if(sameNumber&&sameNumber!==key){conflicts.add(key);conflicts.add(sameNumber)}
    numbers.set(s.entry.id,key)
    const prev=records.get(key)
    if(prev&&(prev.entry.number!==s.entry.number||prev.session!==s.session||
      JSON.stringify([prev.projects,prev.entry.dispatches,prev.entry.urls,prev.unscoped])!==
      JSON.stringify([s.projects,s.entry.dispatches,s.entry.urls,s.unscoped])))conflicts.add(key)
    if(!prev||(prev.entry.updated||0)<(s.entry.updated||0))records.set(key,s)
  }
  const peers=request?.peers?.length?request.peers:[project]
  return [...records].map(([key,s])=>{
    const ids=new Set([...s.projects,...attached.get(s.uid)||[]])
    for(const ref of s.entry.dispatches)for(const id of dispatches.get(ref)||[])ids.add(id)
    for(const url of s.entry.urls)for(const p of peers)if(sameRemote(url,p))ids.add(p.id)
    const foreign=[...ids].some(id=>id!==project.id)||!!(s.uid&&claimed(request,'item',s.bot,s.uid))
    const conflict=conflicts.has(key)||(foreign&&ids.has(project.id))
    const exact=!request?.unavailable&&!conflict&&!foreign&&ids.has(project.id)
    const unscoped=!request?.unavailable&&!conflict&&!foreign&&!ids.size&&s.unscoped&&!!s.uid&&Number.isSafeInteger(s.entry.number)&&s.entry.number>0
    const reason=s.projects.length?'事项项目标识':attached.has(s.uid)?'工作树事项标识':
      s.entry.dispatches.some(d=>dispatches.get(d)?.has(project.id))?'派发工作区':'仓库链接'
    return {...s,key,exact,unscoped,foreign,conflict,reason}
  })
}

type Records=ReturnType<typeof classifyItems>
type Seat=Member&{key:string;label:string;direct:string;listed:boolean;blocked:boolean;mixed:boolean;claimedElsewhere:boolean;records:Records}
type Room={key:string;seats:Seat[];projects:Set<string>;mixed:boolean}

function sessionIndex(input:Input,records:Records){
  const {members,trees,request,project,bots}=input
  const names=new Map(bots.map(b=>[b.id,b.name]))
  const seats=new Map<string,Seat>(),rooms=new Map<string,Room>()
  const excluded=new Set<string>()
  function seatFor(session:string,bot:string){
    const previous=seats.get(session)
    if(previous)return previous
    const listed=members.get(session)
    const botId=listed?.botId||bot
    const member:Seat={session,botId,updated:0,closed:false,projects:[],roomProjects:[],room:'',...listed,
      key:sourceKey('member',project.id,botId,session),
      label:(names.get(botId)||'群成员')+' · 成员 '+observedId(session).slice(-6),
      listed:!!listed,direct:'',blocked:false,mixed:false,claimedElsewhere:false,records:[]}
    seats.set(session,member)
    return member
  }
  for(const [session,m] of members){
    if(m)seatFor(session,m.botId)
    else excluded.add(session)
  }
  for(const tree of trees)for(const evidence of tree.sessions){
    const {session,bot,origin,invalid}=evidence
    if(!origin&&tree.home)continue
    if(invalid||tree.project!==project.id||!tree.id){excluded.add(session);continue}
    const seat=seatFor(session,bot)
    if(bot&&seat.botId!==bot)excluded.add(session)
    if(!origin||!seat.direct)seat.direct=origin?'工作树来源':'项目工作区'
  }
  for(const tree of trees)for(const {session,bot} of tree.sessions){
    if(bot&&seats.has(session)&&seats.get(session)!.botId!==bot)excluded.add(session)
  }
  for(const r of records){
    if(!groupSession(r.session))continue
    const seat=r.exact?seatFor(r.session,r.bot):seats.get(r.session)
    if(seat&&seat.botId!==r.bot)excluded.add(r.session)
    if(seat)seat.records.push(r)
  }
  for(const seat of seats.values()){
    seat.blocked=excluded.has(seat.session)||!input.complete||seat.projects.some(p=>p!==project.id)
    seat.claimedElsewhere=claimed(request,'member',seat.botId,seat.session)||!!(seat.room&&claimed(request,'room',seat.room))
    seat.mixed=seat.records.some(r=>r.foreign||r.conflict)||seat.claimedElsewhere
    if(!seat.room)continue
    let room=rooms.get(seat.room)
    if(!room){
      room={key:sourceKey('room',project.id,seat.room),seats:[],projects:new Set(),mixed:false}
      rooms.set(seat.room,room)
    }
    room.seats.push(seat)
    for(const p of seat.roomProjects)room.projects.add(p)
    if(seat.blocked||seat.mixed)room.mixed=true
  }
  for(const room of rooms.values()){
    if([...room.projects].some(p=>p!==project.id))room.mixed=true
    if(room.mixed)for(const s of room.seats){
      s.mixed=true
      if(room.projects.size&&!room.projects.has(project.id))s.blocked=true
    }
  }
  return {seats,rooms,excluded}
}

function option(key:string,label:string,scope:string,seats:Seat[]):LinkOption{
  return {key,label,scope,updated:Math.max(0,...seats.map(s=>s.updated)),count:0,examples:[]}
}

// Count only after resolving overlapping item, member and room links. Automatic
// and manual cards for the same scope share the same uncovered records.
function gapSummary(){
  const counts=new Map<string,{count:number;examples:number[]}>()
  function add(key:string,number:number){
    const row=counts.get(key)??{count:0,examples:[]}
    row.count++
    if(row.examples.length<4)row.examples.push(number)
    counts.set(key,row)
  }
  function apply(o:LinkOption){
    if(!o.examples)return o
    const summary=counts.get(o.key.replace(/^auto-/,''))
    return summary?{...o,...summary}:o
  }
  return {add,apply}
}

// Use the complete roster, including closed, linked and out-of-project seats.
// Filtering the displayed choices must never resolve an ambiguous identity.
function reviewRoster(members:Map<string,Member|null>,lookup?:string){
  const byBot=new Map<string,Member[]>(),rooms=new Set<string>(),blocked=new Map<string,string>()
  let ambiguous=false
  if(lookup!=='members'&&lookup!=='group')return {blocked,ambiguous}
  for(const m of members.values()){
    if(!m)continue
    if(!byBot.has(m.botId))byBot.set(m.botId,[])
    byBot.get(m.botId)!.push(m)
    if(m.titleMatch==='yes')rooms.add(m.room)
  }
  for(const [bot,rows] of byBot){
    const missing=rows.some(m=>m.titleMatch==='missing')
    if(lookup==='members'){
      if(rows.length>1)blocked.set(bot,'同一 Bot 有多个会话')
      else if(missing)blocked.set(bot,'缺少群名')
    }else{
      const matches=rows.filter(m=>m.titleMatch==='yes').length
      if(matches>1||(matches&&missing))ambiguous=true
    }
  }
  return {blocked,ambiguous:ambiguous||rooms.size>1}
}

export function resolveSources(input:Input){
  const {project,request,partial,complete}=input
  const records=classifyItems(input)
  const automatic:Item[]=[], additions:Item[]=[]
  const selectedMembers=new Map<string,Member>(), work=new Map<string,string[]>()
  const options=new Map<string,LinkOption>(), choices=new Set<string>()
  const autoLinks:LinkOption[]=[], suppressed=new Map<string,LinkOption>()
  const selected=new Set(request?.keys),hidden=new Set(request?.hidden)
  const lookup=request?.lookup
  const review=reviewRoster(input.members,lookup)
  const conflicts=records.filter(r=>r.conflict).length
  const {seats,rooms,excluded}=sessionIndex(input,records)
  const full=new Map<string,Set<string>>(), participants=new Set<string>()
  const itemSources:Record<string,string>={}
  const itemOwners:Record<string,string>={},recordKeys:Record<string,string>={}
  const sessionItems=new Map<string,Set<string>>()
  const visible=new Map<string,{bot:string;title:string;number:number}>()
  const targets=new Map<string,string[]>()
  const memberSources=new Map<string,Set<string>>()
  const byNumber=new Set(records.filter(r=>String(r.entry.number)===lookup&&
    (r.unscoped||(r.exact&&!hidden.has('auto-'+r.key)))).map(r=>r.session))
  const gaps=gapSummary()
  let pending=0, mixed=0, gap=0
  function auto(o:LinkOption){
    if(hidden.has(o.key)){suppressed.set(o.key,o);return false}
    if(request)autoLinks.push(o)
    return true
  }
  function include(seat:Seat,broad:boolean,source:string){
    addScope(memberSources,seat.session,source)
    selectedMembers.set(seat.session,seat)
    if(broad)addScope(full,seat.session,source)
  }
  if(request)for(const [id,room] of rooms){
    if(room.mixed||partial)continue
    const o=option(room.key,'群 '+observedId(id).slice(-6),'整群 · 含后续新成员与未归属事项',room.seats)
    o.size=room.seats.filter(s=>!s.closed).length
    o.roster=room.seats.map(s=>s.label)
    targets.set(room.key,room.seats.map(s=>s.botId))
    if(room.seats.some(s=>review.blocked.has(s.botId)))o.disabled=true
    options.set(o.key,o)
    const inferred=room.projects.has(project.id)&&auto({...o,key:'auto-'+o.key,scope:'群项目标识 · 含新增成员和未归属事项'})
    if(inferred||selected.has(o.key)){
      for(const seat of room.seats){
        if(inferred)include(seat,true,'群项目标识')
        if(selected.has(o.key))include(seat,true,'手动确认整群')
      }
    }else if(lookup==='members'||room.seats.some(s=>byNumber.has(s.session)))choices.add(o.key)
  }
  if(request)for(const seat of seats.values()){
    if(seat.blocked)continue
    if(seat.mixed){mixed++;continue}
    const o=option(seat.key,seat.label,'仅本成员会话 · 含后续未归属事项',[seat])
    targets.set(seat.key,[seat.botId])
    const scoped=seat.projects.includes(project.id)
    if((scoped||seat.direct)&&auto({...o,key:'auto-'+o.key,scope:scoped?'成员项目标识 · 含未归属事项':seat.direct+' · 仅主子会话'})){
      include(seat,scoped,scoped?'成员项目标识':seat.direct)
    }
    if(!seat.listed)continue
    options.set(o.key,o)
    if(selected.has(o.key))include(seat,true,'手动确认成员')
    if(!full.has(seat.session)){
      pending++
      if(selectedMembers.has(seat.session))o.scope='主子会话已自动显示 · 勾选只补充历史及后续未归属事项'
      const reason=review.blocked.get(seat.botId)
      if(reason){o.disabled=true;o.disabledReason=reason}
      const matched=lookup==='group'&&seat.titleMatch==='yes'&&!review.ambiguous
      if(matched||lookup==='members'||byNumber.has(seat.session))choices.add(o.key)
    }
  }
  for(const r of records){
    const {entry,session,key,bot}=r
    const seat=seats.get(session)
    const workItem={bot,title:entry.title,number:entry.number}
    // Keep an exact item-to-session join for the panel. A Bot may have other chats in this project.
    const show=(id:string)=>{
      visible.set(key,workItem)
      if(request&&bot){
        itemOwners[id]=bot
        if(r.uid&&input.recordKey)recordKeys[id]=input.recordKey(bot,r.uid)
      }
      if(request&&seat&&seat.botId===bot&&!seat.blocked)addScope(sessionItems,session,id)
    }
    targets.set(key,[bot])
    const item:LinkOption={key,label:(seat&&!seat.blocked?seat.label:entry.owner)+' · 事项 #'+entry.number,updated:entry.updated||entry.created,count:1,scope:'仅该事项'}
    if(r.exact){
      if(r.uid&&selected.has(key))options.set(key,{...item,scope:'仅该事项 · 另有自动依据'})
      if(!request||!r.uid||auto({...item,key:'auto-'+key,number:entry.number,scope:r.reason+' · 仅该事项'})){
        const id=r.uid?sourceKey('record','record',project.id,bot,r.uid):entry.id
        show(id)
        automatic.push({...entry,id,projectId:project.id})
        itemSources[id]=r.reason+(selected.has(key)?'、手动确认事项':'')
        if(seat&&!seat.blocked&&seat.botId===bot)participants.add(session)
      }else if(selected.has(key)){
        show('link-'+key)
        additions.push({...entry,id:'link-'+key,detail:''})
        itemSources['link-'+key]='手动确认事项'
      }
      continue
    }
    if(!request||!r.unscoped||!complete||excluded.has(session)||seat?.blocked||seat?.claimedElsewhere)continue
    options.set(key,item)
    if(String(entry.number)===lookup)choices.add(key)
    if(!selected.has(key)&&!full.has(session)){
      if(seat){
        gap++
        gaps.add(seat.key,entry.number)
        const room=rooms.get(seat.room)
        if(room)gaps.add(room.key,entry.number)
      }
      continue
    }
    show('link-'+key)
    additions.push({...entry,id:'link-'+key,detail:''})
    if(seat){
      const room=rooms.get(seat.room)
      for(const k of [key,seat.key,room?.key]){
        const option=k&&selected.has(k)?options.get(k):undefined
        if(option)(option.records??=[]).push(entry.title)
      }
    }
    const scopes=[...full.get(session)||[]]
    if(selected.has(key))scopes.push('手动确认事项')
    itemSources['link-'+key]=scopes.join('、')
    if(full.has(session)&&isActiveStatus(entry.state))
      work.set(session,[...(work.get(session)||[]),'#'+entry.number+' '+entry.title])
  }
  // A single project dispatch proves participation, not live state or ownership of sibling items.
  if(request)for(const session of participants){
    if(!selectedMembers.has(session)){
      selectedMembers.set(session,{...seats.get(session)!,evidenceOnly:true,updated:0})
      addScope(memberSources,session,'项目事项 · 仅记录参与')
    }
  }
  const missing=(key:string):LinkOption=>({key,label:'来源待核实 · '+key.slice(-6),updated:0,count:0,unavailable:true})
  const links=[...selected].map(k=>gaps.apply(options.get(k)||missing(k)))
  const coverage={members:selectedMembers.size,followed:full.size,pending,gap,mixed,conflicts,
    rooms:rooms.size,partial,blocked:excluded.size}
  const agentItems=Object.fromEntries([...sessionItems].filter(([session])=>selectedMembers.has(session))
    .map(([session,ids])=>[observedId(session),[...ids]]))
  const agentSources=Object.fromEntries([...memberSources].map(([id,labels])=>[observedId(id),[...labels].join('、')]))
  // Identity is useful even when this parent isn't a visible project row. It never widens coverage.
  const eligibleOwners=new Map([...seats].filter(([,s])=>!s.blocked&&!s.mixed&&s.botId).map(([id,s])=>[id,s.botId]))
  return {automatic,additions,selectedMembers,eligibleOwners,visible,targets,work,links,itemSources,itemOwners,recordKeys,agentSources,agentItems,choices:[...choices].map(k=>gaps.apply(options.get(k)!))
      .sort((a,b)=>Number(b.key.startsWith('item-'))-Number(a.key.startsWith('item-'))),
    autoLinks:autoLinks.map(gaps.apply),hiddenLinks:[...hidden].map(k=>gaps.apply(suppressed.get(k)||missing(k))),coverage,ambiguous:review.ambiguous,
    missing:links.some(l=>l.unavailable)}
}
