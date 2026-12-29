import assert from 'node:assert/strict'
import test from 'node:test'
import {readFileSync} from 'node:fs'
import {JSDOM} from 'jsdom'

// 接线范例。把 board-report.js 列入安装包和离线预览，在 panel.js 前按普通脚本加载。
// 单项目传当前已读面板快照，全部项目使用同一次 portfolio 的原始 projects。
// 不把汇总行当快照，不混入前次查询。刷新、替换数据、离开报表和销毁视图也调用 invalidate。
function wire(window,{currentBoard,api,clock=Date.now}){
  const {BoardReport,BoardData,document}=window
  const byId=id=>document.getElementById(id)
  const project=byId('scope'),period=byId('period'),date=byId('date')
  const output=byId('preview'),copy=byId('copy'),notice=byId('notice')
  const session=BoardReport.createPreview()
  let preview,revision=0

  function invalidate(){
    revision++
    session.invalidate()
    preview=null
    output.value=''
    notice.textContent=''
    copy.disabled=true
  }

  async function generate(){
    invalidate()
    const request=revision
    notice.textContent='读取中…'
    try{
      const board=project.value==='all'?null:currentBoard()
      if(project.value!=='all'&&board?.project.id!==project.value)throw Error()
      const batch=board
        ?{projects:[{projectId:board.project.id,projectName:board.project.name,snapshot:board}]}
        :await api('portfolio',{force:false})
      if(request!==revision)return
      const {projects,partial}=batch,now=clock()
      const activity=BoardData?.build({projects,now}).summary
      preview=session.generate({projects,partial,period:period.value,date:date.value,now,activity})
      output.value=preview.text
      notice.textContent=preview.partial?'部分数据未读全，请核对范围。':'已生成。'
      copy.disabled=false
    }catch{
      if(request===revision)notice.textContent='无法生成，请核对日期和项目后重试。'
    }
  }

  for(const field of [project,period,date]){
    field.addEventListener('input',invalidate)
    field.addEventListener('change',invalidate)
  }
  byId('generate').addEventListener('click',generate)
  copy.addEventListener('click',async()=>{
    if(!preview||output.value!==preview.text)return invalidate()
    const result=await session.copy(preview)
    if(result.stale)return
    notice.textContent=result.message
    if(!result.ok){
      output.focus()
      output.select()
    }
  })
  invalidate()
  return invalidate
}

const script=readFileSync(new URL('../board-report.js',import.meta.url),'utf8')
const markup=`
  <select id="scope"><option value="one">单项目</option><option value="all">全部项目</option></select>
  <select id="period"><option value="day">日报</option><option value="week">周报</option></select>
  <input id="date" type="date" value="2026-12-29">
  <button id="generate">生成</button>
  <textarea id="preview" readonly aria-label="Markdown 预览"></textarea>
  <button id="copy" disabled>复制</button>
  <p id="notice" role="status"></p>`
const tick=()=>new Promise(resolve=>setImmediate(resolve))
const board={project:{id:'one',name:'一号项目'},tasks:[],alerts:[],stages:[{id:'record-a',state:'done',name:'核对清单',finished:'2026-12-29'}]}
const projects=[{projectId:'one',projectName:'一号项目',snapshot:board},{projectId:'two',projectName:'二号项目',snapshot:null,error:'模拟离线'}]
const now=new Date('2026-12-29T10:00').getTime()
const input={projects,period:'day',date:'2026-12-29',now}

// 只操作 jsdom 窗口的模拟接口。脚本中默认的 navigator 也属于该窗口。
function fixture(t,{clipboard,api,summary}={}){
  const {window}=new JSDOM(markup,{runScripts:'outside-only'})
  t.after(()=>window.close())
  Object.defineProperty(window.navigator,'clipboard',{value:clipboard})
  if(summary)window.BoardData={build:({projects,now})=>({summary:summary(projects,now)})}
  window.eval(script)
  const node=id=>window.document.getElementById(id)
  function change(id,value){
    node(id).value=value
    node(id).dispatchEvent(new window.Event('input'))
  }
  const invalidate=wire(window,{api,currentBoard:()=>board,clock:()=>now})
  return {report:window.BoardReport,node,change,invalidate}
}

