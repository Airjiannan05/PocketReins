// Computer side of the phone app: pairing, authority and reminders. Loopback only.
import test from 'node:test'
import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {once} from 'node:events'
import {createHash} from 'node:crypto'
import {mkdirSync,mkdtempSync,readFileSync,rmSync,statSync,symlinkSync,utimesSync,writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {dirname,join} from 'node:path'
import {WebSocket} from 'ws'
import {serveApp} from '../bridge/app/server.js'
import {agyQuota,codexQuota} from '../bridge/wechat/sessions.js'
import {recent} from '../bridge/app/desk.js'
import {findRelease} from '../bridge/app/release.js'
import {findHost} from '../bridge/app/tailscale.js'
import {acceptInvitation,channel,checkHost,parseAppInvitation,uid} from '../ui/protocol.js'
import {fixture} from './desk.js'

const host='pc.tail1234.ts.net'
const tick=(ms=20)=>new Promise(r=>setTimeout(r,ms))
async function start(t,options={}) {
  const f=fixture(options)
  const server=createServer().listen(0,'127.0.0.1')
  await once(server,'listening')
  let code
  const leave=await serveApp({server,desk:f.desk,state:f.state,save:f.save,host,onInvite:c=>{code=c}})
  t.after(async()=>{leave();server.close();await f.close()})
  const socket=async()=>{
    const s=new WebSocket(`ws://127.0.0.1:${server.address().port}/app`)
    await once(s,'open')
    t.after(()=>s.terminate())
    return s
  }
  // Minimal phone.
  const phone=async key=>{
    const s=await socket(),link=await channel(key,'mobile',2e6),p={socket:s,visible:true,view:undefined,states:[],waiting:new Map()}
    let chain=Promise.resolve()
    s.on('message',d=>{chain=chain.then(async()=>{
      const m=await link.open(d.toString())
      if (m.state) {p.state={...m.state,turns:m.state.turns||p.state?.turns};p.states.push(m.state)}
      p.waiting.get(m.ack)?.(m)
    })})
    p.seal=body=>link.seal(body)
    p.call=async(op,params={})=>{
      const id=uid()
      const got=new Promise(r=>p.waiting.set(id,r))
      s.send(await link.seal({view:p.view,epoch:p.state?.epoch,visible:p.visible,...params,id,op}))
      return got
    }
    await p.call('sync')
    return p
  }
  const pair=async()=>{
    const invite=parseAppInvitation(code),mine=await acceptInvitation(invite)
    const s=await socket(),link=await channel(invite.secret,'mobile')
    s.send(await link.seal({op:'claim',pub:mine.pub}))
    const [d]=await once(s,'message')
    assert.equal((await link.open(d.toString())).paired,true)
    const before=f.state.app
    const next=await channel(mine.key,'mobile')
    s.send(await next.seal({id:uid(),op:'sync',visible:false}))
    await once(s,'message')
    assert.equal(before,undefined,'stored only after the phone has proved the key')
    s.terminate()
    return mine.key
  }
  return {...f,socket,phone,pair,code}
}

test('only ts.net names are accepted',()=>{
  assert.equal(checkHost('pc.tail1234.ts.net'),'pc.tail1234.ts.net')
  for (const bad of ['ts.net','x.ts.net','pc.evil.com','pc.tail.ts.net.evil.com','pc.tail.ts.net/x','user@pc.tail.ts.net','PC.tail.ts.net','pc.tail.ts.net:0'])
    assert.throws(()=>checkHost(bad),bad)
})
test('a paired phone works, others are shut out',async t=>{
  const c=await start(t)
  const stranger=await c.socket()
  stranger.send('{"op":"send","text":"rm"}')
  assert.equal((await once(stranger,'close'))[0],4001)
  const key=await c.pair()
  assert.equal(c.state.app.key,key)
  // The code cannot be used twice.
  const again=await c.socket(),invite=parseAppInvitation(c.code),mine=await acceptInvitation(invite)
  again.send(await (await channel(invite.secret,'mobile')).seal({op:'claim',pub:mine.pub}))
  assert.equal((await once(again,'close'))[0],4001)
  const p=await c.phone(key)
  assert.deepEqual(p.state.projects.map(x=>x.name),['paper','website'])
  // A recorded command cannot be replayed on another connection.
  const packet=await p.seal({id:uid(),op:'send',text:'once',epoch:p.state.epoch,visible:true})
  p.socket.send(packet)
  await tick(60)
  const thief=await c.socket()
  thief.send(packet)
  assert.equal((await once(thief,'close'))[0],4001)
  assert.deepEqual(c.sessions.flatMap(s=>s.sent),['once'])
})
test('tasks, queue, approval and stop',async t=>{
  const c=await start(t),p=await c.phone(await c.pair())
  await p.call('send',{text:'first'})
  await p.call('send',{text:'second'})
  const s=c.sessions[0]
  assert.deepEqual(s.sent,['first'])
  assert.equal(p.state.queue[0].text,'second')
  s.emit({type:'step',step:'运行命令',detail:'npm test'})
  const got=[]
  s.emit({type:'request',id:1,tool:'运行命令',detail:'rm -rf build',answer:r=>got.push(r)})
  s.emit({type:'request',id:2,tool:'运行命令',detail:'curl x',answer:r=>got.push(r)})
  await p.call('sync')
  assert.equal(p.state.request.detail,'rm -rf build')
  assert.equal(p.state.busy.steps[0].detail,'npm test')
  const {key}=p.state.request
  assert.match((await p.call('answer',{key:'other',choice:'yes'})).error,/处理过/)
  assert.match((await p.call('answer',{key,choice:'maybe'})).error,/无效/)
  assert.deepEqual(got,[])
  await p.call('answer',{key,choice:'yes'})
  // A second tap must not approve the next request.
  assert.match((await p.call('answer',{key,choice:'yes'})).error,/处理过/)
  assert.deepEqual(got,[{allow:true}])
  assert.equal(p.state.request.detail,'curl x')
  await p.call('answer',{key:p.state.request.key,choice:'no'})
  assert.deepEqual(got[1],{allow:false})
  assert.match((await p.call('switch',{session:'aaaa-1'})).error,/还在执行/)
  await p.call('stop',{target:p.state.busy.id})
  await p.call('sync')
  assert.equal(p.state.turns[0].status,'stopped')
  assert.equal(p.state.busy,null)
  assert.deepEqual(p.state.queue,[])
  assert.match((await p.call('send',{text:'x',epoch:'old'})).error,/重启/)
})
test('conversations load with history and each project keeps its own',async t=>{
  const c=await start(t),p=await c.phone(await c.pair())
  assert.match((await p.call('switch',{session:'aaaa-1'})).error,/没有找到/)
  assert.equal((await p.call('sessions')).data.length,2)
  await p.call('switch',{session:'aaaa-1'})
  await tick(320)
  assert.deepEqual(p.state.turns.map(x=>x.user),['旧问题 aaaa-1'])
  await p.call('send',{text:'继续'})
  c.sessions.at(-1).emit({type:'done',ok:true,text:'好了'})
  await p.call('sync')
  assert.deepEqual(p.state.turns.map(x=>x.answer),['旧回答','好了'])
  p.view={dir:c.projects[1],agent:'antigravity'}
  await p.call('sync')
  assert.equal(p.state.view.agent,'antigravity')
  assert.deepEqual(p.state.turns,[])
  p.view={dir:'/etc',agent:'codex'}
  await p.call('sync')
  assert.equal(p.state.view.dir,c.projects[0],'a directory outside the list is never opened')
  assert.equal(c.state.dir,c.projects[0],'the project chosen in WeChat is not changed')
  assert.equal((await p.call('set',{name:'mode',value:'constructor'})).error,'无效的设置')
  await p.call('set',{name:'mode',value:'plan'})
  assert.equal(p.state.mode,'plan')
})
test('WeChat only reminds, without content, and only when the app is not in view',async t=>{
  const c=await start(t),p=await c.phone(await c.pair())
  await p.call('send',{text:'secret task'})
  c.sessions[0].emit({type:'done',ok:true,text:'secret answer'})
  await tick()
  assert.deepEqual(c.said,[])
  p.visible=false
  await p.call('send',{text:'secret task'})
  const got=[]
  c.sessions[0].emit({type:'request',id:1,tool:'运行命令',detail:'secret command',answer:r=>got.push(r)})
  await tick()
  assert.match(c.said[0],/需要你确认[\s\S]*paper · Codex/)
  assert.ok(!c.said.join().includes('secret'))
  // "允许" in WeChat is not consent to a command that was never shown there.
  let n=0
  const say=text=>c.hub.receive({message_type:1,from_user_id:'me',message_id:++n,create_time_ms:Date.now(),item_list:[{type:1,text_item:{text}}]})
  await say('允许')
  await tick()
  assert.deepEqual(got,[])
  assert.match(c.said.at(-1),/secret command/)
  await say('允许')
  assert.deepEqual(got,[{allow:true}])
  c.sessions[0].emit({type:'done',ok:true,text:'secret answer\n[[send:plot.png]]'})
  await tick()
  assert.match(c.said.at(-1),/任务已完成/)
  assert.ok(!c.said.at(-1).includes('secret'))
  assert.deepEqual(c.files,[],'files are not sent to WeChat without a tap')
  await p.call('share',{path:'plot.png'})
  await tick()
  assert.deepEqual(c.files,['plot.png'])
  assert.match((await p.call('share',{path:'/etc/passwd'})).error,/只能发送/)
  // Tasks from WeChat still answer there in full.
  await say('from wechat')
  c.sessions[0].emit({type:'done',ok:true,text:'full answer'})
  await tick()
  assert.equal(c.said.at(-1),'full answer')
})
test('works without a WeChat login',async t=>{
  const c=await start(t,{wechat:false}),p=await c.phone(await c.pair())
  p.visible=false
  await p.call('send',{text:'hi'})
  c.sessions[0].emit({type:'done',ok:true,text:'ok'})
  await p.call('sync')
  assert.equal(p.state.turns[0].answer,'ok')
  assert.equal(p.state.wechat,false)
})
test('files travel in both directions within the rules',async t=>{
  const c=await start(t),p=await c.phone(await c.pair()),step=256*1024
  const put=async(name,data,id=uid(),to=data.length)=>{
    for (let offset=0;offset<to;offset+=step) {
      const r=await p.call('put',{file:id,name,size:data.length,offset,data:data.subarray(offset,offset+step).toString('base64url')})
      assert.equal(r.error,undefined)
    }
    return id
  }
  const image=await put('../../照片.png',c.png),half=await put('half.bin',c.png,uid(),step)
  assert.match((await p.call('send',{text:'',files:[image,half]})).error,/没有传完/)
  assert.match((await p.call('put',{file:half,name:'half.bin',size:c.png.length,offset:0x7ffff,data:'AAAA'})).error,/中断/)
  assert.match((await p.call('put',{file:uid(),name:'x',size:51*1024*1024,offset:0,data:'AAAA'})).error,/50 MB/)
  assert.match((await p.call('put',{file:uid(),name:'x',size:2,offset:0,data:'AAAA'})).error,/中断/)
  assert.equal(c.sessions.length,0)
  await p.call('send',{text:'',files:[image]})
  const [f]=c.sessions[0].got
  assert.deepEqual({image:f.image,mime:f.mime,name:f.path.slice(-6)},{image:true,mime:'image/png',name:'照片.png'})
  assert.equal(dirname(dirname(f.path)),join(c.root,'inbox'),'the name cannot leave the inbox')
  assert.deepEqual(readFileSync(f.path),c.png)
  assert.equal(statSync(f.path).mode&0o777,0o600)
  assert.match((await p.call('send',{text:'x',files:[image]})).error,/没有传完/,'used once')
  const parts=[]
  let r
  for (let offset=0;offset<c.png.length;offset+=step) {
    r=(await p.call('get',{path:'plot.png',offset,stamp:r?.stamp,at:{dir:c.projects[0],agent:'codex'}})).data
    parts.push(Buffer.from(r.data,'base64url'))
  }
  assert.deepEqual(Buffer.concat(parts),c.png)
  assert.equal(r.mime,'image/png')
  writeFileSync(join(c.projects[0],'plot.png'),'changed')
  assert.match((await p.call('get',{path:'plot.png',offset:3,stamp:r.stamp})).error,/被修改/)
  symlinkSync('/etc/passwd',join(c.projects[0],'link'))
  for (const path of ['/etc/passwd','link','../../../../etc/passwd'])
    assert.ok((await p.call('get',{path,offset:0})).error,path)
})
test('buttons replace the typed commands',async t=>{
  const c=await start(t),p=await c.phone(await c.pair())
  assert.match((await p.call('compact')).error,/没有内容/)
  assert.deepEqual((await p.call('history',{count:20})).data,{turns:[],more:false})
  await p.call('send',{text:'hi'})
  const s=c.sessions[0]
  assert.match((await p.call('compact')).error,/还在执行/)
  s.emit({type:'usage',usage:{used:50,size:200,label:'x',count:9}})
  const status=(await p.call('status')).data
  assert.equal(status.lanes.length,1)
  assert.deepEqual([status.lanes[0].busy,status.lanes[0].task,status.lanes[0].here],[true,'hi',true])
  assert.match(status.resume,/^cd '.*paper' && 'x' resume codex-new$/)
  s.emit({type:'done',ok:true,text:'done'})
  await p.call('sync')
  assert.equal(p.state.usage.used,50)
  assert.equal((await p.call('history',{count:1})).data.turns[0].answer,'旧回答')
  assert.equal((await p.call('history',{count:1})).data.more,true)
  for (const count of [0,61,1.5,'5',undefined]) assert.ok((await p.call('history',{count})).error)
  assert.equal((await p.call('usage')).data.groups[0].windows[0].left,8)
  // Compacting is a task: visible, stoppable, and followed by whatever was queued.
  assert.equal((await p.call('compact')).error,undefined)
  assert.equal(s.compacted,true)
  await p.call('sync')
  assert.equal(p.state.busy.step,'正在启动')
  s.emit({type:'done',ok:true,text:''})
  await p.call('sync',{reload:true})
  assert.match(p.state.turns.at(-1).answer,/已压缩/)
  assert.equal((await p.call('efforts')).data[1].id,'high')
  await p.call('set',{name:'effort',value:'high'})
  assert.equal(c.state.lanes['codex:'+c.projects[0]].effort,'high')
  assert.ok((await p.call('set',{name:'effort',value:'--x'})).error)
  await p.call('set',{name:'model',value:'fast'})
  assert.equal(c.state.lanes['codex:'+c.projects[0]].effort,undefined,'levels belong to a model')
  await p.call('new')
  await p.call('sync')
  assert.equal(p.state.usage,null)
})
test('the file browser stays inside the projects',async t=>{
  const c=await start(t),p=await c.phone(await c.pair()),dir=c.projects[0]
  mkdirSync(join(dir,'sub'))
  writeFileSync(join(dir,'.env'),'secret')
  symlinkSync('/etc',join(dir,'out'))
  symlinkSync('/nowhere',join(dir,'broken'))
  const top=(await p.call('files',{path:''})).data
  assert.deepEqual(top.entries.map(e=>e.name),['out','sub','plot.png'])
  assert.equal(top.up,null)
  assert.equal((await p.call('files',{path:join(dir,'sub')})).data.up,dir)
  assert.equal((await p.call('files',{path:join(dir,'sub')})).data.root,dir)
  for (const path of ['..','/etc','out',c.root,'missing','plot.png']) assert.match((await p.call('files',{path})).error,/允许的项目/,path)
})
test('the file browser opens other projects and lists what changed last',async t=>{
  const c=await start(t),p=await c.phone(await c.pair()),[paper,site]=c.projects
  const add=(path,age)=>{mkdirSync(dirname(path),{recursive:true});writeFileSync(path,'x');utimesSync(path,new Date(),new Date(Date.now()-age*1000))}
  add(join(site,'src/deep/new.js'),10)
  add(join(site,'old.txt'),500)
  for (const n of ['node_modules/a/index.js','.git/HEAD','src/paper.aux']) add(join(site,n),0)
  add(join(c.root,'outside/secret.txt'),0)
  symlinkSync(join(c.root,'outside'),join(site,'link'))
  symlinkSync(site,join(site,'src/loop'))
  const r=(await p.call('files',{path:site})).data
  assert.equal(r.root,site)
  assert.deepEqual(r.recent.map(f=>f.path),['src/deep/new.js','old.txt'])
  assert.ok(!r.entries.some(e=>e.name==='node_modules'))
  assert.deepEqual((await p.call('files',{path:join(site,'src')})).data.recent,[],'only for a whole project')
  await p.call('sync')
  assert.equal(p.state.view.dir,paper,'looking does not move the conversation')
  for (let i=0;i<12;i++) add(join(paper,`n${i}.md`),i+1)
  assert.equal((await recent(paper)).length,8)
  assert.ok((await recent(paper,{most:0})).length===0)
})
test('the app opens where it was left',async t=>{
  const c=await start(t),key=await c.pair(),p=await c.phone(key)
  p.view={dir:c.projects[1],agent:'antigravity'}
  await p.call('sync')
  const again=await c.phone(key)
  await again.call('sync')
  assert.deepEqual(again.state.view,{dir:c.projects[1],agent:'antigravity'})
  c.state.appView={dir:'/gone',agent:'codex'}
  const later=await c.phone(key)
  await later.call('sync')
  assert.equal(later.state.view.dir,c.projects[0],'a project that is no longer allowed is not reopened')
})
test('account limits are read into one form',()=>{
  const q=codexQuota({ordinaryUsageAllowed:false,rateLimits:{rateLimitReachedType:'workspace_member_credits_depleted'},
    rateLimitsByLimitId:{codex:{limitName:null,primary:{usedPercent:100,windowDurationMins:300,resetsAt:100},secondary:{usedPercent:22,windowDurationMins:10080,resetsAt:null}}},
    rateLimitResetCredits:{availableCount:1,credits:[{status:'available',expiresAt:200}]}},
    {dailyUsageBuckets:[{startDate:'2020-01-01',tokens:5},{startDate:new Date().toISOString().slice(0,10),tokens:7}]})
  assert.deepEqual(q.groups,[{name:'Codex',windows:[{name:'5 小时',left:0,resets:100000},{name:'每周',left:78,resets:null}]}])
  assert.match(q.notes[0].text,/工作区额度/)
  assert.equal(q.notes[1].until,200000)
  assert.equal(q.week,7)
  assert.deepEqual(codexQuota({rateLimits:{primary:null,secondary:null}}).week,null)
  const a=agyQuota({command:{data:{groups:[{name:'Gemini Models',buckets:[{window:'5h',remaining_fraction:0.204,reset_time:'2026-12-25T20:06:40Z'},{window:'weekly',name:'off'}]}]}}})
  assert.deepEqual(a.groups,[{name:'Gemini 模型',windows:[{name:'5 小时',left:20,resets:Date.parse('2026-12-25T20:06:40Z')}]}])
  assert.throws(()=>agyQuota({}),/没有返回/)
})
test('the app update comes from the computer unchanged',async t=>{
  const dir=mkdtempSync(join(tmpdir(),'connect-release-'))
  t.after(()=>rmSync(dir,{recursive:true}))
  const data=Buffer.alloc(300_000,5),sha256=createHash('sha256').update(data).digest('hex'),notes=[]
  const write=o=>writeFileSync(join(dir,'latest.json'),JSON.stringify({version:'2.3.0',code:9,file:'a.apk',sha256,...o}))
  const find=()=>findRelease(dir,x=>notes.push(x))
  assert.equal(find(),null)
  assert.equal(notes.length,0,'a copy without a package is normal')
  writeFileSync(join(dir,'a.apk'),data)
  for (const bad of [{sha256:'0'.repeat(64)},{file:'../a.apk'},{code:'9'},{version:'<b>'}]) {write(bad);assert.equal(find(),null)}
  assert.equal(notes.length,4)
  write()
  const release=find(),c=await start(t,{release}),p=await c.phone(await c.pair())
  await p.call('sync')
  assert.deepEqual(p.state.release,{version:'2.3.0',code:9,size:data.length,sha256})
  const parts=[]
  for (let offset=0;offset<data.length;offset+=parts.at(-1).length)
    parts.push(Buffer.from((await p.call('apk',{offset,sha256})).data.data,'base64url'))
  assert.deepEqual(Buffer.concat(parts),data)
  assert.ok((await p.call('apk',{offset:0,sha256:'0'.repeat(64)})).error)
  for (const offset of [-1,1.5,data.length,undefined]) assert.ok((await p.call('apk',{offset,sha256})).error)
})
test('the Tailscale check explains what is missing',async()=>{
  const run=(status,serve)=>async(_,args)=>({stdout:JSON.stringify(args[0]==='status'?status:serve)})
  const up={BackendState:'Running',Self:{DNSName:host+'.'}}
  const web=Proxy=>({Web:{[host+':443']:{Handlers:{'/':{Proxy}}}}})
  assert.deepEqual(await findHost(8766,run(up,web('http://127.0.0.1:8766'))),{host})
  assert.match((await findHost(8766,run(up,{}))).problem,/tailscale serve --bg 8766/)
  assert.match((await findHost(8766,run(up,web('http://127.0.0.1:3000')))).problem,/3000/)
  assert.match((await findHost(8766,run(up,{...web('http://127.0.0.1:8766'),AllowFunnel:{[host+':443']:true}}))).problem,/互联网/)
  assert.match((await findHost(8766,run({BackendState:'NeedsLogin'},{}))).problem,/登录/)
  assert.match((await findHost(8766,async()=>{throw Object.assign(Error(),{code:'ENOENT'})})).problem,/安装/)
})
