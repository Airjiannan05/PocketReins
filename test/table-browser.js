// The round table in real Chrome against the real server, with scripted agents.
import {chromium} from 'playwright-core'
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {createHash,X509Certificate} from 'node:crypto'
import {once} from 'node:events'
import {existsSync,mkdirSync,mkdtempSync,readdirSync,readFileSync,rmSync} from 'node:fs'
import {createServer} from 'node:http'
import {createServer as secure} from 'node:https'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {serveApp} from '../bridge/app/server.js'
import {assets} from '../scripts/assets.js'
import {fixture} from './desk.js'

const name='pc.tail1234.ts.net',dir=mkdtempSync(join(tmpdir(),'connect-tls-'))
execFileSync('openssl',['req','-new','-x509','-newkey','rsa:2048','-nodes','-keyout','key','-out','cert','-days','1','-subj','/CN='+name,
  '-addext','subjectAltName=DNS:'+name],{cwd:dir,stdio:'ignore'})
const cert=readFileSync(join(dir,'cert')),key=readFileSync(join(dir,'key'))
assets(dir)
const pages=createServer((req,res)=>{
  const file=req.url.slice(1)||'index.html',path=join(dir,file)
  if (!/^[A-Za-z0-9._-]+\.(js|css|html|svg|woff2)$/.test(file) || !existsSync(path)) {res.writeHead(404);return res.end()}
  res.setHeader('Content-Type',({js:'application/javascript',css:'text/css',woff2:'font/woff2',svg:'image/svg+xml'})[file.split('.').pop()]||'text/html')
  res.end(readFileSync(path))
}).listen(0,'127.0.0.1')
await once(pages,'listening')
const f=fixture(),server=secure({cert,key}).listen(0,'127.0.0.1')
await once(server,'listening')
let code
const leave=await serveApp({server,desk:f.desk,state:f.state,save:f.save,host:name+':'+server.address().port,onInvite:c=>{code=c}})
const spki=createHash('sha256').update(new X509Certificate(cert).publicKey.export({format:'der',type:'spki'})).digest('base64')
const browser=await chromium.launch({executablePath:process.env.CHROME||'/usr/bin/google-chrome',headless:true,
  args:['--no-proxy-server','--ignore-certificate-errors-spki-list='+spki,`--host-resolver-rules=MAP ${name} 127.0.0.1, MAP * ~NOTFOUND, EXCLUDE 127.0.0.1`]})
