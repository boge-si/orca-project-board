// Run in the verified source copy after build, preview85 and the browser checks.
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {createHash} from 'node:crypto'
import {mkdirSync,readFileSync,readdirSync,writeFileSync} from 'node:fs'
import {join,relative,resolve} from 'node:path'
import {unzipSync,zipSync} from 'fflate'
import {checkPanel,entries,scripts,styles} from './panel-assets.mjs'

const [screens,output]=process.argv.slice(2)
if(!screens||!output)throw Error('node scripts/package85.mjs <capture directory> <fresh delivery directory>')
const root=resolve('dist/project-board'),dest=resolve(output)
const read=file=>readFileSync(file,'utf8')
const git=(...args)=>execFileSync('git',args,{encoding:'utf8'}).trim()
const digest=bytes=>createHash('sha256').update(bytes).digest('hex')
const commit=git('rev-parse','HEAD')
assert.equal(git('status','--porcelain'),'','请从干净的固定提交构建')
const source=unzipSync(execFileSync('git',['archive','--format=zip',commit],{cwd:git('rev-parse','--show-toplevel'),maxBuffer:64*1024*1024}))
const manifest=JSON.parse(read(join(root,'orca-plugin.json')))
assert.deepEqual(manifest.capabilities.map(c=>c.kind).sort(),['agent:read','history:read','storage:own','workspace:read'])
assert.ok(entries.includes(manifest.main)&&entries.includes(manifest.contributes.panels[0].entry))
const paths=readdirSync(root,{recursive:true,withFileTypes:true}).filter(d=>!d.isDirectory()).map(e=>{
  assert.ok(e.isFile())
  return relative(root,join(e.parentPath,e.name)).replaceAll('\\','/')
})
assert.deepEqual(paths.sort(),[...entries].sort())
const files={},checksums={}
for(const name of entries){
  const bytes=readFileSync(join(root,name))
  assert.ok(bytes.equals(readFileSync(name))&&bytes.equals(source[name]),name+' 与冻结提交不一致')
  checksums[name]=digest(bytes)
  files[manifest.id+'/'+name]=bytes
}
checkPanel(read(join(root,'panel.html')))
const preview=read('dist/preview/index.html')
assert.ok(preview.includes('离线模拟 · '+commit.slice(0,10)))
assert.doesNotMatch(preview,/<script\b[^>]*\bsrc\s*=|<link\b[^>]*\bhref\s*=|SECRET85_|PRIVATE_RESULT|请确认上线时段|bot-group-member-|\/sample\//i)
let last=-1
for(const name of [...styles,...scripts]){
  const index=preview.indexOf(read(name).replace(/<\/script/gi,'<\\/script'))
  assert.ok(index>last,'缺少或顺序有误 '+name)
  last=index
}
const zip=zipSync(files,{level:9,mtime:new Date(2020,0,1)})
const extracted=unzipSync(zip)
assert.deepEqual(Object.keys(extracted).sort(),Object.keys(files).sort())
for(const [name,bytes] of Object.entries(files))assert.ok(bytes.equals(extracted[name]),name)

const report=JSON.parse(read(join(screens,'cockpit.json')))
assert.deepEqual(report.errors,[])
const captions={
  home:'全部项目与待拍板',overview:'总览与团队职责',tree:'协作层级与指挥链',graph:'关系图与实际执行者',
  cards:'卡片与子智能体',tasks:'派发任务与交付',report:'日报预览',branches:'工作树与占用保护',
  offline:'远端不可用时的本地记录',unavailable:'Git 读取失败时的工作树'
}
const views=[['light',1440,'桌面浅色'],['dark',1440,'桌面深色'],['light',390,'窄屏浅色'],['dark',390,'窄屏深色']]
const seen=new Set(report.screens.map(r=>r.id))
const photos=[]
const links=views.map(([theme,width,name])=>'<a href="#'+theme+width+'">'+name+'</a>').join('')
const blocks=views.map(([theme,width,name])=>{
  const figures=Object.entries(captions).map(([key,caption])=>{
    const id=theme+'-'+width+'-'+key
    assert.ok(seen.delete(id),id)
    const bytes=readFileSync(join(screens,id+'.png'))
    assert.equal(bytes.readUInt32BE(16),width)
    photos.push({id,sha256:digest(bytes)})
    return '<figure><figcaption>'+caption+'</figcaption><img alt="'+name+' · '+caption+'" width="'+width+
      '" height="'+bytes.readUInt32BE(20)+'" loading="lazy" src="data:image/png;base64,'+bytes.toString('base64')+'"></figure>'
  })
  return '<section class="'+theme+'" id="'+theme+width+'"><h2>'+name+' · '+width+' 像素</h2>'+
    '<div class="'+(width===390?'narrow':'wide')+'">'+figures.join('')+'</div><a href="#top">回到目录 ↑</a></section>'
}).join('')
assert.equal(seen.size,0)
const album=`<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>项目驾驶舱 V2 · 离线图册</title><style>
*{box-sizing:border-box}body{margin:0;background:#f2f2f7;color:#19191d;font:16px/1.55 system-ui,-apple-system,"Microsoft YaHei",sans-serif}
header,section{padding:clamp(18px,4vw,56px) max(14px,(100vw - 1440px)/2)}h1,h2{margin:0 0 12px}p{max-width:65em}nav{display:flex;gap:8px;flex-wrap:wrap}
a{display:inline-block;background:#0057b5;color:white;padding:10px 16px;text-decoration:none;border-radius:12px}a:focus-visible{outline:3px solid currentColor;outline-offset:-5px}
figure{margin:0 0 22px;min-width:0}figcaption{font-weight:600;margin-bottom:10px}img{display:block;border-radius:12px;max-width:100%;height:auto;border:1px solid #81818a77}
.dark{background:#101012;color:#f6f6fa}.narrow{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,320px),1fr));gap:18px}
code{overflow-wrap:anywhere}section+section{border-top:1px solid #81818a66}
</style><header id="top"><h1>项目驾驶舱 V2 · 离线图册</h1>
<p>这 ${photos.length} 张截图来自同一份匿名交互预览。绿色圆点表示工作中，紫环和「子」表示子级。图中总控任命、头像、时间和仓库状态均为测试输入。</p>
<p>本地提交 <code>${commit}</code></p><nav>${links}</nav></header>${blocks}</html>`
const receipt={commit,version:manifest.version,checksums,photos,artifacts:{}}
mkdirSync(dest)
for(const [name,bytes] of Object.entries({'project-board-V2.zip':zip,'preview85.html':preview,'gallery85.html':album})){
  writeFileSync(join(dest,name),bytes,{flag:'wx'})
  receipt.artifacts[name]=digest(bytes)
  assert.equal(receipt.artifacts[name],digest(readFileSync(join(dest,name))))
}
writeFileSync(join(dest,'candidate.json'),JSON.stringify(receipt,null,2)+'\n',{flag:'wx'})
console.log(commit,paths.length,'files',photos.length,'screens',receipt.artifacts)
