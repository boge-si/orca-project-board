// The original 15 tests and their input module remain byte-for-byte intact.
// Reuse only the pinned anonymous generators, before the old host's command bridge.
import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {createHash} from 'node:crypto'
import {runInNewContext} from 'node:vm'
import {join} from 'node:path'
import {pathToFileURL} from 'node:url'
import {host,bundle,root,sha256} from './host.mjs'
import {only} from './observations.mjs'

await import(pathToFileURL(join(bundle,'board-data.js')))
const source=readFileSync(join(root,'tests/board81-qa-fixture.mjs'),'utf8').replaceAll('\r','')
assert.equal(sha256(source),'02d52833b4cb123eacf94c12d40aeea6927e0a84718f8e88a2b8effecc313c16')
const body=source.slice(source.indexOf('export const date'),source.indexOf('const require='))+
  source.slice(source.indexOf('export const bulkSize'),source.indexOf('export function host'))
const {inputs,bots,now,manyItems,bulkSize,fingerprint}=runInNewContext(
  body.replaceAll('export const ','const ')+'\n;({inputs,bots,now,manyItems,bulkSize,fingerprint})',{createHash})
assert.equal(fingerprint,sha256(JSON.stringify(inputs)))
const privateId=/QA_UID|QA_SESSION|recordKey|qa-[ab]::|qa-[ab]-(?:child|live|ended|archive-|other)|QA_PRIVATE_(?:RESULT|DETAIL|OUTCOME|GATE)/
const metrics={projects:2,bots:3,memberships:4,workingBots:3,main:4,children:2,mainRecords:22,
  childRecords:4,decisions:1,blocked:1,dispatchDone:5,dispatchTotal:7,delivered:3}
const read=(h,id='qa-a')=>h.request('board',{id})
const getBatch=h=>BoardData.load(h.request,{force:true})
function setup(t,options={}){
  const data=structuredClone({
    now,repos:inputs.map(p=>p.repo),trees:inputs.map(p=>p.tree),bots,chats:[],
    items:inputs.flatMap(p=>options.bulk?manyItems(p):p.items),
    workers:inputs.flatMap(p=>p.workers),gates:inputs.flatMap(p=>p.gates.map(g=>({...g,run_id:p.tasks[0].run_id}))),
    tasks:inputs.flatMap(p=>[...p.tasks,{...p.tasks[0],id:'unassigned',display_name:'无派发依据'}].map(row=>({row}))),
    layouts:inputs.map(p=>['layout-'+p.repo.id,p.layout]),status85:'? QA_PRIVATE_FILE\0'
  })
  data.sessions=workspaceId=>[{sessionId:'QA_SESSION_OLD',workspaceId,agent:'codex',messageCount:4,totalTokens:80}]
  if(options.unclaimed)data.items.push({...data.items[0],number:91,uid:'QA_UID_UNSCOPED',
    owner:{botId:'qa-bot-common'},title:'独立补录演练',links:[]})
  if(options.reduced){
    // Select on input facts, before anonymization. All history and counts are from the production collector.
    for(const w of data.trees)w.agents=w.agents.filter(a=>w.repoId==='qa-a'?
      ['qa-a-ended','qa-a-child'].includes(a.paneKey):a.paneKey==='qa-b-live')
    delete data.trees[1].agents[0].children
  }
  const h=host(data)
  t.after(()=>{
    assert.deepEqual(h.unexpected,[])
    assert.ok(!h.calls.some(c=>c.startsWith('gh ')))
    if(!options.unclaimed)assert.deepEqual(h.writes,[])
  })
  return h
}

test('81:58 同名项目、旧分组、重派、父子及旧历史用量独立',async t=>{
  t.diagnostic('81 data fingerprint '+fingerprint)
  const h=setup(t)
  const catalog=await h.request('projects')
  assert.equal(catalog.focused,'qa-a')
  assert.deepEqual(catalog.projects.map(p=>[p.id,p.name]),[['qa-a','同名项目'],['qa-b','同名项目']])
  const peerIds=new Set()
  for(const [id,label,total,done,attempts,count] of [['qa-a','甲',5,4,6,21],['qa-b','乙',2,1,2,5]]){
    const b=await read(h,id)
    assert.deepEqual([b.partial,b.project.id,b.tasks.length,b.tasks.filter(x=>x.status==='success').length,
      b.dispatchCount,b.agents.length,b.usage[0].tokens],[false,id,total,done,attempts,count,80])
    assert.ok(b.tasks.every(x=>x.name.startsWith(label)&&x.name!=='无派发依据'))
    assert.equal(b.tasks[0].current,id+'-d0')
    assert.equal(b.tasks[0].attempts.length,id==='qa-a'?2:1)
    assert.deepEqual([b.stages[0].name,b.stages[0].accepted],[label+'本地里程碑',id==='qa-a'])
    const sub=only(b.agents,a=>a.state==='done'&&a.parent,'结束的子级')
    const ended=only(b.agents,a=>a.id===sub.parent,'已结束父级')
    assert.deepEqual([ended.state,ended.botId,sub.botId],['done','qa-bot-'+id.at(-1),'qa-bot-'+id.at(-1)])
    const live=only(b.agents,a=>a.botId==='qa-bot-common'&&a.state==='working','共享成员')
    assert.ok(only(b.agents,a=>a.parent===live.id,'活跃子级').nativeChild)
    for(const a of b.agents){
      assert.match(a.id,/^observed-[a-f0-9]{24}$/)
      assert.ok(!peerIds.has(a.id))
      peerIds.add(a.id)
    }
    assert.doesNotMatch(JSON.stringify(b),privateId)
  }
})

