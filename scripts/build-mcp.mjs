import {build} from 'esbuild'
import {zipSync,strToU8} from 'fflate'
import {createHash} from 'node:crypto'
import {execFileSync} from 'node:child_process'
import {mkdirSync,readFileSync,writeFileSync,existsSync} from 'node:fs'
import {resolve,join} from 'node:path'

const read=file=>readFileSync(file,'utf8')
const json=value=>JSON.stringify(value,null,2)+'\n'
const {version,repository,contributes}=JSON.parse(read('orca-plugin.json'))
const name='orca-project-board-mcp'
const mcpName='io.github.boge-si/orca-project-board'
const title='Orca Project Board'
const description='Read local Orca projects, tasks, milestones, agent relationships, Git worktrees and alerts.'
const dir=resolve('dist/mcp'),out=resolve('dist/release')
const base=repository+'/releases/download/v'+version+'/'
const filename=name+'-'+version
if(!contributes.mcpServers[0].args.includes(base+filename+'.tgz'))throw Error('MCP release URL mismatch')
mkdirSync(dir,{recursive:true})
mkdirSync(out,{recursive:true})
const bundle=await build({entryPoints:['mcp/server.ts'],bundle:true,write:false,metafile:true,
  format:'esm',platform:'node',target:'node20',banner:{js:'#!/usr/bin/env node'},legalComments:'inline'})
const files={
  'server.mjs':bundle.outputFiles[0].contents,
  'LICENSE':strToU8(read('LICENSE')),
  'THIRD_PARTY_NOTICES.txt':strToU8(notices(bundle.metafile.inputs)),
  'manifest.json':strToU8(json({
    manifest_version:'0.3',name,version,display_name:title,description,author:{name:'boge-si'},
    repository:{type:'git',url:repository},license:'MIT',
    server:{type:'node',entry_point:'server.mjs',mcp_config:{command:'node',args:['${__dirname}/server.mjs']}},
    compatibility:{runtimes:{node:'>=20.0.0'}}
  }))
}
for(const [key,value] of Object.entries(files))writeFileSync(join(dir,key),value)
writeFileSync(join(dir,'package.json'),json({name,version,mcpName,description,license:'MIT',
  repository:{type:'git',url:repository+'.git'},type:'module',engines:{node:'>=20'},
  bin:{'orca-project-board-mcp':'server.mjs'},files:['server.mjs','LICENSE','THIRD_PARTY_NOTICES.txt']}))
execFileSync(process.execPath,[process.env.npm_execpath,'pack','--ignore-scripts','--pack-destination',out],
  {cwd:dir,stdio:'inherit'})

const archive=zipSync(files,{level:9,mtime:new Date(2020,0,1)})
const fileSha256=createHash('sha256').update(archive).digest('hex')
writeFileSync(join(out,filename+'.mcpb'),archive)
writeFileSync(join(out,'server.json'),json({
  $schema:'https://static.modelcontextprotocol.io/schemas/2025-12-11/server.schema.json',
  name:mcpName,title,version,description,repository:{url:repository,source:'github'},
  packages:[{registryType:'mcpb',identifier:base+filename+'.mcpb',fileSha256,transport:{type:'stdio'}}]
}))

function notices(inputs){
  const deps=new Set(Object.keys(inputs).map(key=>key.match(/^node_modules\/((?:@[^/]+\/)?[^/]+)\//)?.[1]).filter(Boolean))
  const sections=[]
  for(const dep of [...deps].sort()){
    const folder='node_modules/'+dep+'/'
    const info=JSON.parse(read(folder+'package.json'))
    const file=['LICENSE','LICENSE.md','LICENSE.txt','LICENSE-MIT'].find(name=>existsSync(folder+name))
    if(!file)throw Error('Missing license: '+dep)
    sections.push(dep+' '+info.version+'\n'+read(folder+file))
    if(existsSync(folder+'NOTICE'))sections.push(read(folder+'NOTICE'))
  }
  return sections.join('\n\n')
}
