import {execFile} from 'node:child_process'
import {promisify} from 'node:util'
import {isAbsolute} from 'node:path'
import {isActiveStatus,keyPath,shortPath,type Agent,type Assignment,type Project} from './core.ts'
import {endedExecution} from './identity.ts'
import {observedId} from './sources.ts'
import type {collect} from './reader.ts'

type Board=Pick<Awaited<ReturnType<typeof collect>>,'trees'|'agents'|'tasks'|'bots'|'dispatchCount'|'modules'>
type Tree=Board['trees'][number]
type Action='main'|'active'|'review'|'merge'|'clean'
type Decision={action:Action;reason:string}
type Person={botId:string;name:string;sub:boolean;active:boolean}
type Occupancy={state:'active'|'idle'|'unknown';current:Person[];last:Person|null}
type Checks='passed'|'failed'|'pending'|'unknown'
type Review={number:number;state:'OPEN'|'MERGED'|'CLOSED';checks:Checks;ready:boolean;matches:boolean}
type Commit={sha:string;time:number|null;subject:string}
type Push='verified'|'different'|'absent'|'tracked'|'outdated'|'unknown'

export type BranchSummary=Record<'total'|'active'|'merge'|'clean'|'review'|'actionable',number|null>
export type BranchTree=Decision & {
  id:string;branch:string;folder:string;main:boolean;occupation:Occupancy
  ahead:number|null;behind:number|null;upstreamAhead:number|null;upstreamBehind:number|null;changes:number|null
  commit:Commit|null;pr:Review|null;pushed:Push
}
export type BranchReport={
  projectKey:string;repo:string;base:string;sync:string;commit:Commit|null;openPrCount:number|null
  online:boolean;partial:boolean;notice:string;summary:BranchSummary;trees:BranchTree[]
  remoteBranches:{branch:string;sha:string;pr:Review|null}[]
}

export const branchKey=(projectId:string,treeId:string)=>observedId('worktree',projectId,treeId)
const count=(n:unknown)=>typeof n==='number'&&Number.isSafeInteger(n)&&n>=0?n:null
const oid=(s:unknown):s is string=>typeof s==='string'&&/^(?:[a-f0-9]{40}|[a-f0-9]{64})$/.test(s)
const pathKey=(s:string)=>typeof process!=='undefined'&&process.platform==='win32'?s.replaceAll('\\','/').toLowerCase():s
const privateText=/[\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069\\]|:\/\/|::|(?:gh[pousr]_|github_pat_|\bsk-|AKIA)[\w-]{8,}|(?:password|passwd|token|secret|api[_-]?key|bearer|credential)\b|[A-Za-z0-9_=]{36,}/i
function label(value:string){
  return value&&value.length<=120&&!privateText.test(value)&&!/[/:@]/.test(value)?value:''
}
function branchName(value:string){
  return value&&value.length<=240&&!privateText.test(value)&&!/[ :@]/.test(value)&&
    !value.startsWith('/')&&!value.startsWith('~/')&&!value.includes('..')?value:''
}

function complete(board:Board,key:keyof Board['modules']){
  const m=board.modules[key]
  return !!m?.ok&&!m.partial
}

function scopedTrees(p:Project,board:Board){
  const seen=new Set<string>()
  const trees=board.trees.filter(t=>{
    if(!t.id||seen.has(keyPath(t.id))||t.id.includes('::')&&!t.id.startsWith(p.id+'::'))return false
    const suffix=t.id.slice(p.id.length+2)
    if(t.id.startsWith(p.id+'::')&&/^(?:[a-z]:)?[/\\]/i.test(suffix)&&pathKey(suffix)!==pathKey(t.path))return false
    seen.add(keyPath(t.id))
    return true
  })
  return {trees,complete:complete(board,'worktrees')&&trees.length===board.trees.length}
}

function indexBy<T>(rows:T[],key:(r:T)=>string){
  const map=new Map<string,T[]>()
  for(const row of rows){
    const k=key(row)
    const group=map.get(k)
    if(group)group.push(row)
    else map.set(k,[row])
  }
  return map
}

