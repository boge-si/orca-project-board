// Test the geometry probe with controlled DOM examples, separate from the
// unmodified build. The outer window stays wide while the panel frame shrinks.
import assert from 'node:assert/strict'
import {createRequire} from 'node:module'
import test from 'node:test'
import {inspectNavigation,measureNavigation} from './board81-qa-navigation.mjs'

const {chromium}=createRequire(import.meta.url)(process.env.PLAYWRIGHT_CORE||'playwright-core')
const sample=`<!doctype html><html lang="zh-CN"><style>
  *{box-sizing:border-box}
  body{margin:0}
  header,.actions,nav{display:flex;align-items:center}
  .actions{gap:4px}
  nav{width:100%}
  button,select{font-size:.8rem;min-height:44px;padding:2px}
  nav button{flex:1;min-width:0}
  header{flex-direction:column}
  main{height:250px}
  @media(max-width:520px){nav{position:fixed;bottom:0}}
  @media(min-width:960px){header{flex-direction:row}}
</style><header>
  <div class="actions"><select id="project"><option>项目甲</option></select><button id="refresh">刷新</button></div>
  <nav><button data-id="home">总览</button><button data-id="agent">智能体</button>
    <button data-id="task">任务</button><button data-id="stage">里程碑</button><button data-id="tree">工作树</button></nav>
</header><main id="view"></main></html>`

test('导航测量 · 嵌入面板实际宽度、相邻切换、放大和反例',async t=>{
  const browser=await chromium.launch({headless:true,executablePath:process.env.CHROME_BIN})
  try{
    const p=await browser.newPage({viewport:{width:1440,height:960}})
    await p.setContent('<iframe title="panel" style="border:0;height:844px"></iframe>')
    const frame=p.frames()[1]
    await frame.setContent(sample)
    async function inspect(width,scale,css=''){
      await p.locator('iframe').evaluate((e,w)=>e.style.width=w+'px',width)
      await frame.evaluate(n=>document.documentElement.style.fontSize=n+'%',scale)
      const style=css?await frame.addStyleTag({content:css}):null
      try{
        const g=await frame.evaluate(measureNavigation)
        assert.equal(g.width,width)
        return inspectNavigation(g,scale)
      }finally{await style?.evaluate(e=>e.remove())}
    }
    const cases=[[320,'bottom'],[520,'bottom'],[521,'top-two'],[959,'top-two'],[960,'top-one'],
      [959,'top-two'],[521,'top-two'],[520,'bottom']]
    await t.test('正例 · 100%、200%、恢复 100%，跨越两处分界',async()=>{
      for(const scale of [100,200,100])for(const [width,position] of cases){
        const r=await inspect(width,scale)
        assert.equal(r.position,position)
        assert.deepEqual(r.issues,[],JSON.stringify(r))
      }
      assert.deepEqual((await inspect(960,200,'header{flex-direction:column}')).issues,[])
    })
    for(const [name,width,css,issue,scale=100] of [
      ['520 错用顶导',520,'nav{position:static}','layout'],
      ['521 仍为底导',521,'nav{position:fixed;bottom:0}','layout'],
      ['521 上方挤成一行',521,'header{flex-direction:row}','layout'],
      ['959 过早合行',959,'header{flex-direction:row}','layout'],
      ['960 仍有两行',960,'header{flex-direction:column}','layout'],
      ['导航和操作上下颠倒',959,'header{flex-direction:column-reverse}','layout'],
      ['操作行换行',959,'.actions{flex-direction:column}','layout'],
      ['五项中只有一项错行',959,'nav button:last-child{transform:translateY(50px)}','layout'],
      ['选项消失',520,'nav button:first-child{display:none}','five-tabs'],
      ['操作入口隐藏',960,'#refresh{visibility:hidden}','project-actions'],
      ['点击被拦',521,'nav button:first-child{pointer-events:none}','unreachable-home'],
      ['遮挡按钮边缘',520,'body:after{content:"";position:fixed;inset:auto 0 0;height:10px}','unreachable-home'],
      ['操作与导航重叠',960,'nav{transform:translateX(-40px)}','overlap-refresh-home'],
      ['放大后标签被截',521,'nav button:nth-child(2){font-size:5rem;white-space:nowrap;overflow:hidden}','label-agent',200],
      ['放大后错误回底导',959,'nav{position:fixed;bottom:0}','layout',200]
    ]){
      await t.test('反例 · '+name,async()=>{
        const result=await inspect(width,scale,css)
        assert.ok(result.issues.includes(issue),JSON.stringify(result))
      })
    }
  }finally{await browser.close()}
})
