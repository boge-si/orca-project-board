import {test} from 'node:test'
import assert from 'node:assert/strict'
import {
  LAYOUT_SCHEMA_VERSION,
  linkBoard,
  makeStages,
  readLayout,
  usageFor,
  type Inputs,
  type Item,
  type Task,
  type Assignment,
  type Session
} from './core.ts'
import {
  classifyCliError,
  execOrcaCli,
  fetchRunList,
  readGit,
  resolveOrcaCli
} from './reader.ts'
import {history, readStoredLayout, saveOrganizedLayout} from './worker.ts'

function fixture():Inputs {
  const sid='proj::C:/repo'
  const task=(id:string):Task=>({id,run:'run',name:id,status:'completed',deps:[],created:'',finished:'',parent:'',result:'',current:''})
  const attempt=(id:string,task:string,space:string):Assignment=>({id,task,run:'run',space,agent:'codex',model:'',state:'succeeded'})
  const item=(id:string,url:string,dispatches:string[]=[]):Item=>({id,number:1,owner:'bot',title:id,state:'in_progress',
    created:0,detail:'',urls:[url],dispatches})
  return {
    project:{id:'proj',name:'测试',kind:'git',path:'C:/repo',remote:'github.com/team/repo'},
    spaces:[{id:sid,path:'C:/repo',name:'main',main:true,state:'active',updated:0,branch:'main',terminals:0,bot:'',parent:'',
      agents:[{id:'kid',parent:'outer',workspace:sid,name:'child',provider:'codex',session:'s1',updated:0,state:'working',job:'t1'}]}],
    people:new Map([['outer','父会话']]),runs:new Map([['run','测试运行']]),
    tasks:[{...task('t1'),deps:['t2','other']},task('t2'),task('other')],
    assignments:[attempt('new','t1',sid),attempt('old','t1',sid),attempt('gone','t2','proj::C:/old'),
      attempt('other','other','proj2::C:/repo')],
    items:[item('dispatch','',['new','old','other']),item('remote','https://github.com/Team/repo/pull/2'),
      item('wrong','https://github.com/team/repo2/issues/1',['other']),item('foreign','https://elsewhere.test/team/repo')],
    gates:[{task:'other',title:'外部',state:'open'},{task:'t1',title:'决策',state:'open'}]
  }
}

test('按项目范围隔离任务、派发、依赖和决策，保留已清理工作树',()=>{
  const b=linkBoard(fixture())
  assert.equal(b.tasks.length,2)
  assert.equal(b.dispatchCount,3)
  assert.deepEqual(b.tasks[0].deps,['t2'])
  assert.equal(b.tasks[0].current,'new')
  assert.equal(b.tasks[0].attempts.length,2)
  assert.equal(b.tasks[1].historical,true)
  assert.deepEqual(b.gates.map(g=>g.task),['t1'])
})
test('父会话可在其他工作区，只带回匹配的协调者',()=>{
  const b=linkBoard(fixture())
  assert.deepEqual(b.parents,[{id:'outer',name:'父会话'}])
  assert.equal(b.tasks[0].agentId,'kid')
  assert.equal(b.tasks[0].coordinator,'父会话')
  assert.equal(b.tasks[1].agentId,'')
})
test('只采纳本项目派发或精确仓库链接，每个任务只归组一次',()=>{
  const {items}=linkBoard(fixture())
  assert.deepEqual(items.map(i=>i.id),['dispatch','remote'])
  assert.deepEqual(items[0].tasks,['t1'])
})
test('本地分组覆盖自动归属，重新排序和删除后恢复原归属',()=>{
  const {items,tasks}=linkBoard(fixture())
  const layout=readLayout({groups:[{id:'local-1',name:'  验收  ',tasks:['t1','t2'],due:'2026-12-25',accepted:false}],
    order:['local-1','remote','dispatch']})
  const groups=makeStages(items,tasks,layout)
  assert.deepEqual(groups.map(g=>g.id),layout.order)
  assert.equal(groups[0].name,'验收')
  assert.deepEqual(groups.map(g=>g.tasks),[['t1','t2'],[],[]])
  assert.deepEqual(makeStages(items,tasks,{groups:[],order:[]})[0].tasks,['t1'])
})
test('拒绝空名称和重复归属',()=>{
  const group={id:'local-1',name:'验收',accepted:false,due:'',tasks:['t1']}
  assert.throws(()=>readLayout({groups:[{...group,name:' '}],order:[]}))
  assert.throws(()=>readLayout({groups:[group,{...group,id:'local-2'}],order:[]}))
})
test('仅累计当前项目，按智能体和会话去重，缺少 Token 时保留未知',()=>{
  const one:Session={sessionId:'1',agent:'codex',workspaceId:'A',messageCount:3,totalTokens:45}
  const stats=usageFor([{id:'A'},{id:'B'}],[one,one,{...one,sessionId:'2',workspaceId:'B',totalTokens:0},
    {...one,sessionId:'3',workspaceId:'C'}])
  assert.equal(stats[0].messages,3)
  assert.equal(stats[0].tokens,45)
  assert.equal(stats[1].tokens,null)
  assert.equal(stats[1].recorded,0)
})