const working=(state:string)=>isActiveStatus(state)||['waiting','needs_you','needs-you','blocked','permission'].includes(state)
function activity(board:Board,inventory:boolean){
  const agents=indexBy(board.agents,a=>keyPath(a.workspace))
  const byId=indexBy(board.agents,a=>a.id)
  const bots=indexBy(board.bots,b=>b.id)
  const attempts=board.tasks.flatMap(t=>t.attempts)
  const bySpace=indexBy(attempts,a=>keyPath(a.space))
  const tasks=indexBy(board.tasks,t=>keyPath(t.space))
  // A missing dispatch projection, an empty team list or a stale session alone cannot prove vacancy.
  const covered=inventory&&complete(board,'agents')&&complete(board,'orchestration')&&
    new Set(attempts.map(a=>a.id)).size===board.dispatchCount

  function person(a:Agent,active:boolean):Person|null{
    let node:Agent|undefined=a
    const seen=new Set<string>()
    while(node&&!seen.has(node.id)){
      if(node.ownerSource==='归属冲突'||byId.get(node.id)?.length!==1||
        node.botId&&node.ownerId&&node.botId!==node.ownerId)return null
      seen.add(node.id)
      // An issuer may supply an inherited portrait, never replace the executing Bot.
      const botId=node.botId||node.ownerId||node.issuerBotId
      if(botId){
        const matches=bots.get(botId)
        if(matches?.length!==1||!label(botId))return null
        const name=label(matches[0].name)
        const sub=!!(a.nativeChild||a.issuedBy||a.issuerBotId||a.parent||a.dispatchId||a.ownerId||a.ownerSource==='来自主会话')
        return name?{botId,name:sub?name+' · 子智能体':name,sub,active}:null
      }
      const issuer:string|undefined=node.issuedBy
      node=byId.get(issuer||node.parent)?.[0]
      if(!issuer&&node&&node.workspace!==a.workspace)return null
    }
    return null
  }

  return (tree:Tree):Occupancy=>{
    const key=keyPath(tree.id)
    const sessions=agents.get(key)??[],jobs=bySpace.get(key)??[],linked=tasks.get(key)??[]
    const live=sessions.filter(a=>!a.historyOnly&&!a.interrupted&&working(a.state))
    const current=live.map(a=>person(a,true)).filter((a):a is Person=>!!a)
    const busy=live.length>0||working(tree.state)||linked.some(t=>working(t.status))||
      jobs.some(j=>working(j.state)||j.liveness==='live')
    if(busy)return {state:'active',current,last:null}
    const latest=sessions.filter(a=>endedExecution(a.state)&&a.liveness!=='live'&&a.updated>0).sort((a,b)=>b.updated-a.updated)
    const last=latest.length&&latest[0].updated!==latest[1]?.updated?person(latest[0],false):null
    const settled=(a:Agent|Assignment)=>endedExecution(a.state)&&!a.attention?.requiresAction&&
      (!a.liveness||['exited','ended','stopped','settled'].includes(a.liveness))
    const idle=covered&&['inactive','idle'].includes(tree.state)&&tree.terminals===0&&
      sessions.every(a=>!a.activityUnknown&&settled(a)&&person(a,false))&&
      jobs.every(settled)&&linked.every(t=>endedExecution(t.status))
    return {state:idle?'idle':'unknown',current,last}
  }
}

function summary(actions:Action[],full:boolean,activityKnown:boolean,decisions:boolean):BranchSummary{
  const counts={main:0,active:0,merge:0,clean:0,review:0}
  for(const key of actions)counts[key]++
  const known=full&&decisions
  return {total:full?actions.length:null,active:full&&activityKnown?counts.active:null,
    merge:known?counts.merge:null,clean:known?counts.clean:null,review:known?counts.review:null,
    actionable:known?counts.merge+counts.clean+counts.review:null}
}

// Portfolio snapshots deliberately omit Git. Never spawn a subprocess or invent a zero here.
export function branchCounts(p:Project,board:Board):BranchSummary{
  if(p.kind!=='git')return summary([],false,false,false)
  const scope=scopedTrees(p,board),occupation=activity(board,scope.complete)
  const states=scope.trees.map(tree=>tree.main?'main':occupation(tree).state)
  const known=!states.length||complete(board,'git')&&states.every(s=>s==='main'||s==='active')
  return summary(states.map(s=>s==='idle'||s==='unknown'?'review':s),scope.complete,!states.includes('unknown'),known)
}

