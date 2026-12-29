'use strict'

// Classic script in the panel and preview. No I/O until load() is called.
;((host)=>{
  async function load(api,{force=false}={}){
    try{
      const first=await api('portfolio',{force})
      if(Array.isArray(first?.projects))return first
      const {batch,parts}=first
      if(!batch||!Number.isSafeInteger(parts)||parts<1)throw Error()
      const chunks=[]
      for(let part=0;part<parts;part++){
        const page=part?await api('portfolio',{batch,part}):first
        if(page.batch!==batch||page.parts!==parts||page.part!==part||typeof page.chunk!=='string')throw Error()
        chunks.push(page.chunk)
      }
      const result=JSON.parse(chunks.join(''))
      if(Array.isArray(result?.projects))return result
    }catch{/* The UI must not display a transport error or an incomplete batch. */}
    throw Error('全部项目读取失败，请刷新重试')
  }

  const id=value=>typeof value==='string'?value.trim():''
  const key=(...values)=>JSON.stringify(values)
  const list=value=>Array.isArray(value)?value:[]
  const execution=a=>id(a.executionKey)||id(a.session)||(a.id.startsWith('observed-')?a.id:'')
  const completed=value=>['completed','done','succeeded','success'].includes(value)
  const running=value=>['working','running','dispatched','active','in_progress','live'].includes(value)
  const decision=value=>['needs_you','needs-you','decision','approval_needed','permission','input_required'].includes(value)
  const blocked=value=>['blocked','failure','failed','error','interrupted','overdue','timeout','stalled','conflict','rate_limited'].includes(value)
  const stageDone=s=>s.accepted||s.editable&&s.completed||completed(s.state)||s.state==='closed'
  const awaiting=s=>!s.accepted&&(s.editable?s.completed:completed(s.state))
  const stale=(a,now)=>['stale','exited','dead'].includes(a.liveness)||(a.liveness==='live'&&a.livenessObservedAt>0&&now-a.livenessObservedAt>30*60*1000)
  const live=(a,now)=>!a.historyOnly&&!a.interrupted&&a.mainOutcome!=='failure'&&!stale(a,now)&&running(a.state)

  // Match core.ts and the standalone panel. Only SQLite space timestamps
  // without a zone are UTC. A deadline is already a local calendar date.
  function calendar(value){
    if(typeof value!=='string'||!/^\d{4}-\d\d-\d\d$/.test(value)||value.startsWith('0000'))return ''
    const d=new Date(value+'T00:00:00Z')
    return Number.isFinite(+d)&&d.toISOString().slice(0,10)===value?value:''
  }
  function day(value){
    if(typeof value==='string'){
      const m=value.match(/^(\d{4}-\d\d-\d\d)(?:([ T])(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d(?:\.\d+)?)?(Z|[+-]\d{2}:?\d\d)?)?$/)
      if(!m||!calendar(m[1]))return ''
      if(!m[2])return value
      if(m[2]===' ')value=value.replace(' ','T')+(m[3]?'':'Z')
      value=Date.parse(value)
    }
    if(!Number.isFinite(value)||value<=0)return ''
    const d=new Date(value)
    return Number.isFinite(+d)?[d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-'):''
  }

  const metrics=['projects','bots','memberships','workingBots','main','children','mainRecords','childRecords',
    'decisions','review','blocked','overdue','risks','delivered','dispatchDone','dispatchTotal']
  function counter(){
    const rows=Object.fromEntries(metrics.map(field=>[field,new Map()]))
    function add(field,identity,detail){
      if(!rows[field].has(identity))rows[field].set(identity,detail)
    }
    function result(){
      const details={},summary={}
      for(const field of metrics){
        summary[field]=rows[field].size
        details[field]=[...rows[field].values()]
      }
      return {summary,details}
    }
    return {add,result}
  }

  // Project and portfolio totals consume the very same evidence. A project
  // membership is a pair, while a working Bot is counted by stable ID alone.
  function scope(){
    const totals=counter(),bots=new Map()
    const priority={history:0,observed:1,unknown:2,working:3}
    function add(field,identity,row){
      totals.add(field,identity,row)
      const bot=bots.get(row.botId)
      if(bot?.projectIds.has(row.projectId))bot.counts.add(field,identity,row)
    }
    function member(row,name,activity){
      const {botId,projectId}=row
      if(!bots.has(botId))bots.set(botId,{botId,name,activity,projectIds:new Set(),counts:counter()})
      const bot=bots.get(botId)
      bot.name||=name
      bot.projectIds.add(projectId)
      if(priority[activity]>priority[bot.activity])bot.activity=activity
      bot.counts.add('projects',projectId,row)
      add('bots',botId,row)
      add('memberships',key(projectId,botId),row)
      if(activity==='working')add('workingBots',botId,row)
    }
    function result(partialProjects){
      const members=[...bots.values()].map(({botId,name,activity,projectIds,counts})=>({
        botId,name:name||'未命名 Bot',activity,projectIds:[...projectIds],
        partial:[...projectIds].some(p=>partialProjects.has(p)),...counts.result()
      }))
      return {...totals.result(),bots:members}
    }
    return {add,member,result}
  }

  function index(rows,project,op){
    const records=new Map()
    for(const row of list(rows)){
      const space=op==='agent'?row?.workspace:op==='task'?row?.space:''
      if(!id(row?.id)||row.projectId&&row.projectId!==project.projectId||
        id(space).includes('::')&&!space.startsWith(project.projectId+'::')){
        project.partial=true
        continue
      }
      const old=records.get(row.id)
      if(!old){records.set(row.id,row);continue}
      if(op==='agent'&&(old.botId!==row.botId||old.ownerId!==row.ownerId||old.session!==row.session||
        old.parent!==row.parent||row.ownerSource==='归属冲突')){
        records.set(row.id,{...old,ownerSource:'归属冲突'})
        project.partial=true
      }else if(op==='task'&&old.status!==row.status){
        records.set(row.id,{...old,status:'unknown'})
        project.partial=true
      }
    }
    return records
  }

  function agentOwners(agents,parents){
    const external=new Map(list(parents).filter(p=>id(p?.id)&&id(p.botId)).map(p=>[p.id,p.botId]))
    const known=new Map(),sessions=new Map()
    for(const a of agents.values()){
      const session=execution(a),bot=id(a.botId)||id(a.ownerId)
      if(!session||!bot)continue
      if(sessions.has(session)&&sessions.get(session)!==bot)sessions.set(session,'')
      else sessions.set(session,bot)
    }
    function owner(a){
      if(!a)return ''
      if(known.has(a.id))return known.get(a.id)
      known.set(a.id,'')
      if(a.ownerSource==='归属冲突'||a.botId&&a.ownerId&&a.botId!==a.ownerId||sessions.get(execution(a))==='')return ''
      const bot=id(a.botId)||id(a.ownerId)||(agents.has(a.parent)?owner(agents.get(a.parent)):external.get(a.parent))||''
      known.set(a.id,bot)
      return bot
    }
    return owner
  }

  function activity(a,now){
    if(a.activityUnknown)return 'unknown'
    if(a.historyOnly)return 'history'
    if(live(a,now))return 'working'
    if(stale(a,now)||!a.state||a.state==='unknown')return 'unknown'
    if(completed(a.state)||['closed','cancelled','canceled','stopped','exited'].includes(a.state))return 'history'
    if(decision(a.state)||blocked(a.state)||['idle','waiting','ready','inactive','paused','pending'].includes(a.state))return 'observed'
    return 'unknown'
  }

  function projectRows(project,s,now,today,targets){
    const {projectId}=project
    const agents=index(s.agents,project,'agent'),stages=index(s.stages,project,'stage'),tasks=index(s.tasks,project,'task')
    const names=new Map(list(s.bots).filter(b=>id(b?.id)).map(b=>[b.id,id(b.name)]))
    const owner=agentOwners(agents,s.parents)
    const sources=new Map()
    function stageOwner(stageId,botId){
      if(!botId)return
      if(sources.has(stageId)&&sources.get(stageId)!==botId){
        sources.set(stageId,'')
        project.partial=true
      }else sources.set(stageId,botId)
    }
    for(const [agentId,a] of agents)for(const stageId of list(s.agentItems?.[agentId]))stageOwner(stageId,owner(a))
    for(const stage of stages.values()){
      stageOwner(stage.id,id(s.itemOwners?.[stage.id]))
      stageOwner(stage.id,id(stage.botId))
    }

    const entries={agent:new Map(),task:new Map(),stage:new Map()}
    function entry(op,row,identity,botId){
      const detail={projectId,op,id:row.id,title:id(row.name)||id(row.title)||'未命名记录',kind:row.state||row.status||'unknown',botId}
      entries[op].set(row.id,{identity,detail})
      return detail
    }
    function add(field,identity,row){
      for(const target of targets)target.add(field,identity,row)
    }
    function member(row,state){
      if(!row.botId)return
      if(!names.has(row.botId)||state==='unknown')project.partial=true
      for(const target of targets)target.member(row,names.get(row.botId),state)
    }
    function risk(op,id,kind){
      const target=entries[op]?.get(id)
      if(!target||!decision(kind)&&!blocked(kind))return
      const {identity,detail}=target
      const row={...detail,kind}
      add(decision(kind)?'decisions':'blocked',identity,row)
      if(kind==='overdue')add('overdue',identity,row)
      add('risks',identity,row)
    }

    for(const a of agents.values()){
      const botId=owner(a),state=activity(a,now)
      const session=execution(a)
      const identity=session?key('session',session):key('agent',projectId,a.id)
      const row=entry('agent',a,identity,botId)
      if(!botId||state==='unknown')project.partial=true
      member(row,state)
      if(a.historyOnly)continue
      const child=a.parent&&a.parent!==a.id&&agents.has(a.parent)
      add(child?'childRecords':'mainRecords',identity,row)
      if(state==='working')add(child?'children':'main',identity,row)
      risk('agent',a.id,a.state)
      if(a.interrupted||a.mainOutcome==='failure')risk('agent',a.id,'failure')
      if(a.attention?.requiresAction)for(const kind of list(a.attention.categories))risk('agent',a.id,kind)
    }
    for(const stage of stages.values()){
      const botId=sources.get(stage.id)||''
      const upstream=!stage.editable&&!stage.id.startsWith('local-')&&id(stage.recordKey)
      const identity=upstream?key('record',upstream):key('stage',projectId,stage.id)
      const row=entry('stage',stage,identity,botId)
      // A manually selected item is not an enrollment of its entire Bot.
      if(!stage.editable&&!stage.id.startsWith('link-'))member(row,'history')
    }
    for(const stage of stages.values()){
      const {identity,detail:row}=entries.stage.get(stage.id)
      if(awaiting(stage))add('review',identity,row)
      if(stageDone(stage)){
        const finished=day(stage.finished),accepted=stage.accepted&&day(stage.acceptedAt)
        if(today&&(finished===today||accepted===today))add('delivered',identity,row)
        if(!finished&&!accepted)project.partial=true
      }else{
        const due=calendar(stage.due)
        if(due&&due<today&&!['accepted','cancelled','canceled'].includes(stage.state))risk('stage',stage.id,'overdue')
      }
      risk('stage',stage.id,stage.state)
    }
    for(const task of tasks.values()){
      const botId=task.agentLinkSource==='id'&&!task.agentLinkInferred&&task.verifiedAgent!==false?owner(agents.get(task.agentId)):''
      // Task IDs are scoped to the source project, including in the global counters.
      const identity=key('task',projectId,task.id)
      const row=entry('task',task,identity,botId)
      add('dispatchTotal',identity,row)
      if(completed(task.status))add('dispatchDone',identity,row)
      if(!task.status||task.status==='unknown')project.partial=true
      risk('task',task.id,task.status)
    }
    for(const g of list(s.gates))if(g?.state&&!['unknown','resolved','closed','approved','rejected','canceled','cancelled'].includes(g.state))
      risk('task',g.task,'decision')
    for(const a of list(s.alerts)){
      if(!a||!['agent','stage','task'].includes(a.op)||a.kind==='overdue')continue
      if(a.op==='agent'&&agents.get(a.id)?.historyOnly)continue
      risk(a.op,a.id,a.kind)
    }
  }

  function build({projects,now=Date.now(),partial=false}={}){
    const all=scope(),rows=[],seen=new Set(),partialProjects=new Set()
    const time=Number(now),today=day(time)
    partial=!!partial||!Array.isArray(projects)||!today
    for(const p of list(projects)){
      const projectId=id(p?.projectId)
      if(!projectId||seen.has(projectId)){partial=true;continue}
      seen.add(projectId)
      const projectName=id(p.projectName)||'未命名项目'
      const local=scope(),targets=[local,all]
      for(const target of targets)target.add('projects',projectId,{projectId,op:'project',id:projectId,title:projectName,kind:'project',botId:''})
      const s=p.snapshot
      const failed=!s||p.error||s.project?.id&&s.project.id!==projectId||s.projectId&&s.projectId!==projectId
      const project={projectId,projectName,partial:!!(failed||p.partial||s.partial||s.degraded||s.coverage?.partial||
        s.coverage?.conflicts||['agents','stages','tasks','bots'].some(k=>!Array.isArray(s[k]))||
        Object.values(s.modules||{}).some(m=>m&&(!m.ok||m.partial))),
        error:failed?'项目记录暂不可读':''}
      if(!failed)projectRows(project,s,time,today,targets)
      if(project.partial)partialProjects.add(projectId)
      rows.push({...project,...local.result(partialProjects)})
    }
    return {...all.result(partialProjects),projects:rows,partial:partial||partialProjects.size>0}
  }

  // The roster describes current participation. Historical records remain available
  // for an exact task / delivery lookup without populating the collaboration view.
  function team(snapshot,now=Date.now()){
    const s=snapshot||{},projectId=id(s.project?.id)||id(s.projectId)
    const project={projectId,partial:!projectId||!Array.isArray(s.agents)||!Array.isArray(s.bots)||
      !!(s.partial||s.degraded||s.coverage?.partial||s.coverage?.conflicts)}
    const invalid=!projectId||s.projectId&&s.projectId!==projectId
    const records=invalid?[]:list(s.agents)
    const recorded=new Set(records.map(a=>a?.id))
    const {agents,canonical,owner}=teamSessions(records,project,now)
    const tasks=index(invalid?[]:s.tasks,project,'task'),stages=index(invalid?[]:s.stages,project,'stage')
    const trees=index(invalid?[]:s.trees,project,'tree')
    const branches=new Set(list(s.branches?.trees).map(w=>w.id))
    const names=new Map(),members=new Map(),appointments=new Map()
    const rows=new Map(),nodes=new Map(),byStage=new Map()
    const leaders=new Set(),nonLeaders=new Set()
    if(invalid)project.partial=true
    for(const bot of list(s.bots)){
      if(!id(bot?.id)||!id(bot.name)||bot.projectId&&bot.projectId!==projectId)continue
      if(names.has(bot.id)&&names.get(bot.id)!==bot.name){names.set(bot.id,'');project.partial=true}
      else names.set(bot.id,bot.name)
    }
    function member(botId){
      if(!names.get(botId)){project.partial=true;return null}
      if(!members.has(botId))members.set(botId,{id:'member:'+botId,botId,name:names.get(botId),role:'',
        child:false,active:false,source:'',worktreeId:'',parent:'',memberOnly:true})
      return members.get(botId)
    }
    // Only explicit, project-scoped appointments can supply a standing role. A
    // dispatch, Bot specialty or tree owner alone cannot establish project leadership.
    if(!invalid)for(const row of list(s.projectAppointments)){
      if(row?.projectId!==projectId||!id(row.botId)||!member(row.botId))continue
      const role=id(row.role)
      if(appointments.has(row.botId)&&appointments.get(row.botId)!==role){
        appointments.set(row.botId,'')
        project.partial=true
      }else appointments.set(row.botId,role)
      if(row.lead===true)leaders.add(row.botId)
      if(row.lead===false)nonLeaders.add(row.botId)
    }
    const [leadId]=leaders
    const lead=leaders.size===1&&!nonLeaders.has(leadId)?members.get(leadId):null
    if(leaders.size&&!lead)project.partial=true
    const {jobs,byTask,stageOwners}=teamJobs({tasks,stages,agents,canonical,owner,agentItems:s.agentItems})
    for(const a of agents.values()){
      const botId=owner(a)
      if(!botId||!names.get(botId)){if(!a.historyOnly)project.partial=true;continue}
      const act=activity(a,now),active=act==='working'
      if(act==='unknown')project.partial=true
      const current=active||act==='observed'&&!a.interrupted&&!ended(a)&&!stale(a,now)
      // An inventory row with a mismatching checkout can be absent from the
      // verified branch list. It must not open a different worktree by name.
      const tree=s.project?.kind==='git'&&!branches.has(a.workspace)?null:trees.get(a.workspace)
      const job=jobs.get(a.id)
      const role=current?assignmentLabel(a.assignmentRole):''
      const row={id:a.id,botId,name:names.get(botId),botName:names.get(botId),active,role:role||appointments.get(botId)||'',
        state:a.state,child:!!(a.nativeChild||a.parent||a.issuedBy||a.ownerSource==='派发来源'),source:'',parent:'',updated:a.updated,
        task:current?id(job?.name):'',taskId:current?id(job?.id):'',inherited:!a.botId||a.ownerSource==='来自主会话',
        historical:act==='history'||ended(a),unknown:act==='unknown',
        worktreeId:tree?.id||'',branch:tree&&s.project?.kind!=='folder'?tree.branch||tree.name:''}
      if(row.child)row.name=row.task||(a.nativeChild?'子智能体':'工作器')+' · '+row.botName
      else if(!a.assigned&&!a.dispatchId&&!a.taskId&&!a.primaryTaskId&&(a.source==='group-chat'||a.onMain||tree?.main))row.source='自主执行'
      rows.set(a.id,row)
      const visible=current&&(!row.child||active||decision(row.state)||['waiting','blocked'].includes(row.state))
      if(!visible&&!a.projectMember)continue
      const m=member(botId)
      if(!visible)continue
      m.active||=active
      nodes.set(a.id,row)
    }

    connectTeam({agents,canonical,rows,nodes,member,recorded,project})
    describeTeam({agents,nodes,members,appointments,lead})
    for(const stage of stages.values()){
      const ids=stageOwners.get(stage.id)||new Set()
      for(const k of [s.itemOwners?.[stage.id],stage.botId])if(id(k))ids.add(k)
      const [botId]=ids
      if(ids.size>1){project.partial=true;continue}
      if(botId&&names.get(botId))byStage.set(stage.id,members.get(botId)||
        {id:'member:'+botId,botId,name:names.get(botId),role:'',child:false,active:false,source:'',worktreeId:''})
    }
    const agent=k=>rows.get(canonical(k))||nodes.get(k)||null
    return {lead,members:[...members.values()],nodes:[...nodes.values()],partial:project.partial,
      agent,task:k=>agent(byTask.get(k)),stage:k=>byStage.get(k)||null,
      occupants:k=>k?[...nodes.values()].filter(n=>n.active&&!n.memberOnly&&n.worktreeId===k):[]}
  }

  function teamSessions(records,project,now){
    const agents=index(records,project,'agent')
    const sessions=new Map(),aliases=new Map()
    // Different panes may describe the same session. Inconsistent evidence cannot
    // identify the executor, even if both panes happen to have the same display name.
    for(const a of agents.values()){
      const token=execution(a)
      if(!token)continue
      const prev=sessions.get(token)
      if(!prev){sessions.set(token,a);continue}
      aliases.set(a.id,prev.id)
      if(['botId','ownerId','parent','issuedBy','workspace','state','historyOnly','ownerSource'].some(k=>prev[k]!==a[k])){
        agents.set(prev.id,{...prev,ownerSource:'归属冲突'})
        project.partial=true
      }
    }
    const canonical=k=>aliases.get(k)||k
    for(const [k,a] of agents){
      if(aliases.has(k))agents.delete(k)
      else if(aliases.has(a.parent))agents.set(k,{...a,parent:canonical(a.parent)})
    }
    for(const [k,a] of agents){
      if(!a.nativeChild)continue
      const p=agents.get(a.parent)
      if(!p||p.historyOnly||p.activityUnknown||p.interrupted||ended(p)||stale(p,now)||completed(p.state)){
        agents.delete(k)
        project.partial=true
      }
    }
    const owner=agentOwners(agents,[])
    return {agents,canonical,owner}
  }

  function teamJobs({tasks,stages,agents,canonical,owner,agentItems}){
    const jobs=new Map(),byTask=new Map()
    for(const t of tasks.values()){
      if(!t.agentId||t.agentLinkInferred||t.agentLinkSource!=='id'||t.verifiedAgent===false)continue
      const agentId=canonical(t.agentId),a=agents.get(agentId)
      if(!a||t.space&&a.workspace&&t.space!==a.workspace||a.taskId&&a.taskId!==t.id||
        a.dispatchId&&t.current&&a.dispatchId!==t.current)continue
      byTask.set(t.id,agentId)
      if(t.historical||!running(t.status)&&!decision(t.status)&&!['blocked','waiting'].includes(t.status))continue
      if(!jobs.has(agentId)||a.primaryTaskId===t.id)jobs.set(agentId,t)
    }
    const stageOwners=new Map()
    for(const [k,ids] of Object.entries(agentItems||{})){
      const a=agents.get(canonical(k))
      if(!a)continue
      for(const stageId of list(ids)){
        const botId=owner(a)
        if(!stageOwners.has(stageId))stageOwners.set(stageId,new Set())
        stageOwners.get(stageId).add(botId)
        const stage=stages.get(stageId)
        if(!jobs.has(a.id)&&stage&&running(stage.state))jobs.set(a.id,{name:stage.name})
      }
    }
    return {jobs,byTask,stageOwners}
  }

  function connectTeam({agents,canonical,rows,nodes,member,recorded,project}){
    for(const [k,row] of rows){
      const a=agents.get(k)
      const parentId=canonical(a.issuedBy||a.parent)
      const parent=rows.get(parentId)
      if(parentId&&parentId!==k&&(!a.issuedBy||!a.parent||canonical(a.parent)===parentId)&&
        (!a.issuerBotId||!parent||parent.botId===a.issuerBotId)){
        if(parent&&nodes.has(parentId))row.parent=parentId
        // A creator outside the visible roster proves exactly one dispatch. It
        // does not confer live status or enroll other conversations in that room.
        else if(nodes.has(k)&&a.issuedBy&&a.issuerBotId&&(parent||!recorded.has(parentId))){
          const issuer=member(a.issuerBotId)
          if(!issuer)continue
          if(!nodes.has(parentId))nodes.set(parentId,{...issuer,id:parentId,active:false,issuerOnly:true})
          row.parent=parentId
        }
      }
    }
    for(const row of nodes.values()){
      const seen=new Set([row.id])
      let p=nodes.get(row.parent)
      while(p){
        if(seen.has(p.id)){row.parent='';project.partial=true;break}
        seen.add(p.id)
        p=nodes.get(p.parent)
      }
    }
  }

  function describeTeam({agents,nodes,members,appointments,lead}){
    const representatives=new Map()
    for(const row of nodes.values()){
      const a=agents.get(row.id),parent=nodes.get(row.parent)
      if(!parent)row.parent=''
      if(row.child&&a.nativeChild)row.source='子智能体'
      else if(row.child&&parent){
        if(a.issuedBy&&parent.botId===lead?.botId&&row.botId!==lead.botId){
          row.source='总控派发'
          row.child=false
          row.name=row.botName
        }else if(a.issuedBy&&(parent.parent||agents.get(parent.id)?.issuedBy))row.source='二级分派'
        else if(!a.issuedBy||row.botId===parent.botId)row.source='子智能体'
      }
      const prev=representatives.get(row.botId)
      if(!prev||row.active&&!prev.active||row.active===prev.active&&prev.child&&!row.child)representatives.set(row.botId,row)
    }
    for(const m of members.values()){
      const own=representatives.get(m.botId)
      m.role=appointments.get(m.botId)||own?.role||''
      if(own){
        m.id=own.id
        m.source=own.source
        m.worktreeId=own.worktreeId
      }else nodes.set(m.id,m)
    }
  }

  const ended=a=>a.mainOutcome==='failure'||['failed','failure','error','interrupted','cancelled','canceled','exited'].includes(a.state)
  function assignmentLabel(value){
    const role=id(value)
    if(!role||role==='unknown'||role.length>50||/[\\/\r\n]/.test(role))return ''
    const labels={worker:'执行',reviewer:'复核',coordinator:'协调',verifier:'验证'}
    return '本次 · '+(Object.hasOwn(labels,role)?labels[role]:role)
  }

  host.BoardData=Object.freeze({load,build,team})
})(globalThis)
