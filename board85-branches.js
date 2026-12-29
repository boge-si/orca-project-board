// The panel owns project switching and avatar loading. This component only renders its snapshot.
;(()=>{
  'use strict'
  const esc=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))
  const filters={all:'全部',merge:'建议整合',clean:'建议清理',active:'作业中',review:'先核对'}
  const labels={main:'主干基线',active:'作业中 · 保留',merge:'建议整合',clean:'建议清理',review:'先核对改动'}
  const push={verified:'已推送，远端一致',different:'与远端提交不同',absent:'远端无同名分支',
    tracked:'本机有同提交的远端记录',outdated:'与本机跟踪记录有差异',unknown:'是否已推送待核实'}
  const checks={passed:'检查通过',failed:'检查失败',pending:'检查中',unknown:'检查未跑或结果缺失'}
  const prState={OPEN:'开放',MERGED:'已合并',CLOSED:'已关闭'}
  const icon='<svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true"><circle cx="4" cy="3" r="1.8"/><circle cx="4" cy="13" r="1.8"/><circle cx="12" cy="4" r="1.8"/><path d="M4 5v6m1-1c5 0 7-1 7-4"/></svg>'
  const amount=n=>Number.isSafeInteger(n)&&n>=0?n:'—'
  const stamp=new Intl.DateTimeFormat('zh-CN',{year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hour12:false})
  function commit(c,short=false){
    if(!c)return '提交记录不可用'
    const time=c.time?esc(stamp.format(c.time)):''
    return short&&time?time:[time,'<span class="bw-mono">'+esc(c.sha)+'</span>',!short&&esc(c.subject)].filter(Boolean).join(' · ')
  }

  function pull(pr){
    if(!pr)return ''
    if(!pr.matches)return 'PR #'+amount(pr.number)+' · 提交或目标待核对'
    const state=prState[pr.state]
    const note=pr.state==='OPEN'?(pr.ready?'远端可合入':'待复核'):''
    return 'PR #'+amount(pr.number)+' · '+[state,checks[pr.checks],note].filter(Boolean).join(' · ')
  }

  function remote(tree,report){
    if(tree.pr)return pull(tree.pr)
    const prefix=report.online&&!report.partial?'无 PR · ':report.online?'未匹配 PR · ':''
    return prefix+(push[tree.pushed]||push.unknown)
  }

  function diff(tree,report,detail=false){
    if(tree.main&&tree.branch===report.base&&report.base)return esc(report.sync)
    if(tree.ahead==null||tree.behind==null)return '主干差异不可用'
    const base=esc(report.base||'主干')
    if(!tree.ahead&&!tree.behind)return '与 '+base+' 一致'
    return [detail?'':'相对 '+base,tree.ahead?'领先 '+amount(tree.ahead)+' 个提交':'',
      tree.behind?'落后 '+amount(tree.behind)+' 个提交':''].filter(Boolean).join(' · ')
  }

  const changes=t=>t.changes==null?'工作区状态不可读':t.changes?'<strong>'+amount(t.changes)+' 项未提交改动</strong>':'工作区干净'
  function changeList(t){
    if(!t.changes)return ''
    return '<details class="bw-files"><summary>查看统计口径</summary><p>按 Git 状态条目计数，未跟踪目录可能只计一项。请在本地 Git 中核对文件名。</p></details>'
  }

  function person(row,avatar){
    const image=avatar?.(row,24)||'<span class="bw-initial" aria-hidden="true">'+esc(Array.from(row.name)[0])+'</span>'
    return '<span class="bw-person">'+image+'<span>'+esc(row.name)+'</span></span>'
  }

  function owners(t,avatar){
    const o=t.occupation
    if(o.current.length)return '<span>当前占用</span>'+o.current.map(a=>person(a,avatar)).join('')
    if(o.state==='active')return '当前占用 · 执行者待核实'
    const status=o.state==='idle'?'当前空闲':'当前占用待核对'
    return o.last?'<span>'+status+' · 上次作业</span>'+person(o.last,avatar):status
  }

  function badge(action){
    return '<span class="bw-badge bw-'+action+'">'+labels[action]+'</span>'
  }
  const branch=t=>'<span class="bw-branch bw-mono">'+icon+'<span>'+esc(t.branch||'分支待核对')+'</span></span>'

  function repository(report){
    const title=report.repo?'GitHub 仓库':'本地 Git 仓库'
    return '<section class="bw-repo" aria-label="仓库与主干">'+
      '<div class="bw-row"><span class="bw-inline">'+icon+'<strong>'+title+'</strong> <span class="bw-mono">'+esc(report.repo)+'</span></span>'+
      '<span class="bw-badge bw-main">'+(report.online?amount(report.openPrCount)+' 个开放 PR':'仅本地 Git 状态')+'</span></div>'+
      '<div class="bw-inline"><span>'+esc(report.sync)+'</span>'+(report.commit?'<span>最近提交 · '+commit(report.commit)+'</span>':'')+'</div>'+
      (report.notice?'<p role="status">'+esc(report.notice)+'</p>':'')+'</section>'
  }

  function controls(report,filter){
    const cards={all:'全部工作树',active:'作业中 · 勿删',merge:'建议整合到 '+esc(report.base||'主干'),clean:'已合入 · 建议清理'}
    const button=(key,contents,kind)=>'<button type="button" class="bw-'+kind+'" data-bw-filter="'+key+'" aria-pressed="'+(filter===key)+'">'+contents+'</button>'
    return '<section class="bw-kpis" aria-label="分支与工作树状态汇总">'+Object.entries(cards).map(([key,label])=>{
      const value=amount(report.summary[key==='all'?'total':key])
      return button(key,'<span class="bw-value"'+(value==='—'?' aria-label="数量待核实"':'')+'>'+value+'</span><span>'+label+'</span>','kpi')
    }).join('')+'</section><div class="bw-row"><h2>本地工作树与 GitHub 分支状态</h2>'+
      '<div class="bw-segment" role="group" aria-label="按处置建议筛选">'+Object.entries(filters).map(([key,text])=>button(key,text,'filter')).join('')+'</div></div>'
  }

  function card(t,report,avatar){
    return '<button type="button" class="bw-card" data-bw-tree="'+esc(t.id)+'" aria-pressed="false">'+
      '<span class="bw-row"><span class="bw-inline">'+branch(t)+'<span>目录 · '+esc(t.folder)+'</span></span>'+badge(t.action)+'</span>'+
      '<span class="bw-facts"><span>'+diff(t,report)+'</span><span>'+changes(t)+'</span><span>'+remote(t,report)+'</span></span>'+
      '<span class="bw-row bw-owner"><span class="bw-inline">'+owners(t,avatar)+'</span><span>'+commit(t.commit,true)+'</span></span></button>'
  }

  function guidance(t){
    if(t.main||t.action==='active')return '<p class="bw-protect">保留此工作树。看板只读，不执行任何分支操作。</p>'
    const step=t.action==='merge'?'确认目标分支、最新检查及审批结果，再由负责人决定是否整合。':
      t.action==='clean'?'核对合入记录、忽略文件与本地备份，再由负责人决定是否清理。':
      '先核对改动、独有提交和远端记录，确认哪些内容需要保留。'
    return '<details class="bw-protect"><summary>查看复核清单</summary><p>重新确认工作树无人占用，工作区没有待保存的内容。'+
      step+'</p><p>看板只读，不发送请求，也不会删除、推送或合并分支。</p></details>'
  }

  function detail(t,report,avatar){
    const field=(title,value)=>'<div><dt>'+title+'</dt><dd>'+value+'</dd></div>'
    return '<div class="bw-row">'+branch(t)+badge(t.action)+'</div><div>工作树目录 · '+esc(t.folder)+'</div>'+
      '<div class="bw-advice"><h3>给你的处置建议</h3><p>'+esc(t.reason)+'</p></div>'+
      '<dl>'+field(t.main?'主干同步':'相对 '+esc(report.base||'主干'),diff(t,report,true))+
      (t.upstreamAhead!=null||t.upstreamBehind!=null?field('本机跟踪上游',
        '领先 '+amount(t.upstreamAhead)+' · 落后 '+amount(t.upstreamBehind)+' 个提交'):'')+
      field('工作区状态',changes(t)+changeList(t))+
      field('GitHub / 远端',remote(t,report)+(t.pr?'<br>'+push[t.pushed]:''))+
      field('关联智能体','<span class="bw-inline">'+owners(t,avatar)+'</span>')+
      field('最近提交',commit(t.commit))+'</dl>'+guidance(t)
  }

  function remaining(report){
    const rows=report.remoteBranches
    if(!rows?.length)return ''
    return '<details class="bw-remote"><summary>未关联当前工作树的'+(report.online?' GitHub 分支':'本机跟踪分支')+' · '+rows.length+
      '</summary>'+rows.map(r=>'<div class="bw-row">'+branch(r)+'<span>'+esc(r.sha)+(r.pr?' · '+pull(r.pr):'')+'</span></div>').join('')+'</details>'
  }

  function withTeam(report,occupants){
    if(!occupants)return report
    const summary={...report.summary}
    const trees=report.trees.map(t=>{
      const nodes=(occupants(t.id)||[]).filter(a=>a.active&&a.worktreeId===t.id)
      if(!nodes.length)return t
      const current=nodes.filter(a=>a.botId&&a.name).map(a=>({botId:a.botId,name:a.name,sub:!!a.child,active:true}))
      for(const actor of t.occupation.current){
        if(!current.some(a=>a.botId===actor.botId&&a.sub===actor.sub))current.push(actor)
      }
      const occupation={state:'active',current,last:null}
      if(t.main||t.action==='active')return {...t,occupation}
      if(summary[t.action]!=null)summary[t.action]--
      if(summary.actionable!=null)summary.actionable--
      if(summary.active!=null)summary.active++
      return {...t,occupation,action:'active',reason:'团队仍有作业在此工作树进行。请保留工作树，待作业结束后再复核。'}
    })
    return {...report,summary,trees}
  }

  function mount(container,snapshot,options={}){
    const {state={},worktreeId,avatar,afterRender,occupants}=options
    const doc=container.ownerDocument
    const root=doc.createElement('div')
    root.className='board85-branches'
    container.replaceChildren(root)
    const empty=message=>'<p class="bw-empty" role="status">'+esc(message)+'</p>'
    if(!snapshot?.trees?.length){
      root.innerHTML=empty(snapshot?.notice||'工作树记录暂不可用，请刷新后重试。')
      return
    }

    const report=withTeam(snapshot,occupants)
    if(state.projectKey!==report.projectKey||worktreeId){
      state.projectKey=report.projectKey
      state.filter='all'
      state.selectedId=worktreeId||''
    }
    let missing=worktreeId&&!report.trees.some(t=>t.id===worktreeId)
    let visible=[]
    function draw(){
      visible=report.trees.filter(t=>state.filter==='all'||state.filter===t.action)
      root.innerHTML=repository(report)+controls(report,state.filter)+
        (missing?empty('所选工作树已不在本次清单中，请重新选择。'):'')+
        (visible.length?'<div class="bw-split"><div class="bw-list">'+visible.map(t=>card(t,report,avatar)).join('')+
          '</div><aside aria-label="分支与工作树处置详情" aria-live="polite"></aside></div>':
          empty(report.summary[state.filter]===null?'核验记录不完整，暂时无法确认此类工作树。':'当前筛选下没有匹配的工作树。'))+remaining(report)
      select(visible.find(t=>t.id===state.selectedId)||(!missing&&visible[0]))
    }
    function select(tree){
      state.selectedId=tree?.id||''
      const inspector=root.querySelector('aside')
      if(inspector){
        inspector.hidden=!tree
        inspector.innerHTML=tree?detail(tree,report,avatar):''
        for(const b of root.querySelectorAll('[data-bw-tree]')){
          b.setAttribute('aria-pressed',String(b.dataset.bwTree===state.selectedId))
        }
      }
      afterRender?.(container)
    }

    root.addEventListener('click',event=>{
      const button=event.target.closest('button')
      if(root.parentNode!==container||!button||state.projectKey!==report.projectKey)return
      if(button.dataset.bwFilter){
        missing=false
        state.filter=button.dataset.bwFilter
        const origin=button.className
        draw()
        root.querySelector('.'+origin+'[data-bw-filter="'+state.filter+'"]')?.focus({preventScroll:true})
      }else if(button.dataset.bwTree){
        if(missing)root.querySelector('.bw-empty')?.remove()
        missing=false
        select(visible.find(t=>t.id===button.dataset.bwTree))
      }
    })
    draw()
    if(worktreeId&&!missing){
      const target=root.querySelector('.bw-card[aria-pressed=true]')
      target?.focus({preventScroll:true})
      target?.scrollIntoView?.({block:'center'})
    }
  }
  window.Board85Branches={mount}
})()
