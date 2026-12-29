// Browser-side measurements. Record the actual paint pairs. Do not treat a
// gradient, image or glass background as an opaque color when it is not one.
export function inspect(){
  const controls='button,input,textarea,select,summary,a[href],[role=button],[role=tab],[tabindex="0"]'
  const visible=e=>e.checkVisibility({opacityProperty:true,visibilityProperty:true})&&e.getClientRects().length
  const label=e=>e.id||e.localName+'.'+[...e.classList].join('.')
  const canvas=document.createElement('canvas').getContext('2d',{willReadFrequently:true})
  const cache=new Map(),clear=[0,0,0,0]
  function rgba(value){
    if(!cache.has(value)){
      canvas.clearRect(0,0,1,1)
      canvas.fillStyle=value
      canvas.fillRect(0,0,1,1)
      const [r,g,b,a]=canvas.getImageData(0,0,1,1).data
      cache.set(value,[r,g,b,a/255])
    }
    return cache.get(value)
  }
  function over(top,bottom){
    const a=top[3],b=(1-a)*bottom[3],alpha=a+b
    if(!alpha)return clear
    return [0,1,2].map(i=>(top[i]*a+bottom[i]*b)/alpha).concat(alpha)
  }
  function lum(color){
    const [r,g,b]=color.map(c=>c/255).map(x=>x<=0.04045?x/12.92:((x+0.055)/1.055)**2.4)
    return 0.2126*r+0.7152*g+0.0722*b
  }
  const surfaces=new Map(),pairs=new Map(),bounds=new Map(),pending=new Set(),overflow=new Set(),motion=new Set(),blur=new Set(),small=new Set()
  const doc=document.documentElement
  function background(e,s){
    if(!surfaces.has(e))surfaces.set(e,rgba(s.backgroundColor))
    return surfaces.get(e)
  }
  function measure(e,text,style,pseudo=''){
    if(!text.trim()||!style.fontSize)return
    if(parseFloat(style.fontSize)<13)small.add(label(e)+' '+style.fontSize)
    let fg=rgba(e instanceof SVGElement?style.fill:style.color),bg=clear
    if(e instanceof SVGElement){
      const r=e.getBoundingClientRect(),x=r.x+r.width/2,y=r.y+r.height/2
      const below=[...e.closest('svg').querySelectorAll('rect,circle')].filter(shape=>{
        const b=shape.getBoundingClientRect()
        return (shape.compareDocumentPosition(e)&Node.DOCUMENT_POSITION_FOLLOWING)&&x>=b.left&&x<=b.right&&y>=b.top&&y<=b.bottom&&getComputedStyle(shape).fill!=='none'
      }).at(-1)
      if(below){
        bg=rgba(getComputedStyle(below).fill)
        fg=over(fg,bg)
      }
    }
    function layer(color,s){
      fg=over(fg,color)
      bg=over(bg,color)
      fg[3]*=Number(s.opacity)
      bg[3]*=Number(s.opacity)
    }
    if(pseudo)layer(rgba(style.backgroundColor),style)
    for(let a=e;a;a=a.parentElement){
      const s=getComputedStyle(a)
      if(s.backgroundImage!=='none'&&bg[3]<1){
        pending.add(label(a))
        return
      }
      layer(background(a,s),s)
      if(s.backdropFilter!=='none'&&bg[3]<1){
        // A translucent toolbar can cover light or dark content as it scrolls.
        // Bound each luminance independently, counting even the worst possible
        // backing as verified only if the intervals stay at least 4.5 apart.
        const range=c=>[0,255].map(k=>lum(over(c,[k,k,k,1]))+0.05)
        const [fMin,fMax]=range(fg),[bMin,bMax]=range(bg)
        const minimum=Math.max(1,fMin/bMax,bMin/fMax)
        const key=label(e)+' in '+label(a)
        if(!bounds.has(key)||bounds.get(key)>minimum)bounds.set(key,minimum)
        if(minimum<4.5)pending.add(key)
        return
      }
    }
    if(bg[3]<1){pending.add('transparent root');return}
    const br=lum(bg)+0.05,fr=lum(fg)+0.05
    const ratio=Math.max(fr,br)/Math.min(fr,br)
    const rgb=c=>c.slice(0,3).map(Math.round).join(',')
    const kind=pseudo==='::placeholder'?'placeholder':text.trim().replaceAll('"','')==='子'?'child':'text'
    const colors=rgb(fg)+' / '+rgb(bg),key=kind+colors
    const item={colors,kind,ratio:+ratio.toFixed(4),low:ratio<4.5,element:label(e),size:style.fontSize,example:text.trim().slice(0,18)}
    if(!pairs.has(key)||pairs.get(key).ratio>ratio)pairs.set(key,item)
  }
  for(const e of [doc,document.body,...document.body.querySelectorAll('*')]){
    if(!visible(e)||e.matches('option,script,style,svg title,svg defs *'))continue
    const s=getComputedStyle(e),r=e.getBoundingClientRect(),id=label(e)
    // A clipped, noninteractive screen-reader announcement is not a horizontal viewport.
    if(r.width<=1&&r.height<=1&&s.clipPath==='inset(50%)'&&!e.matches(controls))continue
    const clipped=e.matches('input,textarea,select')||s.textOverflow==='ellipsis'
    if(e.clientWidth&&e.scrollWidth>e.clientWidth+1&&!clipped&&s.overflowX!=='visible')
      overflow.add(id+' '+e.scrollWidth+'>'+e.clientWidth)
    if(e.matches(controls+',svg,main,nav,section,aside,article,[data-agent-id],.ck-graph-box')&&(r.left< -1||r.right>doc.clientWidth+1))
      overflow.add(id+' ['+Math.round(r.left)+','+Math.round(r.right)+']')
    if(e.matches(controls)){
      for(let p=e.parentElement;p;p=p.parentElement){
        if(getComputedStyle(p).overflowX==='visible')continue
        const b=p.getBoundingClientRect()
        if(r.left<b.left-1||r.right>b.right+1)overflow.add(id+' clipped by '+label(p))
      }
    }
    if(s.backdropFilter!=='none'&&!e.closest('header,nav,[role=navigation]'))blur.add(id)
    if(s.scrollBehavior==='smooth'||s.transitionDuration.split(',').some(x=>parseFloat(x)>0.001)||
      s.animationName!=='none'&&parseFloat(s.animationDuration)>0.001)motion.add(id)
    if(e instanceof SVGElement&&!e.matches('text,tspan'))continue
    for(const node of e.childNodes)if(node.nodeType===3)measure(e,node.textContent,s)
    if(e.matches('select'))measure(e,e.selectedOptions[0]?.textContent||'',s)
    if(e.matches('input,textarea'))measure(e,e.value||e.placeholder||'',e.value?s:getComputedStyle(e,'::placeholder'),e.value?'':'::placeholder')
    for(const selector of ['::before','::after']){
      const pseudo=getComputedStyle(e,selector)
      if(/^".+"/.test(pseudo.content))measure(e,pseudo.content,pseudo,selector)
    }
  }
  if(doc.scrollWidth>doc.clientWidth+1)overflow.add('page '+doc.scrollWidth+'>'+doc.clientWidth)
  const focus=[],unreachable=[]
  const start=document.activeElement
  for(const e of document.querySelectorAll(controls)){
    if(!visible(e)||e.matches(':disabled,[inert] *,[aria-disabled=true]'))continue
    if(e.tabIndex<0){
      if(!e.matches('[role=tab],[role=radio]'))unreachable.push(label(e))
      continue
    }
    const old=getComputedStyle(e).boxShadow
    e.focus({preventScroll:true})
    const s=getComputedStyle(e)
    const ring=s.outlineStyle!=='none'&&parseFloat(s.outlineWidth)>0&&rgba(s.outlineColor)[3]>0
    if(document.activeElement!==e||!e.matches(':focus-visible')||(!ring&&s.boxShadow===old))focus.push(label(e))
  }
  if(start===document.body)document.activeElement.blur()
  else start.focus({preventScroll:true})
  return {screen:[doc.clientWidth,doc.scrollWidth],background:getComputedStyle(doc).backgroundColor,
    pairs:[...pairs.values()],backdropBounds:Object.fromEntries(bounds),pending:[...pending],overflow:[...overflow],
    focus,unreachable,motion:[...motion],blur:[...blur],small:[...small]}
}

