// Derive a compact record without copying output bodies, runtime paths or screenshots to Git.
import {readFileSync,writeFileSync,readdirSync} from 'node:fs'
import {join,resolve} from 'node:path'
import {createHash} from 'node:crypto'
import assert from 'node:assert/strict'

const [dir,screen='roles',contract='contract-roles.log']=process.argv.slice(2)
assert.ok(dir,'node tests/board85-qa/summary.mjs <evidence> [browser folder] [contract log]')
const file=name=>readFileSync(join(dir,name))
const json=name=>JSON.parse(file(name))
const reg=json('regression.json'),ui=json(screen+'/results.json'),art=json('artifacts.json')
const log=file(contract).toString()
const hash=bytes=>createHash('sha256').update(bytes).digest('hex')
const all=ui.matrix.flatMap(m=>m.screens)
const count=(rows,field)=>rows.filter(v=>v[field]?.length).length
assert.equal(reg.preview,art.preview.sha256)
assert.equal(ui.matrix.length,10)
assert.equal(all.length,70)
for(const [name,digest] of Object.entries(ui.hashes))assert.equal(reg.files[name],digest)
const themes={}
for(const theme of ['light','dark']){
  const pages=ui.matrix.filter(m=>m.key.endsWith(theme)).flatMap(m=>m.screens)
  const byKind={}
  for(const kind of ['text','placeholder','child']){
    const samples=pages.flatMap(p=>p.pairs.filter(v=>v.kind===kind))
    byKind[kind]={pairs:new Set(samples.map(v=>v.colors)).size,
      minimum:samples.length?Math.min(...samples.map(v=>v.ratio)):null,below:samples.filter(v=>v.low).length}
  }
  themes[theme]={pages:pages.length,byKind,manual:count(pages,'pending'),overflow:count(pages,'overflow'),
    focus:count(pages,'focus'),motion:count(pages,'motion'),unreachable:count(pages,'unreachable')}
}
const checks=Object.fromEntries(['pass','fail','cancelled','skipped'].map(field=>{
  const n=log.match(new RegExp('^[ℹ#] '+field+' (\\d+)','m'))
  assert.ok(n,'missing '+field)
  return [field,Number(n[1])]
}))
const summary={
  source:reg.sha,head:reg.head,version:ui.version,node:reg.node,browser:ui.browser,
  baseline:ui.baseline,fixture:ui.fixture,design:art.hashes,
  legacy:{commands:reg.checks.length,nonzero:reg.checks.filter(c=>c.exit!==0).map(c=>c.name),
    nodePass:reg.checks.reduce((sum,c)=>sum+(c.pass||0),0),panelGroups:(file('panel.log').toString().match(/通过 · /g)||[]).length},
  shipped:{files:Object.keys(reg.files).length,scripts:ui.scripts,preview:reg.preview,order:art.preview.order,
    embedded:art.preview.rawMarkers,previewProjects:art.preview.projects,
    previewAlerts:art.preview.marks.filter(m=>m.absolute||m.composite||m.paths.length||m.secret).map(m=>m.label)},
  contract:checks,flows:Object.fromEntries(ui.checks.map(c=>[c.name,c.ok])),
  unexpected:ui.checks.concat(ui.matrix).flatMap(v=>v.unexpected),browserErrors:ui.errors,
  writes:ui.checks.filter(c=>c.writes.length).map(c=>[c.name,c.writes]),
  screens:all.length,matricesWithFailures:ui.matrix.filter(m=>m.fail.length).length,themes,
  reference:art.reference,artifactsErrors:art.errors
}
const paths=['regression.json','artifacts.json',contract,...reg.checks.map(c=>c.name+'.log')]
for(const sub of [screen,'source/dist']){
  for(const f of readdirSync(join(dir,sub),{recursive:true,withFileTypes:true})){
    if(f.isFile())paths.push(resolve(f.parentPath,f.name).slice(resolve(dir).length+1).replaceAll('\\','/'))
  }
}
const sums=paths.sort().map(name=>hash(file(name))+'  '+name).join('\n')+'\n'
summary.evidence={count:paths.length,sha256:hash(sums)}
writeFileSync(join(dir,'SHA256SUMS'),sums,{flag:'wx'})
writeFileSync(join(dir,'summary.json'),JSON.stringify(summary,null,2)+'\n',{flag:'wx'})
console.log(JSON.stringify(summary,null,2))
