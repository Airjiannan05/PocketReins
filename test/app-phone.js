// The released APK on a virtual Android phone against the real server: pairing, update, language, notifications.
// Usage: node test/app-phone.js [older.apk]   Needs the emulator that scripts/phone.sh uses.
import {_android} from 'playwright-core'
import assert from 'node:assert/strict'
import {execFile,execFileSync,spawn} from 'node:child_process'
import {createHash,X509Certificate} from 'node:crypto'
import {once} from 'node:events'
import {mkdirSync,mkdtempSync,openSync,readFileSync,rmSync,writeFileSync} from 'node:fs'
import {createServer as secure} from 'node:https'
import {homedir,tmpdir} from 'node:os'
import {join} from 'node:path'
import {promisify} from 'node:util'
import {serveApp} from '../bridge/app/server.js'
import {findRelease} from '../bridge/app/release.js'
import {fixture} from './desk.js'

const older=process.argv[2],pkg='app.connect.remote',serial='emulator-5580'
const sdk=process.env.POCKETREINS_SDK||join(homedir(),'.local/share/android-sdk')
const env={...process.env,ANDROID_SDK_ROOT:sdk,ANDROID_HOME:sdk,ANDROID_AVD_HOME:join(sdk,'avd'),ANDROID_ADB_SERVER_PORT:'5038'}
for (const k of Object.keys(env)) if (/^(https?|all)_proxy$/i.test(k)) delete env[k]
const run=promisify(execFile)
const adb=async(...a)=>(await run(join(sdk,'platform-tools/adb'),['-s',serial,...a],{env,maxBuffer:1<<26,timeout:60000})).stdout.trim()
const shell=(...a)=>adb('shell',...a)
const sleep=ms=>new Promise(r=>setTimeout(r,ms))
const until=async(what,f,ms=30000)=>{
  for (const end=Date.now()+ms;;await sleep(400)) {
    const v=await Promise.resolve().then(f).catch(()=>null)
    if (v) return v
    if (Date.now()>end) throw Error('没有等到: '+what)
  }
}
const start=Date.now(),step=t=>console.log(`${((Date.now()-start)/1000).toFixed(0).padStart(4)}s  ${t}`)
const screens='.build/screens'
mkdirSync(screens,{recursive:true})

// The computer: the real server with scripted agents and a throwaway certificate.
const name='pc.tail1234.ts.net',dir=mkdtempSync(join(tmpdir(),'connect-tls-'))
execFileSync('openssl',['req','-new','-x509','-newkey','rsa:2048','-nodes','-keyout','key','-out','cert','-days','1','-subj','/CN='+name,
  '-addext','subjectAltName=DNS:'+name],{cwd:dir,stdio:'ignore'})
const cert=readFileSync(join(dir,'cert')),key=readFileSync(join(dir,'key'))
const release=findRelease('dist',console.log)
assert.ok(release,'dist/ 里没有可用的安装包')
const latest=join('dist',JSON.parse(readFileSync('dist/latest.json')).file)
const f=fixture({release})
const server=secure({cert,key}).listen(0,'127.0.0.1')
await once(server,'listening')
const host=name+':'+server.address().port
let code,leave=await serveApp({server,desk:f.desk,state:f.state,save:f.save,host,onInvite:c=>{code=c}})

execFileSync('bash',['scripts/phone.sh','--create'],{stdio:'inherit'})
// Read-only: whatever happens here is gone afterwards.
const phone=spawn(join(sdk,'emulator/emulator'),['-avd','pocketreins','-port','5580','-read-only','-no-snapshot','-no-window','-no-audio','-no-boot-anim','-gpu','swiftshader_indirect'],
  {env,stdio:['ignore',openSync(join(screens,'phone.log'),'w'),openSync(join(screens,'phone.log'),'a')]})
