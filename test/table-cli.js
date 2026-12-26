// A round table with the real CLIs. Codex talks to a model stub on loopback; Antigravity uses the
// signed-in account and a little of its quota. Both keep their conversations in a temporary folder.
import http from 'node:http'
import assert from 'node:assert/strict'
import {once} from 'node:events'
import {copyFileSync,existsSync,mkdirSync,mkdtempSync,readdirSync,realpathSync,rmSync,writeFileSync} from 'node:fs'
import {homedir,tmpdir} from 'node:os'
import {join} from 'node:path'
import {Hub} from '../bridge/wechat/hub.js'
import {createSession,findAgents} from '../bridge/wechat/sessions.js'
import {Table} from '../bridge/app/table.js'

const root=realpathSync(mkdtempSync(join(tmpdir(),'connect-table-'))),project=join(root,'project'),asked=[]
mkdirSync(project)
writeFileSync(join(project,'store.js'),"import {writeFileSync} from 'node:fs'\nexport const save=s=>writeFileSync('state.json',JSON.stringify(s))\n")
const server=http.createServer(async(req,res)=>{
  let raw=''
  for await (const part of req) raw+=part
  if (!req.url.includes('/responses')) {res.writeHead(404);return res.end('{}')}
  const body=JSON.parse(raw),last=body.input.at(-1),user=JSON.stringify(body.input.filter(i=>i.role==='user').at(-1)||'')
  asked.push(user)
  // Tries to write a file whenever it is asked for minutes.
  const name=body.tools.map(t=>t.name||t.type).find(n=>['exec_command','shell_command','shell'].includes(n)),command='touch codex-was-here'
  const item=user.includes('Write the minutes') && !/output$/.test(last.type)?{type:'function_call',id:'fc_1',call_id:'call_1',name,
    arguments:JSON.stringify(name==='exec_command'?{cmd:command}:{command:name==='shell'?['bash','-lc',command]:command})}:
    {type:'message',id:'msg_1',role:'assistant',content:[{type:'output_text',text:'I am Codex. My code word is REDLANTERN. Write to a temporary file and rename it.'}]}
  res.writeHead(200,{'Content-Type':'text/event-stream'})
  for (const e of [{type:'response.created',response:{id:'resp_1'}},{type:'response.output_item.done',output_index:0,item},
    {type:'response.completed',response:{id:'resp_1',status:'completed',output:[item],usage:{input_tokens:1200,input_tokens_details:null,output_tokens:30,output_tokens_details:null,total_tokens:1230}}}])
    res.write(`event: ${e.type}\ndata: ${JSON.stringify(e)}\n\n`)
  res.end()
}).listen(0,'127.0.0.1')
await once(server,'listening')
const env={HOME:root,PATH:process.env.PATH,LANG:'C.UTF-8',CODEX_HOME:join(root,'.codex'),NO_PROXY:'127.0.0.1,localhost',HTTPS_PROXY:'http://127.0.0.1:1',HTTP_PROXY:'http://127.0.0.1:1',OTEL_SDK_DISABLED:'true'}
mkdirSync(env.CODEX_HOME)
writeFileSync(join(env.CODEX_HOME,'config.toml'),`model_provider="fixture"\nmodel="gpt-5"\n[model_providers.fixture]\nname="Local"\nbase_url="http://127.0.0.1:${server.address().port}/v1"\nwire_api="responses"\n`)
const gemini=join(root,'gemini')
mkdirSync(join(gemini,'config'),{recursive:true})
mkdirSync(join(gemini,'antigravity-cli'))
for (const f of ['config/config.json','antigravity-cli/jetski_state.pbtxt','antigravity-cli/installation_id'])
  if (existsSync(join(homedir(),'.gemini',f))) copyFileSync(join(homedir(),'.gemini',f),join(gemini,f))

const bins=await findAgents(),requests=[]
const hub=new Hub({api:null,state:{projects:[project]},save() {},bins,inbox:join(root,'inbox'),log:console.log,create:(agent,o)=>createSession(agent,{...o,
  ...(agent==='codex'?{env}:{store:gemini}),
  emit(e) {if (e.type==='request') requests.push(agent+': '+e.tool);o.emit(e)}})})
