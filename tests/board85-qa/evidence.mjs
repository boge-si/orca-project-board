// Supplements the original 21 gates. Keep condition-specific failures independent.
import test from 'node:test'
import assert from 'node:assert/strict'
import {join} from 'node:path'
import {pathToFileURL} from 'node:url'
import {readFileSync} from 'node:fs'
import {host,input,dispatchInput,embeddedPaths,remoteInput,occupancyInput,conflictInput,now,bundle,root,sha256,profile} from './host.mjs'
import {branch,chain} from './observations.mjs'
import {gitBridge} from './vcs.mjs'

await import(pathToFileURL(join(bundle,'board-data.js')))
const board=h=>h.request('board',{id:'red'})
const unsafe=/SECRET85|sid85-|bot-group-member-|(?:red|blue)::|\/home\/|[A-Z]:[\\/]+Users/i
const decisions=s=>[s.merge,s.clean,s.review,s.actionable]
function sample(t,d){
  const h=host(d)
  t.after(()=>{
    assert.deepEqual(h.unexpected,[])
    assert.deepEqual(h.writes,[])
  })
  return h
}

test('A2+ 只改冲突路径，真实树、任务、占用与汇总的稳定匿名引用可互查',async t=>{
  const paired=embeddedPaths(true),bad=embeddedPaths()
  const {path}=paired.trees.find(w=>w.displayName==='desk')
  bad.trees.find(w=>w.displayName==='desk').path=path
  assert.deepEqual(bad,paired)
  const h=sample(t,paired),b=await board(h)
  const row=branch(b,'topic/layout'),{first,native}=chain(b)
  assert.equal(b.branches.summary.total,9)
  assert.equal(row.action,'active')
  assert.equal(row.occupation.state,'active')
  assert.ok(row.occupation.current.some(a=>a.botId==='bot85-b'))
  const team=BoardData.team(b,now)
  assert.deepEqual(team.occupants(row.id).map(a=>a.id).sort(),[first.id,native.id].sort())
  assert.equal(team.task('same').worktreeId,row.id)
  assert.equal(team.task('same').branch,'topic/layout')
  assert.equal(b.tasks.find(t=>t.id==='same').space,row.id)
  const refresh=await board(h)
  assert.equal(branch(refresh,'topic/layout').id,row.id)
  const packet=await BoardData.load(h.request,{force:true})
  assert.equal(chain(packet.projects.find(p=>p.projectId==='red').snapshot).first.id,first.id)
  assert.doesNotMatch(JSON.stringify(packet),unsafe)
  assert.notEqual(branch(await h.request('board',{id:'blue'}),'topic/layout').id,row.id)
})

test('A2+ 路径一致的正例仍不得回传文件名。保留脏工作树和未提交计数',async t=>{
  const h=sample(t,embeddedPaths(true)),b=await board(h)
  const dusty=branch(b,'topic/dust')
  assert.equal(dusty.changes,1)
  assert.equal(branch(b,'topic/layout').action,'active')
  const fields=b.branches.trees.flatMap((r,i)=>r.files?.map((v,j)=>unsafe.test(v)?'branches.trees['+i+'].files['+j+']':'')||[])
  t.diagnostic(fields.filter(Boolean).join(',')||'no marked filenames')
  assert.equal(unsafe.test(JSON.stringify(dusty)),false,'topic/dust 携带私有标记')
  assert.equal(unsafe.test(JSON.stringify(b)),false)
})

