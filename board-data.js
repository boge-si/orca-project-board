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
      const botId=task.agentLinkSource==='id'&&!task.agentLinkInferred?owner(agents.get(task.agentId)):''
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

  host.BoardData=Object.freeze({load,build})
})(globalThis)
