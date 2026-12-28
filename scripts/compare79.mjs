// Compare committed readers and panel owner lookups on the same synthetic sessions.
// No browser connection, CLI, stored association or real avatar is used.
import {execFileSync} from 'node:child_process'
import {mkdirSync,mkdtempSync,writeFileSync} from 'node:fs'
import {resolve,join} from 'node:path'
import {pathToFileURL} from 'node:url'
import {JSDOM} from 'jsdom'
import assert from 'node:assert/strict'
import {previewFixture} from '../tests/fixtures/board71.mjs'

const [prior,baseline,target='HEAD']=process.argv.slice(2)
if(!prior||!baseline)throw Error('node scripts/compare79.mjs <released-commit> <prior-commit> [candidate]')
const git=(...args)=>execFileSync('git',args,{encoding:'utf8'})
mkdirSync('dist',{recursive:true})
const root=mkdtempSync(resolve('dist','compare-'))
async function compare(ref){
  const commit=git('rev-parse','--verify',ref+'^{commit}').trim()
  const names=git('ls-tree','--name-only','-r',commit).split('\n')
  const read=file=>git('show',commit+':'+file)
  const dir=join(root,commit)
  mkdirSync(dir,{recursive:true})
  for(const file of ['core.ts','reader.ts','sources.ts','identity.ts']){
    if(names.includes('src/'+file))writeFileSync(join(dir,file),read('src/'+file))
  }
  const {collect}=await import(pathToFileURL(join(dir,'reader.ts')))
  const f=previewFixture({id:'dispatch',size:4,count:0,unlinked:0,tasks:16,completed:0})
  const snapshot=await collect(f.project,{cliFn:f.cliFn,links:{keys:[]}})
  const {window}=new JSDOM(read('panel.html'),{runScripts:'outside-only'})
  try{
    window.orca={plugin:{request:()=>new Promise(()=>{})}}
    window.snapshot={...snapshot,linkRevision:0,project:f.project}
    const results=window.eval(read('panel.js')+'\ndata=window.snapshot; data.agents.map(a=>({id:a.session,bot:agentOwner(a).bot?.id,via:agentOwner(a).role}))')
    assert.equal(results.length,16)
    const rows=f.state.details.map((d,i)=>{
      const found=results.filter(a=>a.id===d.assignee_orca_session_id)
      assert.equal(found.length,1)
      const expected=f.chats.findIndex(c=>c.id===d.creator_orca_session_id)+1
      const actual=f.bots.findIndex(b=>b.id===found[0].bot)+1
      return {execution:i+1,expected,actual:actual||null,source:found[0].via||'无'}
    })
    return {commit,correct:rows.filter(r=>r.expected===r.actual).length,missing:rows.filter(r=>!r.actual).length,
      wrong:rows.filter(r=>r.actual&&r.expected!==r.actual).length,groups:f.bots.map((_,i)=>rows.filter(r=>r.actual===i+1).length),rows}
  }finally{window.close()}
}
const results=[]
for(const ref of [prior,baseline,target])results.push(await compare(ref))
console.log(JSON.stringify(results,null,2))
assert.equal(results.at(-1).correct,16)
assert.deepEqual(results.at(-1).groups,[4,4,4,4])