type Ref={sha:string;time:number|null;subject:string;symref:string}
type Checkout={branch:string;head:string;locked:boolean;main:boolean}
const runFile=promisify(execFile)
type Runner=(program:'git'|'gh',args:string[])=>Promise<string>
const run:Runner=async(program,args)=>(await runFile(program,args,{
  encoding:'utf8',windowsHide:true,timeout:4500,maxBuffer:4*1024*1024,
  env:{...process.env,GIT_TERMINAL_PROMPT:'0',GIT_OPTIONAL_LOCKS:'0',GIT_NO_LAZY_FETCH:'1',
    GH_PROMPT_DISABLED:'1',GH_NO_UPDATE_NOTIFIER:'1'}
})).stdout

function refsFrom(raw:string){
  const refs=new Map<string,Ref>()
  for(const line of raw.split(/\r?\n/)){
    const [name,sha,ts,symref,title]=line.split('\0')
    if(!name||!oid(sha)||title===undefined)continue
    const time=Number(ts)*1000
    const subject=label(title.replace(': ', ' '))&&!/[=<>$]/.test(title)?title.slice(0,72):''
    refs.set(name,{sha,symref,subject,time:time>0&&time<=8.64e15?time:null})
  }
  return refs
}

function checkoutIndex(raw:string){
  // --porcelain is supported by older Git for Windows releases without worktree list -z.
  const rows=raw.trimEnd().split(/\r?\n\r?\n/).map((record,i)=>{
    const lines=record.split(/\r?\n/)
    const field=(prefix:string)=>lines.find(s=>s.startsWith(prefix))?.slice(prefix.length)||''
    return {path:pathKey(field('worktree ')),main:i===0,branch:field('branch refs/heads/'),head:field('HEAD '),
      locked:lines.some(s=>/^(locked|prunable|bare|detached)( |$)/.test(s))}
  })
  return indexBy(rows,r=>r.path)
}

function githubRepo(remote:string){
  const m=remote.trim().match(/^(?:(?:https:\/\/|ssh:\/\/git@)github\.com\/|git@github\.com:|github\.com\/)([a-z0-9-]{1,39}\/[a-z0-9_.-]{1,100})\/?$/i)
  const repo=m?.[1].replace(/\.git$/i,'')||''
  return repo&&!privateText.test(repo)&&!repo.endsWith('/')&&!repo.includes('..')?repo:''
}

function commit(ref:Ref|undefined,head?:string):Commit|null{
  if(!oid(head))return null
  return {sha:head.slice(0,9),time:ref?.sha===head?ref.time:null,subject:ref?.sha===head?ref.subject:''}
}

// One bounded read, with no local path, branch names, titles, bodies or user profiles in the request.
// Truncated lists can establish the presence of a ref or PR, never its absence.
const query=[
  'query($owner:String!,$name:String!){ repository(owner:$owner,name:$name){ nameWithOwner',
  'defaultBranchRef { name target { oid } }',
  'refs(refPrefix:"refs/heads/",first:100){ pageInfo {hasNextPage} nodes{name target{oid}} }',
  'open:pullRequests(first:50,states:[OPEN],orderBy:{field:UPDATED_AT,direction:DESC}){totalCount pageInfo{hasNextPage} nodes{...review}}',
  'past:pullRequests(first:50,states:[MERGED,CLOSED],orderBy:{field:UPDATED_AT,direction:DESC}){pageInfo{hasNextPage} nodes{...review}}',
  '}} fragment review on PullRequest {number state baseRefName baseRefOid headRefName headRefOid headRepository{nameWithOwner}',
  'isDraft mergeable mergeStateStatus reviewDecision commits(last:1){nodes{commit{oid statusCheckRollup{state',
  'contexts(first:50){totalCount nodes{__typename ...on CheckRun{status conclusion} ...on StatusContext{state}}}}}}}}'
].join(' ')