let device,failed
const booted=()=>until('开机',async()=>await shell('getprop','sys.boot_completed')==='1' && /package:/.test(await shell('pm','path','android')),150000)
const open=async()=>{
  await shell('am','start','-n',pkg+'/.MainActivity')
  return attach()
}
const attach=async()=>{
  await until('App 启动',()=>shell('pidof',pkg))
  device ||= await until('连接模拟器',async()=>(await _android.devices({port:5038})).find(d=>d.serial()===serial),15000)
  const page=await (await device.webView({pkg},{timeout:20000})).page()
  page.setDefaultTimeout(15000)
  return page
}
const detach=async()=>{
  await device?.close()
  device=null
}
const online=page=>page.waitForSelector('#status.online')
const installed=async()=>Number(/versionCode=(\d+)/.exec(await shell('dumpsys','package',pkg))?.[1])
const notice=async()=>{
  const all=(await shell('dumpsys','notification','--noredact')).split('NotificationRecord(').filter(r=>r.includes('pkg='+pkg) && /android\.text=/.test(r))
  return all.map(r=>/android\.title=\w+ \((.*)\)/.exec(r)?.[1]+' | '+/android\.text=\w+ \((.*)\)/.exec(r)?.[1])
}
const tap=async pattern=>{
  const box=await until('按钮 '+pattern,async()=>{
    await shell('uiautomator','dump','/data/local/tmp/ui.xml')
    const node=(await shell('cat','/data/local/tmp/ui.xml')).match(/<node [^>]*>/g).find(n=>pattern.test(/ text="([^"]*)"/.exec(n)?.[1]||''))
    return node && /bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"/.exec(node)
  })
  await shell('input','tap',String((+box[1]+ +box[3])/2|0),String((+box[2]+ +box[4])/2|0))
}
const snap=async n=>writeFileSync(join(screens,`phone-${n}.png`),(await run(join(sdk,'platform-tools/adb'),['-s',serial,'exec-out','screencap','-p'],{env,encoding:'buffer',maxBuffer:1<<26})).stdout)
const shade=async n=>{
  await shell('cmd','statusbar','expand-notifications')
  await sleep(1500)
  await snap(n)
  await shell('cmd','statusbar','collapse')
}
// Why the system closed the app, if it did.
const deaths=async()=>(await shell('logcat','-d','-b','main,system,crash,events')).split('\n').filter(l=>/FATAL EXCEPTION|am_crash|am_kill|am_proc_died|Force stopping|Killing \d+/.test(l) && l.includes(pkg)).map(l=>l.trim().slice(0,220))
// Shortly after the start the system still sets up its WebView and closes apps that use it.
const first=async()=>{
  for (let i=0;;i++) {
    try {
      const page=await open(),title=await page.textContent('#welcome h1')
      await sleep(1500)
      await page.textContent('#welcome h1',{timeout:2000})
      return {page,title}
    } catch(e) {
      const why=await deaths()
      assert.ok(i<3 && !why.some(l=>/FATAL|am_crash/.test(l)),e.message+'\n'+why.join('\n'))
      step('系统关闭了刚打开的 App，重新打开: '+(why.at(-1)||'原因不明'))
      await detach()
    }
  }
}
// Nothing is cut off, and in English nothing Chinese is left except for names and what people wrote.
const inspect=async(page,where,...known)=>{
  const r=await page.evaluate(w=>{
    const root=document.querySelector(w),cut=[]
    for (const n of root.querySelectorAll('button,h1,h2,span,b,p,small')) {
      if (!n.offsetParent) continue
      const b=n.getBoundingClientRect()
      if (n.scrollWidth>n.clientWidth+1 && n.clientWidth && getComputedStyle(n).overflowX!=='visible' || b.right>innerWidth+1 || b.left<-1) cut.push(n.textContent.trim().slice(0,60))
    }
    return {text:root.innerText,cut,wide:document.documentElement.scrollWidth>innerWidth}
  },where)
  for (const k of ['语言 / Language','中文',...known]) r.text=r.text.replaceAll(k,'')
  assert.doesNotMatch(r.text,/[\u4e00-\u9fff（）：？，。「」]/,where)
  assert.deepEqual({cut:r.cut,wide:r.wide},{cut:[],wide:false},where)
}
const background=async(page,wait)=>{
  await page.fill('#message','task')
  await page.click('#send')
  await page.waitForSelector('#live')
  // The test tool keeps a page it is connected to awake and visible, so it lets go first.
  await detach()
  await shell('service','call','notification','1').catch(()=>{})
  await shell('input','keyevent','KEYCODE_HOME')
  await sleep(wait)
  const before=(await notice()).length
  f.sessions.findLast(s=>s.mode!=='plan' && s.sent.length).emit({type:'done',ok:true,text:'done'})
  return until('通知',async()=>{const n=await notice();return n.length>before && n},8000).catch(()=>[])
}
try {
  await booted()
  step('开机完成，Android '+await shell('getprop','ro.build.version.release'))
  // The connection drops while the phone changes over.
  await until('测试权限',async()=>{
    if (await shell('id','-u')==='0') return true
    await adb('root').catch(()=>{})
    await sleep(1500)
  })
  // Read by the system WebView on test images only. The APK itself stays exactly as released.
  const pin=createHash('sha256').update(new X509Certificate(cert).publicKey.export({format:'der',type:'spki'})).digest('base64')
  writeFileSync(join(dir,'flags'),`_ --host-resolver-rules="MAP ${name} 10.0.2.2" --ignore-certificate-errors-spki-list=${pin} --user-data-dir=/data/local/tmp/none\n`)
  await adb('push',join(dir,'flags'),'/data/local/tmp/webview-command-line')
  await shell('chmod','644','/data/local/tmp/webview-command-line')

  await adb('install',older||latest)
  await shell('pm','grant',pkg,'android.permission.POST_NOTIFICATIONS')
  let {page}=await first()
  await page.click('#manual')
  await page.fill('#code',code)
  await page.click('#content .primary')
  await page.click('#content .primary')
  await online(page)
  step(`${older||latest}: 配对成功，WebView ${/Chrome\/([\d.]+)/.exec(await page.evaluate(()=>navigator.userAgent))[1]}`)

  if (older) {
    assert.ok(await installed()<release.code)
    await shell('appops','set',pkg,'REQUEST_INSTALL_PACKAGES','allow')
    await page.click('#update')
    await page.click('#content .primary')
    await tap(/^(Update|更新)$/i)
    await until('更新完成',async()=>await installed()===release.code,60000)
    const told=await until('更新通知',async()=>{const n=await notice();return n.length && n})
    await shade('updated')
    step(`App 内更新到 ${release.version}，系统通知: ${told}`)
    page=await open()
    await online(page)
    step('更新后不用重新配对，直接在线')
  }

  // The phone is English and nothing was chosen.
  assert.equal(await page.getAttribute('html','lang'),'en')
  await inspect(page,'#desk')
  for (const [button,...known] of [['#settings'],['#tools'],['#mode'],['#model','低','高'],['#sessions','整理实验部分','检查图表'],['#project']]) {
    await page.click(button)
    await page.waitForSelector('#veil:not([hidden])')
    await sleep(500)
    await inspect(page,'#sheet',...known)
    await page.screenshot({path:join(screens,`phone-en-${button.slice(1)}.png`)}).catch(e=>step('没有截图: '+e.message.split('\n')[0]))
    await page.click('#close')
  }
  step('英文手机: 主界面和 6 个面板没有中文，没有被截断')
  if (await page.isVisible('#round')) {
    await page.click('#round')
    await page.waitForSelector('#cards .hint')
    await page.fill('#speech','Files or a database?')
    await page.click('#speak')
    await page.waitForFunction(()=>document.querySelectorAll('#speaking .live').length===2)
    for (const a of ['codex','antigravity']) f.sessions.findLast(s=>s.agent===a && s.mode==='plan').emit({type:'done',ok:true,text:'My view: **files** are enough.'})
    await page.waitForFunction(()=>document.querySelectorAll('#cards .note[data-card]').length===3)
    const colors=await page.evaluate(()=>new Set(new Uint32Array(document.querySelector('#scene').getContext('2d').getImageData(0,0,130,100).data.buffer)).size)
    assert.ok(colors>20,'the scene is drawn')
    await inspect(page,'#table')
    await page.click('#tune')
    await page.click('#content .option:has-text("Codex")')
    await page.waitForSelector('#content .picks')
    await inspect(page,'#sheet','低','高')
    await page.click('#content .picks button >> nth=1')
    await page.waitForSelector('#content .picks .on >> nth=0')
    await page.click('#close')
    await page.screenshot({path:join(screens,'phone-table.png')})
    await shell('input','keyevent','KEYCODE_BACK')
    await page.waitForSelector('#desk:not([hidden])')
    step('圆桌会议: 发言、画面和返回键正常')
  }
  let told=await background(page,3000)
  assert.match(told.join(),/A task has news/)
  await shade('notice-en')
  step('英文通知: '+told)
  page=await open()
  await online(page)
  await page.click('#settings')
  await page.click('#content .langs button:text("中文")')
  await page.click('#close')
  told=await background(page,3000)
  assert.match(told.join(),/任务状态已更新/)
  await shade('notice-zh')
  step('在 App 里改成中文后的通知: '+told)
  page=await open()
  await online(page)
  told=await background(page,75000)
  step('在后台 75 秒后任务完成: '+(told.length?'有通知 '+told:'没有通知，系统已冻结后台的 App'))
  page=await open()
  await online(page)
  step('回到前台后恢复在线')

  await shell('pm','clear',pkg)
  page=await open()
  assert.equal(await page.textContent('#welcome h1'),'Connect your computer')
  await inspect(page,'#welcome')
  step('英文手机首次打开: 英文')
  await detach()
  await shell('setprop','persist.sys.locale','zh-CN')
  await shell('setprop','sys.boot_completed','0')
  await shell('stop')
  await shell('start')
  await booted()
  await shell('pm','clear',pkg)
  let title
  ;({page,title}=await first())
  assert.equal(title,'连接你的电脑')
  step('中文手机首次打开: 中文')
  console.log('PASS')
} catch(e) {
  failed=true
  console.error(e,await deaths().catch(()=>[]))
  await snap('failed').catch(()=>{})
} finally {
  await detach().catch(()=>{})
  await adb('emu','kill').catch(()=>phone.kill())
  leave()
  server.close()
  await f.close()
  rmSync(dir,{recursive:true,force:true})
}
process.exit(failed?1:0)
