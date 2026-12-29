// Only synthetic metadata is injected. Each commit supplies its actual reader, panel markup and renderer.
const {chromium}=require(process.env.PLAYWRIGHT_CORE||'playwright-core')
const {execFileSync}=require('node:child_process')
const {readFileSync,writeFileSync,mkdirSync,mkdtempSync}=require('node:fs')
const {join,resolve}=require('node:path')
const {pathToFileURL}=require('node:url')
const assert=require('node:assert/strict')
const [out,...refs]=process.argv.slice(2)
const ended=refs[0]==='--ended'
if(ended)refs.shift()
if(!out||!refs.length)throw Error('Specify results directory and commit(s), candidate last')
const git=(...args)=>execFileSync('git',args,{encoding:'utf8'})
const root=mkdtempSync(resolve('dist','owners-'))
let previewFixture,observedId
mkdirSync(out,{recursive:true})

async function extract(ref){
  const work=ref==='WORKING'
  const commit=work?ref:git('rev-parse','--verify',ref+'^{commit}').trim()
  const dir=join(root,commit)
  const names=git('ls-tree','--name-only','-r',work?'HEAD':commit).split('\n')
  mkdirSync(join(dir,'src'),{recursive:true})
  for(const file of ['src/core.ts','src/reader.ts','src/sources.ts','src/identity.ts','panel.js','panel.html','board.css']){
    if(names.includes(file))writeFileSync(join(dir,file),work?readFileSync(file):git('show',commit+':'+file))
  }
  const {collect}=await import(pathToFileURL(join(dir,'src/reader.ts')))
  return {commit,dir,collect}
}

async function snapshot(version,native,negative){
  const id=native?'native':'executions'
  const f=previewFixture({id,size:4,count:0,unlinked:0,tasks:native?4:16,completed:0})
  if(negative){
    // Independent child, contradictory child, missing evidence and a foreign project.
    f.tree.agents[0].children[0].botId=f.bots[3].id
    Object.assign(f.tree.agents[1].children[0],{botId:f.bots[2].id,botOwner:{botId:f.bots[3].id}})
    delete f.state.details[2].creator_orca_session_id
    f.chats[2].projectId='elsewhere'
    for(const b of f.bots)b.name='同名'
  }
  const board=await version.collect(f.project,{cliFn:f.cliFn,links:{keys:[]}})
  const rows=[]
  for(const [i,d] of f.state.details.entries()){
    const matches=board.agents.filter(a=>a.session===d.assignee_orca_session_id)
    assert.equal(matches.length,1)
    const [parent]=matches
    const bot=f.chats.findIndex(c=>c.id===d.creator_orca_session_id)
    for(const [k,child] of (native?f.tree.agents[i].children:[null]).entries()){
      const aliases=child?[observedId(parent.id,child.id),observedId(parent.session,child.id)]:[]
      const found=child?board.agents.filter(a=>a.parent===parent.id&&aliases.includes(a.id)):[parent]
      assert.equal(found.length,1)
      const [a]=found
      let expected='ABCD'[bot]
      if(negative){
        if(!i&&!k)expected='D'
        if((i===1&&!k)||i>1)expected=null
      }else assert.ok(!a.botId&&!parent.botId)
      rows.push({ordinal:rows.length+1,id:a.id,expected,unique:true,own:!!a.botId,
        input:child?'原生子级 → 派发执行父级':f.tree.agents[i].parentPaneKey?'群父链及派发':'派发',
        parentEvidence:parent.ownerSource||null,observations:[]})
    }
  }
  assert.equal(rows.length,16)
  assert.equal(new Set(rows.map(r=>r.id)).size,16)
  assert.equal(board.agents.length,native?20:16)
  return {rows,snapshot:{...board,project:f.project,usage:[],layout:{groups:[],order:[]},stages:[],alerts:[],shared:false,linkRevision:0}}
}

async function finishedSnapshot(version,id){
  const f=previewFixture({id,size:4,count:0,unlinked:0,tasks:16,completed:16})
  const calls=[]
  const cliFn=(...args)=>{
    if(args[1]==='dispatch-show')calls.push(args.at(-1))
    return f.cliFn(...args)
  }
  const board=await version.collect(f.project,{cliFn,links:{keys:[]}})
  assert.equal(board.agents.length,17)
  assert.equal(board.tasks.length,16)
  assert.equal(board.parents.length,0)
  assert.equal(new Set(board.agents.map(a=>a.id)).size,17)
  assert.equal(new Set(board.agents.map(a=>a.session)).size,17)
  const rows=f.expected.map(({session,bot},i)=>{
    const a=board.agents.find(a=>a.session===session)
    assert.ok(a&&!a.parent&&!a.botId&&!a.historyOnly&&a.state==='done')
    const intended=bot===null?null:'ABCD'[bot]
    return {ordinal:i+1,id:a.id,intended,expected:id==='ended'?intended:null,own:false,unique:true,
      input:bot===null?'无关对照':id==='ended'?'已释放 · 仅历史派发':id==='unproven'?'缺发起会话':'执行会话与窗格冲突',
      parentEvidence:a.ownerSource||null,observations:[]}
  })
  return {rows,lookups:calls.length,snapshot:{...board,project:f.project,usage:[],layout:{groups:[],order:[]},stages:[],alerts:[],shared:false,linkRevision:0}}
}

