// Closed, in-memory transport. Never load child_process or resolve a real repository.
import {createHash} from 'node:crypto'

const digest=s=>createHash('sha256').update(s).digest('hex')
const pin='206befe6e671d19b21d0f4d8e19fbcd5cb1bc79d80e2010a4d84176048e16965'
const format='--format=%(refname)%00%(objectname)%00%(committerdate:unix)%00%(symref)%00%(subject)'
const repository='qa85-only/red-sample'
const matches=(a,b)=>a.length===b.length&&a.every((x,i)=>x===b[i])
const status=['status','--porcelain=v2','--branch','-z','--untracked-files=normal']
const compare=['rev-list','--left-right','--count','refs/heads/main...HEAD','--']
const flags=['-c','core.quotePath=false']
const reads={
  refs:['for-each-ref',format,'refs/heads','refs/remotes/origin'],
  worktrees:['worktree','list','--porcelain'],
  origin:['remote','get-url','origin']
}
const head=t=>['base','desk','gone'].includes(t.displayName)?'1'.repeat(40):
  ({ahead:'2',behind:'3',lab:'4',dust:'5',blank:'6',local:'7',merged:'8'}[t.displayName]||'9').repeat(40)

// 798ddca put -c after -C on all three reads. The final R1 specification omits it.
// Select only one spelling for the whole run, even when a negative test tries the other.
export function gitBridge(data,fail,calls,reject,profile='r1'){
  if(!['m1','r1'].includes(profile))throw Error('git profile')
  const {repos,trees}=data
  let queried=false
  // Preserve the first-run porcelain stream unless the dedicated PR controls
  // also provide real distinctions between the synthetic branch heads.
  const oid=t=>data.remote?head(t):'1'.repeat(40)
  const records=trees.map(t=>({tree:t,local:['--no-optional-locks','-C',t.path]}))
  const commands=repos.flatMap(repo=>Object.entries(reads).map(([op,tail])=>{
    const prefix=['--no-optional-locks'],dir=['-C',repo.path]
    const argv=profile==='m1'?[...prefix,...dir,...flags,...tail]:[...prefix,...dir,...tail]
    return {repo,op,argv}
  }))
  function read(op){
    calls.push('git '+op)
    if(fail.has('git')||fail.has('git '+op))throw Error('SECRET85_GIT')
  }
  function git(args){
    const row=records.find(r=>matches(args.slice(0,3),r.local))
    if(row&&matches(args.slice(3),status)){
      read('status')
      const t=row.tree
      if(data.status85)return data.status85
      return '# branch.oid '+oid(t)+'\0# branch.head '+t.branch+'\0'+
        (t.displayName==='ahead'?'# branch.upstream origin/topic/ahead\0# branch.ab +0 -0\0':'')+
        (t.displayName==='dust'?'? SECRET85_FILENAME\0':'')
    }
    if(row&&!row.tree.isMainWorktree&&matches(args.slice(3),compare)){
      read('rev-list')
      const key=row.tree.displayName
      if(key==='blank')throw Error('SECRET85_GIT')
      return ({desk:'0\t0',lab:'0\t2',ahead:'0\t3',behind:'9\t0',gone:'0\t0',merged:'1\t0'})[key]||'1\t1'
    }
    const match=commands.find(r=>matches(args,r.argv))
    if(!match)return reject('git argv')
    const {repo,op}=match
    read(op)
    const local=trees.filter(t=>t.repoId===repo.id)
    if(op==='refs')return local.map(t=>['refs/heads/'+t.branch,oid(t),'1798516700','','匿名提交'].join('\0')).join('\n')
    if(op==='worktrees')return local.map(t=>'worktree '+t.path+'\nHEAD '+oid(t)+'\nbranch refs/heads/'+t.branch+'\n').join('\n')
    if(repo.id!=='red'||!data.remote)throw Error('No remote')
    if(data.remote==='other')return 'https://example.invalid/'+repository+'.git'
    queried=true
    return 'https://github.com/'+repository+'.git'
  }
  function gh(args){
    const q=args[5]
    if(!queried||typeof q!=='string'||!q.startsWith('query=query(')||Buffer.byteLength(q)!==838||digest(q)!==pin||
      !matches(args,['api','graphql','--hostname','github.com','-f',q,'-f','owner=qa85-only','-f','name=red-sample']))
      return reject('gh argv')
    queried=false
    calls.push('gh graphql '+digest(q))
    if(data.remote==='offline')throw Error('SECRET85_OFFLINE')
    if(data.remote==='denied')throw Error('SECRET85_LOGIN')
    if(data.remote==='incomplete')return JSON.stringify({errors:[{message:'SECRET85_ERROR'}],data:{repository:null}})
    if(!['verified','truncated','empty'].includes(data.remote))return reject('remote scenario')
    return JSON.stringify(remoteData(trees.filter(t=>t.repoId==='red'),data.remote))
  }
  return (exe,args)=>exe==='git'?git(args):exe==='gh'?gh(args):reject('program')
}

// Fixed GitHub wire data for the one synthetic origin. No PR is inferred from local state.
function remoteData(trees,mode){
  const heads=trees.map(t=>({name:t.branch,target:{oid:head(t)}}))
  const page=(nodes,hasNextPage=false)=>({nodes,pageInfo:{hasNextPage},totalCount:nodes.length})
  const pull=(number,state,branch,oid)=>({
    number,state,baseRefName:'main',baseRefOid:'1'.repeat(40),headRefName:branch,headRefOid:oid,
    headRepository:{nameWithOwner:repository},isDraft:false,mergeable:'MERGEABLE',mergeStateStatus:'CLEAN',
    reviewDecision:'APPROVED',commits:{nodes:[{commit:{oid,statusCheckRollup:{state:'SUCCESS',
      contexts:page([{__typename:'CheckRun',status:'COMPLETED',conclusion:'SUCCESS'}])}}}]}
  })
  const open=mode==='empty'?[]:[pull(85,'OPEN','topic/ahead','2'.repeat(40))]
  const past=mode==='empty'?[]:[pull(84,'MERGED','topic/merged','8'.repeat(40))]
  return {data:{repository:{nameWithOwner:repository,defaultBranchRef:heads.find(h=>h.name==='main'),
    refs:page(heads),open:page(open,mode==='truncated'),past:page(past)}}}
}