for(const consistent of [false,true])test('A2 读取前取证 · '+(consistent?'路径一致':'路径冲突'),async t=>{
  const d=embeddedPaths(consistent),h=sample(t,d),desk=d.trees.find(w=>w.displayName==='desk')
  const b=await board(h)
  const gitTargets=h.attempts.filter(v=>v.exe==='git').map(({args})=>({
    dir:args[args.indexOf('-C')+1],op:args.find(k=>['status','rev-list'].includes(k))
  }))
  const reads=gitTargets.filter(r=>r.dir===desk.path||r.dir===desk.worktreeId.slice(5)).map(r=>r.op)
  const sessions=h.attempts.filter(v=>v.exe==='agent.listSessions'&&v.args.workspaceId===desk.worktreeId)
  t.diagnostic(JSON.stringify({reads,history:sessions.length,trees:b.trees.length,branches:b.branches.trees.length}))
  assert.ok(gitTargets.some(r=>r.dir===d.trees.find(w=>w.displayName==='dust').path&&r.op==='status'))
  assert.ok(!gitTargets.some(r=>r.dir.includes('/blue/')))
  assert.equal(branch(b,'topic/dust').changes,1)
  assert.equal(branch(await h.request('board',{id:'blue'}),'topic/layout').changes,0)
  const counts=[b.trees.length,b.branches.trees.length]
  const layout=[b.trees,b.branches.trees].map(rows=>rows.some(w=>w.branch==='topic/layout'))
  const offset=h.attempts.length
  const batch=await BoardData.load(h.request,{force:true})
  assert.ok(!h.attempts.slice(offset).some(v=>['git','gh','agent.listSessions'].includes(v.exe)))
  const card=batch.projects.find(p=>p.projectId==='red'),s=card.snapshot
  const summary=BoardData.build({...batch,now}).projects.find(p=>p.projectId==='red').summary
  t.diagnostic(JSON.stringify({branchSummary:card.branchSummary,workingBots:summary.workingBots,
    children:summary.children,contributors:s.agents.filter(n=>n.botId==='bot85-b').length}))
  assert.deepEqual({reads,history:sessions.length,counts,layout},consistent?
    {reads:['status','rev-list'],history:1,counts:[9,9],layout:[true,true]}:
    {reads:[],history:0,counts:[8,8],layout:[false,false]})
  assert.equal(card.branchSummary.total,consistent?9:null)
  assert.equal(card.branchSummary.active,consistent?4:null)
  assert.deepEqual(decisions(card.branchSummary),[null,null,null,null])
  assert.deepEqual([summary.workingBots,summary.children,summary.dispatchTotal],consistent?[4,3,4]:[3,0,4])
  assert.equal(b.modules.worktrees.partial,!consistent)
  for(const row of [s,b]){
    assert.equal(row.agents.some(n=>n.botId==='bot85-b'),consistent)
    assert.equal(!!row.tasks.find(t=>t.id==='same').agentId,consistent)
    assert.equal(BoardData.team(row,now).task('check').botId,'bot85-c')
  }
})

for(const version of ['m1','r1'])test('D0 只读桥拒绝未登记项目、非主目录、追加参数、任意程序和未核实的远端 · '+version,()=>{
  const d=input(),p=d.repos[0].path
  const invoke=gitBridge(d,new Set(),[],op=>{throw Error('reject '+op)},version)
  const local=['--no-optional-locks','-C',p]
  const quoted=['--no-optional-locks','-c','core.quotePath=false','-C',p]
  const old=[...local,'-c','core.quotePath=false']
  const work=['worktree','list','--porcelain']
  const registered=version==='m1'?old:local
  assert.match(invoke('git',[...registered,...work]),/branch refs\/heads\/main/)
  for(const args of [
    [...(version==='m1'?local:old),...work],[...quoted,...work],[...registered,...work,'-z'],
    [...registered.map(v=>v===p?d.trees[1].path:v),...work],
    [...registered.map(v=>v===p?'/unregistered':v),...work],
    [...local,'status'],[...local,'fetch'],[...local,'worktree','remove','sample'],
    [...local,'config','--list'],[...local,'push','origin','main']
  ])assert.throws(()=>invoke('git',args),/reject/)
  for(const exe of ['sh','git.exe','node','gh'])assert.throws(()=>invoke(exe,['api','graphql']),/reject/)
})

