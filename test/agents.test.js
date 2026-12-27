import test from 'node:test'
import assert from 'node:assert/strict'
import {chmodSync,mkdirSync,mkdtempSync,rmSync,writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {delimiter,join} from 'node:path'
import {findAgents} from '../bridge/wechat/sessions.js'

// Seen after a real start of a computer: the answer took more than ten seconds, and Antigravity was gone from the App.
test('Antigravity is found when it answers slowly, and only skipped when it does not',async t=>{
  const root=mkdtempSync(join(tmpdir(),'connect-agents-')),{PATH,HOME}=process.env,agy=join(root,'agy')
  t.after(()=>{Object.assign(process.env,{PATH,HOME});rmSync(root,{recursive:true})})
  mkdirSync(join(root,'home'))
  process.env.HOME=join(root,'home')
  process.env.PATH=root+delimiter+'/usr/bin'+delimiter+'/bin'
  const put=(name,text)=>{writeFileSync(join(root,name),'#!/bin/sh\n'+text+'\n');chmodSync(join(root,name),0o755)}
  put('codex','exit 0')
  put('agy','sleep 1\necho 1.6.4')
  const errors=[],failed=e=>errors.push(e)
  assert.deepEqual(await findAgents({failed}),{codex:join(root,'codex'),antigravity:agy})
  assert.deepEqual(errors,[])
  assert.deepEqual(await findAgents({failed,patience:200}),{codex:join(root,'codex')})
  assert.equal(errors.pop().killed,true)
  put('agy','exit 3')
  assert.deepEqual(await findAgents({failed}),{codex:join(root,'codex')})
  assert.equal(errors.pop().code,3)
  put('agy','echo 1.6.3')
  assert.deepEqual(await findAgents({failed}),{codex:join(root,'codex')})
  assert.deepEqual(errors,[])
})
