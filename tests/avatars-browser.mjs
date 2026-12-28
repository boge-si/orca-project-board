// Offline fixture: the real avatar reader and panel meet through a simulated Orca request bridge.
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {mkdir,writeFile,mkdtemp,rm} from 'node:fs/promises'
import {createRequire} from 'node:module'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {pathToFileURL} from 'node:url'
import {createAvatarReader} from '../src/avatars.ts'

const {chromium}=createRequire(import.meta.url)(process.env.PLAYWRIGHT_CORE||'playwright-core')
const [file,out]=process.argv.slice(2)
if(!file||!out)throw Error('node tests/avatars-browser.mjs <preview.html> <results-directory>')
await mkdir(out,{recursive:true})
const browser=await chromium.launch({headless:true,executablePath:process.env.CHROME_BIN,args:['--disable-background-networking']})
const dir=await mkdtemp(join(tmpdir(),'avatar-profile-'))
const errors=[]
try{
  for(const [width,colorScheme] of [[320,'light'],[390,'dark'],[1180,'light']]){
    const p=await browser.newPage({viewport:{width,height:940},colorScheme,locale:'zh-CN',offline:true})
    p.setDefaultTimeout(4500)
    p.on('pageerror',err=>errors.push(String(err)))
    p.on('request',r=>{if(/^https?:/.test(r.url()))errors.push(r.url())})
    await p.goto(pathToFileURL(file).href)
    await p.waitForSelector('nav [data-id=agent]')
    let read,fail='',calls=[]
    async function upload(shade){
      const data=await p.evaluate(shade=>{
        const canvas=document.createElement('canvas')
        canvas.width=canvas.height=512
        const ctx=canvas.getContext('2d'),pixels=ctx.createImageData(512,512)
        for(let i=0;i<pixels.data.length;i+=65536)crypto.getRandomValues(pixels.data.subarray(i,i+65536))
        for(let i=3;i<pixels.data.length;i+=4)pixels.data[i]=255
        ctx.putImageData(pixels,0,0)
        ctx.fillStyle=shade
        ctx.fillRect(160,160,192,192)
        return canvas.toDataURL('image/png').split(',')[1]
      },shade)
      const png=Buffer.from(data,'base64')
      assert.ok(png.length>700*1024)
      const avatar='upload:'+createHash('sha256').update(png).digest('hex').slice(0,16)
      await writeFile(join(dir,'bot.json'),JSON.stringify({id:'fixture',avatar}))
      await writeFile(join(dir,'avatar.png'),png)
      read=createAvatarReader([dir])
    }
    await upload('#ff0000')
    await p.exposeFunction('getFixtureAvatar',async req=>{
      if(fail==='transport')throw Error('private details')
      if(fail==='decode')return {parts:1,version:'invalid',data:'AAAA'}
      if(fail==='interrupted')return req.part?null:{parts:2,version:'incomplete',data:'AAAA'}
      if(fail==='offline')return null
      if(fail==='unknown')return {reason:'unspecified'}
      const result=await read(req)
      assert.ok(Buffer.byteLength(JSON.stringify(result))<1024*1024)
      calls.push(result)
      return result
    })
    await p.evaluate(()=>{
      const origin=window.orca.plugin.request
      window.orca.plugin.request=async(op,args)=>{
        if(op==='avatar')return window.getFixtureAvatar(args)
        const result=await origin(op,args)
        if(op==='board'){
          result.bots=[{id:'fixture',name:'模拟机器人'}]
          const root={id:'sample-session',workspace:'',source:'group-chat',botId:'fixture',name:'示例会话',
            updated:Date.now(),state:'working',provider:'codex'}
          result.agents=[root,{...root,id:'child',name:'子会话',parent:root.id},
            {...root,id:'history',name:'历史',state:'unknown',historyOnly:true,provider:''}]
        }
        return result
      }
    })
    const refresh=async()=>{
      const body=p.locator('#agentBody')
      const previous=await body.count()?await body.elementHandle():null
      await p.click('#refresh')
      if(previous)await p.waitForFunction(el=>!el.isConnected,previous)
    }
    const row='#agentBody [data-agent-id="sample-session"]'
    const image=row+' .stamp.loaded img'
    async function checkColor(expected){
      const pixel=await p.locator(image).evaluate(img=>{
        const canvas=document.createElement('canvas')
        const ctx=canvas.getContext('2d')
        ctx.drawImage(img,0,0)
        return [img.naturalWidth,img.naturalHeight,...ctx.getImageData(48,48,1,1).data]
      })
      assert.deepEqual(pixel,[96,96,...expected,255])
    }
    await refresh()
    await p.click('nav [data-id=agent]')
    const mode=async name=>p.click('[data-op=agent-view][data-id='+name+']')
    await mode('tree')
    await checkColor([255,0,0])
    assert.equal(await p.locator('#agentBody [data-agent-id] .stamp.loaded img').count(),3)
    assert.ok(calls.length>=2)
    await p.screenshot({path:join(out,width+'-tree.png')})
    await mode('cards')
    await checkColor([255,0,0])
    await p.click(row+' .agent-card-main')
    await p.waitForSelector('#sheet .stamp.loaded img')
    assert.ok(await p.locator('#sheet [data-avatar-note]').isHidden())
    await p.click('#sheet [data-op=close]')
    await mode('graph')
    if(width<=560)await p.click('[data-op=full-graph]')
    await p.waitForSelector('.g-avatar.loaded image')
    await mode('tree')
    calls=[]
    await refresh()
    await checkColor([255,0,0])
    assert.equal(calls.length,1)
    assert.ok(calls[0].unchanged)
    await upload('#0000ff')
    await refresh()
    await checkColor([0,0,255])
    await rm(join(dir,'avatar.png'))
    for(const [fault,label] of [['missing','未找到头像文件'],['transport','未能取得头像'],['decode','图片无法显示'],
      ['interrupted','未能取得头像'],['unset',''],['offline',''],['unknown','']]){
      fail=fault
      if(fault==='unset'){
        await writeFile(join(dir,'bot.json'),JSON.stringify({id:'fixture'}))
        read=createAvatarReader([dir])
        assert.equal((await read({botId:'fixture'})).reason,'default')
      }
      await refresh()
      for(const id of ['sample-session','child','history']){
        await p.click('#agentBody [data-agent-id="'+id+'"]')
        const note=p.locator('#sheet [data-avatar-note]')
        if(label){
          await note.waitFor({state:'visible'})
          assert.ok((await note.textContent()).includes(label))
        }else{
          await p.evaluate(()=>Promise.all(avatarRequests.values()))
          assert.ok(await note.isHidden())
          assert.equal(await p.locator('#sheet .dialog-top .stamp').getAttribute('title'),null)
        }
        assert.ok(!(await p.innerText('#sheet')).includes('private'))
        assert.ok(await p.locator('#sheet .dialog-top .stamp svg').isVisible())
        assert.equal(await p.locator('#sheet .stamp.loaded').count(),0)
        assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth))
        if(id==='sample-session'&&['missing','unset'].includes(fault))await p.screenshot({path:join(out,width+'-'+fault+'.png')})
        await p.click('#sheet [data-op=close]')
      }
    }
    await p.close()
    console.log('PASS',width,colorScheme,'PNG, thumbnails, views, replace, missing/transport/decode/interrupted/unset/offline/unknown, root/child/history')
  }
  assert.deepEqual(errors,[])
}finally{
  await browser.close()
  await rm(dir,{recursive:true,force:true})
}