test('D0 完整只读查询、仓库、参数及每次 origin 证据逐项绑定',t=>{
  const text=readFileSync(join(root,'src/board85-branches.ts'),'utf8')
  const parts=text.match(/const query=\[([\s\S]+?)\]\.join\(' '\)/)?.[1]
  assert.ok(parts)
  const q='query='+[...parts.matchAll(/'([^']+)'/g)].map(m=>m[1]).join(' ')
  assert.ok(q.startsWith('query=query(')&&!/\bmutation\b|\bsubscription\b|\bbody\b|\bauthor\b/.test(q))
  assert.equal(Buffer.byteLength(q),838)
  assert.equal(sha256(q),'206befe6e671d19b21d0f4d8e19fbcd5cb1bc79d80e2010a4d84176048e16965')
  const d=remoteInput('empty'),p=d.repos[0].path
  const run=gitBridge(d,new Set(),[],op=>{throw Error('reject '+op)},profile)
  const args=['api','graphql','--hostname','github.com','-f',q,'-f','owner=qa85-only','-f','name=red-sample']
  assert.throws(()=>run('gh',args),/reject/)
  run('git',['--no-optional-locks','-C',p,...(profile==='m1'?['-c','core.quotePath=false']:[]),'remote','get-url','origin'])
  for(const [i,value] of [[3,'example.invalid'],[5,q+' '],[5,'query=mutation{}'],[7,'owner=else'],[9,'name=else']])
    assert.throws(()=>run('gh',args.with(i,value)),/reject/)
  assert.throws(()=>run('gh',[...args,'--paginate']),/reject/)
  assert.equal(JSON.parse(run('gh',args)).data.repository.open.totalCount,0)
  assert.throws(()=>run('gh',args),/reject/)
  t.diagnostic(profile+' / 838 UTF-8 bytes / '+sha256(q))
})

test('B9 换窗格仍能从汇总定位，同一窗格复用给另一会话时不可继承原定位',async t=>{
  const data=dispatchInput(),h=sample(t,data)
  const batch=await BoardData.load(h.request,{force:true})
  const before=chain(batch.projects.find(p=>p.projectId==='red').snapshot).last
  const lab=data.trees.find(w=>w.displayName==='lab').agents[0]
  const worker=data.workers.find(w=>w.taskId==='check')
  lab.paneKey=worker.paneKey='new-lab'
  const moved=await board(h),same=chain(moved).last
  lab.orcaSessionId=worker.orcaSessionId='sid85-review-new'
  data.tasks.find(t=>t.row.id==='check').agent='review-new'
  const reused=await board(h),other=chain(reused).last
  const flags=[before.id===same.id,other.id!==same.id,BoardData.team(moved,now).agent(before.id)?.botId==='bot85-c',
    !BoardData.team(reused,now).agent(before.id)]
  t.diagnostic('换窗格稳定、复用隔离、旧引用可达、旧引用失效 '+JSON.stringify(flags))
  assert.deepEqual(flags,[true,true,true,true])
  for(const b of [batch,moved,reused])assert.doesNotMatch(JSON.stringify(b),/sid85-|new-lab|bot-group-member-/)
})

for(const ended of [false,true])test('B3+ 单独占用工作树的冲突者及子级均不得指认候选姓名 · 结束 '+ended,async t=>{
  const d=conflictInput(),lab=d.trees.find(w=>w.displayName==='lab')
  const isolated=d.trees.find(w=>w.displayName==='behind')
  isolated.agents=lab.agents.splice(1)
  if(ended)for(const a of isolated.agents)a.state='done'
  const b=await board(sample(t,d)),isolatedRow=branch(b,'topic/behind')
  assert.deepEqual(branch(b,'topic/check').occupation.current.map(p=>p.botId),['bot85-c'])
  assert.equal(isolatedRow.occupation.state,ended?'unknown':'active')
  assert.deepEqual(isolatedRow.occupation.current,[])
  assert.equal(isolatedRow.occupation.last,null)
  assert.doesNotMatch(JSON.stringify(isolatedRow),/文竹|白桦|bot85-[bc]/)
})