// --- v0.3 Tests ---

test('v0.3 ID 优先关联任务与会话，唯一标题回退标记为推断，并透传遥测与机器人信息',()=>{
  const f=fixture()
  f.spaces[0].agents.push({
    id:'agent-by-id',parent:'outer',workspace:f.spaces[0].id,name:'精确匹配会话',
    provider:'claude',session:'sess-exact',updated:100,state:'working',job:'不同标题'
  })
  f.tasks.push({id:'t-exact',run:'run',name:'精确任务',status:'in_progress',deps:[],created:'2026-12-24',finished:'',parent:'',result:'',current:'disp-exact'})
  f.assignments.push({
    id:'disp-exact',task:'t-exact',run:'run',space:f.spaces[0].id,agent:'claude',model:'claude-sonnet',
    state:'in_progress',sessionId:'sess-exact',role:'worker',liveness:'live',stage:'working',
    attention:{requiresAction:true,categories:['approval_needed']},nextAction:'approve'
  })
  f.bots=[{id:'b1',name:'父会话',agent:'codex',kind:'codex',state:'paused',paused:true,specialty:'总控协调'}]
  const b=linkBoard(f)
  const inferred=b.tasks.find(t=>t.id==='t1')!
  assert.equal(inferred.agentId,'kid')
  assert.equal(inferred.agentLinkSource,'title_inferred')
  assert.equal(inferred.agentLinkInferred,true)
  const exact=b.tasks.find(t=>t.id==='t-exact')!
  assert.equal(exact.agentId,'agent-by-id')
  assert.equal(exact.agentLinkSource,'id')
  assert.equal(exact.agentLinkInferred,false)
  const matchedAgent=b.agents.find(a=>a.id==='agent-by-id')!
  assert.equal(matchedAgent.liveness,'live')
  assert.equal(matchedAgent.stage,'working')
  assert.equal(matchedAgent.nextAction,'approve')
  assert.equal(matchedAgent.attention?.requiresAction,true)
  assert.equal(b.parents[0].paused,true)
  assert.equal(b.parents[0].specialty,'总控协调')
})

test('v0.3 schemaVersion 与 v0.2 向上升级及回滚兼容',()=>{
  const v02={groups:[{id:'local-1',name:'阶段一',accepted:false,due:'2026-12-30',tasks:['t1']}],order:['local-1']}
  const parsedV02=readLayout(v02)
  assert.deepEqual(parsedV02,v02)

  const v03={schemaVersion:LAYOUT_SCHEMA_VERSION,revision:4,groups:v02.groups,order:v02.order}
  const parsedV03=readLayout(v03)
  assert.equal(parsedV03.schemaVersion,1)
  assert.equal(parsedV03.revision,4)

  // 模拟回滚到 v0.2 规则（只解构 groups 和 order，忽略新增字段）
  const v02Compat=(raw:Record<string,unknown>)=>({groups:raw.groups,order:raw.order})
  const rolledBack=readLayout(v02Compat(JSON.parse(JSON.stringify(parsedV03))))
  assert.deepEqual(rolledBack,v02)

  assert.throws(()=>readLayout({...v02,schemaVersion:99}),/存储版本/)
  assert.throws(()=>readLayout({...v02,schemaVersion:0}),/存储版本/)
  assert.throws(()=>readLayout({...v02,revision:-1}),/修订号/)
})