type Check={__typename:'CheckRun';status:string;conclusion:string|null}|{__typename:'StatusContext';state:string}
type Rollup={state:string;contexts:{totalCount:number;nodes:Check[]}}
type Pull={
  number:number;state:Review['state'];baseRefName:string;baseRefOid:string;headRefName:string;headRefOid:string
  headRepository:{nameWithOwner:string}|null;isDraft:boolean;mergeable:string;mergeStateStatus:string
  reviewDecision:string|null;commits:{nodes:{commit:{oid:string;statusCheckRollup:Rollup|null}}[]}
}
type Page<T>={nodes:T[];pageInfo:{hasNextPage:boolean}}
type RemoteRef={name:string;target:{oid:string}}
type Remote={
  nameWithOwner:string;defaultBranchRef:RemoteRef;refs:Page<RemoteRef>
  open:Page<Pull>&{totalCount:number};past:Page<Pull>
}
function validPage<T>(page:Page<T>,limit:number,valid:(x:T)=>boolean){
  return Array.isArray(page?.nodes)&&page.nodes.length<=limit&&typeof page.pageInfo?.hasNextPage==='boolean'&&page.nodes.every(valid)
}
const validRef=(ref:RemoteRef)=>!!ref&&typeof ref.name==='string'&&!!ref.name&&oid(ref.target?.oid)
function parseGitHub(raw:string,repo:string){
  const data=JSON.parse(raw)
  const r:Remote=data?.data?.repository
  const validPull=(pr:Pull)=>count(pr?.number)!==null&&pr.number>0&&typeof pr.headRefName==='string'&&
    typeof pr.baseRefName==='string'&&oid(pr.headRefOid)&&
    (pr.headRepository===null||typeof pr.headRepository?.nameWithOwner==='string')
  if(data.errors?.length||r?.nameWithOwner?.toLowerCase()!==repo.toLowerCase()||!validRef(r.defaultBranchRef)||
    !validPage(r.refs,100,validRef)||!validPage(r.open,50,p=>validPull(p)&&p.state==='OPEN')||
    !validPage(r.past,50,p=>validPull(p)&&['MERGED','CLOSED'].includes(p.state))||
    count(r.open.totalCount)===null||(!r.open.pageInfo.hasNextPage&&r.open.totalCount!==r.open.nodes.length))return null
  const heads=new Map(r.refs.nodes.map(n=>[n.name,n.target.oid]))
  if(heads.size!==r.refs.nodes.length)return null
  const base=r.defaultBranchRef
  if((heads.has(base.name)||!r.refs.pageInfo.hasNextPage)&&heads.get(base.name)!==base.target.oid)return null
  heads.set(base.name,base.target.oid)
  const pulls=indexBy([...r.open.nodes,...r.past.nodes].filter(p=>
    p.headRepository?.nameWithOwner.toLowerCase()===repo.toLowerCase()),p=>p.headRefName)
  const refsComplete=!r.refs.pageInfo.hasNextPage
  return {base:base.name,heads,pulls,open:r.open.totalCount,refsComplete,
    complete:refsComplete&&!r.open.pageInfo.hasNextPage&&!r.past.pageInfo.hasNextPage}
}
type GitHub=NonNullable<ReturnType<typeof parseGitHub>>

function checkResult(rollup:Rollup|null):Checks{
  const rows=rollup?.contexts?.nodes
  if(!rollup||!Array.isArray(rows)||!rows.length||rows.length>50||rows.length!==rollup.contexts.totalCount)return 'unknown'
  if(['ERROR','FAILURE'].includes(rollup.state))return 'failed'
  if(rollup.state!=='SUCCESS')return 'pending'
  // A successful rollup can include skipped checks. Require an actual success for every context.
  return rows.every(c=>c?.__typename==='CheckRun'?c.status==='COMPLETED'&&c.conclusion==='SUCCESS':
    c?.__typename==='StatusContext'&&c.state==='SUCCESS')?'passed':'unknown'
}

