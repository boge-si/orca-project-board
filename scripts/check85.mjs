// Fresh local reproduction of the candidate. The untouched legacy run lives in
// another directory and uses tests/board85-qa/regression.mjs, including preview71.
import assert from 'node:assert/strict'
import {execFileSync,spawnSync} from 'node:child_process'
import {createHash} from 'node:crypto'
import {cpSync,existsSync,mkdirSync,readFileSync,readdirSync,writeFileSync} from 'node:fs'
import {dirname,join,relative,resolve} from 'node:path'
import {unzipSync} from 'fflate'
import {entries} from './panel-assets.mjs'

const [sha,tag]=process.argv.slice(2)
assert.match(sha||'',/^[0-9a-f]{40}$/)
assert.match(tag||'',/^[a-z0-9-]+$/)
const git=(...args)=>execFileSync('git',args,{maxBuffer:64*1024*1024})
const head=git('rev-parse','HEAD').toString().trim()
assert.equal(head,sha)
assert.equal(git('status','--porcelain').length,0,'请使用已提交且干净的工作树')
const out=resolve('dist/board85-candidate-'+tag),cwd=join(out,'source')
mkdirSync('dist',{recursive:true})
mkdirSync(out)
const source=unzipSync(git('archive','--format=zip',sha))
for(const [name,bytes] of Object.entries(source)){
  if(name.endsWith('/'))continue
  const file=join(cwd,name)
  mkdirSync(dirname(file),{recursive:true})
  writeFileSync(file,bytes)
}
cpSync('node_modules',join(cwd,'node_modules'),{recursive:true})
const tmp=join(out,'tmp')
mkdirSync(tmp)
const env={...process.env,TMP:tmp,TEMP:tmp,TMPDIR:tmp,TZ:'Asia/Shanghai',npm_config_offline:'true',
  npm_config_cache:join(out,'cache'),npm_config_update_notifier:'false',ORCA_CLI_COMMAND:join(tmp,'no-real-orca'),
  GIT_OPTIONAL_LOCKS:'0',GIT_NO_LAZY_FETCH:'1',GIT_TERMINAL_PROMPT:'0',BOARD85_SOURCE:cwd}
const npm=process.platform==='win32'?join(dirname(process.execPath),'node_modules/npm/bin/npm-cli.js'):env.npm_execpath
assert.ok(npm&&existsSync(npm),'请指向已有 npm-cli.js')
const log={sha,head,node:process.version,group:'preview85',checks:[],files:{}}
const digest=bytes=>createHash('sha256').update(bytes).digest('hex')
const save=()=>writeFileSync(join(out,'regression.json'),JSON.stringify(log,null,2)+'\n')
function run(name,...args){
  const result=spawnSync(process.execPath,args,{env,cwd,windowsHide:true,maxBuffer:32*1024*1024,encoding:'utf8'})
  const output=result.stdout+'\n'+result.stderr+(result.error||'')
  writeFileSync(join(out,name+'.log'),output,{flag:'wx'})
  const entry={name,args:args[0]===npm?['npm',...args.slice(1)]:['node',...args],exit:result.status}
  for(const key of ['tests','pass','fail','skipped','cancelled']){
    const n=output.match(new RegExp('^[ℹ#] '+key+' (\\d+)','m'))
    if(n)entry[key]=Number(n[1])
  }
  log.checks.push(entry)
  save()
  console.log(name,entry.exit,entry.pass??'')
  if(entry.exit!==0)process.exitCode=1
  return entry.exit===0
}
run('check',npm,'run','check')
run('core',npm,'test')
run('mcp',npm,'run','test:mcp')
run('panel',npm,'run','test:panel')
for(const n of [59,71,79,81]){
  const files=readdirSync(join(cwd,'tests')).filter(f=>f.startsWith('board'+n)&&f.endsWith('.test.mjs'))
  run('tests-'+n,'--test',...files.map(f=>'tests/'+f))
}
assert.ok(run('build',npm,'run','build'))
run('build-mcp',npm,'run','build:mcp')
const bundle=join(cwd,'dist/project-board')
for(const entry of readdirSync(bundle,{recursive:true,withFileTypes:true})){
  if(entry.isDirectory())continue
  assert.ok(entry.isFile())
  const path=join(entry.parentPath,entry.name)
  const name=relative(bundle,path).replaceAll('\\','/')
  log.files[name]=digest(readFileSync(path))
  assert.equal(log.files[name],digest(source[name]))
}
assert.deepEqual(Object.keys(log.files).sort(),[...entries].sort())
save()
assert.ok(run('preview85','scripts/preview85.mjs','dist/preview'))
const preview='dist/preview/index.html'
log.preview=digest(readFileSync(join(cwd,preview)))
save()
run('team','tests/board85-team-browser.mjs','dist/team')
run('branches','tests/board85-branches-browser.mjs','dist/branches')
run('portraits','tests/board85-portraits.mjs','dist/portraits')
run('geometry','tests/board85-ui.cjs',preview,'dist/geometry')
run('cockpit','tests/board85-cockpit.mjs',preview,'dist/gallery')
