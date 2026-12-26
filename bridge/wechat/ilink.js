// Tencent ilink bot gateway: QR login, long polling, text and encrypted media.
// Protocol references: cc-connect platform/weixin and @tencent-weixin/openclaw-weixin (MIT).
import http from 'node:http'
import https from 'node:https'
import {createCipheriv,createDecipheriv,createHash,randomBytes} from 'node:crypto'

export const gateway='https://ilinkai.weixin.qq.com'
const cdnBase='https://novac2c.cdn.weixin.qq.com/c2c'
const version='connect-wechat/1.2'
export const maxMedia=50*1024*1024
export const itemType={text:1,image:2,voice:3,file:4,video:5}
const uploadType={image:1,video:2,file:3}

// The gateway may name other hosts. Credentials and files only go to WeChat domains.
export function trusted(value) {
  const u=new URL(value)
  const local=u.protocol==='http:' && ['127.0.0.1','[::1]'].includes(u.hostname)
  if (!local && (u.protocol!=='https:' || !/(^|\.)(weixin\.qq\.com|wechat\.com)$/.test(u.hostname)))
    throw Error('网关返回了非微信域名，已停止')
  return u
}
function request(url,{method='GET',headers={},body,timeout=15000,signal,agent,limit=16*1024*1024}={}) {
  const u=trusted(url)
  return new Promise((resolve,reject)=>{
    const secure=u.protocol==='https:'
    const req=(secure?https:http).request(u,{method,agent:secure?agent:undefined,signal,
      headers:{...headers,...(body?{'Content-Length':Buffer.byteLength(body)}:{})}},res=>{
      const parts=[]
      let size=0
      res.on('data',part=>{
        size+=part.length
        if (size>limit) req.destroy(Error('响应超过大小限制'))
        else parts.push(part)
      })
      res.on('error',reject)
      res.on('end',()=>resolve({status:res.statusCode,headers:res.headers,body:Buffer.concat(parts)}))
    })
    const timer=setTimeout(()=>req.destroy(Object.assign(Error('请求超时'),{code:'TIMEOUT'})),timeout)
    req.on('error',reject)
    req.on('close',()=>clearTimeout(timer))
    req.end(body)
  })
}
// Message IDs are int64. Keep digits that a JS number cannot hold.
const parse=raw=>JSON.parse(raw,(key,value,context)=>
  typeof value==='number' && Number.isInteger(value) && !Number.isSafeInteger(value) ? context.source : value)
function json(res,label) {
  if (res.status!==200) throw Error(`${label} 返回 HTTP ${res.status}`)
  return res.body.length ? parse(res.body.toString()) : {}
}
export const padded=size=>(Math.floor(size/16)+1)*16
export function encrypt(data,key) {
  const c=createCipheriv('aes-128-ecb',key,null)
  return Buffer.concat([c.update(data),c.final()])
}
export function decrypt(data,key) {
  const c=createDecipheriv('aes-128-ecb',key,null)
  return Buffer.concat([c.update(data),c.final()])
}
// base64 of 16 raw bytes, or base64 of a 32-digit hex string.
export function mediaKey(value) {
  const raw=Buffer.from(value||'','base64')
  if (raw.length===16) return raw
  if (raw.length===32 && /^[\da-f]{32}$/i.test(raw.toString('latin1'))) return Buffer.from(raw.toString('latin1'),'hex')
  throw Error('媒体密钥格式无效')
}

export class Ilink {
  constructor({token,base=gateway,cdn=cdnBase,agent}) {
    Object.assign(this,{token,base:base.replace(/\/+$/,''),cdn:cdn.replace(/\/+$/,''),agent})
    trusted(this.base)
    trusted(this.cdn)
  }
  async post(name,body,{timeout,signal}={}) {
    return json(await request(`${this.base}/ilink/bot/${name}`,{method:'POST',agent:this.agent,timeout,signal,
      headers:{'Content-Type':'application/json',AuthorizationType:'ilink_bot_token',Authorization:'Bearer '+this.token,
        'X-WECHAT-UIN':Buffer.from(String(randomBytes(4).readUInt32BE())).toString('base64')},
      body:JSON.stringify({...body,base_info:{channel_version:version}})}),name)
  }
  async updates(cursor,signal,wait=35000) {
    try {return await this.post('getupdates',{get_updates_buf:cursor||''},{timeout:Math.max(wait,35000)+5000,signal})}
    catch(e) {
      if (e.code==='TIMEOUT') return {msgs:[]}
      throw e
    }
  }
  // Reuse the same id when retrying so that one message is not shown twice.
  async send(to,context,item,id) {
    const res=await this.post('sendmessage',{msg:{from_user_id:'',to_user_id:to,client_id:id,message_type:2,
      message_state:2,item_list:[item],context_token:context}})
    if (res.ret || res.errcode) throw Object.assign(Error(`微信拒绝发送 (ret=${res.ret} errcode=${res.errcode??0})`),
      {refused:true,throttled:res.ret===-2,expired:res.errcode===-14||res.ret===-14})
  }
  async ticket(user,context) {
    return (await this.post('getconfig',{ilink_user_id:user,context_token:context})).typing_ticket
  }
  typing(user,ticket,on) {
    return this.post('sendtyping',{ilink_user_id:user,typing_ticket:ticket,status:on?1:2})
  }
  async download(media,hexKey) {
    const url=media.full_url || `${this.cdn}/download?encrypted_query_param=${encodeURIComponent(media.encrypt_query_param)}`
    const res=await request(url,{agent:this.agent,timeout:120000,limit:maxMedia+16})
    if (res.status!==200) throw Error('媒体下载返回 HTTP '+res.status)
    if (hexKey && /^[\da-f]{32}$/i.test(hexKey)) return decrypt(res.body,Buffer.from(hexKey,'hex'))
    return media.aes_key ? decrypt(res.body,mediaKey(media.aes_key)) : res.body
  }
  // Returns the item to pass to send().
  async upload(to,data,kind,name) {
    const key=randomBytes(16),filekey=randomBytes(16).toString('hex')
    const grant=await this.post('getuploadurl',{filekey,media_type:uploadType[kind],to_user_id:to,rawsize:data.length,
      rawfilemd5:createHash('md5').update(data).digest('hex'),filesize:padded(data.length),no_need_thumb:true,aeskey:key.toString('hex')})
    if (!grant.upload_full_url && !grant.upload_param) throw Error('微信未提供上传地址')
    const url=grant.upload_full_url || `${this.cdn}/upload?encrypted_query_param=${encodeURIComponent(grant.upload_param)}&filekey=${filekey}`
    const body=encrypt(data,key)
    let param
    for (let attempt=0;attempt<3 && !param;attempt++) {
      try {
        const res=await request(url,{method:'POST',agent:this.agent,timeout:120000,body,headers:{'Content-Type':'application/octet-stream'}})
        if (res.status===200) param=res.headers['x-encrypted-param']
        else if (res.status<500) break
      } catch(e) {if (attempt===2) throw e}
    }
    if (!param) throw Error('文件上传失败')
    const media={encrypt_query_param:param,aes_key:Buffer.from(key.toString('hex')).toString('base64'),encrypt_type:1}
    if (kind==='image') return {type:itemType.image,image_item:{media,mid_size:padded(data.length)}}
    if (kind==='video') return {type:itemType.video,video_item:{media,video_size:padded(data.length)}}
    return {type:itemType.file,file_item:{media,file_name:name,len:String(data.length)}}
  }
}

