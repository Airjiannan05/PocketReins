// The app's page in real Chrome, paired with the real server and scripted agents. For tests that start in the middle.
import {chromium} from 'playwright-core'
import {execFileSync} from 'node:child_process'
import {createHash,X509Certificate} from 'node:crypto'
import {once} from 'node:events'
import {existsSync,mkdirSync,mkdtempSync,readFileSync,rmSync} from 'node:fs'
import {createServer} from 'node:http'
import {createServer as secure} from 'node:https'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {serveApp} from '../bridge/app/server.js'
import {assets} from '../scripts/assets.js'
import {fixture} from './desk.js'

export async function open({language='zh',shared=()=>null,setup=()=>{}}={}) {
  const name='pc.tail1234.ts.net',tls=mkdtempSync(join(tmpdir(),'connect-tls-')),site=mkdtempSync(join(tmpdir(),'connect-site-'))
  execFileSync('openssl',['req','-new','-x509','-newkey','rsa:2048','-nodes','-keyout','key','-out','cert','-days','1','-subj','/CN='+name,
    '-addext','subjectAltName=DNS:'+name],{cwd:tls,stdio:'ignore'})
  const cert=readFileSync(join(tls,'cert')),key=readFileSync(join(tls,'key'))
  rmSync(tls,{recursive:true})
  assets(site)
  const pages=createServer((req,res)=>{
    const file=req.url.slice(1)||'index.html',path=join(site,file)
    if (file.startsWith('shared/')) {
      const data=shared(file.slice(7))
      if (!data) res.writeHead(404)
      return res.end(data||'')
    }
    if (!/^[A-Za-z0-9._-]+\.(js|css|html|svg|woff2)$/.test(file) || !existsSync(path)) {res.writeHead(404);return res.end()}
    res.setHeader('Content-Type',({js:'application/javascript',css:'text/css',woff2:'font/woff2',svg:'image/svg+xml'})[file.split('.').pop()]||'text/html')
    res.end(readFileSync(path))
  }).listen(0,'127.0.0.1')
  await once(pages,'listening')
  const f=fixture()
  setup(f)
  const server=secure({cert,key}).listen(0,'127.0.0.1')
  await once(server,'listening')
  let code
  const leave=await serveApp({server,desk:f.desk,state:f.state,save:f.save,host:name+':'+server.address().port,onInvite:c=>{code=c}})
  const pin=createHash('sha256').update(new X509Certificate(cert).publicKey.export({format:'der',type:'spki'})).digest('base64')
  const browser=await chromium.launch({executablePath:process.env.CHROME||'/usr/bin/google-chrome',headless:true,
    args:['--no-proxy-server','--ignore-certificate-errors-spki-list='+pin,`--host-resolver-rules=MAP ${name} 127.0.0.1, MAP * ~NOTFOUND, EXCLUDE 127.0.0.1`]})
  const page=await browser.newPage({viewport:{width:390,height:844},locale:'zh-CN',deviceScaleFactor:2}),errors=[]
  page.setDefaultTimeout(9000)
  page.on('pageerror',e=>errors.push(e.message))
  page.on('console',m=>{if (m.type()==='error' && !/WebSocket connection/.test(m.text())) errors.push(m.text())})
  await page.addInitScript(language=>{
    const at=k=>localStorage.getItem(k)
    window.ConnectNative={read:()=>at('key')||'',save:k=>{localStorage.setItem('key',k);return true},clear:()=>{localStorage.removeItem('key');return true},
      language:()=>at('language')||language,setLanguage:l=>localStorage.setItem('language',l),notificationsEnabled:()=>true,notify() {},
      night:()=>at('night')==='1',theme:()=>at('theme')||'auto',setTheme:t=>localStorage.setItem('theme',t),
      shared:()=>{const s=at('shared')||'';localStorage.removeItem('shared');return s}}
  },language)
  const url='http://127.0.0.1:'+pages.address().port
  await page.goto(url)
  mkdirSync('.build/screens',{recursive:true})
  return {f,page,errors,url,
    snap:n=>page.screenshot({path:`.build/screens/${n}.png`}),
    text:s=>page.textContent(s),
    async pair() {
      await page.click('#manual')
      await page.fill('#code',code)
      await page.click('#content .primary')
      await page.click('#content .primary')
      await page.waitForSelector('#status.online')
    },
    // Text that is hard to read against what lies behind it. 4.5 is the usual minimum, 3 for large letters.
    faint:where=>page.evaluate(where=>{
      const parse=c=>{const n=c.match(/[\d.]+/g).map(Number);return [n[0],n[1],n[2],n[3]??1]}
      const light=c=>{const [r,g,b]=c.map(v=>{v/=255;return v<=.03928?v/12.92:((v+.055)/1.055)**2.4});return .2126*r+.7152*g+.0722*b}
      const over=(a,b)=>[0,1,2].map(i=>a[i]*a[3]+b[i]*(1-a[3]))
      const found=new Set(),walk=document.createTreeWalker(document.querySelector(where),NodeFilter.SHOW_TEXT)
      while (walk.nextNode()) {
        const n=walk.currentNode,e=n.parentElement
        if (!n.data.trim() || !e.offsetParent || e.closest('button:disabled,.katex-mathml')) continue
        const s=getComputedStyle(e),layers=[]
        for (let p=e;p;p=p.parentElement) {
          const c=parse(getComputedStyle(p).backgroundColor)
          if (c[3]) layers.push(c)
          if (c[3]===1) break
        }
        const back=layers.reverse().reduce((b,c)=>over(c,b),[255,255,255]),ink=over(parse(s.color),back)
        const [a,b]=[light(ink),light(back)].sort((x,y)=>y-x),ratio=(a+.05)/(b+.05),large=parseFloat(s.fontSize)>=18.6
        if (ratio<(large?3:4.5)) found.add(`${e.tagName}.${e.className} "${n.data.trim().slice(0,20)}" ${ratio.toFixed(1)}`)
      }
      return [...found]
    },where),
    async close() {
      await browser.close()
      leave()
      server.close()
      pages.close()
      await f.close()
      rmSync(site,{recursive:true,force:true})
    }}
}