test('v0.3 存储损坏回退且不静默覆盖、多窗口修订号冲突检测、发布失败回滚原记录',async()=>{
  const map=new Map<string,any>()
  const storage={
    async get(k:string){return map.get(k)},
    async set(k:string,v:any){map.set(k,v)},
    async delete(k:string){map.delete(k)}
  }
  const key='layout-p1'
  // 1) Corrupt record in storage: degrades without overwriting!
  map.set(key,{groups:'BROKEN_NOT_ARRAY',order:123})
  const degraded=await readStoredLayout(storage,'p1')
  assert.equal(degraded.corrupt,true)
  assert.ok(degraded.warning)
  assert.deepEqual(degraded.layout.groups,[])
  assert.deepEqual(map.get(key),{groups:'BROKEN_NOT_ARRAY',order:123})

  // 2) Explicit re-save recovers cleanly to revision 1 with schemaVersion 1
  const valid={groups:[{id:'local-1',name:'恢复组',accepted:false,due:'',tasks:['t1']}],order:['local-1']}
  const saved1=await saveOrganizedLayout(storage,'p1',valid,0,async()=>{})
  assert.equal(saved1.revision,1)
  assert.equal(map.get(key).schemaVersion,LAYOUT_SCHEMA_VERSION)

  // 3) Stale expectedRevision (multi-panel conflict) throws conflict and preserves revision 1
  await assert.rejects(
    ()=>saveOrganizedLayout(storage,'p1',{groups:[],order:[]},0,async()=>{}),
    (err:any)=>err?.code==='conflict'
  )
  assert.equal(map.get(key).revision,1)
  assert.equal(map.get(key).groups[0].name,'恢复组')

  // 4) Sharing publish failure rolls back storage to original record
  map.set('share-p1',true)
  await assert.rejects(
    ()=>saveOrganizedLayout(storage,'p1',{groups:[],order:[]},1,async()=>{throw Error('disk full')}),
    /disk full/
  )
  assert.equal(map.get(key).revision,1)
  assert.equal(map.get(key).groups[0].name,'恢复组')
})

test('v0.3 readGit 隔离 rev-list 失败并折叠超过 12 条脏文件',async()=>{
  const dirtyLines=Array.from({length:16},(_,i)=>`1 .M N... 100644 100644 100644 a b src/f${i}.ts`).join('\0')
  const porcelain=`# branch.upstream origin/feat\0# branch.ab +2 -1\0${dirtyLines}\0`
  const git=await readGit({path:'C:/repo',main:false},'main',async(...args)=>{
    if(args[0]==='status') return porcelain
    if(args[0]==='rev-list') throw Error('unknown revision refs/heads/main')
    return ''
  })
  assert.equal(git.upstream,'origin/feat')
  assert.equal(git.ahead,2)
  assert.equal(git.behind,1)
  assert.equal(git.changes,16)
  assert.equal(git.dirtyFiles.length,12)
  assert.equal(git.localAhead,null)
  assert.equal(git.localBehind,null)
  assert.equal(git.divergenceUnavailable,true)
})