test('81:99 双项目各 1400 项中文分页，唯一、无漏项，不混入对方来源',async t=>{
  const h=setup(t,{bulk:true})
  await h.request('projects')
  for(const id of ['qa-a','qa-b']){
    const b=await read(h,id)
    assert.equal(b.partial,false)
    assert.equal(b.stages.length,bulkSize+1)
    assert.equal(new Set(b.stages.map(s=>s.id)).size,bulkSize+1)
    const rows=b.stages.filter(s=>!s.editable)
    assert.equal(rows.length,bulkSize)
    assert.ok(rows.every(s=>s.name.startsWith(id.at(-1)+'第')))
    assert.equal(new Set(rows.map(s=>s.name)).size,bulkSize)
    assert.doesNotMatch(JSON.stringify(b),privateId)
  }
})

test('81:114 预览、确认、撤销单项，旧任务、同名项目和只读 MCP 不变',async t=>{
  const h=setup(t,{unclaimed:true})
  const id='qa-a',b=await read(h),peer=await read(h,'qa-b')
  const {choices}=await h.request('findLinks',{id,lookup:'91'})
  const key=choices.find(c=>c.key.startsWith('item-')).key
  const edit={id,key,lookup:'91',revision:b.linkRevision,remove:false}
  const plan=await h.request('previewLink',edit)
  assert.equal(plan.impact.added.length,1)
  assert.deepEqual(h.writes,[])
  const before=structuredClone([...h.storage])
  await assert.rejects(h.request('link',{...edit,review:'unconfirmed'}))
  assert.deepEqual([...h.storage],before)
  await h.request('link',{...edit,review:plan.review})
  const linked=await read(h)
  assert.equal(linked.stages.filter(s=>s.name==='独立补录演练').length,1)
  assert.doesNotMatch(JSON.stringify([...h.storage]),/QA_UID|recordKey|独立补录演练/)
  assert.deepEqual((await read(h,'qa-b')).stages,peer.stages)
  const {query}=h.mcp()
  for(const {projectId} of (await query('list_projects',{})).items)
    assert.doesNotMatch(JSON.stringify(await query('list_milestones',{projectId})),/独立补录演练|recordKey|link-item-/)
  const undo={id,key,remove:true,revision:linked.linkRevision}
  const removal=await h.request('previewLink',undo)
  assert.equal(removal.impact.removed.length,1)
  await h.request('link',{...undo,review:removal.review})
  const restored=await read(h)
  assert.deepEqual(restored.stages,b.stages)
  for(const snap of [linked,restored]){
    assert.deepEqual(snap.tasks,b.tasks)
    assert.equal(snap.dispatchCount,6)
  }
  assert.deepEqual(h.writes,['sources-qa-a','sources-qa-a'])
  assert.doesNotMatch(JSON.stringify([...h.storage]),/QA_UID|recordKey|独立补录演练/)
})

test('81:192 强制重读编排故障，恢复后逐项核对指标和单板，批次不落盘',async t=>{
  const h=setup(t),stored=structuredClone([...h.storage])
  await h.request('projects')
  h.fail.add('orchestration task-list')
  const failed=await getBatch(h)
  assert.ok(failed.partial&&failed.projects.length===2&&failed.projects.every(p=>p.partial))
  assert.doesNotMatch(JSON.stringify(failed),/QA_PRIVATE_ERROR|SECRET85_ERROR/)
  h.fail.clear()
  const retry=await getBatch(h),m=BoardData.build({...retry,now})
  assert.equal(retry.partial,false)
  for(const [k,v] of Object.entries(metrics))assert.equal(m.summary[k],v,k)
  assert.equal(m.bots.filter(b=>b.name==='同名成员').length,2)
  assert.doesNotMatch(JSON.stringify(await read(h)),privateId)
  assert.deepEqual([...h.storage],stored)
})

test('81:247 宿主仅供甲一主一子结束，乙一主运行。计数含当前，凭匿名 ID 可回查',async t=>{
  const h=setup(t,{reduced:true})
  const projects=await Promise.all(['qa-a','qa-b'].map(async projectId=>({
    projectId,snapshot:await read(h,projectId),partial:false,projectName:'同名项目'
  })))
  const counts=s=>[s.mainRecords,s.childRecords,s.main,s.children]
  assert.deepEqual(counts(BoardData.build({projects,now}).summary),[2,1,1,0])
  for(const [i,expected] of [[0,[1,1,0,0]],[1,[1,0,1,0]]]){
    const single=BoardData.build({projects:[projects[i]],now})
    assert.deepEqual(counts(single.summary),expected)
    const {snapshot,projectId}=projects[i]
    assert.equal(BoardData.team(snapshot,now).nodes.filter(n=>n.active).length,i)
    for(const key of ['mainRecords','childRecords']){
      const refs=single.details[key]
      assert.equal(refs.length,single.summary[key])
      for(const ref of refs){
        assert.equal(ref.projectId,projectId)
        assert.equal(ref.op,'agent')
        assert.ok(snapshot.agents.some(a=>a.id===ref.id))
        assert.ok(!projects[1-i].snapshot.agents.some(a=>a.id===ref.id))
      }
    }
  }
})