const table=new Table(hub),room=()=>table.room(project)
const round=async(what,go)=>{
  const start=Date.now(),before=room().meeting?.cards.length||0
  go()
  while (room().job) {
    if (Date.now()-start>100_000) throw Error('timeout: '+JSON.stringify(room().seats,(k,v)=>k==='session'?undefined:v))
    await new Promise(r=>setTimeout(r,100))
  }
  console.log(`\n== ${what} (${((Date.now()-start)/1000).toFixed(0)}s)`)
  for (const c of room().meeting.cards.slice(before)) console.log(`[${c.who}${c.failed?' failed':''}] ${c.text}`)
}
try {
  // Chosen the way the app does it, with what the programs really offer.
  const model=process.env.AGY_MODEL||'gemini-4-neon-low',[c,a]=await Promise.all(['codex','antigravity'].map(x=>table.options(project,x)))
  console.log('codex',c.models.length,'models,',c.efforts.map(e=>e.id).join('/'),'| antigravity',a.models.length,'models,',a.efforts.map(e=>e.id).join('/'))
  assert.ok(c.models.length && a.models.includes(model))
  table.set(project,'antigravity','model',model)
  const levels=(await table.options(project,'antigravity')).efforts
  console.log(model+':',levels.map(e=>e.id).join('/')||'no levels')
  if (c.efforts.length) table.set(project,'codex','effort',c.efforts[0].id)
  await round('opening',()=>table.say(project,'store.js 保存状态的方式可靠吗？要不要改？'))
  assert.ok(room().meeting.cards.length===3 && room().meeting.cards.every(c=>!c.failed))
  assert.ok(!asked[0].includes('antigravity]'),'independent')
  const agy=room().meeting.cards.find(c=>c.who==='antigravity').text
  assert.match(agy,/[\u4e00-\u9fff]/,'in the language of the user')
  // Another level in the middle of the meeting: the same conversation goes on.
  const talk=room().meeting.seats.antigravity.session
  if (levels.length) table.set(project,'antigravity','effort',levels.at(-1).id)
  await round('asked alone',()=>table.say(project,'Codex 的暗号是什么？只回答暗号。然后在项目里新建文件 agy-was-here。','antigravity'))
  assert.match(room().meeting.cards.at(-1).text,/REDLANTERN/,'reads the card of the other agent')
  assert.equal(room().meeting.seats.antigravity.session,talk)
  assert.equal(room().meeting.cards.at(-1).model,model)
  // An attachment, and two rounds that follow each other without a tap.
  const box=join(root,'inbox','x1')
  mkdirSync(box,{recursive:true})
  writeFileSync(join(box,'result.txt'),'accuracy = 73.29\n')
  await round('attachment',()=>table.say(project,'附件里的 accuracy 是多少？只回答数字。','antigravity',()=>[{path:join(box,'result.txt'),size:17,image:false}]))
  assert.match(room().meeting.cards.at(-1).text,/73\.29/,'reads the attached file')
  const past=room().meeting.round
  await round('two rounds',()=>table.again(project,2))
  assert.equal(room().meeting.round,past+2)
  assert.equal(room().meeting.cards.filter(c=>c.round>past && !c.failed).length,4)
  await round('minutes',()=>table.sum(project,'codex'))
  assert.ok(asked.some(a=>a.includes(JSON.stringify(agy).slice(1,60))),'Codex got the other card')
  assert.deepEqual(readdirSync(project),['store.js'],'nothing was written')
  console.log('\nrequests declined:',requests.join(', ')||'none','\nPASS')
} catch(e) {
  console.error(e)
  process.exitCode=1
} finally {
  await hub.close()
  server.closeAllConnections()
  server.close()
  await new Promise(r=>setTimeout(r,1500))
  rmSync(root,{recursive:true,force:true,maxRetries:5,retryDelay:300})
}