function reviewFor(github:GitHub|null,branch:string,head:string|undefined,base:string):Review|null{
  const rows=github?.pulls.get(branch)
  if(!rows?.length||!github)return null
  const open=rows.filter(p=>p.state==='OPEN')
  const pr=open[0]??rows[0]
  const matches=pr.headRefOid===head&&pr.baseRefName===base&&open.length<=1&&
    (pr.state!=='OPEN'||pr.baseRefOid===github.heads.get(base))
  const latest=pr.commits?.nodes?.[0]?.commit
  const rollup=latest?.oid===pr.headRefOid?latest.statusCheckRollup:null
  const checks=checkResult(rollup)
  const ready=github.complete&&matches&&github.heads.get(branch)===head&&checks==='passed'&&pr.state==='OPEN'&&
    pr.mergeable==='MERGEABLE'&&pr.mergeStateStatus==='CLEAN'&&pr.isDraft===false&&
    (pr.reviewDecision===null||pr.reviewDecision==='APPROVED')
  return {number:pr.number,state:pr.state,checks,ready,matches}
}

async function readRepository(p:Project,execute:Runner){
  const git=(...args:string[])=>execute('git',['--no-optional-locks','-C',p.path,...args]).catch(()=>'')
  const [raw,worktrees,origin]=await Promise.all([
    git('for-each-ref','--format=%(refname)%00%(objectname)%00%(committerdate:unix)%00%(symref)%00%(subject)','refs/heads','refs/remotes/origin'),
    git('worktree','list','--porcelain'),git('remote','get-url','origin')
  ])
  const refs=refsFrom(raw),checkouts=checkoutIndex(worktrees)
  const repo=/^(https:\/\/|ssh:\/\/git@|git@)/i.test(origin)?githubRepo(origin):''
  const conflict=!!origin&&!!p.remote&&githubRepo(p.remote).toLowerCase()!==repo.toLowerCase()
  const [owner,name]=repo.split('/')
  const github=repo&&!conflict?await execute('gh',['api','graphql','--hostname','github.com',
    '-f','query='+query,'-f','owner='+owner,'-f','name='+name]).then(s=>parseGitHub(s,repo)).catch(()=>null):null
  const tracked=new Map<string,string>()
  for(const [ref,value] of refs){
    if(ref.startsWith('refs/remotes/origin/')&&!value.symref)tracked.set(ref.slice('refs/remotes/origin/'.length),value.sha)
  }
  return {repo:conflict?'':repo,conflict,github,refs,checkouts,tracked}
}
type Repository=Awaited<ReturnType<typeof readRepository>>

function syncText(main:Tree|undefined,base:string,repo:Repository){
  const git=main?.git
  if(!git||!base)return '主干同步情况待核对'
  const head=repo.github?.heads.get(base)??repo.tracked.get(base)
  const remote='origin/'+base+(repo.github?.heads.has(base)?'':'（本机跟踪）')
  if(head&&head===git.head)return base+' 与 '+remote+' 一致'
  if(head===repo.tracked.get(base)&&git.upstream==='origin/'+base&&
    count(git.ahead)!==null&&count(git.behind)!==null&&(git.ahead||git.behind)){
    return base+' 相对 '+remote+' 领先 '+git.ahead+'、落后 '+git.behind+' 个提交'
  }
  return head?base+' 与 '+remote+' 有差异':base+' 的远端同步状态待核对'
}

function pushState(repo:Repository,branch:string,head?:string):Push{
  if(!branch||!oid(head))return 'unknown'
  if(repo.github?.heads.has(branch))return repo.github.heads.get(branch)===head?'verified':'different'
  if(repo.github?.refsComplete)return 'absent'
  const tracked=repo.tracked.get(branch)
  return !tracked?'unknown':tracked===head?'tracked':'outdated'
}

