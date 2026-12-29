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
    const selected=new Set(),links=[],trail=[],dividers=[]
    for(let i=rows.findIndex(({n})=>n.id===ctx.state.teamSelected);i>=0;i=rows[i].parent)selected.add(i)
    const boxes=rows.map(({n,depth,parent},i)=>{
      if(parent>=0){
        const paths=selected.has(i)?trail:links
        paths.push('<path data-from="'+parent+'" data-to="'+i+'"/>')
      }else if(i)dividers.push('<line x1="4" data-root="'+i+'"/>')
      // The child badge stays with the portrait even on a first-level executor.
      const col=Math.min(depth,2)
      return '<foreignObject x="18" y="'+(i*120)+'" width="90%" height="120" data-col="'+col+'" data-depth="'+depth+'">'+
        node(n,ctx,'graph-row',32)+'</foreignObject>'
    }).join('')
    const headings=ctx.state.teamFilter?['筛选起点','直接下级','后续层级']:
      ['总控 / 独立 Bot','总控派发 / 一级协作','子智能体 / 二级分派']
    return '<div class="bt-graph"><div class="bt-cols" aria-hidden="true"><span>'+headings.join('</span><span>')+'</span></div>'+
      '<svg width="100%" height="'+rows.length*120+'" role="group" aria-label="派发关系图">'+
      '<g class="bt-links" aria-hidden="true">'+dividers.join('')+links.join('')+
      '<g class="bt-trail">'+trail.join('')+'</g></g>'+boxes+'</svg></div>'
  }

  // Measure the actual split pane and each HTML button. Text and avatars never
  // shrink with an SVG viewBox, including when three columns become one.
  function layoutGraph(svg){
    const width=svg.getBoundingClientRect().width
    if(!width)return
    const narrow=width<548,space=22,gap=8,groupGap=24
    const column=narrow?width:(width-2*space)/3
    const boxes=[...svg.querySelectorAll('foreignObject')]
    const last=narrow?0:2
    const levels=Math.max(1,...boxes.map(el=>+el.dataset.depth-last))
    const step=Math.min(24,Math.max(0,column-136)/levels) // reserve 128px plus focus margins
    svg.parentElement.classList.toggle('bt-vertical',narrow)
    const cells=boxes.map(el=>{
      const col=narrow?0:+el.dataset.col
      const x=col*(column+space),indent=(+el.dataset.depth-col)*step
      el.setAttribute('x',x)
      el.setAttribute('width',column)
      el.style.setProperty('--bt-indent',indent+'px')
      return {el,left:x+4+indent,right:x+column-4,stack:col===last,children:[]}
    })
    const links=svg.querySelectorAll('path[data-from]')
    // Paint the selected route last, but keep siblings in the original tree order.
    for(const link of links)cells[link.dataset.to].parent=cells[link.dataset.from]
    for(const cell of cells)cell.parent?.children.push(cell)
    for(let i=cells.length-1;i>=0;i--){
      const c=cells[i]
      c.h=c.el.firstElementChild.getBoundingClientRect().height+8
      const children=c.children.reduce((sum,k)=>sum+k.span+gap,0)
      c.span=c.stack?c.h+children:Math.max(c.h,children-gap)
    }

    // Each subtree owns its full vertical span. Beyond the last column, place
    // descendants below their parent with a separate elbow at each level.
    function place(c,top){
      let cursor=top+(c.stack?c.h+gap:0)
      for(const child of c.children){
        place(child,cursor)
        cursor+=child.span+gap
      }
      const center=!c.stack&&c.children.length?(c.children[0].cy+c.children.at(-1).cy)/2:top+c.h/2
      const y=Math.min(top+c.span-c.h,Math.max(top,center-c.h/2))
      c.cy=y+c.h/2
      c.bottom=y+c.h-4
      c.el.setAttribute('height',c.h)
      c.el.setAttribute('y',y)
    }
    let top=0
    for(const root of cells)if(!root.parent){
      root.top=top
      place(root,top)
      top+=root.span+groupGap
    }
    svg.style.height=Math.max(0,Math.ceil(top-groupGap))+'px'
    for(const line of svg.querySelectorAll('line[data-root]')){
      const y=cells[line.dataset.root].top-groupGap/2
      line.setAttribute('y1',y)
      line.setAttribute('y2',y)
      line.setAttribute('x2',width-4)
    }
    for(const link of links){
      const a=cells[link.dataset.from],b=cells[link.dataset.to]
      const start=a.stack?'M'+(a.left+12)+' '+a.bottom+' V'+(a.bottom+8)+' H'+(a.left+step/2):
        'M'+a.right+' '+a.cy+' H'+((a.right+b.left)/2)
      link.setAttribute('d',start+' V'+b.cy+' H'+b.left)
    }
  }

  function revealGraphFocus(svg,header){
    const node=svg.ownerDocument.activeElement
    if(!svg.contains(node)||!node.matches('.bt-graph-row:focus-visible'))return
    // The SVG box includes the four pixels reserved for the focus outline.
    const box=node.parentElement.getBoundingClientRect()
    const sticky=header&&['sticky','fixed'].includes(host.getComputedStyle(header).position)
    const top=sticky?Math.max(0,header.getBoundingClientRect().bottom):0
    const bottom=host.innerHeight
    if(box.top>=top&&box.bottom<=bottom)return
    const dy=box.top<top?Math.floor(box.top-top):Math.ceil(box.bottom-bottom)
    host.scrollBy({top:dy,behavior:'instant'})
  }

  let stopLayout
  function afterRender({root}){
    stopLayout?.()
    const svg=root.querySelector('.bt-graph svg')
    if(!svg)return
    layoutGraph(svg)
    if(host.ResizeObserver)stopLayout=watchLayout(svg)
  }

  function watchLayout(svg){
    const header=svg.ownerDocument.querySelector('body>header')
    let width=svg.getBoundingClientRect().width,height=host.innerHeight,bar=header?.offsetHeight,frame
    const resize=new host.ResizeObserver(update)
    resize.observe(svg.parentElement)
    if(header)resize.observe(header)
    host.addEventListener('resize',viewport)
    return stop

    function update(){
      if(!svg.isConnected)return stop()
      const next=svg.getBoundingClientRect().width
      // Ignore the graph's own height notification and ordinary page scrolling.
      if(next===width&&height===host.innerHeight&&bar===header?.offsetHeight)return
      height=host.innerHeight
      bar=header?.offsetHeight
      if(next!==width){width=next;layoutGraph(svg)}
      revealGraphFocus(svg,header)
    }
    // A shorter viewport can clip the focus ring without resizing the graph.
    function viewport(){
      host.cancelAnimationFrame(frame)
      frame=host.requestAnimationFrame(update)
    }
    function stop(){
      resize.disconnect()
      host.removeEventListener('resize',viewport)
      host.cancelAnimationFrame(frame)
      if(stopLayout===stop)stopLayout=undefined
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
