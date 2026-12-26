// The app's page in real Chrome against the real server, over TLS with a throwaway certificate.
import {chromium} from 'playwright-core'
import QRCode from 'qrcode'
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {createHash,X509Certificate} from 'node:crypto'
import {once} from 'node:events'
import {existsSync,mkdirSync,mkdtempSync,readFileSync,rmSync,writeFileSync} from 'node:fs'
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
const cert=readFileSync(join(dir,'cert')),tls={cert,key:readFileSync(join(dir,'key'))}
rmSync(dir,{recursive:true})
const site=mkdtempSync(join(tmpdir(),'connect-site-'))
assets(site)
const pages=createServer((req,res)=>{
  const file=req.url.slice(1)||'index.html'
  const path=join(site,file)
  // The same rule as in the Android shell.
  if (!/^[A-Za-z0-9._-]+\.(js|css|html|svg|woff2)$/.test(file) || !existsSync(path)) {res.writeHead(404);return res.end()}
  res.setHeader('Content-Type',({js:'application/javascript',css:'text/css',woff2:'font/woff2',svg:'image/svg+xml'})[file.split('.').pop()]||'text/html')
  res.end(readFileSync(path))
}).listen(0,'127.0.0.1')
await once(pages,'listening')
const apk=Buffer.alloc(600_000,9)
const f=fixture({release:{version:'2.3.0',code:7,size:apk.length,sha256:createHash('sha256').update(apk).digest('hex'),data:apk}})
let server=secure(tls).listen(0,'127.0.0.1'),code,leave
await once(server,'listening')
const port=server.address().port,host=name+':'+port
const serve=async()=>{leave=await serveApp({server,desk:f.desk,state:f.state,save:f.save,host,onInvite:c=>{code=c}})}
await serve()
const spki=createHash('sha256').update(new X509Certificate(cert).publicKey.export({format:'der',type:'spki'})).digest('base64')
const browser=await chromium.launch({executablePath:process.env.CHROME||'/usr/bin/google-chrome',headless:true,
  args:['--no-proxy-server','--ignore-certificate-errors-spki-list='+spki,`--host-resolver-rules=MAP ${name} 127.0.0.1, MAP * ~NOTFOUND, EXCLUDE 127.0.0.1`]})
