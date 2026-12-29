import {registerPanels} from '../../src/worker.ts'
import {fixture as branchFixture} from './board85-branches.mjs'

// Only the host boundary is synthetic. Never point an avatar read at a real
// profile, or a Git operation at the checkout used to run the test.
export function teamFixture(transport={}){
  const now=Date.now()
  const project='scope',space='scope::C:/PRIVATE/work/one',other='other::C:/PRIVATE/work/two'
  const bots=['one','two','three','four','outside'].map((id,i)=>({id,name:['甲','乙','同名','丁','同名'][i],
    agent:'codex',specialty:'PRIVATE-长期职责'}))
  const repos=[{id:project,displayName:'匿名甲',path:'C:/PRIVATE/work/one',kind:'folder',gitRemoteIdentity:{canonicalKey:'PRIVATE-remote'}},
    {id:'other',displayName:'匿名乙',path:'C:/PRIVATE/work/two',kind:'folder'}]
  const agent=(k,botId)=>({paneKey:'PRIVATE-pane-'+k,orcaSessionId:'PRIVATE-session-'+k,botId,state:'working',updatedAt:now,
    displayName:'PRIVATE-display',conversationName:'PRIVATE-conversation',address:'PRIVATE-address',agentType:'codex'})
  const root=agent('root','one'),first=agent('worker','two'),child=agent('child','three')
  first.subagentObservation='live'
  first.children=[{id:'native',kind:'agent',membership:'live',state:'working',observedAt:now,description:'PRIVATE-child',
    subagentObservation:'live',children:[{id:'inner',kind:'agent',membership:'live',state:'working',observedAt:now}]}]
  const tree={repoId:project,worktreeId:space,path:repos[0].path,displayName:'甲工作区',branch:'feature/sample',
    isMainWorktree:true,agents:[root,first,child],lastActivityAt:now}
  const worktrees=[tree,{repoId:'other',worktreeId:other,path:repos[1].path,agents:[agent('outside','outside')]}]
  const workers=[],tasks=[],details=[]
  for(const [i,[a,issuer]] of [[first,root],[child,first]].entries()){
    a.taskId='t'+i
    a.dispatchId='d'+i
    workers.push({runId:'r',dispatchId:a.dispatchId,taskId:a.taskId,resource:{worktreeId:space},
      paneKey:a.paneKey,orcaSessionId:a.orcaSessionId,dispatchStatus:'dispatched',
      projection:{role:i?'reviewer':'worker',host:{kind:'local'},attention:{requiresAction:false,reason:'PRIVATE-reason'}}})
    tasks.push({id:a.taskId,dispatch_id:a.dispatchId,run_id:'r',display_name:i?'独立复核':'开发页面',status:'running',
      result:'PRIVATE-result',created_at:now})
    details.push({id:a.dispatchId,task_id:a.taskId,run_id:'r',assignee_orca_session_id:a.orcaSessionId,
      creator_orca_session_id:issuer.orcaSessionId,creator_pane_key:issuer.paneKey,body:'PRIVATE-body'})
  }
  const chats=[{botId:'four',id:'bot-group-member-fixture',groupId:'PRIVATE-room',repoId:project,title:'PRIVATE-title'}]
  const items=[{uid:'PRIVATE-uid',number:11,owner:{botId:'two'},title:'交付界面',status:'done',repoId:project,closedAt:now,
    description:'PRIVATE-description',closeNote:'PRIVATE-note',links:[{kind:'dispatch',ref:'dispatch:d0'}]},
    {uid:'PRIVATE-new',number:12,owner:{botId:'four'},title:'可关联',status:'done',closedAt:now}]
  const cliFn=async(...args)=>{
    const bot=args[args.indexOf('--bot')+1]
    switch(args.slice(0,2).join(' ')){
      case 'repo list':return {repos}
      case 'project list':return {projects:[]}
      case 'worktree ps':return {worktrees}
      case 'agent list':return {agents:[]}
      case 'bot list':return {bots}
      case 'bot chats':return {chats:chats.filter(c=>c.botId===bot)}
      case 'bot item':return {items:items.filter(i=>i.owner.botId===bot)}
      case 'orchestration worker-list':return {workers}
      case 'orchestration dispatch-show':return {dispatch:details.find(d=>d.task_id===args.at(-1))}
      case 'orchestration task-list':return {tasks}
      case 'orchestration gate-list':return {gates:[{task_id:'t0',state:'pending',question:'PRIVATE-question'}]}
      case 'orchestration run-list':return {runs:[{id:'r',objective:'PRIVATE-objective'}]}
      default:throw Error('Unexpected CLI method '+args[1])
    }
  }
  const methods=new Map(),prefs=new Map()
  const storage={async keys(){return [...prefs.keys()]},async get(k){return prefs.get(k)},async set(k,v){prefs.set(k,v)},async delete(k){prefs.delete(k)}}
  const host={async call(method){
    if(method==='workspace.readContext')return {workspaceId:space}
    if(method==='workspace.list')return {workspaces:worktrees.map(w=>({id:w.worktreeId,path:w.path})),truncated:false}
    if(method==='agent.listSessions')return {sessions:[],truncated:false}
    throw Error('Unexpected host method')
  }}
  registerPanels({panels:{handle:(k,fn)=>methods.set(k,fn)},storage,host},cliFn,transport)
  const api=async(key,payload={})=>{
    if(key==='avatar')throw Error('Use only a dedicated temporary upload profile')
    return JSON.parse(JSON.stringify(await methods.get(key)(payload)))
  }
  const board=async()=>api('board',{id:project})
  return {api,board,project,space,bots,repos,tree,worktrees,items,chats,details,workers,tasks,first,root,child,prefs,cliFn}
}

export function combined(){
  const f=branchFixture(6,'scope'),gitReads=[]
  const input=teamFixture({
    branchRunner:f.run,
    async gitFn(w){
      gitReads.push(w.id)
      const tree=f.trees.find(t=>t.id===w.id)
      if(!tree?.git)throw Error('PRIVATE-status')
      return tree.git
    }
  })
  const {project,trees}=f
  Object.assign(input.repos[0],{path:project.path,kind:'git',gitRemoteIdentity:{canonicalKey:project.remote}})
  input.worktrees.splice(0,1,...trees.map((t,i)=>({
    repoId:project.id,worktreeId:t.id,path:t.path,displayName:t.name,isMainWorktree:t.main,
    branch:t.branch,status:t.state,lastActivityAt:t.updated,liveTerminalCount:t.terminals,
    agents:i===0?[input.root]:i===3?[input.first,input.child]:[]
  })))
  for(const w of input.workers)w.resource.worktreeId=trees[3].id
  return {input,f,gitReads}
}

// This models an explicit project appointment for the view contract only.
// The current host does not publish it and the production reader never guesses.
export async function appointedTeam(){
  const board=await combined().input.board()
  board.projectAppointments=[{projectId:board.project.id,botId:'one',lead:true,role:'范围与验收'}]
  return board
}
