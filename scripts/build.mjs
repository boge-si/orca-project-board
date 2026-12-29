import { copyFileSync, mkdirSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

// Orca 会递归安装整个目录。只拷贝运行时需要的文件，避免带上测试数据或开发依赖。
const root=fileURLToPath(new URL('../',import.meta.url))
const output=join(root,'dist','project-board')
const entries=['orca-plugin.json','LICENSE','panel.html','board-data.js','board-report.js','panel.js','board.css',
  'src/core.ts','src/identity.ts','src/sources.ts','src/reader.ts','src/worker.ts','src/alerts.ts','src/avatars.ts','src/sharing.ts']
mkdirSync(join(output,'src'),{recursive:true})
for(const filename of entries)copyFileSync(join(root,filename),join(output,filename))
const extras=readdirSync(output,{recursive:true,withFileTypes:true}).filter(f=>f.isFile()&&
  !entries.some(name=>join(output,name)===join(f.parentPath,f.name)))
if(extras.length)throw Error('安装目录有额外文件，请先检查 dist/project-board')
console.log('已生成项目看板安装目录',output)
