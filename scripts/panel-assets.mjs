import assert from 'node:assert/strict'

// 插件目录与两个离线预览必须使用同一批样式和脚本。顺序由 panel.html 决定。
export const styles=['board.css','board-team.css','board85-branches.css']
export const scripts=['board-data.js','board-report.js','board-team.js','board85-branches.js','panel.js']
export const entries=['orca-plugin.json','LICENSE','panel.html',...styles,...scripts,
  'src/core.ts','src/identity.ts','src/sources.ts','src/reader.ts','src/worker.ts','src/alerts.ts',
  'src/avatars.ts','src/sharing.ts','src/board85-branches.ts']

export function checkPanel(html){
  assert.deepEqual(Array.from(html.matchAll(/<link rel="stylesheet" href="([^"]+)">/g),m=>m[1]),styles)
  assert.deepEqual(Array.from(html.matchAll(/<script src="([^"]+)" defer><\/script>/g),m=>m[1]),scripts)
}

export function inlinePanel(read,adapter,extraCSS=''){
  const html=read('panel.html')
  checkPanel(html)
  const inline=code=>'<script>'+code.replace(/<\/script/gi,'<\\/script')+'</script>'
  return html.replace(/<link rel="stylesheet" href="([^"]+)">/g,(_,name)=>
    '<style>'+read(name)+(name==='board.css'?extraCSS:'')+'</style>')
    .replace(/<script src="([^"]+)" defer><\/script>/g,(_,name)=>(name==='panel.js'?inline(adapter):'')+inline(read(name)))
}
