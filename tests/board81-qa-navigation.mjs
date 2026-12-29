// Runs in the panel's own browsing context, including an embedded panel.
// Never infer rows from media queries, class names or the outer window size.
export function measureNavigation(){
  const width=document.documentElement.clientWidth,height=document.documentElement.clientHeight
  const visible=e=>e.checkVisibility({opacityProperty:true,visibilityProperty:true})&&e.getClientRects().length
  const select=s=>[...document.querySelectorAll(s)].filter(visible)
  const bounds=e=>{
    const {left,right,top,bottom}=e.getBoundingClientRect()
    return {left,right,top,bottom}
  }
  function control(e){
    const r=e.getBoundingClientRect()
    const hit=(x,y)=>e.contains(document.elementFromPoint(x,y))
    const points=[[.5,.5],[.15,.5],[.85,.5],[.5,.15],[.5,.85]]
    return {id:e.id||e.dataset.id,...bounds(e),enabled:!e.matches(':disabled,[aria-disabled=true]'),
      hit:points.every(([x,y])=>hit(r.left+x*r.width,r.top+y*r.height))}
  }
  function tab(e){
    const box=control(e),range=document.createRange()
    const walker=document.createTreeWalker(e,NodeFilter.SHOW_TEXT)
    let label='',clipped=false
    for(let n=walker.nextNode();n;n=walker.nextNode()){
      const parent=n.parentElement
      if(!n.data.trim()||parent.closest('svg')||!visible(parent))continue
      range.selectNodeContents(n)
      const lines=[...range.getClientRects()]
      if(!lines.length)continue
      label+=n.data.trim()
      if(lines.some(r=>!r.width||!r.height||r.left<box.left-1||r.right>box.right+1||
        r.top<box.top-1||r.bottom>box.bottom+1||
        !e.contains(document.elementFromPoint(r.left+r.width/2,r.top+r.height/2))))clipped=true
      if(parent.clientWidth&&parent.scrollWidth>parent.clientWidth+1)clipped=true
    }
    return {...box,label,clipped:clipped||e.scrollWidth>e.clientWidth+1||e.scrollHeight>e.clientHeight+1}
  }
  return {width,height,font:parseFloat(getComputedStyle(document.documentElement).fontSize),
    main:bounds(document.getElementById('view')),nav:bounds(document.querySelector('nav')),
    tabs:select('nav button').map(tab),
    actions:select('#project,header button:not(nav button)').map(control)}
}

const ids=['home','agent','task','stage','tree']
const minTop=list=>Math.min(...list.map(b=>b.top))
const maxBottom=list=>Math.max(...list.map(b=>b.bottom))
function oneRow(list){
  if(!list.length)return false
  const mid=list.map(b=>(b.top+b.bottom)/2)
  return list.every(b=>Math.min(...mid)>=b.top&&Math.max(...mid)<=b.bottom)
}

export function inspectNavigation(g,scale){
  const {width,height,nav,main,tabs,actions}=g
  const issues=[]
  const expected=width<=520?'bottom':width<960?'top-two':'top-one'
  const side=nav.right<=main.left+1||nav.left>=main.right-1
  const controls=[...actions,...tabs]
  let position='other'
  if(side)position='side'
  else if(oneRow(tabs)&&oneRow(actions)){
    if(Math.abs(nav.bottom-height)<=1&&nav.top>=main.top&&minTop(tabs)>=nav.top-1)position='bottom'
    else if(maxBottom(controls)<=main.top+1&&nav.bottom<=main.top+1){
      if(oneRow(controls))position='top-one'
      else if(maxBottom(actions)<=minTop(tabs)+1)position='top-two'
    }
  }
  // At 200% only the wide single row may reflow into two readable top rows.
  const reflow=scale===200&&expected==='top-one'&&position==='top-two'
  if(position!==expected&&!reflow)issues.push('layout')
  if(g.font!==16*scale/100)issues.push('scale')
  if(tabs.length!==5||ids.some(id=>!tabs.some(t=>t.id===id)))issues.push('five-tabs')
  if(!actions.some(a=>a.id==='project')||!actions.some(a=>a.id==='refresh'))issues.push('project-actions')
  if(maxBottom(actions)>main.top+1)issues.push('covered-content')
  for(const [i,b] of controls.entries()){
    if(!b.enabled||!b.hit||b.left<0||b.top<0||b.right>width+1||b.bottom>height+1||
      b.right<=b.left||b.bottom<=b.top)issues.push('unreachable-'+b.id)
    if('label' in b&&(!b.label||b.clipped))issues.push('label-'+b.id)
    for(const c of controls.slice(i+1)){
      if(Math.min(b.right,c.right)-Math.max(b.left,c.left)>1&&
        Math.min(b.bottom,c.bottom)-Math.max(b.top,c.top)>1)issues.push('overlap-'+b.id+'-'+c.id)
    }
  }
  return {width,expected,position,issues}
}

// Exercise both directions on the same live page. A fresh navigation for each
// width cannot reveal stale offsets or controls lost during a resize.
export async function resizeNavigation(p,settle){
  const results=[]
  for(const scale of [100,200,100]){
    await p.evaluate(n=>document.documentElement.style.fontSize=n+'%',scale)
    for(const width of [520,521,959,960,959,521,520]){
      await p.setViewportSize({width,height:844})
      await p.evaluate(()=>scrollTo(0,0))
      await settle(p)
      const g=await p.evaluate(measureNavigation)
      const result={scale,...inspectNavigation(g,scale)}
      if(g.width!==width)result.issues.push('untested-width-'+width)
      for(const id of ids){
        const button=p.locator('nav button[data-id="'+id+'"]')
        try{
          await button.click({timeout:1500})
          await settle(p)
          if(await button.getAttribute('aria-current')!=='page')result.issues.push('activate-'+id)
        }catch{result.issues.push('click-'+id)}
      }
      results.push(result)
    }
  }
  return results
}