async function exercise(browser,version,native,negative,candidate,mode){
  const read=()=>mode?finishedSnapshot(version,mode):snapshot(version,native,negative)
  const {rows,snapshot:board,lookups}=await read()
  const scenario=mode||(negative?'exceptions':native?'native':'executions')
  const label=version.commit.slice(0,7)+'-'+scenario
  const p=await browser.newPage({viewport:{width:1180,height:950},locale:'zh-CN',colorScheme:'light'})
  p.setDefaultTimeout(4000)
  const errors=[]
  p.on('pageerror',e=>errors.push(e.message))
  await p.route(/^https?:/,r=>{errors.push('Network');return r.abort()})
  const reads=[lookups]
  await p.exposeFunction('readAgain',async()=>{
    const fresh=await read()
    reads.push(fresh.lookups)
    return fresh.snapshot
  })
  await p.addInitScript(board=>{
    const colors=['#00735c','#225ac3','#8431a6','#a54c16']
    const images=board.bots.map((b,i)=>{
      const c=document.createElement('canvas')
      c.width=c.height=96
      const ctx=c.getContext('2d')
      ctx.fillStyle=colors[i]
      ctx.fillRect(0,0,96,96)
      ctx.fillStyle='white'
      ctx.font='bold 60px sans-serif'
      ctx.fillText('ABCD'[i],25,69)
      return c.toDataURL()
    })
    window.generations=0
    window.orca={storage:{get:async()=>null,set:async()=>{}},plugin:{request:async(method,args)=>{
      if(method==='projects')return {projects:[board.project],focused:board.project.id}
      if(method==='board'){return ++window.generations===1?structuredClone(board):window.readAgain()}
      if(method==='avatar')return images[board.bots.findIndex(b=>b.id===args.botId)]||null
      throw Error('unexpected request')
    }}}
    window.identifyImage=el=>{
      const img=el.querySelector('.stamp.loaded img,.g-avatar.loaded image')
      if(!img)return null
      if(!img.checkVisibility()||img.localName==='img'&&(!img.complete||!img.naturalWidth))throw Error('unrendered image')
      const image=img.currentSrc||img.getAttribute('href')
      if(!images.includes(image))throw Error('unexpected image')
      return 'ABCD'[images.indexOf(image)]
    }
  },board)
  const settled=async()=>p.evaluate(async()=>{
    await Promise.all(avatarRequests.values())
    await Promise.all([...document.images].map(img=>img.decode()))
    await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))
  })
  try{
    await p.goto(pathToFileURL(join(version.dir,'panel.html')).href)
    await p.waitForSelector('nav [data-id=agent]')
    await p.click('nav [data-id=agent]')
    await p.waitForSelector('#agentBody')
    const counts=[]
    async function checkCounts(){
      if(!mode)return
      const stats=await p.evaluate(()=>{
        const all=[...dedupedAgents().values()]
        return {visible:all.length,ended:all.filter(a=>good(a.state)).length,running:all.filter(isLiveAgent).length,
          parents:all.filter(a=>a.parent).length,matchedTasks:data.tasks.filter(t=>t.agentLinkSource==='id').length}
      })
      assert.deepEqual([stats.visible,stats.ended,stats.running,stats.parents],[17,17,0,0])
      if(candidate&&mode==='ended')assert.equal(stats.matchedTasks,16)
      counts.push(stats)
    }
    const identify=()=>p.evaluate(ids=>ids.map(id=>{
      const a=agentById(id),o=agentOwner(a)
      return {actual:o.bot?'ABCD'[data.bots.indexOf(o.bot)]:null,evidence:o.bot?o.role:'无可用身份'}
    }),rows.map(r=>r.id))
    const info=await identify()
    await checkCounts()
    rows.forEach((r,i)=>Object.assign(r,info[i]))
    for(const view of ['tree','graph','cards']){
      await p.click('[data-op=agent-view][data-id='+view+']')
      const inspect=async()=>{
        await settled()
        return p.evaluate(ids=>{
          const list=document.querySelector('.members')||document.querySelector('#agentBody')
          return ids.map(id=>{
            const hits=[...list.querySelectorAll('[data-agent-id],.g-node[data-node-kind=agent]')].filter(el=>
              (el.dataset.agentId||graphNodeLookup.get(el.dataset.graphNode)?.id)===id)
            if(hits.length!==1)throw Error('duplicate or missing row '+id)
            const el=hits[0]
            const selector=el.dataset.graphNode?'[data-graph-node="'+el.dataset.graphNode+'"]':
              (list.classList.contains('members')?'.members ':'#agentBody ')+'[data-agent-id="'+id+'"]'+(el.matches('article')?' .agent-card-main':'')
            const image=window.identifyImage(el)
            if(!image&&!el.dataset.graphNode&&!el.querySelector('.stamp svg'))throw Error('missing fallback')
            return {selector,image,...(!image?{fallback:el.querySelector('.stamp svg')?'icon':'no image'}:{})}
          })
        },rows.map(r=>r.id))
      }
      async function details(list,saveShot){
        const images=[]
        for(const [i,entry] of list.entries()){
          await p.locator(entry.selector).press('Enter')
          if(await p.locator('#agent-preview').count()&&!await p.locator('#sheet').isVisible()){
            const aside=p.locator('#agent-preview .person-head')
            await settled()
            assert.equal(await aside.evaluate(node=>window.identifyImage(node)),entry.image)
            await p.locator('#agent-preview [data-op=agent-more]').press('Enter')
          }
          await p.waitForSelector('#sheet[open]')
          await settled()
          images.push(await p.locator('#sheet .dialog-top').evaluate(el=>window.identifyImage(el)))
          if(saveShot&&i===0&&view==='tree')await p.screenshot({path:join(out,label+'-detail.png')})
          await p.keyboard.press('Escape')
        }
        return images
      }
      const before=await inspect()
      const firstDetails=await details(before,false)
      const generation=await p.evaluate(()=>window.generations)
      await p.click('#refresh')
      await p.waitForFunction(gen=>window.generations>gen&&!refreshing,generation)
      const after=await inspect()
      const refreshed=await identify()
      assert.deepEqual(refreshed,info)
      await checkCounts()
      await p.evaluate(()=>scrollTo(0,0))
      await p.screenshot({path:join(out,label+'-'+view+'.png')})
      const finalDetails=await details(after,true)
      for(const [i,row] of rows.entries()){
        row.observations.push({view,...(mode?{refreshedOwner:refreshed[i].actual,fallback:after[i].fallback}:{}),before:before[i].image,after:after[i].image,detailBefore:firstDetails[i],detail:finalDetails[i]})
        if(candidate){
          assert.equal(row.actual,row.expected,label+' identity '+i)
          assert.equal(before[i].image,row.expected,label+' list '+i)
          assert.equal(after[i].image,row.expected,label+' refresh '+i)
          assert.equal(firstDetails[i],row.expected,label+' detail before '+i)
          assert.equal(finalDetails[i],row.expected,label+' detail after '+i)
        }
      }
    }
    assert.deepEqual(errors,[])
    if(mode){
      assert.equal(reads.length,4)
      if(candidate)assert.deepEqual(reads,[16,16,16,16])
    }
    const report={commit:version.commit,scenario,...(mode?{counts,reads,targets:16,
      targetMatches:rows.slice(0,16).filter(r=>r.expected===r.actual).length,
      wrong:rows.filter(r=>r.actual&&r.actual!==r.expected).length,control:rows[16].actual}:{}),unique:rows.length,identityMatches:rows.filter(r=>r.expected===r.actual).length,
      imageMatches:rows.filter(r=>r.observations.every(o=>[o.before,o.after,o.detailBefore,o.detail].every(v=>v===r.expected))).length,
      groups:[...'ABCD'].map(b=>rows.filter(r=>r.actual===b).length),rows:rows.map(({id,...row})=>row)}
    writeFileSync(join(out,label+'.json'),JSON.stringify(report,null,2))
    const {rows:omit,...summary}=report
    console.log(JSON.stringify(summary))
  }catch(e){
    console.error(label,errors)
    await p.screenshot({path:join(out,'failure.png')})
    throw e
  }finally{await p.close()}
}

async function run(){
  ;({previewFixture}=await import('./fixtures/board71.mjs'))
  ;({observedId}=await import('../src/sources.ts'))
  const browser=await chromium.launch({headless:true,executablePath:process.env.CHROME_BIN})
  try{
    for(const ref of refs){
      const version=await extract(ref),candidate=ref===refs.at(-1)
      if(ended){
        for(const mode of ['ended','unproven','disputed'])await exercise(browser,version,false,false,candidate,mode)
        continue
      }
      for(const native of [false,true])await exercise(browser,version,native,false,candidate)
      if(candidate)await exercise(browser,version,true,true,true)
    }
  }finally{await browser.close()}
}
run().catch(e=>{console.error(e);process.exitCode=1})
