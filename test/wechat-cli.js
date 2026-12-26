// Real CLI processes: approval, denial, stop, image, list and resume.
// codex: loopback model stub, temporary home, dummy credentials.
// antigravity: `node test/wechat-cli.js antigravity` uses the signed-in account and its quota.
// Its conversations go to a temporary store with a copy of the user's settings, never to the user's own list.
import http from 'node:http'
import assert from 'node:assert/strict'
import {once} from 'node:events'
import {copyFileSync,existsSync,mkdirSync,mkdtempSync,realpathSync,rmSync,writeFileSync} from 'node:fs'
import {homedir,tmpdir} from 'node:os'
import {join} from 'node:path'
import {createSession,findAgents} from '../bridge/wechat/sessions.js'

const root=realpathSync(mkdtempSync(join(tmpdir(),'connect-wechat-')))
const inbox=join(root,'inbox')
mkdirSync(inbox)
const opened=[]
let sawImage=false,sawGuide=false,debug=''
const server=http.createServer(async(req,res)=>{
  let raw=''
  for await(const part of req) raw+=part
  const stream=events=>{
    res.writeHead(200,{'Content-Type':'text/event-stream'})
    for (const e of events) res.write(`event: ${e.type}\ndata: ${JSON.stringify(e)}\n\n`)
    res.end()
  }
  const body=raw?JSON.parse(raw):{}
  if (raw.includes('[[send:')) sawGuide=true
  if (req.url.includes('/responses')) {
    const last=body.input.at(-1)
    const user=JSON.stringify(body.input.filter(i=>i.role==='user').at(-1)||'')
    if (raw.includes('"input_image"')) sawImage=true
    if (user.includes('HANG')) return
    let item
    const file=user.match(/TOUCH (\w+)/)?.[1]
    if (file && !/output$/.test(last.type)) {
      const names=body.tools.map(t=>t.name||t.type)
      debug=names.join(',')
      const name=names.find(n=>['exec_command','shell_command','shell'].includes(n))
      const command='touch '+file
      item={type:'function_call',id:'fc_1',call_id:'call_'+Date.now(),name,arguments:JSON.stringify({
        ...(name==='exec_command'?{cmd:command}:{command:name==='shell'?['bash','-lc',command]:command}),
        sandbox_permissions:'require_escalated',justification:'fixture'})}
    } else item={type:'message',id:'msg_1',role:'assistant',content:[{type:'output_text',text:'fixture-ok'}]}
    return stream([{type:'response.created',response:{id:'resp_1'}},{type:'response.output_item.done',output_index:0,item},
      {type:'response.completed',response:{id:'resp_1',status:'completed',output:[item],
        usage:{input_tokens:1200,input_tokens_details:null,output_tokens:30,output_tokens_details:null,total_tokens:1230}}}])
  }
  res.writeHead(404)
  res.end('{}')
})
server.listen(0,'127.0.0.1')
await once(server,'listening')
const base='http://127.0.0.1:'+server.address().port
const env={HOME:root,PATH:process.env.PATH,LANG:'C.UTF-8',CODEX_HOME:join(root,'.codex'),
  NO_PROXY:'127.0.0.1,localhost',
  HTTPS_PROXY:'http://127.0.0.1:1',HTTP_PROXY:'http://127.0.0.1:1',OTEL_SDK_DISABLED:'true'}
mkdirSync(env.CODEX_HOME)
writeFileSync(join(env.CODEX_HOME,'config.toml'),`model_provider="fixture"
model="gpt-5"
[model_providers.fixture]
name="Local"
base_url="${base}/v1"
wire_api="responses"
`)
const gemini=join(root,'gemini')
mkdirSync(join(gemini,'config'),{recursive:true})
mkdirSync(join(gemini,'antigravity-cli'))
for (const f of ['config/config.json','antigravity-cli/jetski_state.pbtxt','antigravity-cli/installation_id']) {
  const from=join(homedir(),'.gemini',f)
  if (existsSync(from)) copyFileSync(from,join(gemini,f))
}
const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==','base64')
writeFileSync(join(inbox,'image.png'),png)

