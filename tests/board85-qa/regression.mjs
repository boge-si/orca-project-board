// Run the original offline checks unchanged, including obsolete UI assertions.
// Every run gets a fresh private copy of the pinned sources, dependencies and dist.
import assert from 'node:assert/strict'
import {execFileSync,spawnSync} from 'node:child_process'
import {createHash} from 'node:crypto'
import {cpSync,existsSync,mkdirSync,readFileSync,readdirSync,writeFileSync} from 'node:fs'
import {dirname,join,resolve} from 'node:path'
import {unzipSync} from 'fflate'

const [sha,label]=process.argv.slice(2)
assert.match(sha||'',/^[0-9a-f]{40}$/)
assert.match(label||'',/^[a-z0-9-]+$/)
const git=(...args)=>execFileSync('git',args,{maxBuffer:64*1024*1024})
const head=git('rev-parse','HEAD').toString().trim()
// preview71 and the old browser scripts use git rev-parse HEAD for attribution.
git('diff','--quiet',sha,head,'--','.',':(exclude)tests/board85-qa/**')
const out=resolve('dist/board85-qa-'+label), cwd=join(out,'source')
mkdirSync('dist',{recursive:true})
mkdirSync(out)
const archive=unzipSync(git('archive','--format=zip',sha))
for(const [name,bytes] of Object.entries(archive)){
  if(name.endsWith('/'))continue
  const target=join(cwd,name)
  mkdirSync(dirname(target),{recursive:true})
  writeFileSync(target,bytes)
}
cpSync('node_modules',join(cwd,'node_modules'),{recursive:true})
const tmp=join(out,'tmp')
mkdirSync(tmp)
const env={...process.env,TMP:tmp,TEMP:tmp,TMPDIR:tmp,TZ:'Asia/Shanghai',npm_config_offline:'true',
  npm_config_cache:join(out,'cache'),npm_config_update_notifier:'false',ORCA_CLI_COMMAND:join(tmp,'no-real-orca'),
  GIT_OPTIONAL_LOCKS:'0',GIT_NO_LAZY_FETCH:'1',GIT_TERMINAL_PROMPT:'0'}
const npm=process.platform==='win32'?join(dirname(process.execPath),'node_modules/npm/bin/npm-cli.js'):env.npm_execpath
assert.ok(npm&&existsSync(npm),'Set npm_execpath to the existing npm-cli.js')
const log={sha,head,node:process.version,checks:[],files:{}}
const save=()=>writeFileSync(join(out,'regression.json'),JSON.stringify(log,null,2)+'\n')
function run(name,...args){
  const result=spawnSync(process.execPath,args,{env,cwd,windowsHide:true,maxBuffer:32*1024*1024,encoding:'utf8'})
  const output=result.stdout+'\n'+result.stderr+(result.error||'')
  writeFileSync(join(out,name+'.log'),output)
  const entry={name,args:args[0]===npm?['npm',...args.slice(1)]:['node',...args],exit:result.status}
  for(const key of ['tests','pass','fail','skipped','cancelled']){
    const match=output.match(new RegExp('^[ℹ#] '+key+' (\\d+)','m'))
    if(match)entry[key]=Number(match[1])
  }
  if(result.status!==0)process.exitCode=1
  log.checks.push(entry)
  save()
  console.log(name,result.status,entry.tests??'')
}
run('check',npm,'run','check')
run('core',npm,'test')
run('panel',npm,'run','test:panel')
run('mcp',npm,'run','test:mcp')
run('build',npm,'run','build')
run('build-mcp',npm,'run','build:mcp')
for(const n of [59,71,79,81]){
  const files=readdirSync(join(cwd,'tests')).filter(f=>f.startsWith('board'+n)&&f.endsWith('.test.mjs'))
  run('tests-'+n,'--test',...files.map(f=>'tests/'+f))
}
run('contract-81','--test','tests/board81-qa-contract.mjs')
const preview='dist/preview/index.html'
run('preview','scripts/preview71.mjs','dist/preview')
run('browser-81','tests/board81-qa-browser.mjs','dist/qa81',preview)
run('drill-81','tests/board81-ui-drill.mjs','dist/drill')
for(const script of ['board81-ui.cjs','board79-browser.cjs','board79-acceptance.cjs','board71-browser.cjs',
  'board71-groups-browser.cjs']){
  const key=script.split('.')[0]
  run(key,'tests/'+script,preview,'dist/'+key)
}
run('editor','scripts/preview.mjs','dist/editor')
run('board59-browser','tests/board59-browser.cjs','dist/editor/index.html','dist/board59-browser')
run('avatars-browser','tests/avatars-browser.mjs','dist/editor/index.html','dist/avatars-browser')
// The historic extractors run git ls-tree relative to their working directory.
// Their read-only ls-tree/show must resolve names from the root of this copy.
env.GIT_DIR=git('rev-parse','--absolute-git-dir').toString().trim()
env.GIT_WORK_TREE=cwd
run('identity','tests/board79-attribution.cjs','dist/identity',sha)
run('ended','tests/board79-attribution.cjs','dist/ended','--ended',sha)
const digest=data=>createHash('sha256').update(data).digest('hex')
const bundle=join(cwd,'dist/project-board')
for(const f of readdirSync(bundle,{recursive:true,withFileTypes:true})){
  if(!f.isFile())continue
  const path=join(f.parentPath,f.name),name=path.slice(bundle.length+1).replaceAll('\\','/')
  log.files[name]=digest(readFileSync(path))
  assert.ok(archive[name]&&digest(archive[name])===log.files[name],name)
}
log.preview=digest(readFileSync(join(cwd,preview)))
save()
