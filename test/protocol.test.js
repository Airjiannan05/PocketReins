import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,readFileSync,rmSync,statSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {acceptInvitation,channel,createAppInvitation,parseAppInvitation} from '../ui/protocol.js'
import {maskAddresses} from '../ui/privacy.js'
import {storage} from '../bridge/storage.js'

const host='desk.example.ts.net'
test('pairing gives both sides one key; directions, replay and corruption are rejected',async()=>{
  const inv=await createAppInvitation(host),parsed=parseAppInvitation(inv.code)
  const mobile=await acceptInvitation(parsed),key=await inv.claim(mobile.pub)
  assert.equal(mobile.key,key)
  const phone=await channel(key,'mobile'),pc=await channel(key,'desktop'),bad=await channel(parsed.secret,'desktop')
  const body={command:'私人任务'},packet=await phone.seal(body)
  assert.ok(!packet.includes(body.command))
  await assert.rejects(phone.open(packet))
  await assert.rejects(bad.open(packet))
  await assert.rejects(pc.open(packet.slice(0,19)+(packet[19]==='A'?'B':'A')+packet.slice(20)))
  assert.deepEqual(await pc.open(packet),body)
  await assert.rejects(pc.open(packet))
  assert.deepEqual(await phone.open(await pc.seal({ack:true})),{ack:true})
})
test('expired codes and messages, and foreign addresses, are rejected',async t=>{
  for (const h of ['example.org','desk.ts.net.evil.com','https://desk.example.ts.net','127.0.0.1']) await assert.rejects(createAppInvitation(h))
  const inv=await createAppInvitation(host),pc=await channel(inv.secret,'desktop')
  const packet=await (await channel(inv.secret,'mobile')).seal({op:'sync'}),{pub}=await acceptInvitation(parseAppInvitation(inv.code))
  t.mock.method(Date,'now',()=>inv.expires+100)
  assert.throws(()=>parseAppInvitation(inv.code))
  assert.throws(()=>inv.claim(pub))
  await assert.rejects(pc.open(packet))
})
test('stored records are encrypted, private and locked while in use',t=>{
  const root=mkdtempSync(join(tmpdir(),'connect-store-'))
  t.after(()=>rmSync(root,{recursive:true,force:true}))
  let store=storage('/example',false,root)
  store.state.note='SECRET-123456789'
  store.save()
  assert.throws(()=>storage('/example',false,root))
  assert.equal(statSync(join(store.dir,'key')).mode&0o777,0o600)
  assert.ok(!readFileSync(join(store.dir,'history')).includes('SECRET'))
  store.close()
  store=storage('/example',false,root)
  assert.equal(store.state.note,'SECRET-123456789')
  store.close()
  store=storage('/another',false,root)
  assert.equal(store.state.note,undefined)
  store.close()
})
test('addresses are masked, similar text is not',()=>{
  for (const a of ['203.0.113.9','192.168.1.2/24','https://[2001:db8::1]:8080','::ffff:192.0.2.1','ip:fe80::1%wlan0','::1','10.0.0.4:443'])
    assert.ok(maskAddresses(a).includes('[IP 已隐藏]'),a)
  const plain='检查 std::vector，时间 12:34:56，版本 v1.2.3'
  assert.equal(maskAddresses(plain),plain)
})
