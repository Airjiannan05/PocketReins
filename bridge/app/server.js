// WebSocket endpoint for the phone app. Listens on loopback; Tailscale provides the way in.
// Every message is sealed with the pairing key, so reaching the port grants nothing.
import {hostname} from 'node:os'
import {WebSocketServer} from 'ws'
import {appLimit,channel,createAppInvitation} from '../../ui/protocol.js'

export async function serveApp({server,desk,state,save,host,pair,log=()=>{},onInvite}) {
  const {hub}=desk,clients=new Set()
  let link,invite,inviteLink,expiry,timer
  if (pair) delete state.app
  if (state.app) link=await channel(state.app.key,'desktop',appLimit)
  else {
    invite=await createAppInvitation(host)
    inviteLink=await channel(invite.secret,'desktop',appLimit)
    expiry=setTimeout(()=>{
      if (!invite) return
      invite=inviteLink=null
      log('App 配对码已过期。需要配对时请重新启动并加 --pair')
    },invite.expires-Date.now())
    onInvite(invite.code)
  }
  const sockets=new WebSocketServer({server,path:'/app',maxPayload:appLimit,perMessageDeflate:false,verifyClient:()=>clients.size<8})
  hub.watching=lane=>[...clients].some(c=>c.ready && c.visible && Date.now()-c.heard<40000 && (!lane || desk.lane(c.view)===lane))

  // In order: a small packet must not overtake a large one that was sealed first.
  function send(client,body,by=link) {
    return client.out=client.out.catch(()=>{}).then(async()=>{
      const packet=await by.seal(body)
      if (client.socket.readyState===1) client.socket.send(packet)
    })
  }
  const push=client=>send(client,{state:desk.snapshot(client)}).catch(e=>log('App 回传失败: '+e.message))
  hub.onchange=()=>{
    if (!timer) timer=setTimeout(()=>{
      timer=null
      for (const c of clients) if (c.ready) push(c)
    },250)
  }
  async function claim(client,text) {
    const m=await inviteLink.open(text)
    if (m.op!=='claim' || typeof m.pub!=='string') return
    const key=await invite.claim(m.pub)
    client.offer={key,link:await channel(key,'desktop',appLimit)}
    await send(client,{paired:true,computer:hostname()},inviteLink)
  }
  async function receive(client,text) {
    if (!client.ready && invite) {
      if (!client.offer) return claim(client,text)
      // The phone proves that it holds the new key before the pairing is stored.
      const m=await client.offer.link.open(text)
      state.app={key:client.offer.key}
      save()
      link=client.offer.link
      invite=inviteLink=null
      clearTimeout(expiry)
      log('手机 App 已配对')
      return accept(client,m)
    }
    if (!link) return
    accept(client,await link.open(text))
  }
  function accept(client,m) {
    if (!m || typeof m.id!=='string') return
    clearTimeout(client.deadline)
    client.ready=true
    client.heard=Date.now()
    // Not awaited: listing conversations must not hold up a stop or an approval.
    desk.handle(client,m).then(data=>({data}),e=>({error:e.message}))
      .then(r=>send(client,{ack:m.id,...r,state:desk.snapshot(client)})).catch(e=>log('App 回传失败: '+e.message))
  }
  sockets.on('connection',socket=>{
    const client={socket,out:Promise.resolve(),ready:false,heard:0,visible:false}
    clients.add(client)
    client.deadline=setTimeout(()=>socket.terminate(),15000)
    let chain=Promise.resolve()
    socket.on('message',data=>{
      // A message that cannot be opened comes from an unpaired device or an old recording.
      chain=chain.then(()=>receive(client,data.toString())).catch(()=>{if (!client.ready) socket.close(4001,'unpaired')})
    })
    socket.on('error',()=>{})
    socket.on('close',()=>{clearTimeout(client.deadline);clients.delete(client)})
  })
  return ()=>{
    clearTimeout(expiry)
    clearTimeout(timer)
    hub.onchange=()=>{}
    for (const c of clients) c.socket.terminate()
    sockets.close()
  }
}
