// Antigravity adapter against a scripted ACP process. No account, no network.
import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdirSync,mkdtempSync,rmSync,writeFileSync,readFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {bringBack,createSession} from '../bridge/wechat/sessions.js'

const fake=String.raw`#!/usr/bin/env node
import {createInterface} from 'node:readline'
import {appendFileSync} from 'node:fs'
const out=m=>process.stdout.write(JSON.stringify({jsonrpc:'2.0',...m})+'\n')
const update=(u,sessionId='s1')=>out({method:'session/update',params:{sessionId,update:u}})
const say=text=>update({sessionUpdate:'agent_message_chunk',content:{type:'text',text}})
let turn
const options=[{optionId:'a1',kind:'allow_once',name:'Allow'},{optionId:'a9',kind:'allow_always',name:'Always'},{optionId:'r1',kind:'reject_once',name:'Reject'}]
createInterface({input:process.stdin}).on('line',line=>{
  appendFileSync(process.env.FAKE_LOG,line+'\n')
  const m=JSON.parse(line)
  if (m.method==='initialize') out({id:String(m.id),result:{}})
  else if (m.method==='session/new') out({id:m.id,result:{sessionId:'s1',models:{availableModels:[{modelId:'m1'}]}}})
  else if (m.method==='session/set_mode' && m.params.modeId==='plan') out({id:m.id,error:{code:-32603,message:'no such mode'}})
  else if (m.method==='session/load') {
    const user=text=>update({sessionUpdate:'user_message_chunk',content:{type:'text',text}},m.params.sessionId)
    const bot=text=>update({sessionUpdate:'agent_message_chunk',content:{type:'text',text}},m.params.sessionId)
    user('first\n\n<connect-instructions>\nsecret notes\n</connect-instructions>')
    bot('looking')
    update({sessionUpdate:'tool_call',toolCallId:'x'},m.params.sessionId)
    bot('found ');bot('it')
    user('second\n\n（文件已保存到本机，请按需读取）\n/a/1.png\n/a/2.png')
    bot('nice')
    out({id:m.id,result:{}})
  }
  else if (m.method==='session/prompt') {
    turn=m.id
    const text=m.params.prompt[0].text
    if (text.startsWith('run')) {
      say('let me check')
      update({sessionUpdate:'tool_call',toolCallId:'t1',kind:'execute',title:'Run command',rawInput:{CommandLine:'rm -rf build',Cwd:'/p'}})
      out({id:'other',method:'session/request_permission',params:{sessionId:'child',toolCall:{},options}})
      out({id:'p1',method:'session/request_permission',params:{sessionId:'s1',toolCall:{toolCallId:'t1'},options}})
    } else if (text.startsWith('pick')) out({id:'q1',method:'session/request_permission',params:{sessionId:'s1',toolCall:{title:'Which?'},
      options:[{optionId:'x',kind:'allow_once',name:'Red'},{optionId:'y',kind:'allow_once',name:'Blue'}]}})
    else if (text.startsWith('crash')) process.exit(3)
    else {say('done');out({id:m.id,result:{stopReason:'end_turn'}})}
  } else if (m.method==='session/cancel') setTimeout(()=>out({id:turn,result:{stopReason:'cancelled'}}),20)
  else if (m.id==='p1' || m.id==='q1') {
    if (m.result.outcome.outcome==='selected') {say('chose '+m.result.outcome.optionId);out({id:turn,result:{stopReason:'end_turn'}})}
  } else if (m.method) out({id:m.id,result:{}})
})
`
async function open(t,mode='default') {
  const dir=mkdtempSync(join(tmpdir(),'connect-acp-'))
  const bin=join(dir,'agy.mjs'),log=join(dir,'log')
  writeFileSync(bin,fake,{mode:0o700})
  const events=[]
  const session=createSession('antigravity',{bin,cwd:dir,inbox:dir,mode,env:{...process.env,FAKE_LOG:log},emit:e=>events.push(e)})
  t.after(()=>{session.close();rmSync(dir,{recursive:true,force:true})})
  const until=async type=>{
    for (let i=0;i<400;i++) {
      const at=events.findIndex(e=>e.type===type)
      if (at>=0) return events.splice(at,1)[0]
      await new Promise(r=>setTimeout(r,10))
    }
    assert.fail(`no ${type} in ${JSON.stringify(events)}`)
  }
  const received=async id=>{
    for (let i=0;i<200;i++) {
      const m=readFileSync(log,'utf8').split('\n').slice(0,-1).map(l=>JSON.parse(l)).find(m=>m.id===id)
      if (m) return m
      await new Promise(r=>setTimeout(r,10))
    }
    assert.fail('no reply to '+id)
  }
  return {session,until,events,received,sent:()=>readFileSync(log,'utf8').trim().split('\n').map(l=>JSON.parse(l))}
}
test('permission shows the command and grants only once',async t=>{
  const {session,until,sent,received}=await open(t)
  session.send('run it')
  let r=await until('request')
  assert.match(r.detail,/rm -rf build\n# 目录 \/p/)
  assert.equal((await received('other')).result.outcome.outcome,'cancelled','other sessions are never approved')
  r.answer({allow:true})
  assert.equal((await until('done')).text,'chose a1','commentary before the tool call is dropped')
  session.send('run again')
  r=await until('request')
  r.answer({allow:false})
  assert.equal((await until('done')).text,'chose r1')
  const prompts=sent().filter(m=>m.method==='session/prompt').map(m=>m.params.prompt[0].text)
  assert.ok(prompts[0].includes('[[send:') && !prompts[1].includes('[[send:'),'instructions sent once')
})
test('choices need a listed option',async t=>{
  const {session,until}=await open(t)
  session.send('pick')
  const r=await until('request')
  assert.deepEqual(r.questions[0].options.map(o=>o.label),['Red','Blue'])
  r.answer({allow:true,answers:{choice:['Blue']}})
  assert.equal((await until('done')).text,'chose y')
})
test('stop cancels an open permission request',async t=>{
  const {session,until,received}=await open(t)
  session.send('run it')
  await until('request')
  await session.interrupt()
  assert.equal((await until('done')).interrupted,true)
  assert.equal((await received('p1')).result.outcome.outcome,'cancelled')
})
test('an unavailable mode fails the turn, and a crash is reported',async t=>{
  let s=await open(t,'plan')
  s.session.send('hello')
  const done=await s.until('done')
  assert.equal(done.ok,false)
  assert.match(done.text,/no such mode/)
  assert.ok(!s.sent().some(m=>m.method==='session/prompt'))
  s=await open(t)
  s.session.send('crash')
  assert.equal((await s.until('exit')).active,true)
})
test('history is replayed in a separate process without added notes',async t=>{
  const {session,sent}=await open(t)
  assert.deepEqual(await session.history('old',5),[{user:'first',answer:'found it'},{user:'second\n[附 2 个文件]',answer:'nice'}])
  assert.equal((await session.history('old',1)).length,1)
  assert.equal(session.child,undefined)
  assert.ok(!sent().some(m=>m.method==='session/prompt'))
})
test('conversations in use come back from the desktop store once',async t=>{
  const home=mkdtempSync(join(tmpdir(),'connect-back-'))
  t.after(()=>rmSync(home,{recursive:true,force:true}))
  const [from,to]=['antigravity','antigravity-cli'].map(d=>join(home,'.gemini',d))
  mkdirSync(join(from,'brain','c1'),{recursive:true})
  for (const d of [from,to]) mkdirSync(join(d,'conversations'),{recursive:true})
  writeFileSync(join(from,'brain','c1','note.md'),'note')
  const {DatabaseSync}=await import('node:sqlite')
  const db=new DatabaseSync(join(from,'conversations','c1.db'))
  db.exec("pragma journal_mode=wal; create table t(x); insert into t values('kept')")
  await bringBack(['c1','missing','../c1'],home)
  db.close()
  const copy=new DatabaseSync(join(to,'conversations','c1.db'))
  assert.equal(copy.prepare('select x from t').get().x,'kept','includes what is still in the write-ahead log')
  copy.close()
  assert.equal(readFileSync(join(to,'brain','c1','note.md'),'utf8'),'note')
})
