// Shared by the phone app and the computer: pairing, keys and sealed messages.
const utf8 = new TextEncoder()
const decoder = new TextDecoder('utf-8', {fatal:true})
const subtle = crypto.subtle
export const lifetime = 5 * 60_000

export function encode(bytes) {
  let text = ''
  for (let i=0; i<bytes.length; i+=8192) text += String.fromCharCode(...bytes.subarray(i,i+8192))
  return btoa(text).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'')
}
export function decode(text) {
  if (typeof text !== 'string' || !/^[\w-]+$/.test(text)) throw Error('编码无效')
  return Uint8Array.from(atob(text.replace(/-/g,'+').replace(/_/g,'/')),x=>x.charCodeAt(0))
}
const random = n => crypto.getRandomValues(new Uint8Array(n))
export const uid = () => encode(random(16))

const curve = {name:'ECDH',namedCurve:'P-256'}
async function ephemeral() {
  const {privateKey,publicKey} = await subtle.generateKey(curve,false,['deriveBits'])
  return {privateKey, pub:encode(new Uint8Array(await subtle.exportKey('raw',publicKey)))}
}
async function derive(bytes, salt, label) {
  const base = await subtle.importKey('raw',bytes,'HKDF',false,['deriveBits'])
  const info = utf8.encode('Connect/v1/'+label)
  return new Uint8Array(await subtle.deriveBits({name:'HKDF',hash:'SHA-256',info,salt},base,256))
}
async function agree(privateKey, pub, secret) {
  const remote = await subtle.importKey('raw',decode(pub),curve,false,[])
  const shared = await subtle.deriveBits({name:'ECDH',public:remote},privateKey,256)
  return encode(await derive(shared,decode(secret),'paired'))
}
export async function acceptInvitation(invitation) {
  const {pub,privateKey} = await ephemeral()
  const key = await agree(privateKey,invitation.pub,invitation.secret)
  return {key,pub}
}

// ---- direct connection through the owner's Tailscale network ----
// Such names resolve to the owner's own devices, so the code may carry the address.
export function checkHost(host) {
  if (typeof host!=='string' || host.length>200 || !/^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.){2,}ts\.net(?::[1-9]\d{0,4})?$/.test(host))
    throw Error('只支持 Tailscale 的 ts.net 地址')
  return host
}
export const appLimit=2_000_000
export async function createAppInvitation(host) {
  checkHost(host)
  const {privateKey,pub}=await ephemeral()
  const secret=encode(random(32)),expires=Date.now()+lifetime
  return {secret,expires,code:'C3.'+encode(utf8.encode(JSON.stringify({host,pub,secret,expires}))),
    claim(clientPub) {
      if (Date.now()>expires) throw Error('配对码已失效')
      return agree(privateKey,clientPub,secret)
    }}
}
export function parseAppInvitation(code) {
  if (!code.startsWith('C3.') || code.length>2000) throw Error('需要新版配对码')
  const {host,pub,secret,expires}=JSON.parse(decoder.decode(decode(code.slice(3))))
  checkHost(host)
  if (decode(secret).length!==32 || decode(pub).length!==65) throw Error('配对码无效')
  if (!Number.isSafeInteger(expires) || expires<Date.now() || expires>Date.now()+lifetime+60_000)
    throw Error('配对码已过期，或手机与电脑的时间不一致')
  return {host,pub,secret,expires}
}

// Direction-specific keys and authenticated topic names prevent reflected traffic.
// Replay windows are in memory. Mutations must additionally match this bridge boot.
export async function channel(secret, side, max=128000) {
  const root = decode(secret)
  if (root.length!==32) throw Error('密钥无效')
  const expand = label => derive(root,new Uint8Array(32),label)
  const room = 'c1/'+encode((await expand('room')).slice(0,20))
  const sending = side==='desktop' ? 'd':'m'
  const receiving = sending==='d'?'m':'d'
  const key = async d=>subtle.importKey('raw',await expand(d),'AES-GCM',false,['encrypt','decrypt'])
  const [outKey,inKey] = await Promise.all([key(sending),key(receiving)])
  const outgoing = room+'/'+sending, incoming = room+'/'+receiving
  const seen = new Map()
  return {
    outgoing, incoming,
    async seal(body) {
      const iv = random(12)
      const raw = utf8.encode(JSON.stringify({time:Date.now(),body}))
      const data = await subtle.encrypt({name:'AES-GCM',iv,additionalData:utf8.encode(outgoing)},outKey,raw)
      return encode(iv)+'.'+encode(new Uint8Array(data))
    },
    async open(packet) {
      if (typeof packet!=='string' || packet.length>max || packet[16]!=='.') throw Error('格式错误')
      const token = packet.slice(0,16)
      const data = await subtle.decrypt({name:'AES-GCM',iv:decode(token),additionalData:utf8.encode(incoming)},
        inKey,decode(packet.slice(17)))
      const {time,body} = JSON.parse(decoder.decode(data))
      const now = Date.now()
      if (!Number.isSafeInteger(time) || Math.abs(now-time)>90_000) throw Error('消息超时')
      for (const [id,expiry] of seen) if (expiry<now) seen.delete(id)
      if (seen.has(token) || seen.size>=2048) throw Error('重复或过多消息')
      seen.set(token,time+90_000)
      return body
    }
  }
}