test('单项目生成不写剪贴板，点击时仅写当次预览，全部项目使用同一批原始快照',async t=>{
  const calls=[],writes=[]
  const {node,change}=fixture(t,{
    clipboard:{async writeText(text){writes.push(text)}},
    async api(...args){calls.push(args);return {projects,partial:true}},
    summary(rows,when){
      assert.equal(when,now)
      assert.equal(rows[0].snapshot,board)
      return {main:2,children:3,bots:1,workingBots:1,mainRecords:15,childRecords:16}
    }
  })
  assert.equal(node('copy').disabled,true)
  node('generate').click()
  const preview=node('preview')
  assert.equal(preview.readOnly,true)
  assert.match(preview.value,/一号项目/)
  assert.doesNotMatch(preview.value,/二号项目/)
  assert.deepEqual(calls,[])
  assert.deepEqual(writes,[])
  node('copy').click()
  assert.deepEqual(writes,[preview.value])
  await tick()
  assert.match(node('notice').textContent,/已复制/)
  change('scope','all')
  change('period','week')
  node('generate').click()
  await tick()
  assert.deepEqual(calls,[['portfolio',{force:false}]])
  assert.match(preview.value,/项目周报/)
  assert.match(preview.value,/读取失败 · .*二号项目/)
  assert.match(preview.value,/运行中主会话 2 个 · 运行中原生子级 3 个/)
  assert.match(node('notice').textContent,/部分数据/)
  assert.equal(writes.length,1)
  node('copy').click()
  await tick()
  assert.equal(writes[1],preview.value)
  assert.equal(writes.length,2)
})

test('切换项目、日期、周期、重新加载或视图文字变化都不能复制旧内容',async t=>{
  const writes=[]
  const {node,change,invalidate}=fixture(t,{clipboard:{async writeText(text){writes.push(text)}}})
  for(const [id,value] of [['date','2026-12-28'],['period','week'],['scope','all']]){
    node('generate').click()
    assert.ok(node('preview').value)
    const previous=node(id).value
    change(id,value)
    change(id,previous)
    assert.equal(node('preview').value,'')
    assert.equal(node('copy').disabled,true)
    node('copy').click()
  }
  node('generate').click()
  invalidate()
  node('copy').click()
  node('generate').click()
  node('preview').value='不能复制的内容'
  node('copy').click()
  assert.equal(node('copy').disabled,true)
  assert.deepEqual(writes,[])
})

for(const mode of ['无接口','拒绝','同步异常']){
  test(mode+'时保留可选只读预览并提示手动复制，不暴露底层错误',async t=>{
    const clipboard={
      无接口:undefined,
      拒绝:{async writeText(){throw Error('隐私错误')}},
      同步异常:{writeText(){throw Error('隐私错误')}}
    }[mode]
    const {node}=fixture(t,{clipboard})
    node('generate').click()
    const original=node('preview').value
    node('copy').click()
    await tick()
    assert.ok(original)
    assert.equal(node('preview').value,original)
    assert.equal(node('preview').selectionStart,0)
    assert.equal(node('preview').selectionEnd,original.length)
    assert.match(node('notice').textContent,/手动复制/)
    assert.doesNotMatch(node('notice').textContent,/隐私错误/)
  })
}

test('只接受本实例生成的只读对象，同文重建、生成失败后和异步返回时旧对象都已失效',async t=>{
  const {report}=fixture(t)
  const writes=[]
  const session=report.createPreview(text=>{writes.push(text)})
  const first=session.generate(input)
  assert.ok(Object.isFrozen(first))
  const second=session.generate(input)
  assert.equal(first.text,second.text)
  for(const stale of [first,{...second},report.build(input),report.createPreview().generate(input),null]){
    assert.equal((await session.copy(stale)).stale,true)
  }
  assert.throws(()=>session.generate({...input,date:''}))
  assert.equal((await session.copy(second)).stale,true)
  assert.deepEqual(writes,[])
  const current=session.generate(input)
  const pending=session.copy(current)
  session.invalidate()
  assert.equal((await pending).stale,true)
  assert.deepEqual(writes,[current.text])
})

test('切项目后迟到的读取和复制结果不能恢复旧预览或覆盖新提示',async t=>{
  const load=Promise.withResolvers(),write=Promise.withResolvers()
  const {node,change}=fixture(t,{api:()=>load.promise,clipboard:{writeText:()=>write.promise}})
  change('scope','all')
  node('generate').click()
  change('scope','one')
  node('generate').click()
  const current=node('preview').value
  load.resolve({projects})
  await tick()
  assert.equal(node('preview').value,current)
  assert.doesNotMatch(current,/二号项目/)
  node('copy').click()
  change('date','2026-12-28')
  write.reject(Error('拒绝'))
  await tick()
  assert.equal(node('notice').textContent,'')
  assert.equal(node('preview').value,'')
  assert.equal(node('copy').disabled,true)
})
