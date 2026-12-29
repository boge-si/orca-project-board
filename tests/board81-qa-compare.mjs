// Summarise a full run without overwriting the first observation. An optional
// second argument compares it with a committed baseline or another summary.
import assert from 'node:assert/strict'
import {readFileSync,writeFileSync} from 'node:fs'
import {dirname,join} from 'node:path'

const [input,baseline]=process.argv.slice(2)
if(!input)throw Error('node tests/board81-qa-compare.mjs <results.json> [<baseline.json>]')
const read=file=>JSON.parse(readFileSync(file,'utf8'))
const {commit,version,node,browser,platform,clock,fixture,inputs,timings,matrix,checks,errors}=read(input)
assert.equal(timings.length,7)
assert.equal(new Set(matrix.map(m=>m.label)).size,32)
const profile={commit,version,node,browser,platform,clock,fixture,inputs}
const phases=['load','refresh']
for(const phase of phases){
  const times=timings.map(t=>t[phase].ms)
  const calls=timings.map(t=>t[phase].requests)
  const requests={}
  for(const key of new Set(calls.flatMap(Object.keys))){
    const counts=calls.map(c=>c[key]||0)
    requests[key]=new Set(counts).size===1?counts[0]:counts
  }
  profile[phase]={times,median:times.toSorted((a,b)=>a-b)[3],requests}
}
profile.checks=Object.fromEntries(checks.map(c=>[c.name,c.ok||c.reason]))
profile.errors=errors
profile.views=matrix.length
profile.failures={}
for(const sample of matrix){
  for(const key of Object.keys(sample.fail))profile.failures[key]=(profile.failures[key]||0)+1
}
const bottom=matrix.flatMap(m=>Object.values(m.bottomGap))
profile.minBottomGap=bottom.length?Math.min(...bottom):null
const output=join(dirname(input),'summary.json')
writeFileSync(output,JSON.stringify(profile,null,2)+'\n',{flag:'wx'})
console.log(output,profile.version,'load',profile.load.median,'refresh',profile.refresh.median,'ms',profile.failures)
if(baseline){
  const base=read(baseline)
  for(const key of ['fixture','node','platform','clock','browser','views'])assert.equal(profile[key],base[key],'Comparison mismatch: '+key)
  for(const phase of phases){
    const delta=profile[phase].median-base[phase].median
    console.log(phase,'median difference (ms)',delta)
    const a=base[phase].requests,b=profile[phase].requests
    for(const key of new Set([...Object.keys(a),...Object.keys(b)])){
      if(JSON.stringify(a[key])!==JSON.stringify(b[key]))console.log(key,a[key]||0,'=>',b[key]||0)
    }
  }
}