// The pseudo-element's painted border box is distinct from the avatar and badge.
export function avatarFacts(button){
  const slot=button.querySelector('.ck-avatar'),face=slot.querySelector('.ck-face')
  const marker=slot.querySelector('.ck-child'),image=face.querySelector('img,svg image')
  const read=(s)=>s.match(/\d+/g).map(Number)
  const a=slot.getBoundingClientRect(),f=getComputedStyle(face)
  const after=getComputedStyle(slot,'::after'),[r,g,b]=read(after.backgroundColor)
  const extra=after.boxSizing==='border-box'?0:parseFloat(after.borderTopWidth)*2
  const bottom=a.top+parseFloat(after.top)+parseFloat(after.height)+extra
  const [red,green,blue]=read(f.outlineColor)
  const rect=marker?.getBoundingClientRect()
  return {
    painted:!!image&&image.checkVisibility({opacityProperty:true,visibilityProperty:true})&&image.getBoundingClientRect().width>0,
    round:f.borderRadius==='50%'&&Math.abs(a.width-a.height)<1,
    dot:after.content!=='none'&&g>r&&g>b&&parseFloat(after.borderTopWidth)>0&&parseFloat(after.right)<=1&&bottom<a.bottom,
    purple:f.outlineStyle!=='none'&&parseFloat(f.outlineWidth)>=1&&blue>green&&red>green,
    corner:!!rect&&rect.x+rect.width/2>a.x+a.width/2&&rect.y>=bottom&&rect.bottom>=a.bottom-1
  }
}