const page=await browser.newPage({viewport:{width:390,height:844},locale:'zh-CN',deviceScaleFactor:2}),errors=[]
page.setDefaultTimeout(8000)
page.on('pageerror',e=>errors.push(e.message))
page.on('console',m=>{if (m.type()==='error') errors.push(m.text())})
mkdirSync('.build/screens',{recursive:true})
const snap=n=>page.screenshot({path:`.build/screens/table-${n}.png`})
const agent=a=>f.sessions.findLast(s=>s.agent===a && s.mode==='plan')
const notes=n=>page.waitForFunction(n=>document.querySelectorAll('#cards .note[data-card]').length===n,n)
const text=s=>page.textContent(s)
try {
  await page.addInitScript(()=>{window.ConnectNative={read:()=>'',save:()=>true,clear:()=>true,language:()=>'zh',setLanguage(){},notificationsEnabled:()=>true,
    notify:k=>{(window.told||=[]).push(k)},version:()=>'{}'}})
  await page.goto('http://127.0.0.1:'+pages.address().port)
  await page.click('#manual')
  await page.fill('#code',code)
  await page.click('#content .primary')
  await page.click('#content .primary')
  await page.waitForSelector('#status.online')
  await page.waitForSelector('#round:not([hidden])')
  assert.ok(await page.evaluate(()=>{const b=document.querySelector('.bar');return b.scrollWidth<=b.clientWidth}),'the new button fits')
  await snap('entry')
  for (const w of [320,340,360]) {
    await page.setViewportSize({width:w,height:700})
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth && [...document.querySelectorAll('.bar .chip:not(#sessions)')].every(n=>n.scrollWidth<=n.clientWidth)),'the input bar fits at '+w)
    if (w===340) await snap('bar')
  }
  await page.setViewportSize({width:390,height:844})
  await page.click('#round')
  await page.waitForSelector('#cards .hint')
  assert.equal(await page.isVisible('#desk'),false)
  await snap('empty')

  await page.click('#tune')
  await page.click('#content .option:has-text("Codex")')
  await page.click('#content .option:has-text("deep")')
  await page.waitForSelector('#content .option.on:has-text("deep")')
  await page.click('#content .picks button:text("高")')
  await page.waitForSelector('#content .picks .on:text("高")')
  await snap('tune')
  await page.click('#close')
  await page.click('#tune')
  await page.waitForFunction(()=>/deep · 思考强度 高/.test(document.querySelector('#content').textContent) && /默认模型/.test(document.querySelector('#content').textContent))
  await snap('seats')
  await page.click('#close')

  await page.fill('#speech','登录状态该存在数据库里，还是继续用文件？')
  await page.click('#speak')
  await notes(1)
  assert.equal(await page.inputValue('#speech'),'')
  await page.waitForFunction(()=>document.querySelectorAll('#speaking .live').length===2)
  agent('codex').emit({type:'step',step:'读取文件',detail:'src/session.js'})
  agent('antigravity').emit({type:'step',step:'整理回复',text:'我倾向换成 **SQLite**，理由有两点：'})
  await page.waitForFunction(()=>/读取文件/.test(document.querySelector('#speaking').textContent) && /SQLite/.test(document.querySelector('#speaking').textContent))
  await page.waitForTimeout(700)
  await snap('thinking')
  agent('codex').emit({type:'done',ok:true,text:'**先不换。** `src/session.js` 每次只写一个小文件，目前没有并发写入。\n\n- 换数据库要加依赖和迁移脚本\n- 真正的问题是写到一半会损坏，用「写临时文件再改名」就能解决'})
  agent('antigravity').emit({type:'done',ok:true,text:'**建议换成 SQLite。**\n\n1. 以后多台手机同时登录，文件会互相覆盖\n2. Node 自带 `node:sqlite`，不用加依赖'})
  await notes(3)
  await page.waitForFunction(()=>!document.querySelector('#speaking .live'))

  assert.equal(await text('.note.codex .foot small'),'deep · 思考强度 高')
  assert.equal(agent('codex').effort,'high')
  assert.equal(await page.locator('.note.antigravity .foot small').count(),0)

  await page.click('#again')
  await page.waitForSelector('#halt:not([hidden])')
  await page.click('#tune')
  assert.match(await text('#toast'),/等这一轮/)
  // One after the other: the second one reads the first one's card.
  const [one,two]=['codex','antigravity'].map(agent).sort((a,b)=>b.sent.length-a.sent.length)
  one.emit({type:'done',ok:true,text:one.agent==='codex'?'Antigravity 说得对，我忽略了自带的 `node:sqlite`。':'Codex 指出的损坏问题，SQLite 的事务也能解决。'})
  await notes(4)
  // Speaking while others think.
  await page.fill('#speech','只考虑一台手机')
  await page.click('#speak')
  await notes(5)
  two.emit({type:'done',ok:true,text:'同意，只有一台手机时可以先修写入方式。'})
  await notes(6)
  await page.waitForFunction(()=>/第 3 轮/.test(document.querySelector('#cards').textContent)||document.querySelectorAll('#speaking .live').length)
  await page.click('#halt')
  await page.waitForSelector('#again:not([hidden])')
  await page.waitForTimeout(900)
  await page.evaluate(()=>document.querySelectorAll('.note')[1].scrollIntoView())
  await snap('cards')

  // In the background the phone tells when a round is over, once.
  await page.evaluate(()=>{window.told=[];Object.defineProperty(document,'hidden',{get:()=>window.away,configurable:true});window.away=true})
  await page.click('#again')
  await page.waitForSelector('#speaking .live')
  for (let i=0;i<2;i++) {
    const n=await page.locator('#cards .note[data-card]').count()
    f.desk.table.room(f.projects[0]).seats[await page.evaluate(()=>document.querySelector('#speaking .live').classList[2])].session.emit({type:'done',ok:true,text:'没有新的意见。'})
    await notes(n+1)
    if (!i) await page.waitForSelector('#speaking .live')
  }
  await page.waitForFunction(()=>String(window.told)==='round')
  await page.evaluate(()=>{window.away=false})

  // Two rounds in a row with a picture on the table.
  const answer=async text=>{
    const n=await page.locator('#cards .note[data-card]').count()
    await page.waitForSelector('#speaking .live')
    f.desk.table.room(f.projects[0]).seats[await page.evaluate(()=>document.querySelector('#speaking .live').classList[2])].session.emit({type:'done',ok:true,text})
    await notes(n+1)
  }
  await page.click('#more')
  await snap('rounds')
  await page.click('#content .option:has-text("连续 2 轮")')
  await page.waitForFunction(()=>/第 1 轮，共 2 轮/.test(document.querySelector('#halt').textContent))
  await page.setInputFiles('#pickImage',[])
  await page.click('#pin')
  await page.click('#close')
  await page.click('#pin')
  const [chooser]=await Promise.all([page.waitForEvent('filechooser'),page.click('#content .option:has-text("图片")')])
  await chooser.setFiles({name:'图表.png',mimeType:'image/png',buffer:f.png})
  await page.waitForFunction(()=>document.querySelector('#pins div') && !document.querySelector('#speak').disabled)
  assert.equal(await page.locator('#files div').count(),0,'not added to the ordinary message')
  await page.evaluate(()=>{document.querySelector('#toast').hidden=true})
  await snap('pinned')
  await page.click('#speak')
  await page.waitForSelector('.note.you .file:has-text("图表.png")')
  assert.equal(await page.locator('#pins div').count(),0)
  await answer('先看图。');await answer('图里的趋势很清楚。')
  await page.waitForFunction(()=>/第 2 轮，共 2 轮/.test(document.querySelector('#halt').textContent))
  await answer('同意。');await answer('没有补充。')
  await page.waitForSelector('#again:not([hidden])')

  // Asking a seat by tapping the figure; the empty chair explains itself.
  const scene=await page.locator('#scene').boundingBox(),tap=(x,y)=>page.mouse.click(scene.x+x/130*scene.width,scene.y+y/100*scene.height)
  await tap(112,48)
  assert.equal(await text('#to .on'),'只问 Antigravity')
  await tap(65,24)
  assert.match(await text('#toast'),/空着/)
  await tap(112,48)
  assert.equal(await text('#to .on'),'问大家')

  await page.click('#sum')
  await page.click('#content .option:has-text("Codex")')
  await page.waitForSelector('#speaking .live.codex')
  agent('codex').emit({type:'done',ok:true,text:'**结论**：先修写入方式，暂不换数据库。\n\n**共识**：现在的写法可能损坏文件。\n\n**分歧**：Antigravity 认为多台手机时应换 SQLite。\n\n**下一步**\n1. `src/session.js` 改为写临时文件再改名\n2. 加一项断电测试'})
  await page.waitForSelector('.note.sum')
  await page.waitForTimeout(900)
  await snap('minutes')
  for (const [w,h] of [[320,568],[390,844],[844,390],[720,1000]]) {
    await page.setViewportSize({width:w,height:h})
    await page.waitForTimeout(80)
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth && document.querySelector('#speak').getBoundingClientRect().bottom<=innerHeight+1 && document.querySelector('#cards').clientHeight>70),'fits '+w+'x'+h)
    if (w!==390) await snap(w+'x'+h)
  }
  await page.setViewportSize({width:390,height:844})
  await page.click('#meetings')
  await page.waitForSelector('#content .option')
  await page.click('#content .primary')
  await page.waitForSelector('#cards .hint')
  await page.click('#meetings')
  await page.click('#content .option')
  await page.waitForSelector('.note.sum')
  await page.click('.note.sum .foot button:text("保存记录")')
  await page.waitForSelector('#content .path')
  await snap('save')
  await page.click('#content button:text("存到项目文件夹")')
  await page.waitForFunction(()=>/已存到项目：圆桌会议-/.test(document.querySelector('#toast').textContent))
  assert.equal(readdirSync(f.projects[0]).filter(n=>n.endsWith('.md')).length,1)

  // The minutes become a draft of an ordinary task. Nothing is sent by itself.
  const before=f.sessions.length
  await page.click('.note.sum .foot button:text("交给 Antigravity 去做")')
  await page.waitForFunction(()=>/结论执行/.test(document.querySelector('#message').value))
  assert.equal(await page.isVisible('#table'),false)
  await page.waitForFunction(()=>document.querySelector('#agents .on')?.textContent==='Antigravity')
  assert.match(await page.inputValue('#message'),/结论执行/)
  assert.equal(f.sessions.slice(before).some(s=>s.sent.length),false)
  await page.fill('#message','')
  await page.click('#round')
  await page.waitForSelector('.note.sum')
  await page.evaluate(()=>window.goBack())
  assert.equal(await page.isVisible('#desk'),true)

  // English.
  await page.click('#settings')
  await page.click('#content .langs button:text("English")')
  await page.click('#close')
  assert.equal(await text('#sessions'),'New session')
  for (const w of [320,360,390,412,480]) {
    await page.setViewportSize({width:w,height:844})
    assert.deepEqual(await page.evaluate(()=>[document.documentElement.scrollWidth<=innerWidth,...[...document.querySelectorAll('.bar .chip')].filter(n=>n.scrollWidth>n.clientWidth).map(n=>n.textContent)]),
      [true],'the English input bar at '+w)
  }
  await page.setViewportSize({width:390,height:844})
  await page.click('#round')
  await page.waitForSelector('.note.sum')
  const seen=await page.evaluate(()=>[...document.querySelectorAll('#table header b,#tags,.acts,#to,.note header,.turn,.foot')].map(n=>n.innerText).join('\n')+document.querySelector('#speech').placeholder)
  assert.doesNotMatch(seen,/[\u4e00-\u9fff（）：？，。]/)
  await snap('en')
  await page.click('#meetings')
  await page.waitForSelector('#content .option')
  assert.match(await text('#content'),/14 cards/)
  assert.deepEqual(errors,[])
  console.log('PASS')
} catch(e) {
  await snap('failed').catch(()=>{})
  console.error(e,errors)
  process.exitCode=1
} finally {
  await browser.close()
  leave()
  server.close()
  pages.close()
  await f.close()
  rmSync(dir,{recursive:true,force:true})
}
