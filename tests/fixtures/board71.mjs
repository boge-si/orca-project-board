// Synthetic Orca metadata. The reader, source store and panel are the production implementations.
import {collect} from '../../src/reader.ts'
import {makeStages} from '../../src/core.ts'
import {alerts} from '../../src/alerts.ts'
import {changeLink, checkedChoices, storedLinks, saveOrganizedLayout, readStoredLayout} from '../../src/worker.ts'

export function fixture({room=false, size=6, id='paper', count=16, unlinked=5, tasks=49, completed=45}={}){
  const project={id,name:room?'模拟 · 联合设计':'模拟 · 发布协作',remote:'github.com/example/'+id,path:'/sample/'+id,kind:'folder'}
  const at=Date.UTC(2026,11,20,4)
  const bots=[],chats=[],items=[]
  function join(name){
    const i=bots.length
    bots.push({id:id+'-b'+i,name:name||['统筹','前端','数据','交互','质量','文档'][i]||'成员 '+i,agent:'codex'})
    chats.push({id:'bot-group-member-'+id+i,title:'DO_NOT_USE',lastAsked:'PRIVATE',lastActivityAt:at,
      ...(chats.length!==i?{botIndex:i}:{}),
      ...(room?{groupId:'room-'+id}:{})})
  }
  for(let i=0;i<size;i++)join()
  function add(i,linked=false){
    const n=items.length
    const row={uid:id+'-private-'+n,number:101+n,title:['整理范围与交付计划','核对入口与页面状态','联调数据接口','检查配色与布局','补齐测试样例','整理交付说明'][n%6]+' · '+(n+1),
      owner:{botId:bots[i].id},chat:{id:chats[i].id,title:'PRIVATE'},createdAt:at-86400000,updatedAt:at,status:'done',
      links:linked?[{kind:'dispatch',ref:'dispatch:d'+(n%tasks)}]:[]}
    items.push(row)
    return row
  }
  for(let i=0;i<count;i++)add(i<count-unlinked?0:(i+1)%size,i<count-unlinked)
  const root={orcaSessionId:chats[0].id,paneKey:'secret-pane',agentType:'codex',state:'working',updatedAt:at,
    subagentObservation:'live',children:['a','b'].map(id=>({kind:'agent',id,membership:'live',state:'working',observedAt:at,description:'PRIVATE'}))}
  const tree={repoId:id,worktreeId:id+'::local',path:project.path,displayName:'工作区',isMainWorktree:true,agents:[],
    botOwner:{botId:bots[0].id,originChatSessionId:chats[0].id,installationId:'local'}}
  const worktrees=[tree,{repoId:'home',worktreeId:'home::bot',botHome:true,workspaceKind:'folder-workspace',agents:[root]}]
  const workers=Array.from({length:tasks},(_,i)=>({dispatchId:'d'+i,taskId:'t'+i,runId:'r',resource:{worktreeId:tree.worktreeId}}))
  const state={worktrees,installationId:'local'}
  const cliFn=async(...args)=>{
    const [cmd,sub]=args, bot=args[args.indexOf('--bot')+1]
    if(cmd==='worktree')return state
    if(cmd==='project')return {projects:state.projects||[]}
    if(cmd==='agent')return {agents:[]}
    if(cmd==='bot'&&sub==='list')return {bots}
    if(sub==='chats')return {chats:chats.filter((c,i)=>bots[c.botIndex??i].id===bot&&!c.absent)}
    if(sub==='item')return {items:items.filter(i=>i.owner.botId===bot)}
    if(sub==='worker-list')return {workers}
    if(sub==='task-list')return {tasks:workers.map((w,i)=>({id:w.taskId,run_id:w.runId,dispatch_id:w.dispatchId,
      display_name:'工作包 '+(i+1),status:i<completed?'success':'pending',created_at:'2026-12-19 08:00:00'}))}
    if(sub==='run-list')return {runs:[{id:'r',objective:'模拟交付'}]}
    if(sub==='gate-list')return {gates:[]}
    throw Error('unexpected method')
  }
  const read=(keys=[],lookup,extra={})=>collect(project,{cliFn,links:{keys,lookup,...extra}})
  const map=new Map()
  const storage={async get(k){return map.get(k)},async set(k,v){map.set(k,v)},async delete(k){map.delete(k)}}
  const organize=({layout,expectedRevision})=>saveOrganizedLayout(storage,id,layout,expectedRevision)
  async function board(){
    const prefs=await storedLinks(storage,id)
    const b=await read(prefs.keys,undefined,prefs)
    const {layout}=await readStoredLayout(storage,id)
    const stages=makeStages(b.items,b.tasks,layout)
    return {...b,project,usage:[],layout,stages,alerts:alerts(b,stages),shared:false,linkRevision:prefs.revision}
  }
  async function discover(lookup,groupName){
    const prefs=await storedLinks(storage,id)
    return collect(project,{cliFn,links:{...prefs,lookup},groupName,lookupOnly:true})
  }
  async function find(lookup,groupName){
    const b=await discover(lookup,groupName)
    return {id,choices:b.choices,partial:b.choicesPartial,ambiguous:b.ambiguous}
  }
  const edit=async change=>changeLink(storage,project,{id,revision:(await storedLinks(storage,id)).revision,...change},
    async(lookup,groupName)=>checkedChoices(await discover(lookup,groupName)))
  return {project,state,tree,root,bots,chats,items,join,add,workers,cliFn,storage,map,board,edit,read,find,organize}
}

export function previewFixture(options){
  const f=fixture(options)
  const {project,tree,state,bots,chats,items,workers}=f
  if(project.id==='practice'){
    project.name='模拟 · 同一 Bot 两个群'
    delete tree.botOwner
    for(const [i,bot] of bots.entries()){
      chats[i].title='春季排期组'
      chats.push({...chats[i],botIndex:i,id:'bot-group-member-autumn-'+bot.id,title:'秋季排期组'})
    }
    f.arrive=()=>{
      if(items.length)return
      for(const [i,c] of chats.entries()){
        const row=f.add(c.botIndex??i)
        row.chat.id=c.id
        row.title=(c.botIndex==null?'春季工作':'秋季工作')+' · '+row.number
      }
    }
  }else if(project.id==='ambiguous'){
    project.name='模拟 · 重名与缺名'
    delete tree.botOwner
    chats[0].title='重名演练组'
    chats.push({...chats[0],botIndex:0,id:'bot-group-member-duplicate'})
    delete chats[1].title
  }else if(project.id==='blank'){
    project.name='模拟 · 全空首装'
    state.worktrees=[]
    for(const c of chats)c.title='入门练习组'
  }else if(project.id==='mixed'){
    project.name='模拟 · 混用项目冲突'
    workers.push({dispatchId:'foreign',taskId:'other-task',runId:'r',resource:{worktreeId:'other::gone'}})
    items[2].links=[{kind:'dispatch',ref:'foreign'}]
    items[4].links=[{kind:'dispatch',ref:'foreign'},{kind:'dispatch',ref:'d1'}]
  }
  return f
}
