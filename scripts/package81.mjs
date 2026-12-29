// Run after both builds and preview71. Package only the local HTML plugin.
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {createHash} from 'node:crypto'
import {readFileSync,readdirSync,writeFileSync} from 'node:fs'
import {join,relative,resolve} from 'node:path'
import {zipSync,unzipSync} from 'fflate'

if(!process.argv[2])throw Error('node scripts/package81.mjs <results directory containing preview/index.html>')
const output=resolve(process.argv[2])
const git=(...args)=>execFileSync('git',args,{encoding:'utf8'}).trim()
const read=path=>readFileSync(path,'utf8')
const json=path=>JSON.parse(read(path))
const digest=bytes=>createHash('sha256').update(bytes).digest('hex')
const root='dist/project-board',commit=git('rev-parse','HEAD')
assert.equal(git('status','--porcelain'),'','Commit changes before freezing a candidate')
const {id,version,contributes}=json(join(root,'orca-plugin.json'))
const file='project-board-'+version+'-'+commit.slice(0,10)+'.zip'
const entries={},checksums={}
for(const entry of readdirSync(root,{recursive:true,withFileTypes:true}).filter(e=>!e.isDirectory())){
  assert.ok(entry.isFile())
  const path=join(entry.parentPath,entry.name)
  const name=relative(root,path).replaceAll('\\','/')
  const bytes=readFileSync(path)
  assert.ok(bytes.equals(readFileSync(name)),name+' differs from source')
  entries[id+'/'+name]=bytes
  checksums[name]=digest(bytes)
}
assert.equal(Object.keys(entries).length,15)
const panel=read(join(root,'panel.html')),preview=read(join(output,'preview/index.html'))
assert.ok(preview.includes('离线模拟 · '+commit.slice(0,10)))
for(const [html,inline] of [[panel,false],[preview,true]]){
  let previous=-1
  for(const script of ['board-data.js','board-report.js','panel.js']){
    const content=inline?read(script).replaceAll('</script','<\\/script'):'src="'+script+'"'
    const start=html.indexOf(content)
    assert.ok(start>previous,'Missing or misplaced '+script)
    previous=start
  }
}
assert.doesNotMatch(preview,/<script\b[^>]*\bsrc\s*=/i)
assert.equal(json('dist/mcp/package.json').version,version)
assert.equal(json('dist/mcp/manifest.json').version,version)
const server=json('dist/release/server.json')
assert.equal(server.version,version)
const mcpName='orca-project-board-mcp-'+version
assert.ok(contributes.mcpServers[0].args.some(s=>s.endsWith('/v'+version+'/'+mcpName+'.tgz')))
assert.equal(digest(readFileSync('dist/release/'+mcpName+'.mcpb')),server.packages[0].fileSha256)
const archive=zipSync(entries,{level:9,mtime:new Date(2020,0,1)})
const expanded=unzipSync(archive)
assert.deepEqual(Object.keys(expanded).sort(),Object.keys(entries).sort())
for(const [name,bytes] of Object.entries(entries))assert.ok(bytes.equals(expanded[name]),name)
const receipt={commit,version,file,sha256:digest(archive),preview:digest(readFileSync(join(output,'preview/index.html'))),checksums}
writeFileSync(join(output,file),archive,{flag:'wx'})
writeFileSync(join(output,'candidate.json'),JSON.stringify(receipt,null,2)+'\n',{flag:'wx'})
console.log(file,receipt.sha256, Object.keys(entries).length,'files')