function matchesCheckout(tree:Tree,ref:Ref|undefined,rows:Checkout[]|undefined){
  const checkout=rows?.[0]
  return !!checkout&&rows?.length===1&&!checkout.locked&&checkout.main===tree.main&&
    checkout.branch===tree.branch&&checkout.head===tree.git?.head&&oid(checkout.head)&&ref?.sha===checkout.head
}
function baseline(p:Project,scope:ReturnType<typeof scopedTrees>,repo:Repository){
  const mains=scope.trees.filter(t=>t.main)
  const main=mains.length===1?mains[0]:undefined
  const base=branchName(main?.branch||'')
  const ref=repo.refs.get('refs/heads/'+base)
  const remoteHead=repo.refs.get('refs/remotes/origin/HEAD')?.symref
  const verified=!!(base&&main&&scope.complete&&pathKey(main.path)===pathKey(p.path)&&
    matchesCheckout(main,ref,repo.checkouts.get(pathKey(main.path)))&&main.git?.changes===0&&!main.git.dirtyFiles.length&&
    repo.github?.base===base&&repo.github.heads.get(base)===main.git.head&&
    (!remoteHead||remoteHead==='refs/remotes/origin/'+base)&&
    (!repo.tracked.has(base)||repo.tracked.get(base)===main.git.head)&&
    (!main.git.upstream||main.git.upstream==='origin/'+base&&main.git.ahead===0&&main.git.behind===0))
  return {base,main,verified,commit:commit(ref,main?.git?.head),sync:syncText(main,base,repo)}
}

function decide(tree:Tree,row:Omit<BranchTree,keyof Decision>,verified:boolean,github:GitHub|null):Decision{
  const {main,occupation,changes,ahead,behind,pr,pushed}=row
  const check=(reason:string):Decision=>({action:'review',reason})
  if(main)return {action:'main',reason:'主工作树或主干分支受保护，保留作项目基线。'+
    (occupation.state==='active'?'当前还有作业在进行。':'')}
  if(occupation.state==='active')return {action:'active',reason:'这里还有会话或派发作业。请保留工作树，等作业结束后再判断。'}
  if(changes===null)return check('读不到工作区状态，无法确认是否有未提交的改动。请保留工作树。')
  if(changes>0)return check('还有 '+changes+' 项改动未提交。请先确认哪些内容要保留，再考虑整合或清理。')
  if(occupation.state!=='idle')return check('尚不能确认工作树已空闲。请先核对会话、终端和派发状态。')
  if(ahead===null||behind===null)return check('缺少可靠的主干对比，暂时不能判断本地提交是否已经合入。')
  if(behind>0&&tree.updated>0&&Date.now()-tree.updated>86400000)return check('工作树已闲置超过一天且落后主干。请先核对是否还有需要保留的内容。')
  if(!github)return check('远端状态未核实。本机跟踪记录无法证明最新提交已经合入或检查已经通过。')
  if(!verified)return check('主干、工作树或远端记录未能相互印证。请核对分支、锁定状态和当前提交。')
  if(!github.complete)return check('远端清单不完整，请先核对分支及对应的 PR。')
  if(!pr)return check('未查到对应的 PR，无法核实合入和检查状态。请先核对提交去向。')
  if(!pr.matches)return check('PR 的来源、目标或最新提交与本地记录不一致。请先核对 PR。')
  if(pr.state==='CLOSED')return check('PR 已关闭，尚无合入证明。请保留工作树。')
  if(pr.checks!=='passed')return check('PR 检查尚未通过或缺少检查结果。请先核实最新提交的检查。')
  if(pr.state==='MERGED'){
    if(ahead!==0)return check('虽然 PR 已合并，本地仍有主干未包含的提交。请先核对是否为压缩合并或后续修改。')
    if(pushed!=='absent'&&pushed!=='verified')return check('远端同名分支可能已有新提交，先核对分支去向。')
    return {action:'clean',reason:'对应 PR 已合入且检查通过，主干包含全部本地提交。这里没有未提交改动或当前作业，确认无需保留本地资料后可考虑清理。'}
  }
  if(!pr.ready||pushed!=='verified'||!ahead||behind)return check('尚未同时确认最新提交已推送、只领先主干且 PR 可合入。请先保留工作树。')
  return {action:'merge',reason:'工作树干净且已空闲，领先主干的提交已推送。对应 PR 的最新检查通过且可合入，可交总控复核整合。'}
}

