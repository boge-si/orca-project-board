import test from 'node:test'
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {mkdtempSync,mkdirSync,readFileSync,writeFileSync} from 'node:fs'
import {resolve,join} from 'node:path'
import {JSDOM} from 'jsdom'
import {branchCounts,branchKey,readBranches} from '../src/board85-branches.ts'
import {collect} from '../src/reader.ts'
import {makeDegradedSnapshot} from './fixtures/degraded-states.mjs'
import {fixture,agent} from './fixtures/board85-branches.mjs'

const actions=r=>r.trees.map(t=>t.action)
const publicOnly=value=>assert.doesNotMatch(JSON.stringify(value),/PRIVATE|SENSITIVE|[A-Za-z]:[\\/]|\/(private|home|Users)\/|ghp_|password|orcasession|resource::/i)
const blocked=t=>assert.ok(!['merge','clean'].includes(t.action),t.branch+' / '+t.reason)

test('one read-only batch verifies both positive paths and a GitHub-only branch',async()=>{
  const f=fixture(),report=await f.read()
  assert.deepEqual(actions(report),['main','merge','clean','active','review','review'])
  assert.deepEqual(report.summary,{total:6,active:1,merge:1,clean:1,review:2,actionable:4})
  assert.equal(report.repo,'example/board')
  assert.match(report.sync,/main 与 origin\/main 一致/)
  assert.equal(report.openPrCount,1)
  assert.equal(report.commit.subject,'更新面板')
  assert.equal(report.remoteBranches[0].branch,'remote-only')
  assert.equal(report.trees[1].id,branchKey(f.project.id,f.trees[1].id))
  assert.notEqual(report.trees[1].id,branchKey('other',f.trees[1].id))
  assert.equal(report.trees[1].pr.checks,'passed')
  assert.equal(report.trees[2].pr.state,'MERGED')
  assert.equal(report.trees[4].pushed,'verified')
  assert.equal(report.trees[5].pushed,'absent')
  assert.equal(report.trees[5].pr,null)
  assert.deepEqual(f.calls.slice(0,3).map(c=>[c[0],c[1],c[6]]),['for-each-ref','worktree','remote'].map(s=>['git','--no-optional-locks',s]))
  assert.deepEqual(f.calls[1].slice(6),['worktree','list','--porcelain'])
  assert.deepEqual(f.calls[2].slice(6),['remote','get-url','origin'])
  assert.equal(f.calls.length,4)
  const gh=f.calls.at(-1)
  assert.deepEqual(gh.slice(0,5),['gh','api','graphql','--hostname','github.com'])
  assert.match(gh[6],/^query=query\(/)
  assert.doesNotMatch(gh.join(' '),/mutation|feat\/one|PRIVATE|login|body|author/i)
  publicOnly(report)
})

test('missing or contradictory evidence blocks both actions, including on a merged PR',async()=>{
  const cases=[
    f=>{f.board.modules.agents.partial=true},
    f=>{f.board.modules.orchestration.ok=false},
    f=>{f.board.dispatchCount++},
    f=>{f.board.modules.worktrees.partial=true},
    f=>{f.board.modules.git.partial=true},
    f=>{f.remote.open.pageInfo.hasNextPage=true},
    f=>{f.trees[0].git.changes=1},
    f=>{f.remote.defaultBranchRef.target.oid='c'.repeat(40)},
    f=>{f.tracked.set('main','d'.repeat(40))},
    f=>{f.trees[0].branch='other'},
    f=>{f.project.path='/PRIVATE/different'},
    f=>{f.trees.push({...f.trees[1]})},
    f=>{f.trees.push({...f.trees[1],id:'foreign::/PRIVATE/elsewhere'})},
    f=>{f.remote.nameWithOwner='foreign/other'},
    f=>{f.remote.refs.nodes=[]},
    f=>{f.options.offline=true},
    f=>{f.options.malformed=true},
    f=>{f.options.origin=''}
  ]
  for(const change of cases){
    const f=fixture()
    change(f)
    const report=await f.read()
    assert.equal(report.trees.length,6,String(change))
    report.trees.forEach(blocked)
    publicOnly(report)
  }
  const perTree=[
    (f,t)=>{t.git=null},
    (f,t)=>{t.git.head=undefined},
    (f,t)=>{t.git.divergenceUnavailable=true},
    (f,t)=>{t.git.changes=1},
    (f,t)=>{t.git.changes=null},
    (f,t)=>{t.git.dirtyFiles=['new.md']},
    (f,t)=>{t.git.upstream='other/develop'},
    (f,t)=>{t.git.localAhead=null},
    (f,t)=>{t.git.localBehind=null},
    (f,t)=>{t.git.base='other'},
    (f,t)=>{t.terminals=1},
    (f,t)=>{t.state='unknown'},
    (f,t)=>{t.state='working'},
    (f,t)=>{f.board.agents.push(agent(t,{state:'unknown'}))},
    (f,t)=>{f.board.agents.push(agent(t,{id:'actor',state:'done',ownerSource:'归属冲突'}))},
    (f,t)=>{f.board.agents.push(agent(t,{id:'actor',state:'done',liveness:'live'}))},
    (f,t)=>{f.options.locked=t.branch},
    (f,t)=>{f.options.mismatch=t.branch},
    (f,t)=>{f.tracked.set(t.branch,'a'.repeat(40))},
    (f,t,p)=>{p.headRepository.nameWithOwner='fork/board'},
    (f,t,p)=>{p.headRepository=null},
    (f,t,p)=>{p.baseRefName='elsewhere'},
    (f,t,p)=>{p.headRefOid='b'.repeat(40)},
    (f,t,p)=>{p.commits.nodes[0].commit.oid='c'.repeat(40)},
    (f,t,p)=>{p.commits.nodes[0].commit.statusCheckRollup=null},
    (f,t,p)=>{p.commits.nodes[0].commit.statusCheckRollup.contexts.totalCount=0},
    (f,t,p)=>{p.commits.nodes[0].commit.statusCheckRollup.contexts.totalCount=51},
    (f,t,p)=>{p.commits.nodes[0].commit.statusCheckRollup.contexts.nodes[0].conclusion='SKIPPED'},
    (f,t,p)=>{p.commits.nodes[0].commit.statusCheckRollup.state='FAILURE'},
    (f,t,p)=>{p.commits.nodes[0].commit.statusCheckRollup.state='PENDING'}
  ]
  for(const change of perTree)for(const i of [1,2]){
    const f=fixture()
    change(f,f.trees[i],i===1?f.remote.open.nodes[0]:f.remote.past.nodes[0])
    const row=(await f.read()).trees[i]
    assert.ok(!['merge','clean'].includes(row.action),String(change)+' '+i)
  }
})

test('protected main, unresolved approval, draft, closed and squash cases cannot become green lights',async()=>{
  for(const delta of [{mergeStateStatus:'BEHIND'},{isDraft:true},{mergeable:'CONFLICTING'},{reviewDecision:'REVIEW_REQUIRED'},
    {baseRefOid:'f'.repeat(40)},{reviewDecision:undefined},{headRefName:'renamed'}]){
    const f=fixture()
    Object.assign(f.remote.open.nodes[0],delta)
    blocked((await f.read()).trees[1])
  }
  for(const change of [
    f=>{f.trees[1].git.localBehind=1},
    f=>{f.trees[1].git.localAhead=0},
    f=>{f.remote.refs.nodes.splice(1,1)},
    f=>{f.remote.open.nodes.push({...f.remote.open.nodes[0],number:99});f.remote.open.totalCount++}
  ]){
    const f=fixture()
    change(f)
    blocked((await f.read()).trees[1])
  }
  for(const change of [
    f=>{f.trees[2].git.localAhead=3},
    f=>{f.trees[2].git.localBehind=0},
    f=>{f.trees[2].updated=Date.now()-90000000},
    f=>{f.remote.past.nodes[0].state='CLOSED'},
    f=>{f.remote.past.nodes=[]},
    f=>{f.remote.refs.nodes[2].target.oid='b'.repeat(40)}
  ]){
    const f=fixture()
    change(f)
    blocked((await f.read()).trees[2])
  }
  const f=fixture()
  f.trees[1].branch='main'
  f.trees[0].state='working'
  assert.deepEqual(actions(await f.read()).slice(0,2),['main','main'])
})

test('current occupancy, last work, independent child ownership and unresolved dispatches stay distinct',async()=>{
  const f=fixture()
  const [main,one,two,active]=f.trees
  const id='11111111-1111-1111-1111-111111111111'
  f.board.bots.push({id,name:'校对员'})
  f.board.agents.push(
    agent(active,{id:'native',parent:f.board.agents[0].id,botId:undefined}),
    agent(active,{id:'external',parent:f.board.agents[0].id,botId:id}),
    agent(main,{id:'parent',state:'done',botId:'worker'}),
    agent(one,{id:'late',botId:undefined,parent:'parent',state:'working'}),
    agent(two,{id:'conflict',state:'done',ownerSource:'归属冲突',updated:200})
  )
  const r=await f.read()
  assert.deepEqual(r.trees[3].occupation.current.map(a=>[a.botId,a.sub,a.active]),[['team',false,true],['team',true,true],[id,true,true]])
  assert.equal(r.trees[0].occupation.last.name,'验收员')
  assert.equal(r.trees[0].occupation.last.active,false)
  assert.equal(r.trees[1].action,'active')
  assert.deepEqual(r.trees[1].occupation.current,[])
  assert.equal(r.trees[2].occupation.last,null)
  blocked(r.trees[2])
  const g=fixture()
  const history=(await g.read()).trees[2].occupation
  assert.equal(history.last.sub,true)
  assert.equal(history.state,'idle')
  g.board.tasks.push({space:g.trees[2].id,status:'done',attempts:[{space:g.trees[2].id,state:'running',id:'d'}]})
  g.board.dispatchCount=1
  assert.equal((await g.read()).trees[2].action,'active')
  g.board.tasks[0].attempts[0].space=g.trees[2].id.replaceAll('/','\\')
  assert.equal((await g.read()).trees[2].action,'active')
  g.trees[2].id='example::/PRIVATE/misplaced'
  const conflict=await g.read()
  assert.equal(conflict.summary.total,null)
  assert.ok(!conflict.trees.some(t=>t.branch==='done'))
  publicOnly(r)
})

test('native and issued workers keep their actual Bot without mutating parent links or trusting appointments',async()=>{
  const f=fixture(6,'appointment-test')
  const [main,one,two,active]=f.trees
  f.board.projectAppointments=[{projectId:f.project.id,botId:'team',role:'负责人',lead:true}]
  f.board.agents=[
    agent(main,{id:'lead',state:'done'}),
    agent(active,{id:'native',nativeChild:true}),
    agent(active,{id:'delegated',issuedBy:'lead',issuerBotId:'team',botId:'worker'}),
    agent(active,{id:'inherited',issuedBy:'lead',botId:undefined}),
    agent(two,{id:'prior',issuedBy:'lead',issuerBotId:'team',botId:'worker',state:'done'})
  ]
  const prior=structuredClone(f.board)
  const report=await f.read()
  const actors=report.trees[3].occupation.current
  assert.deepEqual(actors.map(a=>[a.botId,a.sub,a.active]),[['team',true,true],['worker',true,true],['team',true,true]])
  assert.deepEqual(report.trees[2].occupation.last,{botId:'worker',name:'验收员 · 子智能体',sub:true,active:false})
  assert.deepEqual(report.trees[1].occupation,{state:'idle',current:[],last:null})
  assert.equal(branchKey(f.project.id,one.id),report.trees[1].id)
  assert.deepEqual(f.board,prior)
  assert.doesNotMatch(JSON.stringify(report),/issuedBy|issuerBotId|nativeChild|projectAppointments|delegated|prior/)
  publicOnly(report)
})

test('only a verified origin can enable GitHub reads, paths, credentials and command errors stay private',async()=>{
  for(const url of ['','https://mirror.invalid/example/board','https://github.com/example/other.git',
    'https://ghp_PRIVATE_KEY@github.com/example/board','git@github.com.evil.invalid:example/board.git']){
    const f=fixture()
    f.options.origin=url
    f.options.subject='fix C:\\PRIVATE\\build with password=123'
    f.trees[1].branch='C:\\PRIVATE\\branch'
    f.trees[3].branch='/home/PRIVATE/local'
    f.trees[4].git.dirtyFiles=['C:\\PRIVATE\\token','/PRIVATE/file','src/safe.md','ghp_PRIVATE_KEY']
    f.board.agents.push(agent(f.trees[1],{id:'bad',botId:'C:\\PRIVATE\\id'}))
    f.board.bots.push({id:'C:\\PRIVATE\\id',name:'PRIVATE_NAME'})
    const r=await f.read()
    assert.equal(r.online,false)
    assert.equal(r.openPrCount,null)
    assert.equal(f.calls.filter(c=>c[0]==='gh').length,0)
    assert.deepEqual(r.trees[4].files,['safe.md'])
    assert.equal(r.trees[1].changes,0)
    publicOnly(r)
  }
  const f=fixture()
  f.options.offline=true
  const r=await f.read()
  assert.equal(r.trees[1].pushed,'tracked')
  assert.equal(r.trees[5].pushed,'unknown')
  assert.match(r.sync,/本机跟踪/)
  assert.deepEqual(actions(r),['main','review','review','active','review','review'])
  f.options.offline=false
  f.remote.refs.pageInfo.hasNextPage=true
  f.remote.past.pageInfo.hasNextPage=true
  assert.equal((await f.read()).trees[5].pushed,'unknown')
  f.project.kind='folder'
  assert.equal((await f.read()).trees.length,0)
  assert.equal(branchCounts(f.project,f.board).total,null)
  f.project.kind='git'
  f.board.trees=[]
  assert.equal((await f.read()).summary.total,0)
  f.board.modules.worktrees.ok=false
  assert.equal((await f.read()).summary.total,null)
})

test('a real isolated Git repository exercises collect, divergence, dirty status, no remote and read-only enrichment',async()=>{
  const dist=resolve('dist')
  mkdirSync(dist,{recursive:true})
  const dir=mkdtempSync(join(dist,'board85-branches-'))
  const root=join(dir,'root'),tree=join(dir,'局部 改动')
  mkdirSync(root)
  // Only the fixture owns these branches. Do not fetch, merge, push, or use the developer checkout.
  const git=(cwd,...args)=>execFileSync('git',['-C',cwd,'-c','core.hooksPath='+join(dir,'empty-hooks'),
    '-c','user.name=Fixture','-c','user.email=fixture@example.invalid','-c','commit.gpgSign=false',...args],
    {encoding:'utf8',windowsHide:true,env:{...process.env,GIT_CONFIG_NOSYSTEM:'1',GIT_CONFIG_GLOBAL:join(dir,'empty-config')}})
  git(root,'init','-q','-b','main')
  git(root,'commit','--allow-empty','-qm','initial')
  git(root,'worktree','add','-q','-b','feat/test',tree)
  git(tree,'commit','--allow-empty','-qm','new work')
  const p={id:'isolated',path:root,name:'test',kind:'git',remote:''}
  const worktrees=[root,tree].map((path,i)=>({repoId:p.id,path,worktreeId:p.id+'::'+path,
    status:'inactive',isMainWorktree:!i,branch:i?'feat/test':'main',agents:[],liveTerminalCount:0}))
  const cliFn=async(cmd,op)=>{
    if(cmd==='worktree')return {worktrees}
    if(cmd==='agent')return {agents:[]}
    if(cmd==='bot')return {bots:[]}
    if(op==='worker-list')return {workers:[]}
    if(op==='run-list')return {runs:[]}
    throw Error('unexpected Orca method')
  }
  // Exercise both the real ref and worktree parsers on the positive path. Intercept only the remote boundary.
  const initial=await collect(p,{cliFn})
  const simulated=fixture(6,p.id)
  const {remote}=simulated,pr=remote.open.nodes[0]
  remote.defaultBranchRef.target.oid=pr.baseRefOid=initial.trees[0].git.head
  remote.refs.nodes[1].name=pr.headRefName=initial.trees[1].branch
  remote.refs.nodes[1].target.oid=pr.headRefOid=pr.commits.nodes[0].commit.oid=initial.trees[1].git.head
  const verified=await readBranches(p,initial,async(program,args)=>{
    if(program==='gh'||args.includes('remote'))return simulated.run(program,args)
    return execFileSync('git',args,{encoding:'utf8',windowsHide:true})
  })
  assert.deepEqual(actions(verified),['main','merge'])
  git(root,'commit','--allow-empty','-qm','base changed')
  writeFileSync(join(tree,'readme.md'),'fixture')
  const board=await collect(p,{cliFn})
  const before=git(root,'worktree','list','--porcelain')
  const report=await readBranches(p,board)
  assert.equal(report.online,false)
  assert.equal(report.commit.subject,'base changed')
  assert.equal(report.trees[1].folder,'局部 改动')
  assert.equal(report.trees[1].commit.subject,'new work')
  assert.equal(report.trees[1].changes,1)
  assert.deepEqual(report.trees[1].files,['readme.md'])
  assert.equal(report.trees[1].ahead,1)
  assert.equal(report.trees[1].behind,1)
  assert.deepEqual(actions(report),['main','review'])
  assert.equal(git(root,'worktree','list','--porcelain'),before)
  assert.equal(readFileSync(join(tree,'readme.md'),'utf8'),'fixture')
  publicOnly(report)
})

test('500 worktrees, one constant-size enrichment batch and zero extra portfolio calls',async t=>{
  const f=fixture(500)
  const start=performance.now()
  const s=branchCounts(f.project,f.board)
  assert.equal(f.calls.length,0)
  assert.deepEqual(s,{total:500,active:1,merge:null,clean:null,review:null,actionable:null})
  const mid=performance.now()
  const r=await f.read()
  assert.equal(r.trees.length,500)
  assert.equal(f.calls.length,4)
  assert.equal(r.summary.actionable,498)
  t.diagnostic('Synthetic, 500 worktrees. Portfolio '+(mid-start).toFixed(2)+' ms, detail '+(performance.now()-mid).toFixed(2)+' ms, '+Buffer.byteLength(JSON.stringify(r))+' B')
})

function panel(){
  const {window}=new JSDOM('<main></main>',{runScripts:'outside-only'})
  window.eval(readFileSync(new URL('../board85-branches.js',import.meta.url),'utf8'))
  const container=window.document.querySelector('main')
  const q=selector=>container.querySelector(selector),all=selector=>[...container.querySelectorAll(selector)]
  const select=i=>all('.bw-card')[i].click()
  const mount=(report,options)=>window.Board85Branches.mount(container,report,options)
  return {window,container,q,all,select,mount}
}

test('all cards, all five filters, avatar callback, stable selection, focus and cross-project remount',async()=>{
  const {window,container,q,all,select,mount}=panel()
  const f=fixture(),report=await f.read()
  let draws=0
  const state={}
  const options={state,avatar:(a,size)=>'<span class="avatar" data-avatar="'+a.botId+'-'+a.sub+'-'+a.active+'-'+size+'"></span>',
    afterRender:node=>{assert.equal(node,container);draws++}}
  mount(report,options)
  assert.equal(all('.bw-kpi').length,4)
  assert.equal(all('.bw-filter').length,5)
  for(const [i,n] of [6,1,1,1].entries()){
    all('.bw-kpi')[i].click()
    assert.equal(all('.bw-card').length,n)
    assert.equal(window.document.activeElement,all('.bw-kpi')[i])
  }
  assert.equal(q('aside .avatar').dataset.avatar,'team-true-false-24')
  assert.match(q('aside').textContent,/上次作业/)
  for(const [i,n] of [6,1,1,1,2].entries()){
    all('.bw-filter')[i].click()
    assert.equal(all('.bw-card').length,n)
    assert.equal(all('.bw-filter[aria-pressed=true]').length,1)
    if(i===3){
      assert.equal(q('aside .avatar').dataset.avatar,'team-false-true-24')
      assert.match(q('aside').textContent,/当前占用/)
    }
  }
  select(1)
  const old=all('.bw-filter')[2]
  mount(report,options)
  assert.equal(state.filter,'review')
  assert.equal(state.selectedId,report.trees[5].id)
  assert.match(q('aside').textContent,/无 PR · 远端无同名分支/)
  old.click()
  assert.equal(state.filter,'review')
  mount(report,{...options,worktreeId:report.trees[4].id})
  assert.equal(state.filter,'all')
  assert.equal(window.document.activeElement,all('.bw-card')[4])
  assert.match(q('aside').textContent,/领先 1 个提交 · 落后 1 个提交/)
  assert.match(q('aside').textContent,/2 项未提交改动/)
  assert.match(q('aside').textContent,/无 PR · 已推送/)
  assert.equal(q('aside').querySelectorAll('button').length,0)
  const before=draws
  select(3)
  assert.equal(draws,before+1)
  const g=fixture()
  g.project.id='second'
  for(const t of g.trees)t.id=t.id.replace('example::','second::')
  g.options.offline=true
  mount(await g.read(),options)
  assert.equal(state.filter,'all')
  assert.notEqual(state.selectedId,report.trees[0].id)
  assert.match(q('aside').textContent,/主干基线/)
  assert.match(container.textContent,/仅本地 Git 状态/)
  assert.doesNotMatch(container.textContent,/开放 PR|已推送，远端一致|已合并|检查通过/)
  publicOnly(container.innerHTML)
  mount(null,options)
  assert.equal(q('.bw-card'),null)
  assert.doesNotMatch(container.textContent,/tree-|example|origin|main/)
  window.close()
})

test('degraded v0.5 worktree coverage preserves dirty previews, stale counts and unavailable values',async()=>{
  const {window,container,mount,q,all,select}=panel()
  const board=makeDegradedSnapshot()
  const tree=board.trees[1]
  for(const [branch,git] of [
    ['same',{localAhead:0,localBehind:0}],['older',{localAhead:0,localBehind:3}],
    ['both',{localAhead:2,localBehind:1,changes:1}],['unreadable',null]]){
    board.trees.push({...tree,branch,id:'proj-deg::'+branch,path:'/private/'+branch,git:git&&{base:'main',changes:0,dirtyFiles:[],...git}})
  }
  const report=await readBranches(board.project,board,async()=>{throw Error('PRIVATE_FAILURE')})
  mount(report)
  assert.equal(all('.bw-card').length,6)
  assert.match(q('aside').textContent,/领先 1、落后 0/)
  assert.match(q('aside').textContent,/16 项未提交改动/)
  assert.match(q('aside').textContent,/其余 4 项已折叠/)
  select(1)
  assert.match(q('aside').textContent,/主干差异不可用/)
  assert.match(q('aside').textContent,/README\.md/)
  select(2)
  assert.match(q('aside').textContent,/与 main 一致/)
  select(3)
  assert.match(q('aside').textContent,/落后 3 个提交/)
  select(4)
  assert.match(q('aside').textContent,/领先 2 个提交 · 落后 1 个提交/)
  assert.match(q('aside').textContent,/1 项未提交改动/)
  select(5)
  assert.match(q('aside').textContent,/工作区状态不可读/)
  assert.doesNotMatch(q('aside').textContent,/工作区干净|与 main 一致|未记录（0）/)
  publicOnly(report)
  publicOnly(container.innerHTML)
  window.close()
})

test('team evidence only adds protection, unknown checks and missing worktree never imply a safe action',async()=>{
  const {window,container,mount,q,all,select}=panel()
  const f=fixture()
  f.remote.open.nodes[0].commits.nodes[0].commit.statusCheckRollup=null
  const report=await f.read()
  const id=report.trees[2].id
  const occupants=key=>key===id?[{botId:'team',name:'校对 <script>',worktreeId:id,active:true,child:true}]:[]
  mount(report,{occupants,worktreeId:id})
  assert.match(q('aside').textContent,/作业中 · 保留/)
  assert.match(q('aside').textContent,/校对 <script>/)
  assert.equal(q('script'),null)
  assert.deepEqual(all('.bw-value').map(v=>v.textContent),['6','2','0','0'])
  assert.equal(report.trees[2].action,'clean')
  select(1)
  assert.match(q('aside').textContent,/检查未跑或结果缺失/)
  assert.doesNotMatch(q('aside').textContent,/建议整合|可合入/)
  all('.bw-filter')[1].click()
  assert.equal(q('aside'),null)
  assert.match(container.textContent,/没有匹配的工作树/)
  mount(report,{worktreeId:'invalid'})
  assert.ok(q('aside').hidden)
  assert.match(container.textContent,/已不在本次清单中/)
  mount(report,{worktreeId:id,occupants:()=>[]})
  assert.match(q('aside').textContent,/建议清理/)
  window.close()
})
