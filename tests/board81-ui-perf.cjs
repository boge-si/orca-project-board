// Compare two disconnected preview71 builds under the same browser. Each sample ends after two frames.
const {chromium}=require(process.env.PLAYWRIGHT_CORE||'playwright-core')
const assert=require('node:assert/strict')
const {writeFileSync}=require('node:fs')
const {pathToFileURL}=require('node:url')
const [before,after,output]=process.argv.slice(2)
if(!before||!after||!output)throw Error('node tests/board81-ui-perf.cjs <baseline.html> <candidate.html> <results.json>')
const samples=21,warmup=2
function stats(values){
  const sorted=values.slice().sort((a,b)=>a-b)
  const pct=n=>Number(sorted[Math.ceil(n*sorted.length)-1].toFixed(1))
  return {medianMs:pct(.5),p95Ms:pct(.95),samples:values.map(v=>Number(v.toFixed(1)))}
}
async function sample(p,url){
  await p.goto(url)
  return p.evaluate(async()=>{
    const frames=()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>r(performance.now()))))
    const initial=await window.firstReady
    const measure=async selector=>{
      const start=performance.now()
      document.querySelector(selector).click()
      const end=await frames()
      if(document.getElementById('refresh').disabled)throw Error('Unexpectedly slow offline response')
      return end-start
    }
    if(document.getElementById('project').value!=='paper')throw Error('Expected the default synthetic project')
    const agent=await measure('nav [data-id=agent]')
    const graph=await measure('[data-op=agent-view][data-id=graph]')
    const refresh=await measure('#refresh')
    if(!document.querySelector('.members.graph'))throw Error('Graph was not rendered')
    return {initial,agent,graph,refresh}
  })
}
async function run(){
  const browser=await chromium.launch({executablePath:process.env.CHROME_BIN,headless:true,args:['--disable-background-networking']})
  try{
    const viewport={width:1180,height:900}
    const p=await browser.newPage({viewport,locale:'zh-CN',timezoneId:'Asia/Shanghai',offline:true})
    const errors=[]
    p.on('pageerror',e=>errors.push(e.message))
    p.on('request',r=>{if(/^https?:/.test(r.url()))errors.push('external request')})
    await p.addInitScript(()=>{
      window.firstReady=new Promise(resolve=>{
        const observer=new MutationObserver(()=>{
          if(!document.querySelector('.source-summary'))return
          observer.disconnect()
          requestAnimationFrame(()=>requestAnimationFrame(()=>resolve(performance.now())))
        })
        observer.observe(document,{childList:true,subtree:true})
      })
    })
    const runs={baseline:[],candidate:[]}
    const urls={baseline:pathToFileURL(before).href,candidate:pathToFileURL(after).href}
    for(let i=0;i<warmup+samples;i++){
      for(const key of i%2?['candidate','baseline']:['baseline','candidate']){
        const row=await sample(p,urls[key])
        if(i>=warmup)runs[key].push(row)
        assert.deepEqual(errors,[])
      }
    }
    const report={chrome:browser.version(),viewport,samples,warmup,fixture:'paper',frames:2}
    for(const [key,rows] of Object.entries(runs)){
      report[key]=Object.fromEntries(Object.keys(rows[0]).map(metric=>[metric,stats(rows.map(row=>row[metric]))]))
      for(const [metric,s] of Object.entries(report[key]))console.log(key,metric,s.medianMs,s.p95Ms)
    }
    writeFileSync(output,JSON.stringify(report,null,2))
  }finally{await browser.close()}
}
run().catch(e=>{console.error(e);process.exitCode=1})