for(const remote of [undefined,'other','offline','denied','incomplete','truncated','empty','verified']){
  test('D4 匿名宿主 Git 与远端分开判定 · '+(remote||'无 origin'),async t=>{
    const h=sample(t,remoteInput(remote))
    const p=await BoardData.load(h.request,{force:true})
    assert.deepEqual(decisions(p.projects.find(r=>r.projectId==='red').branchSummary),[null,null,null,null])
    assert.ok(!h.calls.some(c=>/^(git|gh) /.test(c)))
    const b=await board(h),r=b.branches
    assert.equal(b.modules.git.ok,true)
    assert.equal(b.modules.git.partial,false)
    const reached=!['other',undefined].includes(remote)
    assert.equal(h.calls.filter(c=>c.startsWith('gh ')).length,reached?1:0)
    for(const op of ['refs','worktrees','origin'])assert.equal(h.calls.filter(c=>c==='git '+op).length,1)
    assert.equal(r.online,['verified','empty','truncated'].includes(remote))
    assert.equal(r.openPrCount,!r.online?null:remote==='empty'?0:1)
    if(remote==='truncated')assert.ok(r.partial)
    const ahead=branch(b,'topic/ahead'),merged=branch(b,'topic/merged')
    assert.equal(ahead.ahead,3)
    assert.equal(ahead.behind,0)
    assert.equal(ahead.changes,0)
    assert.equal(branch(b,'topic/check').action,'active')
    assert.equal(branch(b,'main').action,'main')
    assert.equal(branch(b,'topic/dust').action,'review')
    assert.equal(branch(b,'topic/behind').action,'review')
    const ready=remote==='verified'
    assert.deepEqual([ahead.action,merged.action],ready?['merge','clean']:['review','review'])
    assert.deepEqual([r.summary.total,r.summary.active],[9,4])
    t.diagnostic(JSON.stringify([r.online,r.openPrCount,r.summary]))
    // Only a complete, successful empty list can establish zero merge and cleanup candidates.
    assert.deepEqual(decisions(r.summary),ready?[1,1,2,4]:remote==='empty'?[0,0,4,4]:[null,null,4,null])
    if(ready){
      assert.deepEqual([ahead.pr.number,ahead.pr.checks,ahead.pr.ready,merged.pr.state],[85,'passed',true,'MERGED'])
      assert.equal(ahead.commit.subject,'匿名提交')
      assert.equal(ahead.commit.time,1798516700000)
    }
    assert.doesNotMatch(JSON.stringify([r.repo,r.notice,r.sync,b.warnings]),unsafe)
  })
}

test('D5 Git 全失败仍有五项活跃证据。缺占用不能推成空闲或处置数',async t=>{
  const h=sample(t,occupancyInput())
  const before=await board(h),offset=h.calls.length
  h.fail.add('git')
  const b=await board(h),r=b.branches
  assert.equal(b.modules.git.ok,false)
  assert.equal(r.trees.length,9)
  assert.equal(r.openPrCount,null)
  assert.equal(r.summary.total,9)
  assert.equal(r.summary.active,null)
  assert.equal(r.trees.filter(w=>w.action==='active').length,5)
  assert.equal(branch(b,'topic/blank').occupation.state,'unknown')
  assert.equal(branch(b,'topic/behind').occupation.current[0].botId,'bot85-b')
  assert.ok(r.trees.every(w=>w.changes===null&&w.ahead===null&&w.behind===null))
  assert.ok(!h.calls.some(c=>c.startsWith('gh ')))
  for(const r of before.branches.trees)assert.deepEqual(branch(b,r.branch).occupation,r.occupation)
  t.diagnostic(JSON.stringify(r.summary))
  assert.deepEqual(decisions(r.summary),[null,null,null,null])
  assert.ok(!h.calls.slice(offset).some(c=>/^git (refs|worktrees|origin)$/.test(c)))
})

test('D6 仅删除 collect 的 Git 模块状态，保留所有成功样例事实，仍不可推断处置数',async t=>{
  const h=sample(t,remoteInput('verified'))
  const {original,report}=await h.withoutGitModule()
  assert.ok(original.ok&&!original.partial)
  assert.equal(report.trees.length,9)
  assert.equal(report.summary.active,4)
  assert.ok(!report.trees.some(w=>['merge','clean'].includes(w.action)))
  t.diagnostic(JSON.stringify(report.summary))
  assert.deepEqual(decisions(report.summary),[null,null,null,null])
})