function projectTrees(p:Project,board:Board,scope:ReturnType<typeof scopedTrees>,repo:Repository,baselineInfo:ReturnType<typeof baseline>){
  const {base,verified}=baselineInfo
  const occupation=activity(board,scope.complete)
  const paths=indexBy(scope.trees,t=>pathKey(t.path))
  return scope.trees.map((tree):BranchTree=>{
    const {git}=tree,branch=branchName(tree.branch),path=pathKey(tree.path)
    const ref=repo.refs.get('refs/heads/'+branch)
    const main=tree.main||!!branch&&(branch===base||branch===repo.github?.base||branch==='main')
    const compared=!!base&&git?.base===base&&!git.divergenceUnavailable
    const row={
      id:branchKey(p.id,tree.id),branch,main,folder:label(shortPath(tree.path))||'目录名不可用',
      // A basename can itself identify private work. Only project the status count.
      occupation:occupation(tree),changes:count(git?.changes),
      ahead:compared?count(git?.localAhead):null,behind:compared?count(git?.localBehind):null,
      upstreamAhead:count(git?.ahead),upstreamBehind:count(git?.behind),
      commit:commit(ref,git?.head),pushed:pushState(repo,branch,git?.head),pr:reviewFor(repo.github,branch,git?.head,base)
    }
    const consistent=verified&&complete(board,'git')&&!!branch&&paths.get(path)?.length===1&&
      (git?.head===baselineInfo.main?.git?.head)===(row.ahead===0&&row.behind===0)&&
      matchesCheckout(tree,ref,repo.checkouts.get(path))&&!git?.dirtyFiles.length&&
      (!git?.upstream||git.upstream==='origin/'+branch&&git.ahead===0&&git.behind===0)&&
      (!repo.tracked.has(branch)||repo.tracked.get(branch)===git?.head)
    return {...row,...decide(tree,row,consistent,repo.github)}
  })
}

function otherBranches(repo:Repository,trees:BranchTree[],base:string){
  const known=new Set(trees.map(t=>t.branch))
  const branches=repo.github?.heads??repo.tracked
  return [...branches].flatMap(([branch,sha])=>!branchName(branch)||known.has(branch)?[]:
    [{branch,sha:sha.slice(0,9),pr:reviewFor(repo.github,branch,sha,base)}])
}

export async function readBranches(p:Project,board:Board,execute:Runner=run):Promise<BranchReport>{
  const projectKey=observedId('branches',p.id)
  const scope=scopedTrees(p,board)
  if(p.kind!=='git'||!scope.trees.length){
    return {projectKey,repo:'',base:'',sync:'',commit:null,openPrCount:null,online:false,partial:!scope.complete,
      notice:p.kind!=='git'?'这是文件夹项目，没有 Git 分支。':scope.complete?'尚无登记的工作树。':'工作树列表暂不可读。',
      summary:branchCounts(p,board),trees:[],remoteBranches:[]}
  }
  const readable=scope.trees.some(t=>t.git)
  const repo=await readRepository(p,readable&&(execute!==run||isAbsolute(p.path))?execute:async()=>'')
  const info=baseline(p,scope,repo)
  const trees=projectTrees(p,board,scope,repo,info)
  const {github}=repo
  const partial=!!github&&!github.complete
  const localComplete=complete(board,'git')&&trees.every(t=>t.changes!==null)
  const activeKnown=!trees.some(t=>!t.main&&t.occupation.state==='unknown')
  const totals=summary(trees.map(t=>t.action),scope.complete,activeKnown,localComplete)
  if(!github||partial||!repo.refs.size||!repo.checkouts.get(pathKey(p.path))){
    totals.merge=totals.clean=totals.actionable=null
  }
  const notice=[!scope.complete?'工作树清单不完整，以下仅显示已核实的记录。':'',
    !readable?'Git 状态暂不可读，已保留工作树和占用记录。':'',
    repo.conflict?'仓库标识与 origin 不一致，未查询 GitHub。':'',
    partial?'远端清单仅覆盖前 100 个分支、最近各 50 条开放和历史 PR。未列出不代表不存在。':''].filter(Boolean).join(' ')
  return {projectKey,repo:repo.repo,base:info.base,sync:info.sync,commit:info.commit,openPrCount:github?.open??null,
    online:!!github,partial:partial||!scope.complete||!localComplete,notice,trees,remoteBranches:otherBranches(repo,trees,info.base),
    summary:totals}
}
