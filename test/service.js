// The background service with the real systemd of this user, under another name, port and home folder.
// The program that may be running for real is never touched. Needs Linux with systemd.
import assert from 'node:assert/strict'
import {execFile,spawn,spawnSync} from 'node:child_process'
import {randomBytes} from 'node:crypto'
import {existsSync,mkdirSync,mkdtempSync,readFileSync,rmSync,statSync,writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {dirname,join} from 'node:path'
import {WebSocket} from 'ws'
import {storage} from '../bridge/storage.js'
import {channel} from '../ui/protocol.js'

const home=mkdtempSync(join(tmpdir(),'connect-service-')),name='pocketreins-test-'+randomBytes(3).toString('hex'),port=20000+Math.floor(Math.random()*20000)
const folder=join(process.env.XDG_RUNTIME_DIR,'systemd','user'),unit=join(folder,name+'.service'),bin=join(home,'bin'),project=join(home,'pro ject $A %h "q"')
for (const d of [bin,project]) mkdirSync(d)
// Answers like `codex app-server`. A turn lasts as many seconds as the message says.
writeFileSync(join(bin,'codex'),`#!${process.execPath}
const out=m=>console.log(JSON.stringify(m))
require('readline').createInterface({input:process.stdin}).on('line',l=>{
  const {id,method,params}=JSON.parse(l)
  if (id===undefined) return
  out({id,result:method.startsWith('thread/')?{thread:{id:'t1',turns:[]},data:[]}:method==='turn/start'?{turn:{id:'u1'}}:{}})
  if (method==='turn/start') setTimeout(()=>{
    out({method:'item/completed',params:{threadId:'t1',item:{id:'i',type:'agentMessage',text:'proxy '+process.env.HTTPS_PROXY}}})
    out({method:'turn/completed',params:{threadId:'t1',turn:{id:'u1',status:'completed'}}})
  },parseInt(params.input[0].text)*1000)
}).on('close',()=>process.exit())
`,{mode:0o755})
const env={...process.env,HOME:home,CONNECT_SERVICE_NAME:name,CONNECT_SERVICE_DIR:folder,CONNECT_APP_HOST:'pc.tail1234.ts.net',PATH:bin+':'+dirname(process.execPath)+':/usr/bin:/bin',
  HTTPS_PROXY:'http://user:p%40ss@127.0.0.1:9',https_proxy:''}
delete env.XDG_CONFIG_HOME
delete env.https_proxy
const cli=(...a)=>new Promise(resolve=>execFile('./pocketreins',['service',...a],{env,timeout:60000},(e,out,err)=>resolve({code:e?e.code:0,text:out+err})))
const show=k=>spawnSync('systemctl',['--user','show',name,'-p',k,'--value'],{encoding:'utf8'}).stdout.trim()
const wait=ms=>new Promise(r=>setTimeout(r,ms))
const until=async(what,f)=>{
  for (let i=0;i<60;i++) {
    const r=await f()
    if (r) return r
    await wait(250)
  }
  throw Error('nothing happened: '+what)
}
const key=randomBytes(32).toString('base64url')
async function phone() {
  const link=await channel(key,'mobile',2e6),socket=new WebSocket(`ws://127.0.0.1:${port}/app`),waiting=new Map(),p={state:null}
  await new Promise((resolve,reject)=>socket.once('open',resolve).on('error',reject))
  let chain=Promise.resolve()
  socket.on('message',d=>{chain=chain.then(async()=>{
    const m=await link.open(d.toString())
    if (m.state) p.state=m.state
    waiting.get(m.ack)?.(m)
  })})
  p.call=(op,params={})=>new Promise(async resolve=>{
    const id=randomBytes(16).toString('base64url')
    waiting.set(id,resolve)
    socket.send(await link.seal({visible:true,epoch:p.state?.epoch,...params,id,op}))
  })
  p.close=()=>socket.terminate()
  await p.call('sync',{reload:true})
  return p
}
let front
try {
  assert.match((await cli('status')).text,/还没有安装/)
  let r=await cli('install','--port',String(port))
  assert.equal(r.code,1)
  assert.match(r.text,/还没有配对/)
  assert.equal(existsSync(unit),false,'nothing is installed before the pairing')
  const store=storage('connect:wechat',false,join(home,'.local','share','connect-pocket'))
  store.state.wechat={projects:[project],dir:project,app:{key}}
  store.save()
  store.close()

  // While it still runs in a terminal the service must not get in its way.
  front=spawn('./pocketreins',['app','--port',String(port)],{env,stdio:'pipe'})
  await until('foreground start',()=>phone().then(p=>{p.close();return true},()=>false))
  r=await cli('install','--port',String(port))
  assert.match(r.text,/Ctrl\+C/)
  assert.equal(existsSync(unit),false)
  assert.match((await (await phone()).call('restart')).error,/不在后台运行/)
  front.kill('SIGINT')
  await new Promise(done=>front.once('exit',done))

  r=await cli('install','--port',String(port))
  assert.equal(r.code,0,r.text)
  assert.match(r.text,/已在后台运行/)
  assert.equal(statSync(unit).mode&0o777,0o600)
  assert.match((await cli('status')).text,/正在后台运行[\s\S]*空闲/)

  // A restart waits for a running task and for those behind it.
  let p=await phone()
  assert.equal((await p.call('status')).data.service,true)
  await p.call('send',{text:'4 seconds'})
  await p.call('send',{text:'1 second'})
  const pid=show('MainPID')
  await until('status of the tasks',async()=>/2 项正在执行/.test((await cli('status')).text))
  const restarting=cli('restart')
  await until('restart requested',async()=>(await p.call('status')).data?.leaving)
  assert.equal(show('MainPID'),pid,'still working')
  await until('both answers',()=>p.state.turns?.filter(t=>t.status==='done').length===2 || p.state.queue.length===0 && !p.state.busy)
  r=await restarting
  assert.match(r.text,/还有 2 项任务[\s\S]*已重启/)
  assert.notEqual(show('MainPID'),pid)
  assert.equal(show('ActiveState'),'active')

  // From the phone. The agent gets the proxy with its odd characters.
  p=await phone()
  await p.call('send',{text:'0'})
  await until('answer',async()=>{await p.call('sync',{reload:true});return p.state.turns?.some(t=>t.answer==='proxy http://user:p%40ss@127.0.0.1:9')})
  const next=show('MainPID')
  assert.equal((await p.call('restart')).error,undefined)
  await until('restart from the phone',()=>show('MainPID')!==next && show('ActiveState')==='active' && existsSync(join(home,'.local/share/connect-pocket/service.json')))
  // After a crash it comes back by itself.
  const crashed=show('MainPID')
  process.kill(Number(crashed),'SIGKILL')
  await until('start after a crash',async()=>![crashed,'0'].includes(show('MainPID')) && /正在后台运行/.test((await cli('status')).text))
  // Installing once more takes over new settings, without a second copy.
  // It also takes over the folder from which the phone may add projects. A wrong one changes nothing.
  p=await phone()
  assert.match((await p.call('folders')).error,/还没有允许/)
  const before=readFileSync(unit,'utf8')
  r=await cli('install','--port',String(port),'--allow',home)
  assert.match(r.text,/范围太大/)
  assert.equal(readFileSync(unit,'utf8'),before)
  const more=join(home,'more projects')
  mkdirSync(join(more,'new one'),{recursive:true})
  r=await cli('install','--port',String(port),'--allow',more)
  assert.match(r.text,/已重启/)
  p=await phone()
  assert.equal(p.state.adds,true)
  assert.deepEqual((await p.call('project-add',{dir:join(more,'new one')})).data,{dir:join(more,'new one')})
  // Kept over an installation without it, and so is the project.
  r=await cli('install','--port',String(port))
  assert.match(r.text,/已重启/)
  p=await phone()
  assert.ok(p.state.adds && p.state.projects.some(x=>x.name==='new one'))
  // A folder that is gone does not stop the others.
  rmSync(more,{recursive:true})
  assert.match((await cli('restart')).text,/已重启/)
  assert.equal((await phone()).state.projects.length,2)
  // The same for the allowed folder itself.
  mkdirSync(more)
  assert.match((await cli('install','--port',String(port),'--allow')).text,/请写目录/)
  assert.match((await cli('install','--port',String(port),'--allow',more)).text,/已重启/)
  rmSync(more,{recursive:true})
  assert.match((await cli('restart')).text,/已重启/)
  assert.equal((await phone()).state.projects.length,2)

  assert.match((await cli('stop')).text,/已停止/)
  assert.equal(show('ActiveState'),'inactive')
  await wait(2500)
  assert.equal(show('ActiveState'),'inactive','stopped means stopped')
  assert.match((await cli('status')).text,/没有运行/)
  assert.match((await cli('start')).text,/已启动/)
  // Without a pairing it gives up instead of trying forever, and says what to do.
  await cli('stop')
  assert.equal(spawnSync('./pocketreins',['app','--unpair'],{env}).status,0)
  r=await cli('start')
  assert.equal(r.code,1)
  await wait(2500)
  assert.equal(show('ActiveState'),'failed')
  assert.match((await cli('status')).text,/还没有配对/)
  assert.equal(spawnSync('journalctl',['--user','-u',name,'-o','cat','--no-pager'],{encoding:'utf8'}).stdout.split('正在重启').length-1,7,'every restart happens once')
  assert.match((await cli('uninstall')).text,/取消自动启动/)
  assert.equal(existsSync(unit),false)
  assert.ok(readFileSync(join(home,'.local/share/connect-pocket',(await import('node:fs')).readdirSync(join(home,'.local/share/connect-pocket')).find(n=>/^[0-9a-f]{24}$/.test(n)),'history')).length,'pairing data is kept')
  console.log('PASS')
} catch(e) {
  console.error(e)
  console.error(spawnSync('journalctl',['--user','-u',name,'-n','30','--no-pager','-o','cat'],{encoding:'utf8'}).stdout)
  process.exitCode=1
} finally {
  front?.kill()
  spawnSync('systemctl',['--user','stop',name])
  rmSync(unit,{force:true})
  spawnSync('systemctl',['--user','daemon-reload'])
  spawnSync('systemctl',['--user','reset-failed',name])
  rmSync(home,{recursive:true,force:true})
  process.exit()
}
