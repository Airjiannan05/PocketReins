// Connection to the computer. One request, one sealed answer; the computer also pushes its state.
import {appLimit,acceptInvitation,channel,checkHost,uid} from './protocol.js'

export class Link {
  constructor({status,state,persist,failed}) {
    Object.assign(this,{status,state,persist,failed})
    this.gen=0
    this.calls=new Map()
    this.context=()=>({})
    // True while the phone lets the page go on in the background.
    this.kept=()=>false
  }
  stop() {
    this.gen++
    clearInterval(this.beat)
    clearTimeout(this.again)
    this.socket?.close()
    this.socket=null
    this.online=false
    for (const c of this.calls.values()) c.reject(Error('连接中断，请查看对话确认是否已执行'))
    this.calls.clear()
  }
  async start(saved,invite) {
    this.stop()
    const gen=this.gen
    const {host}=invite||saved
    checkHost(host)
    this.status(invite?'正在配对':'正在连接')
    let info=saved,claim
    if (invite) {
      const mine=await acceptInvitation(invite)
      info={host,key:mine.key}
      claim={pub:mine.pub,link:await channel(invite.secret,'mobile',appLimit)}
    }
    const link=await channel(info.key,'mobile',appLimit)
    if (gen!==this.gen) return
    const socket=this.socket=new WebSocket('wss://'+host+'/app')
    const opened=Date.now()
    let paired=!claim,chain=Promise.resolve()
    const alive=()=>gen===this.gen && this.socket===socket
    this.transmit=async body=>{
      const packet=await link.seal(body)
      if (alive() && socket.readyState===1) socket.send(packet)
    }
    const lost=text=>{
      if (!alive()) return
      this.stop()
      if (!paired) return this.failed(text||'配对失败。请确认手机上的 Tailscale 已连接，并在电脑上重新生成配对码')
      this.status(text||'正在重连')
      const mine=this.gen
      // In the background nobody waits for it, and every attempt costs battery.
      this.wait=Math.min((Date.now()-opened>20000?0:this.wait||0)*2||1000,document.hidden?300000:15000)
      this.again=setTimeout(()=>{if (mine===this.gen) this.start(info)},this.wait)
    }
    const hello=()=>this.call('sync',{reload:true}).catch(()=>{})
    // Without an answer the socket is dead, however open it looks.
    let heard=Date.now(),asked=0,slept=false
    this.beat=setInterval(()=>{
      if (!alive()) return
      if (document.hidden) {
        slept=true
        // A sleeping phone delays this as it likes. So it is not the time that counts, but whether the last question was answered.
        if (!paired || !this.kept() || Date.now()-asked<110000) return
        if (asked>heard) return lost('')
        asked=Date.now()
        return void this.call('sync').catch(()=>{})
      }
      asked=0
      // Just back in front: `wake` takes care of it.
      if (slept) return void (slept=false)
      if (Date.now()-heard>(paired?32000:20000)) return lost(this.online?'':'电脑没有响应')
      if (this.online) this.call('sync').catch(()=>{})
    },12000)
    // Back in the foreground: a sleeping phone may have lost the connection without noticing.
    this.wake=()=>{
      if (!paired) return
      const last=heard,recent=Date.now()-last<20000
      if (this.socket?.readyState!==1 || !recent && !this.kept()) return this.start(info)
      this.call('sync').catch(()=>{})
      // Kept in the background it is most likely fine, however long ago the last word was.
      if (!recent) setTimeout(()=>{if (alive() && heard===last) this.start(info)},2500)
    }
    socket.onopen=async()=>{
      if (!claim) return hello()
      const packet=await claim.link.seal({op:'claim',pub:claim.pub})
      if (alive()) socket.send(packet)
    }
    socket.onclose=e=>lost(e.code===4001 && paired?'配对已失效，请在设置里移除后重新配对':'')
    socket.onmessage=e=>{
      chain=chain.then(async()=>{
        if (!paired) {
          const m=await claim.link.open(e.data)
          if (!m.paired || !alive()) return
          try {this.persist(info)} catch {return this.failed('无法保存设备密钥'),this.stop()}
          paired=true
          // Not awaited: its answer arrives through this same queue.
          hello()
          return
        }
        let m
        try {m=await link.open(e.data)} catch {return}
        if (!alive()) return
        heard=Date.now()
        this.online=true
        this.wait=0
        if (m.state) this.state(m.state)
        this.status('在线')
        const c=this.calls.get(m.ack)
        this.calls.delete(m.ack)
        if (m.error) c?.reject(Error(m.error))
        else c?.resolve(m.data)
      }).catch(e=>console.error(e))
    }
  }
  call(op,params={}) {
    if (!this.socket || op!=='sync' && !this.online) return Promise.reject(Error('电脑不在线，请稍后再试'))
    const id=uid()
    return new Promise((resolve,reject)=>{
      const timer=setTimeout(()=>{
        this.calls.delete(id)
        reject(Error('电脑没有确认，请查看对话确认是否已执行'))
      },30000)
      const end=f=>v=>{clearTimeout(timer);f(v)}
      this.calls.set(id,{resolve:end(resolve),reject:end(reject)})
      this.transmit({...this.context(),visible:!document.hidden,...params,id,op}).catch(reject)
    })
  }
}
