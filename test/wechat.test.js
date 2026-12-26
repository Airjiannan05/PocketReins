import test from 'node:test'
import assert from 'node:assert/strict'
import http from 'node:http'
import {once} from 'node:events'
import {mkdirSync,mkdtempSync,readFileSync,realpathSync,rmSync,symlinkSync,writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {basename,join} from 'node:path'
import {spawn} from 'node:child_process'
import {fileURLToPath} from 'node:url'
import {storage} from '../bridge/storage.js'
import {Ilink,bodyOf,chunks,decrypt,encrypt,login,mediaKey,padded,trusted} from '../bridge/wechat/ilink.js'
import {Hub,poll} from '../bridge/wechat/hub.js'
import {proxyAgent} from '../bridge/proxy.js'

const owner='me@im.wechat'
const tick=(ms=15)=>new Promise(r=>setTimeout(r,ms))
async function until(check) {
  for (let i=0;i<300;i++) {
    const v=check()
    if (v) return v
    await tick(10)
  }
  assert.fail('condition not reached: '+check)
}

// Loopback gateway that speaks the ilink HTTP protocol, including the encrypted CDN.
async function gateway(t) {
  const g={inbox:[],sent:[],blobs:{},auth:[],typing:[],refuse:false,status:[],cursors:[],serial:0}
  const server=http.createServer(async(req,res)=>{
    const parts=[]
    for await(const p of req) parts.push(p)
    const raw=Buffer.concat(parts),url=new URL(req.url,g.base)
    const reply=v=>res.end(typeof v==='string'?v:JSON.stringify(v))
    if (url.pathname==='/c2c/upload') {
      const id='blob'+(++g.serial)
      g.blobs[id]=raw
      res.setHeader('x-encrypted-param',id)
      return reply('')
    }
    if (url.pathname==='/c2c/download') return res.end(g.blobs[url.searchParams.get('encrypted_query_param')])
    const name=url.pathname.split('/').pop()
    if (name==='get_bot_qrcode') return reply({qrcode:'qr'+(++g.serial),qrcode_img_content:'https://weixin.example/qr'})
    if (name==='get_qrcode_status') {
      g.query=url.search
      return reply(g.status.shift()||{status:'wait'})
    }
    const body=JSON.parse(raw)
    g.auth.push(req.headers.authorization)
    if (name==='getupdates') {
      g.cursors.push(body.get_updates_buf)
      if (g.batch) {const b=g.batch;g.batch=null;return reply(b)}
      return void setTimeout(()=>reply({ret:0,msgs:[]}),20)
    }
    if (name==='sendmessage') {
      if (g.refuse) return reply({ret:-2,errmsg:'prepare failed'})
      g.sent.push(body.msg)
      return reply('{"message_id":9007199254740993123}')
    }
    if (name==='getconfig') return reply({ret:0,typing_ticket:'ticket'})
    if (name==='sendtyping') {g.typing.push(body.status);return reply({})}
    if (name==='getuploadurl') {g.grant=body;return reply({upload_param:'grant'})}
    res.writeHead(404)
    res.end()
  })
  server.listen(0,'127.0.0.1')
  await once(server,'listening')
  g.base='http://127.0.0.1:'+server.address().port
  g.api=new Ilink({token:'secret-token',base:g.base,cdn:g.base+'/c2c'})
  g.texts=()=>g.sent.map(m=>m.item_list[0].text_item?.text)
  t.after(()=>{server.closeAllConnections();server.close()})
  return g
}
async function setup(t,options={}) {
  const root=realpathSync(mkdtempSync(join(tmpdir(),'connect-hub-')))
  // Keep the project outside the temp directory rule by pointing TMPDIR elsewhere.
  const old=process.env.TMPDIR
  process.env.TMPDIR=join(root,'tmp')
  const [a,b]=['alpha','beta'].map(n=>{mkdirSync(join(root,n));return join(root,n)})
  mkdirSync(join(a,'sub'))
  mkdirSync(join(root,'tmp'))
  writeFileSync(join(root,'secret.txt'),'secret')
  const g=await gateway(t)
  const state={projects:[a,b],owner,context:'ctx0',welcomed:true,...options.state}
  const sessions=[]
  let saves=0
  const hub=new Hub({api:g.api,state,save:()=>saves++,bins:{codex:'x',antigravity:'y'},inbox:join(root,'inbox'),attachWait:40,retry:1,
    create(agent,o) {
      const s={agent,...o,sent:[],closed:false,
        send(text,files) {this.sent.push({text,files});this.emit({type:'session',session:o.session||agent+'-new'})},
        async interrupt() {this.emit({type:'done',interrupted:true})},
        close() {this.closed=true},
        async sessions() {return [{id:'11111111-aaaa',title:'first',time:Date.now()},{id:'22222222-bbbb',title:'second',time:Date.now()-7200_000}]},
        async history(id,n) {
          if (options.broken) throw Error('unavailable')
          return Array.from({length:Math.min(n,4)},(_,i)=>({user:'问题'+i+' 在 '+id.slice(0,4),answer:'x'.repeat(600)+'\n[[send:/a/plot.png]]'}))
        },
        async models() {return ['m1','m2']}}
      sessions.push(s)
      return s
    }})
  let id=0
  const say=(text,extra={})=>hub.receive({message_type:1,from_user_id:owner,message_id:++id,create_time_ms:Date.now(),context_token:'ctx'+id,
    item_list:[{type:1,text_item:{text}}],...extra})
  const last=async()=>{await tick();await hub.outbox;return g.texts().at(-1)}
  t.after(async()=>{
    await hub.close()
    if (old===undefined) delete process.env.TMPDIR
    else process.env.TMPDIR=old
    rmSync(root,{recursive:true,force:true})
  })
  return {root,a,b,g,state,hub,say,last,sessions,saves:()=>saves}
}
const media=(g,data,name)=>{
  const key=Buffer.from('00112233445566778899aabbccddeeff','hex')
  g.blobs[name]=encrypt(data,key)
  return {encrypt_query_param:name,aes_key:Buffer.from(key.toString('hex')).toString('base64')}
}

test('gateway hosts, media crypto and message parsing',()=>{
  assert.throws(()=>trusted('https://weixin.qq.com.evil.test/'))
  assert.throws(()=>trusted('http://ilinkai.weixin.qq.com/'))
  trusted('https://ilinkai.weixin.qq.com/')
  const key=Buffer.alloc(16,7)
  for (const n of [0,1,15,16,17]) {
    const data=Buffer.alloc(n,3),box=encrypt(data,key)
    assert.equal(box.length,padded(n))
    assert.deepEqual(decrypt(box,key),data)
  }
  assert.deepEqual(mediaKey(key.toString('base64')),key)
  assert.deepEqual(mediaKey(Buffer.from(key.toString('hex')).toString('base64')),key)
  assert.equal(bodyOf([{type:1,text_item:{text:' '}},{type:3,voice_item:{text:'语音内容'}}]),'语音内容')
  assert.equal(bodyOf([{type:1,text_item:{text:'改这里'},ref_msg:{message_item:{type:1,text_item:{text:'旧消息'}}}}]),'[引用: 旧消息]\n改这里')
})
test('long replies split without losing text or code fences',()=>{
  const code='说明\n```js\n'+Array.from({length:400},(_,i)=>`const value${i}=${i}`).join('\n')+'\n```\n结尾'
  const parts=chunks(code)
  assert.ok(parts.length>1)
  for (const p of parts) {
    assert.ok(p.length<=3800)
    assert.equal(p.split('```').length%2,1,'balanced fences')
  }
  for (let i=0;i<400;i++) assert.ok(parts.some(p=>p.includes(`const value${i}=${i}`)))
  const long='字'.repeat(9000)
  assert.equal(chunks(long).join(''),long)
  assert.deepEqual(chunks('  \n'),[])
})
test('proxy settings never fall back to a direct connection',()=>{
  assert.equal(proxyAgent({}),undefined)
  assert.ok(proxyAgent({HTTPS_PROXY:'http://127.0.0.1:7890'}))
  assert.throws(()=>proxyAgent({CONNECT_REQUIRE_PROXY:'1'}))
  assert.throws(()=>proxyAgent({HTTPS_PROXY:'http://proxy.example:80'}))
})
test('QR login handles verification digits, expiry and incomplete accounts',async t=>{
  const g=await gateway(t)
  const shown=[],asked=[]
  const run=()=>login({base:g.base,wait:()=>tick(1),show:u=>shown.push(u),ask:async q=>{asked.push(q);return '42'}})
  const good={status:'confirmed',bot_token:'tok',ilink_bot_id:'bot',ilink_user_id:owner,baseurl:g.base+'/'}
  g.status=[{status:'wait'},{status:'expired'},{status:'need_verifycode'},{status:'scaned'},good]
  assert.deepEqual(await run(),{token:'tok',bot:'bot',owner,base:g.base})
  assert.equal(shown.length,2)
  assert.equal(asked.length,1)
  g.status=[{...good,ilink_user_id:''}]
  await assert.rejects(run(),/不完整/)
  g.status=[{...good,baseurl:'https://evil.test'}]
  await assert.rejects(run(),/非微信域名/)
  g.status=[{status:'scaned_but_redirect',redirect_host:'evil.test'}]
  await assert.rejects(run(),/非微信域名/)
})
test('only the owner is obeyed and repeats run once',async t=>{
  const {hub,say,sessions,g}=await setup(t)
  await say('hi',{from_user_id:'other@im.wechat'})
  await say('hi',{group_id:'room'})
  await say('hi',{message_type:2})
  assert.equal(sessions.length,0)
  const m={message_type:1,from_user_id:owner,message_id:'9007199254740993123',create_time_ms:Date.now(),context_token:'c',item_list:[{type:1,text_item:{text:'run'}}]}
  await hub.receive(m)
  await hub.receive(m)
  assert.equal(sessions[0].sent.length,1)
  assert.equal(hub.current().queue.length,0)
  sessions[0].emit({type:'done',ok:true,text:'服务在 10.1.2.3'})
  await until(()=>g.sent.length)
  assert.equal(g.sent[0].to_user_id,owner)
  assert.equal(g.sent[0].context_token,'c')
  assert.equal(g.texts()[0],'服务在 [IP 已隐藏]')
  assert.ok(g.auth.every(a=>a==='Bearer secret-token'))
})
test('approvals need an exact answer and never leak across requests',async t=>{
  const {hub,say,last,sessions}=await setup(t)
  const answers=[]
  const ask=(id,extra={})=>sessions[0].emit({type:'request',id,tool:'Bash',detail:'cmd '+id,answer:r=>answers.push([id,r]),...extra})
  await say('go')
  ask(1)
  ask(2)
  assert.match(await last(),/cmd 1/)
  await say('好的，但是先别删')
  assert.match(await last(),/正在等待权限确认/)
  assert.deepEqual(answers,[])
  await say('允许。')
  assert.deepEqual(answers,[[1,{allow:true}]])
  assert.match(await last(),/cmd 2/)
  await say('拒绝')
  assert.deepEqual(answers[1],[2,{allow:false}])
  sessions[0].emit({type:'done',ok:true,text:''})
  assert.match(await last(),/操作被拒绝/)
  await say('go on')
  // A request withdrawn by the agent cannot be approved later. The word becomes a normal message.
  ask(3)
  sessions[0].emit({type:'withdraw',id:3})
  await say('允许')
  assert.equal(answers.length,2)
  assert.equal(hub.current().queue.length,1)
  ask(4)
  await say('允许所有')
  ask(5)
  ask(6,{review:true})
  assert.deepEqual(answers.slice(2).map(a=>a[0]),[4,5])
  await say('/new')
  assert.equal(hub.current().approveAll,false)
  assert.equal(answers.length,4,'a stopped request is not approved')
})
test('questions accept numbers or free text',async t=>{
  const {say,sessions,last}=await setup(t)
  let got
  await say('go')
  sessions[0].emit({type:'request',id:1,tool:'提问',answer:r=>{got=r},questions:[
    {key:'q1',text:'哪个？',options:[{label:'A'},{label:'B'}]},{key:'q2',text:'哪些？',multi:true,options:[{label:'C'},{label:'D'}]},{key:'q3',text:'名称？',options:[]}]})
  assert.match(await last(),/1\. A/)
  await say('2')
  await say('1，2')
  await say('随便 3 个')
  assert.deepEqual(got,{allow:true,answers:{q1:['B'],q2:['C','D'],q3:['随便 3 个']}})
})
test('queue, stop, failure and crash',async t=>{
  const {hub,say,last,sessions}=await setup(t)
  await say('one')
  for (let i=0;i<6;i++) await say('more '+i)
  assert.equal(hub.current().queue.length,5)
  assert.match(await last(),/排队已满/)
  sessions[0].emit({type:'done',ok:true,text:'done one'})
  assert.equal(sessions[0].sent[1].text,'more 0')
  await say('/stop')
  assert.match(await last(),/已停止[\s\S]*4 条/)
  assert.equal(hub.current().busy,null)
  await say('/stop')
  assert.match(await last(),/没有正在执行/)
  await say('two')
  sessions[0].emit({type:'done',ok:false,text:'quota'})
  assert.match(await last(),/执行失败。\nquota/)
  await say('three')
  sessions[0].emit({type:'exit',active:true})
  assert.match(await last(),/意外退出/)
  await say('four')
  assert.equal(sessions[1].session,'codex-new','resumes the same conversation')
})
test('projects run separately and stay inside registered directories',async t=>{
  const {root,a,b,hub,say,last,sessions,state}=await setup(t)
  await say('work in a')
  await say('/dir 2')
  assert.equal(state.dir,b)
  await say('work in b')
  assert.deepEqual(sessions.map(s=>s.cwd),[a,b])
  const answers=[]
  sessions[0].emit({type:'request',id:1,tool:'Bash',detail:'rm',answer:r=>answers.push(r)})
  assert.match(await last(),/^\[alpha · Codex\][\s\S]*\/dir 1/)
  await say('允许')
  assert.equal(answers.length,0,'a reply only answers the current project')
  await say('/dir -')
  assert.match(await last(),/权限请求/)
  await say('允许')
  assert.deepEqual(answers,[{allow:true}])
  await say('/dir sub')
  assert.equal(state.dir,join(a,'sub'))
  for (const bad of [root,'/etc','../..','99']) {
    await say('/dir '+bad)
    assert.match(await last(),/不能切换/)
  }
  symlinkSync(root,join(a,'link'))
  await say('/dir '+join(a,'link'))
  assert.match(await last(),/不能切换/)
  assert.equal(state.dir,join(a,'sub'))
  await say('/agent antigravity')
  await say('hello')
  assert.equal(sessions.at(-1).agent,'antigravity')
  assert.equal(hub.current().config.session,'antigravity-new')
})
test('session, mode and model commands',async t=>{
  const {hub,say,last,sessions,state}=await setup(t)
  await say('/list')
  assert.match(await last(),/2\. second · 2 小时前/)
  await say('/sw 2')
  assert.match(await last(),/已切换到：second/)
  await say('hello')
  assert.equal(sessions.at(-1).session,'22222222-bbbb')
  await say('/mode yolo')
  assert.match(await last(),/当前任务结束后生效[\s\S]*⚠️/)
  assert.equal(sessions.at(-1).closed,false)
  sessions.at(-1).emit({type:'done',ok:true,text:'x'})
  assert.equal(sessions.at(-1).closed,true)
  await say('/model --bad')
  assert.match(await last(),/无效/)
  await say('/model m2')
  await say('next')
  assert.deepEqual([sessions.at(-1).mode,sessions.at(-1).model],['yolo','m2'])
  await say('/s')
  assert.match(await last(),/不明确/)
  await say('/compact now')
  assert.equal(hub.current().queue.at(-1).text,'/compact now')
  await say('/mode toString')
  assert.match(await last(),/没有这个模式/)
  await say('/help')
  assert.match(await last(),/可用命令/)
  assert.ok(state.lanes)
})
test('pictures and files reach the agent with the following text',async t=>{
  const {g,say,sessions,hub}=await setup(t)
  const png=Buffer.concat([Buffer.from([0x89]),Buffer.from('PNG\r\n\x1a\n data')])
  await say('',{item_list:[{type:2,image_item:{media:media(g,png,'pic')}}]})
  await say('',{item_list:[{type:4,file_item:{media:media(g,Buffer.from('doc'),'doc'),file_name:'../../../etc/x.txt'}}]})
  assert.equal(sessions.length,0,'waits for the instruction')
  await say('看看')
  const [{text,files}]=sessions[0].sent
  assert.equal(text,'看看')
  assert.deepEqual(files.map(f=>basename(f.path)),['image.png','x.txt'])
  assert.ok(files.every(f=>f.path.startsWith(hub.inbox)))
  assert.deepEqual(readFileSync(files[0].path),png)
  assert.equal(files[0].image,true)
  sessions[0].emit({type:'done',ok:true,text:'ok'})
  await say('',{item_list:[{type:2,image_item:{media:media(g,png,'pic2')}}]})
  await until(()=>sessions[0].sent.length===2)
  assert.equal(sessions[0].sent[1].files.length,1)
  await say('',{item_list:[{type:2,image_item:{media:{encrypt_query_param:'pic',aes_key:Buffer.alloc(16).toString('base64')}}}]})
  await until(()=>g.texts().some(x=>/图片接收失败/.test(x)))
})
test('files go back only from allowed places',async t=>{
  const {root,a,g,say,sessions,last}=await setup(t)
  writeFileSync(join(a,'plot.png'),'image-bytes')
  writeFileSync(join(a,'report.pdf'),'pdf-bytes')
  symlinkSync(join(root,'secret.txt'),join(a,'innocent.txt'))
  await say('draw')
  sessions[0].emit({type:'done',ok:true,text:`画好了\n[[send:${join(a,'plot.png')}]]\n[[send:${join(a,'innocent.txt')}]]`})
  await until(()=>g.sent.length===2)
  assert.match(g.texts()[0],/^画好了\n\n⚠️ 只能发送项目目录内的文件$/)
  const image=g.sent[1].item_list[0]
  assert.equal(image.type,2)
  assert.deepEqual(decrypt(g.blobs[image.image_item.media.encrypt_query_param],mediaKey(image.image_item.media.aes_key)).toString(),'image-bytes')
  assert.equal(g.grant.rawsize,11)
  await say('/send report.pdf')
  await until(()=>g.sent.length===3)
  assert.equal(g.sent[2].item_list[0].file_item.file_name,'report.pdf')
  await say('/send ../secret.txt')
  assert.match(await last(),/只能发送/)
})
test('refused messages are kept and delivered after the next message',async t=>{
  const {g,say,sessions,state,hub}=await setup(t)
  await say('go')
  g.refuse=true
  sessions[0].emit({type:'done',ok:true,text:'important result'})
  await until(()=>state.held.length===1)
  g.refuse=false
  hub.say('second')
  await until(()=>state.held.length===2)
  assert.equal(g.sent.length,0,'no attempts while refused')
  await say('/status')
  await until(()=>g.sent.length===3)
  assert.deepEqual(g.texts().slice(0,2),['important result','second'])
  assert.equal(state.held.length,0)
})
test('polling keeps its cursor, skips offline messages and survives errors',async t=>{
  const s=await setup(t,{state:{cursor:'c0'}})
  const {g,hub,state,sessions}=s
  const abort=new AbortController(),logs=[]
  const old={message_type:1,from_user_id:owner,message_id:1,create_time_ms:Date.now()-3600_000,context_token:'x',item_list:[{type:1,text_item:{text:'rm everything'}}]}
  g.batch={ret:0,get_updates_buf:'c1',msgs:[old,{...old,message_id:2}]}
  const loop=poll({api:g.api,hub,state,save(){},signal:abort.signal,log:x=>logs.push(x),sleep:()=>tick(1)})
  await until(()=>g.texts().some(x=>/离线时收到的 2 条/.test(x)))
  assert.equal(sessions.length,0)
  assert.equal(state.cursor,'c1')
  g.batch={ret:1,errmsg:'busy'}
  await until(()=>logs.some(l=>/已恢复/.test(l)))
  g.batch={ret:0,get_updates_buf:'c2',msgs:[{...old,message_id:3,create_time_ms:Date.now(),item_list:[{type:1,text_item:{text:'new task'}}]}]}
  await until(()=>sessions.length===1)
  await until(()=>g.cursors.includes('c2'))
  assert.ok(logs.every(l=>!l.includes('secret-token') && !l.includes('new task')))
  abort.abort()
  await loop
})
test('the real entry point connects, answers and shuts down',async t=>{
  const g=await gateway(t)
  const home=realpathSync(mkdtempSync(join(tmpdir(),'connect-main-')))
  t.after(()=>rmSync(home,{recursive:true,force:true}))
  mkdirSync(join(home,'bin'))
  mkdirSync(join(home,'work'))
  writeFileSync(join(home,'bin','agy'),'#!/bin/sh\necho 1.6.4\n',{mode:0o700})
  const store=storage('connect:wechat',false,join(home,'.local','share','connect-pocket'))
  store.state.wechat={token:'secret-token',owner,bot:'b',base:g.base,welcomed:true}
  store.save()
  store.close()
  const entry=fileURLToPath(new URL('../bridge/wechat/main.js',import.meta.url))
  const run=args=>{
    const child=spawn(process.execPath,[entry,...args],{env:{HOME:home,PATH:join(home,'bin')},stdio:['ignore','pipe','pipe']})
    child.output=''
    for (const s of [child.stdout,child.stderr]) s.on('data',b=>child.output+=b)
    return child
  }
  g.batch={ret:0,get_updates_buf:'c1',msgs:[{message_type:1,from_user_id:owner,message_id:1,create_time_ms:Date.now()+60000,context_token:'c',item_list:[{type:1,text_item:{text:'/status'}}]}]}
  const child=run(['--project',join(home,'work')])
  t.after(()=>child.kill('SIGKILL'))
  await until(()=>g.texts().some(x=>/项目：work\nAgent：Antigravity/.test(x)))
  assert.ok(!child.output.includes('secret-token'))
  const second=run([])
  await once(second,'close')
  assert.match(second.output,/已在运行/)
  child.kill('SIGINT')
  const [code]=await once(child,'close')
  assert.equal(code,0)
  const out=run(['--logout'])
  await once(out,'close')
  const after=storage('connect:wechat',false,join(home,'.local','share','connect-pocket'))
  assert.equal(after.state.wechat.token,undefined)
  assert.deepEqual(after.state.wechat.projects,[join(home,'work')])
  after.close()
})
test('history is shown on request and after switching',async t=>{
  const {say,last,hub}=await setup(t)
  await say('/history')
  assert.match(await last(),/还没有对话/)
  await say('/list')
  await say('/switch 2')
  let text=await last()
  assert.match(text,/已切换到：second[\s\S]*最近一轮对话[\s\S]*问题0 在 2222/)
  assert.match(text,/\[文件 plot\.png\]/)
  assert.ok(!text.includes('[[send:'))
  await say('/history')
  text=await last()
  assert.match(text,/最近 3 轮对话/)
  assert.match(text,/…（共 \d+ 字）/)
  await say('/history abc')
  assert.match(await last(),/用法/)
  assert.equal(hub.current().busy,undefined)
})
test('switching still works when history cannot be read',async t=>{
  const {say,last,hub}=await setup(t,{broken:true})
  await say('/list')
  await say('/switch 1')
  assert.match(await last(),/已切换到：first[\s\S]*暂时读不到/)
  assert.equal(hub.current().config.session,'11111111-aaaa')
})
test('the menu appears once by itself and whenever asked',async t=>{
  const {say,last,g,sessions,state}=await setup(t,{state:{welcomed:false}})
  await say('first task')
  assert.match(await last(),/常用命令\n当前：alpha · Codex · default 模式/)
  assert.equal(sessions[0].sent[0].text,'first task','the first message still runs')
  assert.equal(state.welcomed,true)
  sessions[0].emit({type:'done',ok:true,text:'ok'})
  for (const word of ['菜单','/','？','/menu']) {
    await say(word)
    assert.match(await last(),/常用命令/)
  }
  assert.equal(sessions[0].sent.length,1)
  await say('/h')
  assert.match(await last(),/可用命令/)
  await say('again')
  let got
  sessions[0].emit({type:'request',id:1,tool:'提问',questions:[{key:'q',text:'按钮文字？',options:[]}],answer:r=>{got=r}})
  await say('菜单')
  assert.deepEqual(got.answers,{q:['菜单']},'an open question takes the word as its answer')
})
