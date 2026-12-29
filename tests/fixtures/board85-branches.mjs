// Anonymous transport fixture. No request leaves this process.
import {readBranches} from '../../src/board85-branches.ts'

const repo='example/board'
const sha=n=>n.toString(16).padStart(8,'0').repeat(5)
const page=nodes=>({pageInfo:{hasNextPage:false},nodes})
const ref=(name,oid)=>({name,target:{oid}})
export function agent(tree,extra={}){
  return {id:'agent::/PRIVATE/one',workspace:tree.id,name:'PRIVATE_SESSION_TITLE',job:'PRIVATE_JOB',
    session:'PRIVATE_SESSION_ID',state:'working',updated:100,botId:'team',...extra}
}

export function fixture(size=6,projectId='example'){
  const project={id:projectId,name:'示例',path:'/PRIVATE/root',kind:'git',remote:'github.com/'+repo}
  const trees=Array.from({length:size},(_,i)=>{
    const path=i?'/PRIVATE/tree-'+i:project.path
    return {id:project.id+'::'+path,path,name:i?'工作树 '+i:'主目录',parent:'',branch:['main','feat/one','done','doing','dirty','local'][i]||'topic-'+i,
      main:!i,terminals:0,state:'inactive',updated:Date.now(),bot:'PRIVATE_OWNER',
      git:{changes:i===4?2:0,dirtyFiles:i===4?['src/file.ts','README.md']:[],head:sha(i+1),base:'main',
        upstream:'',ahead:null,behind:null,localAhead:i===2?0:i?1:null,localBehind:i===2?2:i===4?1:i?0:null}}
  })
  const modules=Object.fromEntries(['worktrees','agents','bots','orchestration','git'].map(key=>[key,{ok:true}]))
  const board={trees,modules,bots:[{id:'team',name:'设计台'},{id:'worker',name:'验收员'}],tasks:[],dispatchCount:0,
    agents:size>3?[agent(trees[3]),agent(trees[2],{id:'history',state:'done',dispatchId:'PRIVATE_DISPATCH'})]:[]}
  const heads=trees.slice(0,5).map(t=>ref(t.branch,t.git.head))
  function pr(i,state){
    const {branch,git}=trees[i]
    return {number:70+i,state,headRefName:branch,headRefOid:git.head,headRepository:{nameWithOwner:repo},
      baseRefName:'main',baseRefOid:trees[0].git.head,isDraft:false,mergeable:'MERGEABLE',mergeStateStatus:'CLEAN',
      reviewDecision:'APPROVED',commits:{nodes:[{commit:{oid:git.head,statusCheckRollup:{state:'SUCCESS',
        contexts:{totalCount:1,nodes:[{__typename:'CheckRun',status:'COMPLETED',conclusion:'SUCCESS'}]}}}}]}}
  }
  const remote={nameWithOwner:repo,defaultBranchRef:heads[0],refs:page([...heads,ref('remote-only',sha(501))]),
    open:{...page([pr(1,'OPEN')]),totalCount:1},past:page([pr(2,'MERGED')])}
  const options={origin:'git@github.com:'+repo+'.git',offline:false,subject:'更新面板',locked:'',mismatch:'',malformed:false}
  const tracked=new Map(heads.map(h=>[h.name,h.target.oid]))
  const calls=[]
  const run=async(program,args)=>{
    calls.push([program,...args])
    if(program==='gh'){
      if(options.offline)throw Error('PRIVATE_OFFLINE')
      return options.malformed?'PRIVATE_BAD_JSON':JSON.stringify({data:{repository:remote}})
    }
    if(args.includes('remote'))return options.origin
    if(args.includes('worktree'))return trees.map(t=>[
      'worktree '+t.path,'HEAD '+(t.branch===options.mismatch?sha(999):t.git?.head),'branch refs/heads/'+t.branch,
      ...(t.branch===options.locked?['locked PRIVATE_REASON']:[])
    ].join('\n')).join('\n\n')+'\n\n'
    if(args.includes('for-each-ref'))return [
      ...trees.map(t=>['refs/heads/'+t.branch,t.git?.head]),
      ...[...tracked].map(([name,id])=>['refs/remotes/origin/'+name,id])
    ].map(([name,id])=>[name,id,'1766000000','',options.subject].join('\0')).join('\n')
    throw Error('unexpected transport')
  }
  return {project,board,trees,calls,run,options,remote,tracked,read:()=>readBranches(project,board,run)}
}