const pause=ms=>new Promise(resolve=>setTimeout(resolve,ms))
export async function login({agent,show,ask,log=()=>{},base=gateway,wait=pause,timeout=480000}) {
  const headers={'iLink-App-ClientVersion':'1'}
  const code=async()=>{
    const qr=json(await request(`${base}/ilink/bot/get_bot_qrcode?bot_type=3`,{agent,headers}),'获取二维码')
    if (!qr.qrcode || !qr.qrcode_img_content) throw Error('微信没有返回二维码')
    await show(qr.qrcode_img_content)
    return qr.qrcode
  }
  let qr=await code(),host=base,verify='',shown=false,count=1
  const end=Date.now()+timeout
  while (Date.now()<end) {
    let s
    try {
      s=json(await request(`${host}/ilink/bot/get_qrcode_status?qrcode=${encodeURIComponent(qr)}`+
        (verify?'&verify_code='+encodeURIComponent(verify):''),{agent,headers,timeout:37000}),'查询扫码状态')
    } catch {await wait(1000);continue}
    if (s.ret || s.status==='need_upgrade') throw Error('微信拒绝了扫码登录，请更新手机微信后重试')
    switch (s.status) {
      case 'scaned':
        verify=''
        if (!shown) {log('已扫码，请在手机上确认');shown=true}
        break
      case 'scaned_but_redirect':
        if (s.redirect_host) {host='https://'+s.redirect_host;trusted(host)}
        break
      case 'need_verifycode':
        verify=(await ask(verify?'数字不匹配，请重新输入 > ':'请输入手机微信上显示的数字 > ')).trim()
        continue
      case 'expired': case 'verify_code_blocked':
        if (++count>3) throw Error('二维码多次失效，请重新运行')
        log('二维码已失效，正在刷新')
        host=base;verify='';shown=false
        qr=await code()
        break
      case 'binded_redirect': throw Error('微信提示此机器人已绑定。请在微信中解除旧连接后重新扫码')
      case 'confirmed': {
        // Without the scanner's ID there is nobody we can safely accept commands from.
        if (!s.bot_token || !s.ilink_bot_id || !s.ilink_user_id) throw Error('登录信息不完整，请重新扫码')
        const url=s.baseurl||host
        trusted(url)
        return {token:s.bot_token,bot:s.ilink_bot_id,owner:s.ilink_user_id,base:url.replace(/\/+$/,'')}
      }
    }
    await wait(1000)
  }
  throw Error('等待扫码超时，请重新运行')
}

export function bodyOf(items=[]) {
  for (const item of items) {
    if (item.type===itemType.text) {
      const text=item.text_item?.text?.trim() || ''
      const quoted=item.ref_msg?.message_item
      const media=quoted && quoted.type!==itemType.text
      const quote=media?'':[item.ref_msg?.title,quoted&&bodyOf([quoted])].filter(Boolean).join(' | ')
      if (text || quote) return quote?`[引用: ${quote}]\n${text}`:text
    }
    if (item.type===itemType.voice && item.voice_item?.text?.trim()) return item.voice_item.text.trim()
  }
  return ''
}
// Split for WeChat while keeping each part's code fences balanced.
export function chunks(text,size=3800) {
  const out=[]
  let part='',fence=''
  const flush=()=>{
    if (part.trim() && part.trim()!==fence) out.push(part.trimEnd()+(fence?'\n```':''))
    part=fence?fence+'\n':''
  }
  for (const full of text.split('\n')) {
    let line=full
    if (part.length+line.length+5>size) flush()
    while (line.length>size-fence.length-10) {
      let cut=size-fence.length-10
      if (/[\uD800-\uDBFF]/.test(line[cut-1])) cut--
      part+=line.slice(0,cut)
      line=line.slice(cut)
      flush()
    }
    part+=line+'\n'
    if (/^\s*```/.test(full)) fence=fence?'':full.trim().slice(0,40)
  }
  fence=''
  flush()
  return out
}
