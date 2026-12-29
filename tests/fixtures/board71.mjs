// Synthetic Orca metadata. The reader, source store and panel are the production implementations.
import {collect} from '../../src/reader.ts'
import {makeStages} from '../../src/core.ts'
import {alerts} from '../../src/alerts.ts'
import {reviewLink, commitReviewedLink, changeLink, checkedChoices, lookupResult, storedLinks, saveOrganizedLayout, readStoredLayout} from '../../src/worker.ts'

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
    if(cmd==='agent')return {agents:state.agentRows||[]}
    if(cmd==='bot'&&sub==='list')return {bots}
    if(sub==='chats')return {chats:chats.filter((c,i)=>bots[c.botIndex??i].id===bot&&!c.absent)}
    if(sub==='item')return {items:items.filter(i=>i.owner.botId===bot)}
    if(sub==='worker-list')return {workers}
    if(sub==='dispatch-show')return {dispatch:state.details?.find(d=>d.task_id===args.at(-1))}
    if(sub==='task-list')return {tasks:workers.map((w,i)=>({id:w.taskId,run_id:w.runId,dispatch_id:w.dispatchId,
      display_name:state.taskNames?.[i]||'工作包 '+(i+1),status:i<completed?'success':'pending',created_at:'2026-12-19 08:00:00'}))}
    if(sub==='run-list')return {runs:[{id:'r',objective:'模拟交付'}]}
    if(sub==='gate-list')return {gates:state.gates||[]}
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
    return lookupResult(id,lookup,await discover(lookup,groupName))
  }
  const review=async change=>reviewLink(storage,project,{id,revision:(await storedLinks(storage,id)).revision,...change},[project],cliFn)
  const edit=async change=>change.review?commitReviewedLink(storage,project,{id,...change},[project],cliFn):changeLink(storage,project,{id,revision:(await storedLinks(storage,id)).revision,...change},
    async(lookup,groupName)=>checkedChoices(await discover(lookup,groupName)))
  return {project,state,tree,root,bots,chats,items,join,add,workers,cliFn,storage,map,board,edit,review,read,find,organize}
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
  }else if(project.id==='collaboration'){
    project.name='模拟 · 项目看板升级'
    const names=['统筹','开发','设计','产品','质量','文档']
    const jobs=['梳理下一阶段计划','优化多群识别','调整看板信息层级']
    const home=state.worktrees[1]
    home.agents=[]
    const now=Date.now()
    for(const [i,bot] of bots.entries()){
      bot.name=names[i]
      chats[i].title=i===5?'设计协作组':'主项目组'
      if(i<5)chats[i].repoId=project.id
      if(i<3)home.agents.push({...f.root,paneKey:'parent-'+i,orcaSessionId:chats[i].id,
        children:f.root.children.slice(0,2-i).map(c=>({...c,observedAt:now})),updatedAt:now})
    }
    chats.push({...chats[5],botIndex:5,title:'发布协作组',id:'bot-group-member-notes'})
    for(const [i,title] of [...jobs,'梳理验收清单','核对设计清单','验证兼容性','编写快速入门','补充常见问题','整理发版说明'].entries()){
      const row=f.add([0,1,2,0,3,4,5,5,5][i])
      row.title=title
      row.number=201+i
      row.createdAt=now-10*86400000
      row.updatedAt=now
      if(i<3)row.status='in_progress'
      else row.closedAt=now-([0,0,0,0,1,3,2,8,0][i])*86400000
      if(i===8)row.chat.id=chats[6].id
    }
  }else if(project.id==='acceptance'){
    project.name='模拟 · 本地验收与撤回'
    delete tree.botOwner
    state.worktrees[1].agents=[]
    state.taskNames=['梳理需求','评审界面','核对范围','验证导出功能','确认上线时段']
    state.gates=[{task_id:'t4',state:'pending',question:'请确认上线时段'}]
    state.layout={groups:state.taskNames.map((name,i)=>({id:'local-'+i,name,due:'',tasks:['t'+i],completed:i<4,accepted:i<3})),order:[]}
    for(const i of [3,4])tree.agents.push({paneKey:'review-'+i,orcaSessionId:'review-session-'+i,agentType:'codex',
      displayName:bots[i-3].name,botId:bots[i-3].id,parentPaneKey:i===4?'review-3':'',state:i===3?'idle':'waiting',taskId:'t'+i,updatedAt:Date.now()})
  }else if(['ended','unproven','disputed'].includes(project.id)){
    const mode=project.id
    project.name='模拟 · '+({ended:'已结束的独立执行',unproven:'已结束 · 缺少证据',disputed:'已结束 · 来源冲突'})[mode]
    project.remote=''
    tree.displayName='My Workspace'
    delete tree.botOwner
    state.worktrees[1].agents=[]
    bots.forEach((b,i)=>{
      b.name='成员 '+'ABCD'[i]
      chats[i].closed=true
    })
    // No live parent, terminal handle, task ID or Bot on the execution. The sole join is in dispatch-show.
    const owners=[2,0,3,2,1,3,0,1,3,1,2,0,1,2,0,3]
    f.expected=[]
    state.details=[]
    for(const [i,bot] of [...owners,null].entries()){
      const row={paneKey:'anon-pane-'+i,orcaSessionId:'anon-session-'+i,agentType:'codex',
        displayName:'执行 '+String(i+1).padStart(2,'0'),state:'done',updatedAt:f.root.updatedAt}
      tree.agents.push(row)
      f.expected.push({session:row.orcaSessionId,bot})
      if(bot===null)continue
      const w=workers[i]
      Object.assign(w,{terminalState:'released',workerState:'settled',dispatchStatus:'settled',
        projection:{workspace:{id:tree.worktreeId},host:{kind:'local'},outcome:'success'}})
      const detail={task_id:w.taskId,id:w.dispatchId,run_id:w.runId,assignee_orca_session_id:row.orcaSessionId,
        assignee_pane_key:'retired-pane-'+i,creator_orca_session_id:chats[bot].id}
      if(mode==='unproven')delete detail.creator_orca_session_id
      if(mode==='disputed')detail.assignee_pane_key='anon-pane-'+((i+1)%owners.length)
      state.details.push(detail)
    }
    // Independent permutations make ordinal, task order and list position unusable as evidence.
    tree.agents=[8,2,11,4,16,13,7,3,12,0,15,1,14,6,10,9,5].map(i=>tree.agents[i])
    state.agentRows=tree.agents.map(a=>({...a,worktreeId:tree.worktreeId})).reverse()
    state.details.reverse()
    workers.push(...workers.splice(0,5))
  }else if(['dispatch','executions','native'].includes(project.id)){
    const native=project.id==='native',original=project.id==='dispatch'
    project.name=original?'模拟 · 跨会话派发':native?'模拟 · 派发后的原生子级':'模拟 · 无直接身份的执行会话'
    delete tree.botOwner
    const home=state.worktrees[1]
    home.agents=[]
    state.details=[]
    state.agentRows=[]
    bots.forEach((b,i)=>{
      b.name=original?['调度','产品','技术','研发'][i]:'成员 '+String.fromCharCode(65+i)
      home.agents.push({paneKey:'seat-'+i,orcaSessionId:chats[i].id,agentType:'codex',state:'working'})
    })
    workers.forEach((w,i)=>{
      const index=(i*3+1)%bots.length
      const agent={paneKey:'executor-'+i,orcaSessionId:'exec-'+i,agentType:'codex',state:'working',
        displayName:'执行 '+(i+1),updatedAt:f.root.updatedAt}
      if(!native&&i<8)agent.parentPaneKey='seat-'+index
      if(original&&i<4)agent.botId=bots[index].id
      if(native){
        agent.subagentObservation='live'
        agent.children=Array.from({length:4},(_,k)=>({kind:'agent',id:'child-'+k,membership:'live',state:'working',
          observedAt:agent.updatedAt,model:k===1?'example-long-model':'example'}))
      }
      tree.agents.push(agent)
      state.agentRows.push({...agent,worktreeId:tree.worktreeId})
      w.dispatchStatus='dispatched'
      w.agentTerminalHandle='terminal-'+i
      state.details.push({task_id:w.taskId,id:w.dispatchId,run_id:w.runId,assignee_orca_session_id:agent.orcaSessionId,
        assignee_pane_key:'host-pane-'+i,creator_orca_session_id:chats[index].id})
    })
    if(!original)state.agentRows.push({...state.agentRows[0],paneKey:'previous-pane'})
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