const page=await browser.newPage({viewport:{width:390,height:844},locale:'zh-CN',deviceScaleFactor:2})
page.setDefaultTimeout(9000)
const errors=[]
page.on('pageerror',e=>errors.push(e.message))
page.on('console',m=>{if (m.type()==='error' && !/WebSocket connection/.test(m.text())) errors.push(m.text())})
mkdirSync('.build/screens',{recursive:true})
const snap=n=>page.screenshot({path:`.build/screens/app-${n}.png`})
const text=s=>page.textContent(s)
// No Chinese is left on screen, except for what people, agents and files are called.
const english=async(where,...known)=>{
  const labels=await page.locator(where).locator('[aria-label],[placeholder]').evaluateAll(all=>all.map(n=>(n.getAttribute('aria-label')||'')+' '+(n.getAttribute('placeholder')||'')))
  let shown=[await page.locator(where).innerText(),...labels].join('\n')
  for (const k of ['语言 / Language',...known]) shown=shown.replaceAll(k,'')
  assert.doesNotMatch(shown,/[\u4e00-\u9fff（）：？，。「」]/,where)
}
try {
  await page.addInitScript(()=>{window.ConnectNative={read:()=>localStorage.getItem('key')||'',save:k=>{localStorage.setItem('key',k);return true},
    clear:()=>{localStorage.removeItem('key');return true},language:()=>localStorage.getItem('language')||'zh',setLanguage:l=>localStorage.setItem('language',l),notificationsEnabled:()=>true,notify:k=>{(window.told||=[]).push(k)},
    createFile:()=>{window.raw='';setTimeout(()=>window.fileReady(true),50);return true},writeFile:d=>{window.raw+=atob(d);return true},
    closeFile:ok=>{if (ok) window.written=btoa(window.raw);return true},
    version:()=>'{"code":6,"name":"2.2.0"}',canInstall:()=>!!window.allowed,allowInstall:()=>{window.allowed=true},beginUpdate:()=>{window.raw='';return true},
    installUpdate:h=>{window.installed={h,data:btoa(window.raw)};return window.refuse||''}}})
  const url='http://127.0.0.1:'+pages.address().port
  await page.goto(url)
  await snap('welcome')
  await page.click('#language button:text("English")')
  assert.equal(await text('#welcome h1'),'Connect your computer')
  assert.equal(await page.getAttribute('html','lang'),'en')
  await english('#welcome','中文')
  await snap('en-welcome')
  await page.click('#manual')
  await page.fill('#code','C2.abc')
  await page.click('#content .primary')
  await english('#toast')
  await page.click('#close')
  await page.click('#language button:text("中文")')
  assert.equal(await text('#welcome h1'),'连接你的电脑')
  await page.evaluate(()=>localStorage.setItem('key','{"key":"x","relay":{"url":"wss://old.example/mqtt"}}'))
  await page.reload()
  await page.waitForSelector('#old')
  await page.click('#manual')
  await page.fill('#code','C2.abc')
  await page.click('#content .primary')
  assert.match(await text('#toast'),/新版配对码/)
  await page.click('#close')
  // Feed the scanner with the QR exactly as sharp as a camera would see it.
  await page.evaluate(async src=>{
    const canvas=document.createElement('canvas'),img=new Image()
    canvas.width=canvas.height=900
    img.src=src
    await img.decode()
    navigator.mediaDevices.getUserMedia=async()=>{
      setInterval(()=>canvas.getContext('2d').drawImage(img,0,0,900,900),100)
      return canvas.captureStream(10)
    }
  },await QRCode.toDataURL(code,{width:900,errorCorrectionLevel:'L'}))
  await page.click('#scan')
  await page.waitForFunction(h=>document.querySelector('.row2 b')?.textContent===h,host)
  await snap('pair')
  await page.click('#content .primary')
  await page.waitForSelector('#status.online')
  assert.equal(await text('#project b'),'paper')
  await snap('empty')

  await page.fill('#message','把实验部分润色一下 <img src=x onerror=alert(1)>')
  await page.click('#send')
  await page.waitForSelector('#live')
  assert.equal(await page.inputValue('#message'),'')
  const s=f.sessions[0]
  s.emit({type:'step',step:'读取文件',detail:'main.tex'})
  s.emit({type:'step',step:'运行命令',detail:'./build.sh && python3 check.py'})
  s.emit({type:'step',step:'整理回复',text:'正在核对第 8 页的排版，**正文**没有溢出。'})
  await page.fill('#message','再检查一下引用')
  await page.click('#send')
  await page.waitForSelector('#queue div')
  await page.waitForSelector('#live .text')
  await snap('running')
  const answers=[]
  s.emit({type:'request',id:1,tool:'运行命令',detail:'rm -rf build && ./build.sh\n# 目录 /home/me/paper',answer:r=>answers.push(r)})
  await page.waitForSelector('#ask .yes')
  await snap('approve')
  await page.click('#ask .yes')
  await page.waitForSelector('#ask',{state:'hidden'})
  assert.deepEqual(answers,[{allow:true}])
  s.emit({type:'request',id:2,tool:'提问',questions:[{key:'q',text:'图表用哪种配色？',options:[{label:'蓝色',description:'与正文一致'},{label:'灰色'}]}],answer:r=>answers.push(r)})
  await page.click('#ask .option')
  await snap('question')
  await page.click('#ask .yes')
  await page.waitForSelector('#ask',{state:'hidden'})
  assert.deepEqual(answers[1].answers,{q:['蓝色']})
  s.emit({type:'done',ok:true,text:'## 已完成\n\n改了 **3 处**，编译通过：\n\n1. 首句先给结论\n2. 统一术语 `baseline`\n   - 图 4 标题\n\n| 指标 | 之前 | 之后 |\n|---|---|---|\n| 页数 | 9 | 8 |\n\n```\n./build.sh\nOutput written (20 pages)\n```\n见 [main.tex](file:///home/me/main.tex)。<script>throw 1</script>\n\n[[send:plot.png]]'})
  await page.waitForSelector('.answer.done')
  await page.waitForFunction(()=>document.querySelector('.user:last-of-type, #live'))
  assert.equal(await page.locator('.answer table td').count(),3)
  assert.equal(await page.locator('#feed img, #feed script, #feed a').count(),0)
  s.emit({type:'done',ok:false,text:'额度已用完'})
  await page.waitForSelector('.answer.failed')
  await page.evaluate(()=>document.querySelector('.answer').scrollIntoView())
  await snap('answer')
  await page.click('.file button:text("查看")')
  await page.waitForFunction(()=>document.querySelector('.preview')?.naturalWidth===1)
  await page.click('#content .quiet')
  await page.waitForFunction(()=>/已保存/.test(document.querySelector('#toast').textContent))
  assert.deepEqual(Buffer.from(await page.evaluate(()=>window.written),'base64'),f.png,'saved file is identical')
  await page.click('#close')
  await page.click('.file button:text("发到微信")')
  await page.waitForFunction(()=>/正在发到微信/.test(document.querySelector('#toast').textContent))
  assert.deepEqual(f.files,['plot.png'])

  await page.click('#sessions')
  await page.waitForSelector('#content .option')
  await snap('sessions')
  await page.click('#content .option:nth-of-type(3)')
  await page.waitForFunction(()=>/旧回答/.test(document.querySelector('#feed').textContent))
  await page.click('#mode')
  await snap('mode')
  await page.click('#content .option:nth-of-type(4)')
  await page.waitForSelector('#content .danger')
  assert.equal(await text('#mode'),'逐次询问','skipping approvals needs a second tap')
  await page.click('#content .quiet')
  await page.click('#model')
  await page.click('#content .option:nth-of-type(2)')
  await page.waitForFunction(()=>document.querySelector('#model').textContent==='fast')

  // Formulas, next to things that only look like formulas.
  await page.fill('#message','推导一下')
  await page.click('#send')
  await page.waitForSelector('#live')
  const now=f.sessions.at(-1)
  now.emit({type:'usage',usage:{used:180_000,size:258_400,label:'本会话累计',count:3_521_000}})
  now.emit({type:'done',ok:true,text:String.raw`损失函数是 $\mathcal{L}(\theta)=\mathbb{E}_{x\sim p}\left[\|f_\theta(x)-y\|^2\right]$，其中 \(\theta\) 是参数，**步长 $\eta^*$ 固定**。

$$
\hat{\theta} = \arg\min_\theta \frac{1}{N}\sum_{i=1}^{N} \ell\big(f_\theta(x_i), y_i\big) + \lambda \|\theta\|_2^2
$$

1. 注意力：
   \[
   \mathrm{Attn}(Q,K,V)=\mathrm{softmax}\!\left(\frac{QK^\top}{\sqrt{d_k}}\right)V
   \]
2. 更新：$\theta_{t+1}=\theta_t-\eta\nabla L$

\begin{align}
a &= b + c \label{eq:one} \\
  &= \begin{pmatrix} 1 & 2 \\ 3 & 4 \end{pmatrix}
\end{align}

| 量 | 值 |
|---|---|
| $|x|$ | $\sqrt{2}$ |

价格是 $5，比 $10 便宜，也有 $5-$10 的。变量 $HOME/$USER 和 ${"`$x$`"} 不变。

$$\unknowncommand{x}+1$$

没有结束的 $$ 保持原样`})
  await page.waitForFunction(()=>document.querySelectorAll('.answer:last-of-type .katex, .answer .katex').length>=10)
  const last=page.locator('.answer').last()
  assert.equal(await last.locator('.math').count(),4,'display formulas')
  assert.equal(await last.locator('td .katex').count(),2)
  assert.equal(await last.locator('strong .katex').count(),1)
  assert.equal(await last.locator('td').count(),2,'bars inside a formula do not split the row')
  const shown=await last.innerText()
  for (const plain of ['价格是 $5，比 $10 便宜，也有 $5-$10 的','$HOME/$USER','$x$','没有结束的 $$ 保持原样']) assert.ok(shown.includes(plain),plain)
  assert.ok(!shown.includes('\\frac') && !shown.includes('label'),shown)
  assert.equal(await page.evaluate(async()=>{await document.fonts.ready;return [...document.fonts].filter(x=>x.status==='error').length}),0)
  assert.ok(await page.evaluate(()=>[...document.fonts].some(x=>x.family.includes('KaTeX_Math') && x.status==='loaded')),'formula fonts load')
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'wide formulas scroll on their own')
  const heights=await last.locator('p .katex .katex-base, .item>span .katex .katex-base, td .katex .katex-base').evaluateAll(all=>all.map(n=>n.getBoundingClientRect().height))
  assert.ok(heights.length>8 && Math.max(...heights)<34,'inline formulas stay on their line: '+heights)
  assert.ok(await last.locator('.math').first().evaluate(n=>n.getBoundingClientRect().height)<90,'display formula keeps its shape')
  await last.evaluate(n=>n.scrollIntoView())
  await page.evaluate(()=>{document.querySelector('#toast').hidden=true})
  await snap('math')
  await page.evaluate(()=>{const f=document.querySelector('#feed');f.scrollTop=f.scrollHeight})
  await snap('math2')
  // Panel of buttons.
  const tool=async n=>{await page.click('#tools');await page.click(`.grid button:has-text("${n}")`)}
  const back=()=>page.click('#close')
  await page.click('#tools')
  await snap('tools')
  await back()
  await tool('模型用量')
  await page.waitForSelector('.note')
  assert.match(await text('#content'),/18\.0 万 \/ 25\.8 万（70%）.*352\.1 万.*剩余 8%.*剩余 78%.*1234\.6 万/s)
  await snap('usage')
  await back()
  await tool('历史记录')
  await page.click('#content .option')
  assert.match(await text('#content'),/旧回答/)
  await page.click('#content .plain')
  await page.waitForSelector('#content .option')
  await snap('history')
  await back()
  await tool('任务状态')
  await page.waitForSelector('#content .option')
  await snap('status')
  await page.click('#content .quiet')
  await page.waitForFunction(()=>/已复制|复制失败/.test(document.querySelector('#toast').textContent))
  await back()
  mkdirSync(f.projects[1]+'/src/pages',{recursive:true})
  writeFileSync(f.projects[1]+'/src/pages/index.html','<h1>你好</h1>\n'+'x'.repeat(300_000))
  await tool('项目文件')
  await page.waitForSelector('.picks')
  assert.equal(await text('.picks .on'),'paper')
  await page.click('.picks button:has-text("website")')
  await page.waitForFunction(()=>document.querySelector('.picks .on')?.textContent==='website')
  await snap('files')
  assert.match(await text('#content'),/最近修改.*index\.html.*src\/pages.*全部文件.*src/s)
  await page.click('#content .option:has-text("📁 src")')
  await page.click('#content .option:has-text("📁 pages")')
  await page.waitForFunction(()=>document.querySelectorAll('.crumbs button').length===3)
  assert.equal(await text('.crumbs'),'website/src/pages')
  await snap('folder')
  await page.click('#content .option:has-text("index.html")')
  await page.click('#content .primary')
  await page.waitForSelector('.filetext')
  assert.match(await text('.filetext'),/^<h1>你好<\/h1>/,'shown as text, not as a page')
  assert.match(await text('#content'),/只显示开头 256 KB/)
  await snap('text')
  await page.click('#content .plain')
  await page.click('#content .plain')
  await page.waitForSelector('.crumbs')
  await page.click('.crumbs button:has-text("website")')
  await page.click('.picks button:has-text("paper")')
  assert.equal(await text('#project b'),'paper','the conversation stays where it was')
  await page.click('#content .option:has-text("plot.png")')
  await snap('file')
  await page.click('#content .quiet:has-text("提到")')
  assert.match(await page.inputValue('#message'),/paper\/plot\.png $/)
  await page.fill('#message','')
  // What changed, word by word in a paper and line by line in code.
  const git=(...a)=>execFileSync('git',['-c','user.name=t','-c','user.email=t@example.com','-c','commit.gpgsign=false',...a],{cwd:f.projects[0],stdio:'ignore'})
  await tool('代码改动')
  assert.match(await page.waitForSelector('#content p:has-text("git init")').then(n=>n.textContent()),/没有用 git/)
  await back()
  mkdirSync(f.projects[0]+'/src')
  writeFileSync(f.projects[0]+'/main.tex','We show that the method gives a small gain on all tasks.\n我们的方法在所有任务上都有提升。\n')
  writeFileSync(f.projects[0]+'/src/plot.py','import json\n\ndef load(path):\n    return json.load(open(path))\n')
  git('init','-q','-b','main');git('add','.');git('commit','-qm','初稿')
  writeFileSync(f.projects[0]+'/main.tex','We find that the method gives a clear gain on all tasks.\n我们的方法在多数任务上都有明显提升。\n')
  writeFileSync(f.projects[0]+'/src/plot.py','import json\n\ndef load(path):\n    with open(path) as f:\n        return json.load(f)\n')
  writeFileSync(f.projects[0]+'/notes.md','- 核对图 4 <img src=x onerror=alert(1)>\n')
  await tool('代码改动')
  await page.waitForSelector('.changed')
  assert.deepEqual(await page.locator('.changed').allTextContents(),['main.tex已修改+2 −2','notes.md新文件+1 −0','plot.py已修改 · src+2 −1'])
  await snap('changes')
  await page.click('.changed:has-text("main.tex")')
  await page.waitForSelector('.diff')
  assert.deepEqual(await page.locator('.diff ins').allTextContents(),['find','clear','多数','明显'])
  await snap('diff-words')
  await page.click('#content .plain')
  await page.click('.changed:has-text("plot.py")')
  await page.waitForSelector('.diff div.add')
  assert.equal(await page.locator('.diff div.del').textContent(),'    return json.load(open(path))')
  await snap('diff-lines')
  await page.click('#content .plain')
  await page.click('.changed:has-text("notes.md")')
  await page.waitForSelector('.diff div.add')
  assert.equal(await page.locator('.diff img').count(),0,'shown as text')
  await page.click('#content .plain')
  await page.click('#content .option:has-text("初稿")')
  await page.waitForFunction(()=>/返回还没提交的改动/.test(document.querySelector('#content').textContent))
  assert.equal(await page.locator('.changed').count(),3)
  await back()
  await tool('思考强度')
  await page.click('#content .option:has-text("high")')
  await page.waitForFunction(()=>/生效/.test(document.querySelector('#toast').textContent))
  await tool('常用指令')
  await page.click('#content .option:has-text("总结进展")')
  assert.match(await page.inputValue('#message'),/总结一下/)
  await page.fill('#message','')
  await tool('压缩上下文')
  await page.click('#content .primary')
  await page.waitForSelector('#live')
  f.sessions.at(-1).emit({type:'done',ok:true,text:''})
  await page.waitForFunction(()=>/上下文已压缩/.test(document.querySelector('#feed').textContent))

  // Another project keeps its own draft; a task left behind stays visible and reachable.
  await page.fill('#message','长任务')
  await page.click('#send')
  await page.waitForSelector('#live')
  await page.fill('#message','草稿')
  await page.click('#project')
  await page.click('#content .option:nth-of-type(2)')
  await page.waitForFunction(()=>document.querySelector('#project b').textContent==='website')
  assert.equal(await page.inputValue('#message'),'')
  const busy=f.sessions.findLast(x=>x.sent.includes('长任务'))
  busy.emit({type:'request',id:4,tool:'修改文件',detail:'b.tex',answer:r=>answers.push(r)})
  await page.waitForSelector('#tasks .ask')
  await snap('tasks')
  await page.click('#tasks .ask')
  await page.waitForSelector('#ask .no')
  assert.equal(await page.inputValue('#message'),'草稿')
  await page.click('#ask .no')
  await page.waitForSelector('#ask',{state:'hidden'})
  await page.click('#live button')
  await page.waitForFunction(()=>/已停止/.test(document.querySelector('#feed').textContent))

  // In the background: what happened, in this conversation and in others, each time once.
  await page.evaluate(()=>{window.told=[];Object.defineProperty(document,'hidden',{get:()=>window.away,configurable:true});window.away=true})
  await page.fill('#message','后台任务')
  await page.click('#send')
  await page.waitForSelector('#live')
  const own=f.sessions.findLast(x=>x.sent.includes('后台任务')),far=f.hub.lane(f.projects[1],'antigravity')
  own.emit({type:'request',id:7,tool:'运行命令',detail:'x',answer(){}})
  await page.waitForFunction(()=>String(window.told)==='ask')
  own.emit({type:'withdraw',id:7})
  own.emit({type:'done',ok:true,text:'好'})
  await page.waitForFunction(()=>String(window.told)==='ask,done')
  f.hub.run(far,{id:'z',text:'远处的任务',from:'app'})
  await page.waitForFunction(()=>document.querySelector('#tasks').textContent.includes('website'))
  far.session.emit({type:'done',ok:true,text:'好'})
  await page.waitForFunction(()=>String(window.told)==='ask,done,done')
  await page.evaluate(()=>{window.away=false})
  far.unseen=false

  // Pictures and files with a message.
  await page.setInputFiles('#pickImage',{name:'截图.png',mimeType:'image/png',buffer:f.png})
  await page.setInputFiles('#pickFile',[{name:'refs.bib',mimeType:'text/plain',buffer:Buffer.from('@article{x}')},{name:'extra.txt',mimeType:'text/plain',buffer:Buffer.from('no')}])
  await page.waitForFunction(()=>document.querySelectorAll('#files div').length===3 && !document.querySelector('#send').disabled)
  await snap('attach')
  await page.click('#files div:nth-child(3) button')
  await page.fill('#message','')
  await page.click('#send')
  await page.waitForFunction(()=>!document.querySelector('#files div'))
  const here=f.sessions.findLast(x=>x.got?.length),{got}=here
  assert.deepEqual(got.map(x=>x.path.split('/').pop()),['截图.png','refs.bib'])
  assert.deepEqual(readFileSync(got[0].path),f.png)
  here.emit({type:'done',ok:true,text:'收到'})
  await page.waitForFunction(()=>/收到/.test(document.querySelector('#feed').textContent))

  // The program on the computer restarts.
  leave()
  server.closeAllConnections()
  await page.waitForFunction(()=>!document.querySelector('#status.online'))
  await new Promise(r=>server.close(r))
  server=secure(tls).listen(port,'127.0.0.1')
  await once(server,'listening')
  await serve()
  await page.waitForSelector('#status.online')
  await page.reload()
  await page.waitForSelector('#status.online')
  await page.waitForFunction(()=>document.querySelectorAll('.user').length>1)
  for (const [w,h,n] of [[340,600,'small'],[844,390,'wide']]) {
    await page.setViewportSize({width:w,height:h})
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'no sideways scrolling at '+w)
    await snap(n)
  }
  await page.setViewportSize({width:390,height:844})
  // Update of the app itself: permission first, then a failed try, then the real one.
  await snap('update')
  await page.click('#update')
  await page.click('#content .primary')
  assert.equal(await page.evaluate(()=>window.allowed),true)
  await page.evaluate(()=>{window.refuse='更新包校验失败，请重试'})
  for (const expected of [/校验失败/,/交给系统安装/]) {
    await page.click('#update')
    await snap('update-ask')
    await page.click('#content .primary')
    await page.waitForFunction(x=>new RegExp(x).test(document.querySelector('#toast').textContent),expected.source)
    await page.evaluate(()=>{window.refuse=''})
  }
  const {h,data}=await page.evaluate(()=>window.installed)
  assert.equal(h,f.desk.release.sha256)
  assert.deepEqual(Buffer.from(data,'base64'),apk,'package arrives unchanged')
  await page.evaluate(()=>window.installResult('已取消更新'))
  assert.equal(await text('#toast'),'已取消更新')
  await page.click('#settings')
  await snap('settings')

  // The same in English, chosen in the settings while connected.
  await page.click('#content .langs button:text("English")')
  await page.waitForFunction(()=>document.querySelector('#title').textContent==='Settings')
  await english('#sheet','中文')
  await snap('en-settings')
  await back()
  await english('#desk > header')
  await english('nav')
  await page.evaluate(()=>{document.querySelector('#model').dataset.was=document.querySelector('#model').textContent;document.querySelector('#model').textContent='Default model'})
  assert.ok(await page.locator('nav .chip').evaluateAll(all=>all.every(n=>n.scrollWidth<=n.clientWidth)),'mode and model fit')
  await page.evaluate(()=>{const m=document.querySelector('#model');m.textContent=m.dataset.was})
  await english('#desk > footer')
  await page.click('#sessions')
  await page.waitForSelector('#content .option')
  await english('#sheet','整理实验部分','检查图表')
  await page.click('#content .primary')
  await page.waitForSelector('#veil',{state:'hidden'})
  await page.waitForSelector('#feed .empty')
  await english('#feed')
  await page.setInputFiles('#pickFile',{name:'refs.bib',mimeType:'text/plain',buffer:Buffer.from('@article{x}')})
  await page.waitForFunction(()=>document.querySelector('#files div') && !document.querySelector('#send').disabled)
  await page.click('#send')
  await page.waitForSelector('#live')
  const e=f.sessions.at(-1)
  assert.equal(e.sent.at(-1),'Please look at the files I sent.')
  e.emit({type:'step',step:'读取文件',detail:'src/home.css'})
  e.emit({type:'step',step:'整理回复',text:'Almost done.'})
  await page.fill('#message','And run the tests')
  await page.click('#send')
  await page.waitForSelector('#queue div')
  e.emit({type:'request',id:9,tool:'运行命令',detail:'npm test\n# 目录 /home/me/website',answer:()=>{}})
  await page.waitForSelector('#ask .yes')
  assert.match(await text('#ask'),/Needs your approval: Run command.*npm test\n# Folder \/home\/me\/website/s)
  await page.waitForFunction(()=>document.querySelector('#toast').hidden)
  await english('#desk')
  await snap('en-approve')
  await tool('Task status')
  await page.waitForSelector('#content .option')
  await english('#sheet','草稿')
  await snap('en-status')
  await back()
  await page.click('#ask .no')
  await page.waitForSelector('#ask',{state:'hidden'})
  e.emit({type:'usage',usage:{used:180_000,size:258_400,label:'本会话累计',count:3_521_000}})
  e.emit({type:'done',ok:true,text:''})
  await page.waitForFunction(()=>document.querySelector('.answer.done'))
  await page.click('#live button')
  await page.waitForFunction(()=>/Stopped/.test(document.querySelector('#feed').textContent))
  await english('#feed')
  await snap('en-feed')
  await page.click('#tools')
  await english('#sheet')
  assert.ok(await page.locator('.grid b').evaluateAll(all=>all.every(n=>n.scrollWidth<=n.parentElement.clientWidth)),'titles fit their tile')
  await snap('en-tools')
  await back()
  for (const [name,wait,known=[]] of [['Usage','.note',['有 1 次免费重置机会。']],['History','#content .option',['旧问题','旧回答']],['Files','.picks'],['Thinking','#content .option'],['Prompts','#content .option'],['Compact','#content .primary']]) {
    await tool(name)
    await page.waitForSelector(wait)
    await english('#sheet',...known)
    await snap('en-'+name.toLowerCase())
    await back()
  }
  for (const id of ['project','mode','model','attach']) {
    await page.click('#'+id)
    await page.waitForSelector('#content .option')
    await english('#sheet')
    if (id==='mode') await snap('en-mode')
    await back()
  }
  await page.click('#update')
  await english('#sheet')
  await back()
  await page.evaluate(()=>window.installResult('更新失败: X'))
  assert.equal(await text('#toast'),'Update failed: X')
  for (const w of [340,390]) {
    await page.setViewportSize({width:w,height:844})
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'English fits at '+w)
    if (w===340) await snap('en-small')
  }
  await page.reload()
  await page.waitForFunction(()=>document.querySelector('#status.online')?.textContent==='Online')
  await page.click('#settings')
  await page.click('#content .danger')
  await page.click('#content .danger')
  await page.waitForSelector('#scan')
  assert.equal(await page.evaluate(()=>localStorage.getItem('key')),null)
  assert.deepEqual(errors,[])
  console.log('PASS app: scan, pair, task, queue, approve, question, answer, preview, save, attach, sessions, mode, model, projects, stop, restart, update, formulas, tools, English, forget')
} catch(e) {await snap('failed');console.error(errors);throw e}
finally {
  await browser.close()
  leave()
  server.closeAllConnections()
  server.close()
  pages.close()
  rmSync(site,{recursive:true})
  await f.close()
}
