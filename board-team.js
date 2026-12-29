'use strict'

;((host)=>{
  const modes={tree:'层级',graph:'关系图',cards:'卡片'}
  const origins={'总控派发':'lead','子智能体':'sub','二级分派':'downstream','自主执行':'self'}
  const status=n=>n.active?'工作中':n.issuerOnly?'派发方':n.memberOnly?'项目成员':
    n.historical?'已结束':n.unknown?'待核实':
    n.state==='blocked'?'受阻':['needs_you','needs-you','permission','approval_needed','decision','input_required'].includes(n.state)?
      '待确认':n.state==='waiting'?'等待中':n.state==='paused'?'已暂停':'空闲'
  const badge=n=>'<span class="bt-status'+(n.active?' bt-working':'')+'">'+status(n)+'</span>'
  const source=s=>origins[s]?'<span class="bt-source bt-'+origins[s]+'">'+s+'</span>':''
  const avatar=(n,size,ctx)=>ctx.avatar({botId:n.botId,name:n.botName||n.name,child:n.child,active:n.active,size})
  const button=(action,id,ctx)=>' type="button" data-op="team-'+action+'" data-id="'+ctx.esc(id)+'"'
  function render(ctx){
    const {state,esc}=ctx
    const team=ctx.team||host.BoardData.team(ctx.data)
    const view=Object.hasOwn(modes,state.teamView)?state.teamView:'tree'
    const target=team.nodes.find(n=>n.id===state.teamSelected)||team.agent(state.teamSelected)
    // A jump from the overview may refer to another source or to an execution
    // that has since ended. Show that record without adding it to the roster.
    if(target&&state.teamFilter&&target.source!==state.teamFilter)state.teamFilter=''
    const filter=Object.hasOwn(origins,state.teamFilter)?state.teamFilter:''
    const visible=team.nodes.filter(n=>!filter||n.source===filter)
    const unresolved=!target&&state.teamSelected&&ctx.data.agents?.some(a=>a.id===state.teamSelected)
    const selected=target||visible[0]
    if(!unresolved)state.teamSelected=selected?.id||''
    const count=team.nodes.filter(n=>n.active&&!n.memberOnly).length
    const summary=team.partial?count?'已确认 '+count+' 运行中':'部分记录不可读':count+' 运行中'
    const filters=['',...Object.keys(origins)].map(s=>'<button'+button('filter',s,ctx)+
      ' aria-pressed="'+(s===filter)+'">'+(source(s)||'全部')+'</button>').join('')
    const controls=Object.entries(modes).map(([key,text])=>'<button'+button('view',key,ctx)+
      ' aria-pressed="'+(key===view)+'">'+text+'</button>').join('')
    const toolbar='<div class="bt-toolbar"><h2>项目协作团队 · '+esc(summary)+'</h2>'+
      '<div class="bt-filter" role="group" aria-label="筛选执行来源">'+filters+'</div>'+
      '<div class="bt-modes" role="group" aria-label="智能体展示视图">'+controls+'</div></div>'
    let body
    if(!selected&&!unresolved){
      body='<p class="bt-empty" role="status">'+(filter?'当前没有符合筛选的执行记录':
        team.partial?'暂时没有可核实的项目成员，请刷新后重试':'尚无项目成员或活跃派发')+'</p>'
    }else{
      const rows=hierarchy(visible)
      const content=view==='graph'?graph(rows,ctx):view==='cards'?cards(rows,ctx):tree(rows,ctx)
      const info=unresolved?'<aside class="bt-detail" aria-label="执行详情"><h2>执行详情</h2>'+
        '<p role="status">执行会话的归属暂时无法核实。</p></aside>':detail(selected,team.nodes,ctx)
      body='<div class="bt-split"><div class="bt-content">'+content+'</div>'+info+'</div>'
    }
    return '<div class="board-team">'+toolbar+body+'</div>'
  }

  function hierarchy(nodes){
    const children=new Map(nodes.map(n=>[n.id,[]])),roots=[],rows=[]
    for(const n of nodes)(children.get(n.parent)||roots).push(n)
    function visit(n,depth,parent){
      const index=rows.length
      rows.push({n,depth,parent})
      for(const child of children.get(n.id))visit(child,depth+1,index)
    }
    for(const root of roots)visit(root,0,-1)
    return rows
  }

  function node(n,ctx,kind,size){
    const {esc,state}=ctx
    const role=n.role?'<span class="bt-role">'+esc(n.role)+'</span>':''
    const task=n.task&&n.name!==n.task?'<span>'+esc(n.task)+'</span>':''
    const meta=source(n.source)+task
    return '<button class="bt-node bt-'+kind+'"'+button('select',n.id,ctx)+' aria-pressed="'+(state.teamSelected===n.id)+
      '" data-focus-key="'+esc('team-'+kind+'-'+n.id)+'">'+avatar(n,size,ctx)+
      '<span class="bt-copy"><span class="bt-title"><strong>'+esc(n.name)+'</strong>'+role+'</span>'+
      (meta?'<span class="bt-meta">'+meta+'</span>':'')+'</span>'+badge(n)+'</button>'
  }

  function tree(rows,ctx){
    return '<div class="bt-tree">'+rows.map(({n,depth})=>
      '<div class="bt-level'+(depth?' bt-nested':'')+'" style="--level:'+Math.min(depth,4)+'">'+
      node(n,ctx,'tree-row',depth>1?30:36)+'</div>').join('')+'</div>'
  }

  function cards(rows,ctx){
    const cards=[],parents=[]
    for(const {n,parent} of rows){
      if(n.child&&parents[parent]){
        parents[parent].children.push(n)
        parents.push(parents[parent])
      }else{
        const card={n,children:[]}
        cards.push(card)
        parents.push(card)
      }
    }
    return '<div class="bt-cards">'+cards.map(({n,children})=>'<div class="bt-card">'+node(n,ctx,'card-head',42)+
      (children.length?'<div class="bt-children">'+children.map(c=>node(c,ctx,'card-row',28)).join('')+'</div>':'')+
      '</div>').join('')+'</div>'
  }

  function graph(rows,ctx){
    const links=rows.map(({parent},i)=>parent<0?'':'<path data-from="'+parent+'" data-to="'+i+'"/>').join('')
    const boxes=rows.map(({n,depth},i)=>{
      const col=n.child?2:Math.min(depth,2)
      return '<foreignObject x="18" y="'+(i*120)+'" width="90%" height="120" data-col="'+col+'" data-depth="'+depth+'">'+
        node(n,ctx,'graph-row',32)+'</foreignObject>'
    }).join('')
    return '<div class="bt-graph"><div class="bt-cols" aria-hidden="true"><span>总控 / 独立 Bot</span>'+
      '<span>总控派发 / 一级协作</span><span>子智能体 / 二级分派</span></div>'+
      '<svg width="100%" height="'+rows.length*120+'" role="group" aria-label="派发关系图">'+
      '<g class="bt-links" aria-hidden="true">'+links+'</g>'+boxes+'</svg></div>'
  }

  // Measure the actual split pane and each HTML button. Text and avatars never
  // shrink with an SVG viewBox, including when three columns become one.
  function layoutGraph(svg){
    const width=svg.clientWidth
    if(!width)return
    const narrow=width<548,space=22
    const column=(width-2*space)/3
    const boxes=[...svg.querySelectorAll('foreignObject')]
    svg.parentElement.classList.toggle('bt-vertical',narrow)
    const cells=boxes.map(el=>{
      const col=+el.dataset.col
      const x=narrow?16+Math.min(+el.dataset.depth,3)*10:col*(column+space)
      const w=(narrow?width-x:column)-8
      el.setAttribute('x',x)
      el.setAttribute('width',w+8)
      return {el,x,w,col:narrow?0:col}
    })
    const heights=cells.map(({el})=>Math.ceil(el.firstElementChild.getBoundingClientRect().height)+8)
    const lanes=[0,0,0]
    cells.forEach((cell,i)=>{
      const y=lanes[cell.col],h=heights[i]
      cell.el.setAttribute('height',h)
      cell.el.setAttribute('y',y)
      cell.cy=y+h/2
      lanes[cell.col]+=h+8
    })
    svg.style.height=Math.max(...lanes)+'px'
    for(const link of svg.querySelectorAll('path[data-from]')){
      const a=cells[link.dataset.from],b=cells[link.dataset.to]
      const same=a.col===b.col
      const start=same?a.x+4:a.x+a.w+4
      const bend=same?Math.min(a.x,b.x)-(narrow?10:6):b.x-space/2
      const bypass=b.col-a.col>1?' H'+(start+space/2)+' V2':''
      link.setAttribute('d','M'+start+' '+a.cy+bypass+' H'+bend+' V'+b.cy+' H'+(b.x+4))
    }
  }

  let resize
  function afterRender({root}){
    resize?.disconnect()
    const svg=root.querySelector('.bt-graph svg')
    if(!svg)return
    layoutGraph(svg)
    if(host.ResizeObserver){
      let width=svg.clientWidth
      resize=new host.ResizeObserver(()=>{
        if(svg.clientWidth!==width){width=svg.clientWidth;layoutGraph(svg)}
      })
      resize.observe(svg.parentElement)
    }
  }

  function detail(n,nodes,ctx){
    const {esc}=ctx
    const lookup=new Map(nodes.map(row=>[row.id,row])),chain=[]
    for(let hop=n;hop;hop=lookup.get(hop.parent))chain.unshift(hop)
    const next=nodes.filter(row=>row.parent===n.id)
    const link=(op,id,text)=>'<button class="bt-link"'+button(op,id,ctx)+'>'+esc(text)+' ›</button>'
    const field=(title,value)=>value?'<div><dt>'+title+'</dt><dd>'+value+'</dd></div>':''
    const when=Number(n.updated)
    const time=when>0&&when<=8.64e15?new Date(when).toLocaleString('zh-CN',{hour12:false}):''
    const route=chain.map(hop=>'<button class="bt-hop"'+button('select',hop.id,ctx)+'>'+
      avatar(hop,26,ctx)+'<span>'+esc(hop.name)+'</span></button>').join('<span aria-hidden="true">→</span>')
    return '<aside class="bt-detail" aria-label="执行详情"><h2>执行详情</h2><div class="bt-head">'+avatar(n,48,ctx)+
      '<div><strong>'+esc(n.name)+'</strong>'+(n.role?'<div class="bt-role">'+esc(n.role)+'</div>':'')+'</div>'+badge(n)+'</div>'+
      '<div><h3>派发与指挥链路</h3><div class="bt-chain">'+route+'</div></div>'+
      '<dl>'+field('归属 Bot',esc(n.botName||n.name))+field('执行方式',source(n.source))+
      field('所在工作树',n.worktreeId&&n.branch?link('tree',n.worktreeId,n.branch):'')+
      field('当前任务',n.taskId?link('task',n.taskId,n.task):esc(n.task||''))+field('最近更新',time)+'</dl>'+
      (next.length?'<div class="bt-next"><h3>向下分派 / 子智能体 · '+next.length+'</h3>'+
        next.map(child=>node(child,ctx,'next-row',30)).join('')+'</div>':'')+'</aside>'
  }

  function handle(el,ctx){
    const {op,id}=el.dataset
    const {state}=ctx
    if(op==='team-tree'){ctx.openTree(id);return true}
    if(op==='team-task'){ctx.openTask(id);return true}
    if(op==='team-select'){
      state.teamSelected=id
      if(state.teamFilter&&![...ctx.root.querySelectorAll('.bt-content [data-op="team-select"]')].some(b=>b.dataset.id===id))state.teamFilter=''
    }else if(op==='team-view'&&Object.hasOwn(modes,id))state.teamView=id
    else if(op==='team-filter'&&(!id||Object.hasOwn(origins,id))){
      state.teamFilter=id
      if(id&&(ctx.team||host.BoardData.team(ctx.data)).agent(state.teamSelected)?.source!==id)state.teamSelected=''
    }else return false
    const focused=el.ownerDocument.activeElement===el
    ctx.render()
    if(focused){
      const replacement=[...ctx.root.querySelectorAll('[data-op="'+op+'"]')].find(b=>b.dataset.id===id)
      replacement?.focus({preventScroll:true})
    }
    return true
  }
  host.BoardTeam=Object.freeze({render,handle,afterRender})
})(globalThis)