test('v0.3 run-list 完整分页，并在截断、重复游标或超页上限时标记不完整',async()=>{
  // Complete 3-page pagination
  const pages:Record<string,any>={
    '':{runs:[{id:'r1',objective:'A'}],nextCursor:'c1'},
    'c1':{runs:[{id:'r2',objective:'B'}],nextCursor:'c2'},
    'c2':{runs:[{id:'r3',objective:'C'}]}
  }
  const full=await fetchRunList(async(...args)=>{
    const idx=args.indexOf('--cursor')
    return pages[idx>=0?args[idx+1]:'']
  })
  assert.equal(full.incomplete,false)
  assert.deepEqual(full.items.map(r=>r.id),['r1','r2','r3'])

  // Truncated flag marks incomplete
  const trunc=await fetchRunList(async()=>({runs:[{id:'r1',objective:'A'}],truncated:true}))
  assert.equal(trunc.incomplete,true)

  // Repeated cursor stops safely and marks incomplete
  const loop=await fetchRunList(async()=>({runs:[{id:'r1',objective:'A'}],nextCursor:'same'}))
  assert.equal(loop.incomplete,true)
  assert.equal(loop.items.length,2)

  // Page cap marks incomplete
  let n=0
  const capped=await fetchRunList(async()=>({runs:[{id:'r'+(++n),objective:'X'}],nextCursor:'c'+n}),3)
  assert.equal(capped.incomplete,true)
  assert.equal(capped.items.length,3)
})

test('v0.3 Windows orca.cmd shim 回退与错误分类',async()=>{
  assert.deepEqual(resolveOrcaCli({LOCALAPPDATA:'C:\\Local'},'win32',p=>p.endsWith('orca.cmd')),['C:\\Local\\Programs\\orca\\resources\\bin\\orca.cmd'])
  assert.deepEqual(resolveOrcaCli({LOCALAPPDATA:'C:\\Local'},'win32',()=>false),['orca','orca.cmd'])
  assert.deepEqual(resolveOrcaCli({ORCA_CLI_COMMAND:'custom-orca.cmd'},'win32',()=>false),['custom-orca.cmd'])

  const calls:string[]=[]
  const res=await execOrcaCli(['repo','list'],{
    candidates:['orca','orca.cmd'],
    platform:'win32',
    env:{ComSpec:'cmd.exe'},
    runner:async(file,args)=>{
      calls.push(file+' '+args.join(' '))
      if(file==='orca') throw Object.assign(new Error('not found'),{code:'ENOENT'})
      return {stdout:JSON.stringify({ok:true,result:{repos:[]}})}
    }
  })
  assert.deepEqual(res,{repos:[]})
  assert.equal(calls.length,2)
  assert.ok(calls[1].startsWith('cmd.exe /d /s /c orca.cmd'))

  assert.match(classifyCliError({code:'ENOENT'}),/未找到 Orca CLI/)
  assert.match(classifyCliError({code:'ETIMEDOUT'}),/超时/)
  assert.match(classifyCliError({message:'unknown command foo'}),/版本或输出格式不兼容/)
})

test('v0.3 worker history() 并发限流且保留 >100 截断与缺失 Token 未知语义',async()=>{
  let active=0, peak=0
  const fakeOrca={
    host:{
      has:()=>true,
      async call(method:string,params:any){
        if(method==='workspace.list'){
          return {
            workspaces:Array.from({length:6},(_,i)=>({id:'ws-'+i,kind:'worktree',name:'w'+i,path:'C:/r'+i,branch:'b'+i,hostId:'local'})),
            truncated:false
          }
        }
        active++
        peak=Math.max(peak,active)
        await new Promise(r=>setTimeout(r,15))
        active--
        const idx=Number(params.workspaceId.slice(3))
        return {
          sessions:[{sessionId:'s-'+idx,agent:'codex',title:'t',workspaceId:params.workspaceId,hostId:'local',branch:null,createdAt:null,updatedAt:1,messageCount:4,totalTokens:idx%2===0?100:0,running:false}],
          truncated:idx===0
        }
      }
    },
    panels:{handle:()=>({dispose(){}})},
    storage:{get:async()=>undefined,set:async()=>{},delete:async()=>{}}
  } as any
  const board={
    trees:Array.from({length:6},(_,i)=>({id:'t-'+i,path:'C:/r'+i})),
    warnings:[],
    modules:{}
  } as any
  const res=await history(fakeOrca,board)
  assert.ok(peak<=3,'concurrency capped at 3, got '+peak)
  assert.equal(res.truncated,true)
  assert.equal(res.usage[0].tokens,100)
  assert.equal(res.usage[1].tokens,null)
  assert.equal(board.modules.history.partial,true)
})