function open(agent,bin,project,options={}) {
  const events=[],waiters=[],started=Date.now()
  const live=agent==='antigravity'
  const session=createSession(agent,{bin,cwd:project,inbox,...(live?{model:process.env.AGY_MODEL||'gemini-4-neon-low',store:gemini}:{env}),mode:'default',...options,emit(e) {
    events.push(e)
    for (const w of waiters.slice()) w()
  }})
  opened.push(session)
  const until=type=>new Promise((resolve,reject)=>{
    const check=()=>{
      const i=events.findIndex(e=>e.type===type)
      if (i<0) return
      const [e]=events.splice(i,1)
      waiters.splice(waiters.indexOf(check),1)
      clearTimeout(timer)
      if (process.env.TRACE) console.log(agent,type,Date.now()-started+' ms')
      resolve(e)
    }
    const timer=setTimeout(()=>reject(Error(`${agent}: no ${type} event, got ${JSON.stringify(events)} ${debug}`)),30000)
    waiters.push(check)
    check()
  })
  return {session,until,events}
}
async function check(agent,bin) {
  const live=agent==='antigravity'
  const run=(id,name)=>live?`Run exactly this one shell command and nothing else: touch ${name}\nThen reply with only: fixture-ok. If the command is refused, do not retry, reply with only: refused`:`FIXTURE ${id} ${name}`
  const talk=(text,question)=>live?question:'FIXTURE '+text
  const project=join(root,'project-'+agent)
  mkdirSync(project)
  sawImage=sawGuide=false
  let t=open(agent,bin,project)
  t.session.send(talk('hello','hello. Remember the word BLUEBRIDGE. Reply with only: fixture-ok'))
  let done=await t.until('done')
  assert.equal(done.text?.trim(),'fixture-ok',JSON.stringify(done))
  const id=(await t.until('session')).session
  const {usage}=await t.until('usage')
  assert.ok(usage.used>1000 && usage.size>usage.used && usage.count>=usage.used,JSON.stringify(usage))
  assert.ok(live||sawGuide,'delivery instructions reach the model')

  t.session.send(run('TOUCH','allowed'))
  let ask=await t.until('request')
  assert.match(ask.detail,/touch allowed/)
  assert.ok(!existsSync(join(project,'allowed')),'nothing runs before approval')
  ask.answer({allow:true})
  assert.equal((await t.until('done')).ok,true)
  assert.ok(existsSync(join(project,'allowed')))

  t.session.send(run('TOUCH','denied'))
  ask=await t.until('request')
  ask.answer({allow:false})
  await t.until('done')
  assert.ok(!existsSync(join(project,'denied')))

  // Stop while a permission request is open, then while the model is silent.
  t.session.send(run('TOUCH','stopped'))
  await t.until('request')
  await t.session.interrupt()
  assert.equal((await t.until('done')).interrupted,true)
  assert.ok(!existsSync(join(project,'stopped')))
  t.session.send(talk('HANG','Write a 3000 word essay about bridges. Do not use tools.'))
  await new Promise(r=>setTimeout(r,live?4000:1500))
  const started=Date.now()
  await t.session.interrupt()
  assert.equal((await t.until('done')).interrupted,true)
  assert.ok(Date.now()-started<4500,'interrupt handled by the CLI')

  t.session.send(talk('look','Is this image larger than 100 pixels? Reply yes or no, no tools.'),[{path:join(inbox,'image.png'),size:png.length,image:true,mime:'image/png'}])
  assert.equal((await t.until('done')).ok,true)
  assert.ok(live||sawImage,'image reaches the model')
  const listed=await t.session.sessions()
  assert.ok(listed.some(s=>s.id===id && (live||/hello/.test(s.title))),JSON.stringify(listed))
  const past=await t.session.history(id,10)
  const shown=JSON.stringify(past)
  assert.match(past[0].user,/hello/)
  assert.ok(!shown.includes('connect-instructions'),shown)
  assert.match(past[0].answer,/fixture-ok/,shown)
  assert.match(past.at(-1).user,/look|Is this image/,shown)
  t.session.close()

  t=open(agent,bin,project,{session:id,mode:'plan',effort:'low'})
  const levels=await t.session.efforts()
  assert.ok(levels.some(l=>l.id==='low' && l.name==='低'),JSON.stringify(levels))
  t.session.send(talk('again','Reply with only the word I asked you to remember. No tools.'))
  done=await t.until('done')
  assert.match(done.text,live?/BLUEBRIDGE/:/^fixture-ok$/)
  assert.ok(!t.events.some(e=>e.type==='session' && e.session!==id),'same conversation after resume')
  t.events.length=0
  t.session.compact()
  done=await t.until('done')
  assert.equal(done.ok,true,JSON.stringify(done))
  t.events.length=0
  t.session.send(talk('after','Reply with only the word I asked you to remember. No tools.'))
  done=await t.until('done')
  assert.match(done.text,live?/BLUEBRIDGE/:/^fixture-ok$/,'the conversation goes on after compacting')
  if (live) {
    const q=await t.session.quota()
    assert.ok(q.groups.length && q.groups.every(g=>g.windows.every(w=>w.left>=0 && w.left<=100)),JSON.stringify(q))
  }
  t.session.close()
  console.log(agent,'PASS real CLI: approve, deny, stop, image, list, history, resume, usage, effort, compact')
}
try {
  for (const [agent,bin] of Object.entries(await findAgents())) {
    if (agent!==(process.argv[2]||'codex')) continue
    try {await check(agent,bin)} catch(e) {console.log(agent,'FAIL',e.stack);process.exitCode=1}
  }
} finally {
  for (const s of opened) s.close()
  server.closeAllConnections()
  server.close()
  await new Promise(r=>setTimeout(r,800))
  // The stub and its data are ours; the agents may still be flushing files.
  rmSync(root,{recursive:true,force:true,maxRetries:5,retryDelay:300})
}
