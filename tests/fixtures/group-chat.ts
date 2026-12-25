import {collect,type Row} from '../../src/reader.ts'

export function groupFixture(){
  const session='bot-group-member-private'
  const child={kind:'agent',id:'private-child',providerId:'private-provider',membership:'live',state:'working',
    model:'gpt-test',observedAt:100,description:'private',operation:{prompt:'private'},lastMessage:'private'}
  const root:Row={paneKey:'private-pane',orcaSessionId:session,agentType:'codex',state:'working',updatedAt:100,
    displayName:'private',conversationName:'private',taskTitle:'private',prompt:'private',lastAssistantMessage:'private',
    toolName:'private',toolInput:'private',subagentObservation:'live',children:[child,{...child,id:'private-second'}]}
  const home:Row={repoId:'home',workspaceKind:'folder-workspace',botHome:true,hostId:'local',
    worktreeId:'home::C:/private',path:'C:/private',displayName:'private',agents:[root]}
  const trees:Row[]=Array.from({length:6},(_,i)=>({repoId:'proj',workspaceKind:'git',hostId:'local',
    worktreeId:'proj::tree-'+i,bot:'同名',botOwner:{originChatSessionId:session,botId:'second-bot',installationId:'private'},
    liveTerminalCount:1,agents:[]}))
  const state:Row={truncated:false,installationId:'private',worktrees:[...trees,home]}
  const project={id:'proj',name:'测试',kind:'git',path:'C:/repo',remote:''}
  const read=(projectId=project.id)=>collect({...project,id:projectId},{
    gitFn:async()=>({base:'',upstream:'',changes:0,ahead:0,behind:0,localAhead:0,localBehind:0,dirtyFiles:[]}),
    cliFn:async(cmd,sub)=>{
      if(cmd==='worktree'&&sub==='ps')return state
      if(cmd==='agent'&&sub==='list')return {agents:[{paneKey:root.paneKey,orcaSessionId:session,title:'private'}]}
      if(cmd==='bot'&&sub==='list')return {bots:[{id:'first-bot',name:'甲'},{id:'second-bot',name:'乙'}]}
      if(sub==='worker-list') return {workers:[{dispatchId:'d',taskId:'t',runId:'r',orcaSessionId:session,resource:{worktreeId:'proj::gone'}}]}
      if(sub==='task-list')return {tasks:[{id:'t',run_id:'r',status:'working',display_name:'已有任务'}]}
      return {runs:[],gates:[],items:[]}
    }
  })
  return {child,root,home,trees,state,project,read}
}