export function focused(){
  const e=document.activeElement,r=e.getBoundingClientRect(),s=getComputedStyle(e)
  return {key:e.dataset.id||e.id||e.localName,ring:e.matches(':focus-visible')&&
    (s.outlineStyle!=='none'&&parseFloat(s.outlineWidth)>0||s.boxShadow!=='none'),
    hit:r.left>=-1&&r.right<=innerWidth+1&&r.top>=-1&&r.bottom<=innerHeight+1&&
      e.contains(document.elementFromPoint(r.left+r.width/2,r.top+r.height/2))}
}

export async function calibration(browser){
  const p=await browser.newPage({viewport:{width:320,height:600},offline:true,reducedMotion:'reduce'})
  try{
    await p.setContent('<style>html{background:#fff}body{overflow:hidden}button{outline:none;transition:color .2s}b::after{content:"子";color:#aaa}</style>'+
      '<button id="bad" style="color:#777;background:white;width:360px">low</button><span style="color:#767676">good</span>'+
      '<b></b><section style="overflow:auto;width:140px"><div style="width:270px;opacity:.5">half</div></section>'+
      '<header style="background:#ffffffeb;backdrop-filter:blur(8px)"><span id="strong" style="color:#111">dark</span>'+
      '<span id="weak" style="color:#999">gray</span></header>')
    await p.keyboard.press('Tab')
    const result=await p.evaluate(inspect)
    const check=example=>result.pairs.find(v=>v.example===example)
    if(!check('low')?.low||check('good')?.low!==false||!check('"子"')?.low||!check('half')?.low||
      !result.focus.includes('bad')||!result.motion.includes('bad')||!result.overflow.some(v=>v.includes('270>140'))||
      !result.overflow.some(v=>v.includes('bad'))||!(result.backdropBounds['strong in header.']>=4.5)||
      !result.pending.includes('weak in header.'))throw Error('visual probe calibration failed '+JSON.stringify(result))
    return result
  }finally{await p.close()}
}
