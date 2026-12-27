import {randomBytes} from 'node:crypto'
import {chmodSync,mkdirSync,readdirSync,readFileSync,realpathSync,rmSync,statSync,writeFileSync} from 'node:fs'
import {basename,extname,isAbsolute,join,relative,resolve} from 'node:path'
import {homedir,tmpdir} from 'node:os'
import {maskAddresses} from '../../ui/privacy.js'
import {bodyOf,chunks,itemType,maxMedia} from './ilink.js'
import {createSession,modes} from './sessions.js'

const names={codex:'Codex',antigravity:'Antigravity'}
const queueLimit=5,idleClose=15*60_000
const words={
  all:['允许所有','允许全部','全部允许','所有允许','都允许','全部同意','allow all','approve all','yes all','allowall'],
  yes:['允许','同意','可以','好','好的','是','确认','allow','yes','y','ok','approve'],
  no:['拒绝','不允许','不行','不','否','取消','deny','no','n','reject','cancel']
}
const help=`📖 可用命令

/new  开始新会话
/list [页码]  列出当前项目的会话
/switch <序号>  切换到列表中的会话
/current  查看当前会话
/history [轮数]  查看当前会话最近的对话，默认 3 轮
/stop  停止当前任务并清空排队
/status  查看各项目的状态
/usage  查看上下文占用和账户额度
/compact  压缩当前会话的上下文
/mode [default|edit|plan|yolo]  查看或切换权限模式
/model [名称|default]  查看或切换模型
/agent [codex|antigravity]  查看或切换 Agent
/dir [序号|路径|-]  查看或切换项目目录
/send <路径>  把项目里的文件发到微信
/menu  显示常用命令，也可以发送「菜单」
/help  显示此帮助

命令支持前缀匹配，如 /sw 2。其他以 / 开头的内容会原样交给 Agent。
收到权限请求时，回复 允许、拒绝 或 允许所有。`
const commands=['new','list','switch','current','stop','status','mode','model','agent','dir','send','history','menu','help','usage','compact']
const aliases={cd:'dir',project:'dir',sessions:'list',h:'help'}
const menuWords=['/','／','菜单','命令','常用命令','帮助','?','？']

const pick=text=>{
  // The whole message must be the answer: "好的，但是先别删" is not consent.
  const t=text.trim().toLowerCase().replace(/[\s。.!！~]+$/,'').replace(/\s+/g,' ')
  return Object.keys(words).find(k=>words[k].includes(t))
}
const short=(text,n)=>{
  const line=text.replace(/\s+/g,' ').trim()
  return line.length>n?line.slice(0,n)+'…':line
}
const ago=ms=>{
  const m=Math.round(ms/60000)
  return m<1?'刚刚':m<60?`${m} 分钟前`:m<1440?`${Math.round(m/60)} 小时前`:`${Math.round(m/1440)} 天前`
}
const tokens=n=>n>=1e8?(n/1e8).toFixed(1)+' 亿':n>=1e4?(n/1e4).toFixed(1)+' 万':String(n)
const clock=t=>new Date(t).toLocaleString('zh-CN',{month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit',hour12:false})
const inside=(root,path)=>{
  const r=relative(root,path)
  return r==='' || (!r.startsWith('..') && !isAbsolute(r))
}
const mimes={'.jpg':'image/jpeg','.jpeg':'image/jpeg','.png':'image/png','.gif':'image/gif','.webp':'image/webp'}
export const mimeOf=path=>mimes[extname(path).toLowerCase()]||''
export const safeName=name=>(basename(String(name||'')).replace(/[\x00-\x1f\\]/g,'_').replace(/^\.+/,'_')||'file.bin').slice(-120)
export function imageType(data) {
  if (data.subarray(0,3).equals(Buffer.from([255,216,255]))) return '.jpg'
  if (data.subarray(1,4).toString('latin1')==='PNG') return '.png'
  if (data.subarray(0,4).toString('latin1')==='GIF8') return '.gif'
  if (data.subarray(8,12).toString('latin1')==='WEBP') return '.webp'
}

export {names}
export class Hub {
  constructor({api,state,save,bins,inbox,showIp=false,attachWait=60000,create=createSession,log=()=>{},retry=1500}) {
    Object.assign(this,{api,state,save,bins,inbox,showIp,attachWait,create,log,retry})
    this.started=Date.now()
    this.onchange=()=>{}
    // True while someone is looking at the app, so that no reminder is needed.
    this.watching=()=>false
    this.lanes=new Map()
    this.staged=[]
    this.outbox=Promise.resolve()
    this.backlog=!!state.cursor
    this.missed=0
    state.seen ||= []
    state.held ||= []
    state.lanes ||= {}
    state.dirs=[...new Set([...state.projects,...(state.dirs||[]).filter(d=>this.root(d))])]
    if (!state.dirs.includes(state.dir) || !this.root(state.dir)) state.dir=state.dirs.find(d=>this.root(d))||state.dirs[0]
    if (!bins[state.agent]) state.agent=Object.keys(bins)[0]
    mkdirSync(inbox,{recursive:true,mode:0o700})
    chmodSync(inbox,0o700)
    for (const name of readdirSync(inbox)) {
      const path=join(inbox,name)
      if (Date.now()-statSync(path).mtimeMs>7*86400_000) rmSync(path,{recursive:true,force:true})
    }
  }
  root(path) {
    try {
      const real=realpathSync(path)
      return statSync(real).isDirectory() && this.state.projects.some(p=>inside(p,real)) ? real : undefined
    } catch {}
  }

  // ---- outgoing ----
  // Without a WeChat login (api) only the app is served.
  say(text) {
    if (!this.api) return
    if (!this.showIp) text=maskAddresses(text)
    for (const part of chunks(text)) this.push({text:part})
  }
  push(entry) {
    entry.id='connect-'+randomBytes(8).toString('hex')
    this.outbox=this.outbox.then(()=>this.deliver(entry)).catch(e=>this.log('发送失败: '+e.message))
  }
  async deliver(entry) {
    // After a refusal every further attempt prolongs the penalty. Keep the rest for the next incoming message.
    if (this.refused) return this.hold(entry)
    let item
    if (entry.file) {
      try {item=await this.uploadFile(entry.file)}
      catch(e) {
        this.log('上传失败: '+e.message)
        return this.deliver({text:`⚠️ 文件 ${basename(entry.file)} 发送失败，可用 /send 重试。`,id:entry.id})
      }
    } else item={type:itemType.text,text_item:{text:entry.text}}
    for (let attempt=0;;attempt++) {
      try {return await this.api.send(this.state.owner,this.state.context,item,entry.id)}
      catch(e) {
        if (e.refused || attempt===2) {
          this.refused=true
          this.log(e.message+'。未送达的内容会在收到下一条微信消息后补发')
          return this.hold(entry)
        }
        await new Promise(r=>setTimeout(r,this.retry*(attempt+1)))
      }
    }
  }
  hold(entry) {
    this.state.held=[...this.state.held,entry].slice(-20)
    this.save()
  }
  uploadFile(path) {
    const size=statSync(path).size
    if (!size || size>maxMedia) throw Error('文件为空或超过 50 MB')
    const ext=extname(path).toLowerCase()
    const kind=mimes[ext]?'image':['.mp4','.mov','.m4v','.webm','.mkv','.avi'].includes(ext)?'video':'file'
    return this.api.upload(this.state.owner,readFileSync(path),kind,basename(path))
  }
  // Allowed: registered projects, received files and the temp directory. Symlinks are resolved first.
  sendable(path,base) {
    if (path.startsWith('~/')) path=join(homedir(),path.slice(2))
    let real
    try {real=realpathSync(resolve(base,path))} catch {return {error:'找不到文件 '+path}}
    if (![...this.state.projects,this.inbox,tmpdir()].some(r=>{
      try {return inside(realpathSync(r),real)} catch {return false}
    })) return {error:'只能发送项目目录内的文件'}
    const s=statSync(real)
    if (!s.isFile()) return {error:'不是文件 '+path}
    if (!s.size || s.size>maxMedia) return {error:'文件为空或超过 50 MB'}
    return {real}
  }
  report(lane,text) {
    const front=lane===this.current()
    this.say((front?'':`[${basename(lane.dir)} · ${names[lane.agent]}]\n`)+text)
  }
  reportAnswer(lane,text) {
    const files=[]
    const body=text.replace(/^[ \t]*\[\[send:(.+?)\]\][ \t]*$/gm,(_,p)=>{files.push(p.trim());return ''}).replace(/\n{3,}/g,'\n\n').trim()
    const errors=[]
    const ready=[]
    for (const f of files.slice(0,4)) {
      const {real,error}=this.sendable(f,lane.dir)
      if (real) ready.push(real)
      else errors.push('⚠️ '+error)
    }
    if (files.length>4) errors.push(`⚠️ 一次最多发送 4 个文件，其余 ${files.length-4} 个未发送`)
    const full=[body,...errors].filter(Boolean).join('\n\n')
    if (full || !ready.length) this.report(lane,full||(lane.denied?'⏹ 操作被拒绝，本轮已结束。请告诉我接下来怎么做。':'✅ 任务已完成，没有文字回复。'))
    for (const file of ready) this.push({file})
  }

  // ---- incoming ----
  async receive(m) {
    const {state}=this
    if (m.message_type===2 || m.group_id || m.from_user_id!==state.owner) return
    const id=[m.message_id,m.seq,m.create_time_ms,m.client_id].join('|')
    if (state.seen.includes(id)) return
    // Recorded before acting: after a crash a command is lost rather than run twice.
    state.seen=[...state.seen,id].slice(-200)
    if (m.context_token) state.context=m.context_token
    this.save()
    if (this.backlog && m.create_time_ms && m.create_time_ms<this.started-10000) {
      this.missed++
      return
    }
    this.backlog=false
    this.refused=false
    if (state.held.length) {
      const held=state.held
      state.held=[]
      this.save()
      for (const entry of held) this.outbox=this.outbox.then(()=>this.deliver(entry))
    }
    this.refreshTicket()
    const text=bodyOf(m.item_list)
    const files=await this.collect(m.item_list||[])
    const lane=this.current()
    const first=!state.welcomed
    if (first) {
      state.welcomed=true
      this.save()
    }
    // While a question is open these words may be the answer to it.
    if (menuWords.includes(text) && !lane.requests.length && !files.length) return this.on_menu(lane)
    if (first && !/^[/／](h|help|menu)$/i.test(text)) this.on_menu(lane)
    const command=text.match(/^[/／]([a-zA-Z]+)(?:\s+([\s\S]*))?$/)
    if (command) {
      const typed=command[1].toLowerCase()
      const found=commands.includes(typed)?[typed]:aliases[typed]?[aliases[typed]]:commands.filter(c=>c.startsWith(typed))
      if (found.length>1) return this.say('命令不明确，可能是 '+found.map(c=>'/'+c).join('、'))
      if (found.length) {
        try {return await this['on_'+found[0]](lane,(command[2]||'').trim())}
        catch(e) {return this.say('❌ '+e.message)}
      }
    }
    if (text && lane.requests.length && !files.length) return this.answer(lane,text)
    if (text) {
      const all=[...this.staged,...files]
      this.staged=[]
      clearTimeout(this.stageTimer)
      this.submit(lane,{text,files:all})
    } else if (files.length) {
      // WeChat sends pictures and text separately. Give the user time to add the instruction.
      this.staged.push(...files)
      clearTimeout(this.stageTimer)
      this.stageTimer=setTimeout(()=>{
        const all=this.staged
        this.staged=[]
        this.submit(this.current(),{text:'',files:all})
      },this.attachWait)
    } else if ((m.item_list||[]).some(i=>i.type===itemType.voice)) this.say('没有识别到语音文字，请改用文字发送。')
  }
  // Called after each poll.
  polled(empty) {
    if (this.missed) {
      this.say(`电脑端离线时收到的 ${this.missed} 条消息没有执行，如仍需要请重新发送。`)
      this.missed=0
    }
    if (empty) this.backlog=false
  }
  async collect(items) {
    const files=[]
    for (const item of items) {
      const kind={[itemType.image]:'image_item',[itemType.file]:'file_item',[itemType.video]:'video_item'}[item.type]
      if (!kind) continue
      const part=item[kind]
      try {
        const data=await this.api.download(part.media,part.aeskey)
        const dir=join(this.inbox,randomBytes(6).toString('hex'))
        const ext=item.type===itemType.image?imageType(data):undefined
        const name=item.type===itemType.image?'image'+(ext||'.bin'):item.type===itemType.video?'video.mp4':
          safeName(part.file_name)
        mkdirSync(dir,{mode:0o700})
        const path=join(dir,name)
        writeFileSync(path,data,{mode:0o600})
        files.push({path,size:data.length,image:!!ext,mime:mimes[ext]})
      } catch(e) {
        this.log('接收文件失败: '+e.message)
        this.say(`⚠️ ${item.type===itemType.image?'图片':'文件'}接收失败，请重新发送。`)
      }
    }
    return files
  }

  // ---- agent lanes, one per project directory and agent ----
  current() {return this.lane(this.state.dir,this.state.agent)}
  lane(dir,agent) {
    const key=agent+':'+dir
    if (!this.lanes.has(key)) {
      this.state.lanes[key] ||= {}
      this.lanes.set(key,{key,dir,agent,config:this.state.lanes[key],queue:[],requests:[],turns:[],feed:0})
    }
    return this.lanes.get(key)
  }
  session(lane) {
    clearTimeout(lane.idle)
    if (!lane.session) {
      const session=lane.session=this.create(lane.agent,{bin:this.bins[lane.agent],cwd:lane.dir,inbox:this.inbox,
        mode:lane.config.mode||'default',model:lane.config.model,effort:lane.config.effort,session:lane.config.session,
        guided:!!lane.config.session && lane.config.guided===lane.config.session,
        emit:event=>{if (lane.session===session) this.event(lane,event)}})
    }
    this.rest(lane)
    return lane.session
  }
  // Idle processes are closed; the next message resumes the same conversation.
  rest(lane) {
    clearTimeout(lane.idle)
    if (!lane.busy) lane.idle=setTimeout(()=>{if (!lane.busy) this.drop(lane)},idleClose).unref()
  }
  drop(lane) {
    clearTimeout(lane.idle)
    const session=lane.session
    lane.session=null
    lane.requests=[]
    session?.close()
  }
  // Conversation shown in the app: stored history plus the turns of this process.
  async load(lane) {
    const id=lane.config.session
    if (!id) lane.loaded=true
    if (lane.loaded || lane.loading) return
    lane.loading=true
    lane.trouble=''
    this.onchange()
    try {
      const past=(await this.past(lane,20)).filter(t=>t.user||t.answer||t.running)
      if (lane.config.session!==id) return
      // The newest stored turns may be the ones already on screen.
      for (const t of lane.turns.slice().reverse()) if (past.length && past.at(-1).user.startsWith(t.user)) past.pop()
      lane.turns=[...past.map(t=>({id:randomBytes(6).toString('hex'),user:t.user,answer:t.answer,status:t.running?'other':'done'})),...lane.turns]
      lane.loaded=true
    } catch(e) {
      this.log('读取历史失败: '+e.message)
      lane.trouble='暂时读不到之前的对话'
    } finally {
      lane.loading=false
      lane.feed++
      this.onchange()
    }
  }
  forget(lane) {
    lane.turns=[]
    lane.loaded=false
    lane.trouble=''
    lane.feed++
    this.onchange()
  }
  settle(lane,status,answer='') {
    const turn=lane.busy?.turn
    if (!turn || turn.ended) return
    Object.assign(turn,{status,answer,ended:Date.now()})
    delete turn.partial
    lane.feed++
    lane.unseen=!this.watching(lane)
  }
  // Tasks started in the app leave only a short note in WeChat, without any content.
  remind(lane,text) {
    if (!this.watching()) this.say(`${text}\n[${basename(lane.dir)} · ${names[lane.agent]}] 请打开 PocketReins App 查看。`)
  }
  submit(lane,task) {
    if (lane.busy) {
      if (lane.queue.length>=queueLimit) return this.report(lane,`📬 排队已满（${queueLimit} 条），请等待当前任务完成。`)
      lane.queue.push(task)
      return this.report(lane,`📬 已排队，前面还有 ${lane.queue.length} 项。/stop 可停止当前任务。`)
    }
    this.run(lane,task)
  }
  run(lane,task) {
    lane.busy=task
    lane.since=Date.now()
    task.turn={id:randomBytes(6).toString('hex'),user:task.text+(task.files?.length?`\n[附 ${task.files.length} 个文件]`:''),
      answer:'',status:'running',started:lane.since,steps:[]}
    lane.turns=[...lane.turns,task.turn].slice(-60)
    lane.feed++
    this.onchange()
    lane.denied=false
    lane.step='正在启动'
    this.typing()
    const fail=e=>{
      if (lane.busy===task) this.event(lane,{type:'done',ok:false,text:e.message})
    }
    try {Promise.resolve(task.compact?this.session(lane).compact():this.session(lane).send(task.text,task.files)).catch(fail)} catch(e) {fail(e)}
  }
  next(lane) {
    this.settle(lane,'stopped')
    lane.busy=null
    lane.requests=[]
    if (lane.stale) {
      lane.stale=false
      this.drop(lane)
    } else this.rest(lane)
    this.typing()
    if (lane.queue.length && !this.closed) this.run(lane,lane.queue.shift())
    this.onchange()
  }
  event(lane,e) {
    if (this.closed) return
    const app=lane.busy?.from==='app'
    if (e.type==='session') {
      if (!lane.config.session) lane.loaded=true
      lane.config.session=lane.config.guided=e.session
      this.save()
    } else if (e.type==='usage') {
      // Saved with the end of the turn.
      lane.config.usage=e.usage
    } else if (e.type==='step') {
      lane.step=e.step
      const turn=lane.busy?.turn
      if (!turn) return
      if (e.text!==undefined) turn.partial=e.text.slice(-6000)
      const last=turn.steps.at(-1)
      if (e.detail || last?.step!==e.step) turn.steps=[...turn.steps,{step:e.step,detail:short(String(e.detail||''),200)}].slice(-40)
    } else if (e.type==='withdraw') {
      const first=lane.requests[0]
      lane.requests=lane.requests.filter(r=>r.id!==e.id)
      if (lane.requests[0]!==first && lane.requests.length) this.prompt(lane)
    } else if (e.type==='request') {
      if (lane.approveAll && !e.questions && !e.review) return e.answer({allow:true})
      e.key=randomBytes(9).toString('hex')
      lane.requests.push(e)
      if (lane.requests.length===1) this.prompt(lane)
    } else if (e.type==='done') {
      this.save()
      if (lane.busy?.compact && e.ok) e.text='上下文已压缩，可以继续对话。'
      if (e.interrupted) {
        this.settle(lane,'stopped',lane.denied && !lane.stopping?'操作被拒绝，本轮已结束。请告诉我接下来怎么做。':'')
        if (app) {if (!lane.stopping && !lane.denied) this.remind(lane,'⏹ 任务已中断')}
        else if (!lane.stopping) this.report(lane,lane.denied?'⏹ 操作被拒绝，本轮已结束。请告诉我接下来怎么做。':'⏹ 任务已中断。')
      } else if (e.ok || !lane.busy) {
        this.settle(lane,'done',e.text||(lane.denied?'操作被拒绝，本轮已结束。请告诉我接下来怎么做。':''))
        if (app) this.remind(lane,`✅ 任务已完成，用时 ${Math.max(1,Math.round((Date.now()-lane.since)/60000))} 分钟`)
        else this.reportAnswer(lane,e.text||'')
      } else {
        this.settle(lane,'failed',short(e.text||'请在电脑上检查登录和会话。',600))
        if (app) this.remind(lane,'❌ 任务执行失败')
        else this.report(lane,'❌ 执行失败。'+(e.text?'\n'+short(e.text,600):'请在电脑上检查登录和会话。'))
      }
      if (lane.busy) this.next(lane)
    } else if (e.type==='exit') {
      lane.session=null
      if (!lane.busy) return
      this.settle(lane,'failed','Agent 进程意外退出。请在电脑上确认 CLI 可以正常运行。若会话无法恢复，可新建会话。')
      if (app) this.remind(lane,'❌ Agent 进程意外退出')
      else this.report(lane,'❌ Agent 进程意外退出。请在电脑上确认 CLI 可以正常运行。若会话无法恢复，可发送 /new。')
      this.next(lane)
    }
    this.onchange()
  }
  prompt(lane,full=lane.busy?.from!=='app') {
    const r=lane.requests[0]
    lane.step='等待你确认'
    this.typing()
    if (!full) return this.remind(lane,'🔔 需要你确认一项操作')
    r.shown=true
    const away=lane===this.current()?'':`\n先发送 /dir ${this.state.dirs.indexOf(lane.dir)+1}${lane.agent===this.state.agent?'':` 和 /agent ${lane.agent}`} 切换过去，再回复。`
    if (r.questions) {
      r.answers ||= {}
      const q=r.questions[Object.keys(r.answers).length]
      this.report(lane,`❓ ${q.text}\n\n${q.options.map((o,i)=>`${i+1}. ${o.label}${o.description?' — '+o.description:''}`).join('\n')}\n\n`+
        (q.strict?'回复序号选择。':q.options.length?`回复序号${q.multi?'（可多选，如 1,3）':''}，或直接输入回答。`:'请直接输入回答。')+away)
    } else this.report(lane,`⚠️ 权限请求\n\nAgent 想要使用 ${r.tool}\n\n${r.detail}\n\n回复 允许 / 拒绝 / 允许所有（本次会话不再询问）。${away}`)
  }
  answer(lane,text) {
    const r=lane.requests[0]
    // Never take a reply as consent to something that was only shown in the app.
    if (!r.shown) return this.prompt(lane,true)
    if (r.questions) {
      const q=r.questions[Object.keys(r.answers).length]
      const parts=text.split(/[,，、\s]+/).filter(Boolean)
      const numbers=parts.length && parts.every(p=>/^\d+$/.test(p) && q.options[p-1]) && (q.multi || parts.length===1)
      if (q.strict && !numbers) return this.say('请回复选项前的序号。要终止任务请发送 /stop。')
      r.answers[q.key]=numbers?parts.map(p=>q.options[p-1].label):[text]
      if (Object.keys(r.answers).length<r.questions.length) return this.prompt(lane)
      this.resolve(lane,{allow:true,answers:r.answers})
      return this.say('✅ 已提交回答，继续执行。')
    }
    const choice=pick(text)
    if (!choice) return this.say('正在等待权限确认。请回复 允许、拒绝 或 允许所有。要终止任务请发送 /stop。')
    if (choice==='all') lane.approveAll=true
    if (choice==='no') lane.denied=true
    this.say(choice==='no'?'❌ 已拒绝。':choice==='all'?'✅ 已允许，本次会话不再询问。':'✅ 已允许，继续执行。')
    this.resolve(lane,{allow:choice!=='no'})
  }
  resolve(lane,result) {
    const r=lane.requests.shift()
    lane.step='继续执行'
    try {r.answer(result)} catch(e) {this.log(e.message)}
    while (lane.approveAll && lane.requests.length && !lane.requests[0].questions && !lane.requests[0].review)
      lane.requests.shift().answer({allow:true})
    if (lane.requests.length) this.prompt(lane)
    this.typing()
    this.onchange()
  }

  // How much is still running or waiting, conversations and round tables together.
  active() {return [...this.lanes.values()].reduce((n,l)=>n+!!l.busy+l.queue.length,0)+(this.table?.jobs()||0)}

  // ---- commands ----
  async halt(lane) {
    const dropped=lane.queue.length
    lane.queue=[]
    if (lane.busy) {
      lane.stopping=true
      lane.requests=[]
      try {await lane.session?.interrupt()} finally {lane.stopping=false}
      if (lane.busy) this.next(lane)
    }
    return dropped
  }
  async on_stop(lane) {
    if (!lane.busy) return this.say('没有正在执行的任务。')
    const dropped=await this.halt(lane)
    this.say('⏹ 执行已停止。已写入的改动不会回滚。'+(dropped?`\n同时清除了 ${dropped} 条排队消息。`:''))
  }
  async renew(lane) {
    await this.halt(lane)
    this.drop(lane)
    delete lane.config.session
    delete lane.config.usage
    lane.approveAll=false
    this.save()
    this.forget(lane)
  }
  choose(lane,id) {
    this.drop(lane)
    lane.config.session=id
    delete lane.config.usage
    lane.approveAll=false
    this.save()
    this.forget(lane)
  }
  async on_new(lane) {
    const busy=!!lane.busy
    await this.renew(lane)
    this.say('✅ 新会话已创建。'+(busy?'上一项任务已停止。':''))
  }
  async fetchList(lane) {
    lane.listed=await this.session(lane).sessions()
    return lane.listed
  }
  async on_list(lane,arg) {
    const all=await this.fetchList(lane)
    if (!all.length) return this.say('当前项目还没有会话。')
    const pages=Math.ceil(all.length/10),page=Math.min(Math.max(parseInt(arg)||1,1),pages)
    this.say(`${names[lane.agent]} 会话 · ${basename(lane.dir)}（第 ${page}/${pages} 页）\n\n`+all.slice(page*10-10,page*10).map((s,i)=>
      `${s.id===lane.config.session?'▶':'◻'} ${page*10-9+i}. ${short(s.title,40)} · ${ago(Date.now()-s.time)}`).join('\n')+'\n\n/switch <序号> 切换会话')
  }
  async on_switch(lane,arg) {
    if (lane.busy) return this.say('当前任务还在执行，请先 /stop 或等待完成。')
    const all=lane.listed || await this.fetchList(lane)
    const hits=/^\d{1,3}$/.test(arg)?[all[arg-1]].filter(Boolean):arg.length>=4?all.filter(s=>s.id.startsWith(arg)):[]
    if (hits.length!==1) return this.say('没有找到这个会话。请先用 /list 查看序号。')
    this.choose(lane,hits[0].id)
    let recent
    try {recent=await this.recall(lane,1)} catch(e) {
      this.log('读取历史失败: '+e.message)
      recent='（暂时读不到之前的对话，可稍后发送 /history）'
    }
    this.say(`✅ 已切换到：${short(hits[0].title,60)}\n\n${recent}\n\n直接发消息即可继续，/history 查看更多。如果电脑上还开着这个会话，请先关闭，避免两边同时写入。`)
  }
  within(work,name) {
    let timer
    return Promise.race([work,new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error(name+'超时')),20000)})]).finally(()=>clearTimeout(timer))
  }
  past(lane,count) {return this.within(this.session(lane).history(lane.config.session,count),'读取历史')}
  quota(lane) {return this.within(this.session(lane).quota(),'读取额度')}
  // An ordinary task to everyone else: it shows progress, can be stopped, and later messages queue up.
  compact(lane,from) {
    if (lane.busy) throw Error('当前任务还在执行，请先停止或等待完成')
    if (!lane.config.session) throw Error('新会话还没有内容，不需要压缩')
    this.run(lane,{id:randomBytes(6).toString('hex'),text:'/compact',compact:true,from})
  }
  on_compact(lane,arg) {
    // With further words it is a message for the agent, as any other unknown command.
    if (arg) return this.submit(lane,{text:'/compact '+arg,files:[]})
    this.compact(lane)
    this.say('🗜 正在压缩上下文，完成后会通知你。')
  }
  async on_usage(lane) {
    const u=lane.config.usage,lines=[`📊 模型用量 · ${names[lane.agent]}`]
    lines.push(u?`上下文：${tokens(u.used)}${u.size?` / ${tokens(u.size)}（${Math.round(u.used/u.size*100)}%）`:''}`+(u.count?`\n${u.label}：${tokens(u.count)} tokens`:''):
      '上下文：完成一轮对话后显示')
    try {
      const q=await this.quota(lane)
      for (const g of q.groups) lines.push(g.name+g.windows.map(w=>`\n  ${w.name}：剩余 ${w.left}%${w.resets?`，${clock(w.resets)} 重置`:''}`).join(''))
      if (q.week!==null) lines.push(`近 7 天：${tokens(q.week)} tokens`)
      for (const n of q.notes) lines.push('⚠️ '+n.text+(n.until?`${clock(n.until)} 到期。`:''))
    } catch(e) {lines.push('⚠️ '+e.message)}
    this.say(lines.join('\n\n'))
  }
  async recall(lane,count) {
    const turns=(await this.past(lane,count)).filter(t=>t.user||t.answer||t.running)
    if (!turns.length) return '这个会话还没有对话内容。'
    const size=count===1?1500:500
    const cut=(text,n)=>text.length>n?text.slice(0,n)+`…（共 ${text.length} 字）`:text
    return (count===1?'🕘 最近一轮对话':`🕘 最近 ${turns.length} 轮对话`)+turns.map(t=>{
      const answer=t.answer.replace(/^[ \t]*\[\[send:(.+?)\]\][ \t]*$/gm,(_,p)=>'[文件 '+basename(p.trim())+']').trim()
      return `\n\n👤 ${cut(t.user,300)||'（无文字）'}\n🤖 ${answer?cut(answer,size):t.running?'（正在执行）':'（没有文字回复）'}`
    }).join('')
  }
  async on_history(lane,arg) {
    if (!lane.config.session) return this.say('当前是新会话，还没有对话。可用 /list 查看其他会话。')
    if (arg && !/^\d{1,2}$/.test(arg)) return this.say('用法：/history [轮数]，最多 10 轮')
    this.say(await this.recall(lane,Math.min(Math.max(Number(arg)||3,1),10)))
  }
  on_menu(lane) {
    this.say(`📋 常用命令
当前：${basename(lane.dir)} · ${names[lane.agent]} · ${lane.config.mode||'default'} 模式

/status  看任务进度
/stop  停止当前任务
/history  看最近的对话
/usage  看模型用量和剩余额度
/new  开始新会话
/list  列出会话，/switch 序号 切换
/dir  列出项目，/dir 序号 切换
/agent  切换 Codex 或 Antigravity
/mode  切换权限模式
/send 路径  把电脑上的文件发过来

直接发文字就是下达任务。发送「菜单」可再次显示，/help 查看全部命令。`)
  }
  on_current(lane) {this.say(this.overview(lane))}
  conversation(lane) {
    return lane.config.session?`会话 ${lane.config.session}`:'新会话，尚未开始'
  }
  setting(lane) {
    lane.approveAll=false
    this.save()
    this.onchange()
    if (lane.busy) {
      lane.stale=true
      return '当前任务结束后生效。'
    }
    this.drop(lane)
    return '下一条消息起生效。'
  }
  on_mode(lane,arg) {
    const now=lane.config.mode||'default'
    if (!arg) return this.say('权限模式\n\n'+Object.entries(modes).map(([k,v])=>`${k===now?'▶':'◻'} ${k}  ${v}`).join('\n')+'\n\n/mode <名称> 切换')
    if (!Object.hasOwn(modes,arg)) return this.say('没有这个模式。可用 '+Object.keys(modes).join('、'))
    lane.config.mode=arg
    this.say(`✅ 权限模式：${arg}，${modes[arg]}。${this.setting(lane)}${arg==='yolo'?'\n⚠️ Agent 可以不经确认执行任何命令，用完请切回 default。':''}`)
  }
  async on_model(lane,arg) {
    arg=arg.replace(/^switch\s+/,'')
    if (!arg) return this.say(`当前模型：${lane.config.model||'CLI 默认'}\n可用：${(await this.session(lane).models()).join('、')}\n\n/model <名称> 切换，/model default 恢复默认`)
    if (!/^[a-zA-Z0-9][\w.:/[\]-]{0,80}$/.test(arg)) return this.say('模型名称无效。')
    delete lane.config.effort
    if (arg==='default') delete lane.config.model
    else lane.config.model=arg
    this.say(`✅ 模型：${lane.config.model||'CLI 默认'}。${this.setting(lane)}`)
  }
  overview(lane) {
    return `项目：${basename(lane.dir)}\nAgent：${names[lane.agent]}\n模式：${lane.config.mode||'default'}\n${this.conversation(lane)}`
  }
  switched(lane) {
    this.save()
    this.say('✅ 已切换\n'+this.overview(lane)+(lane.busy?`\n状态：${lane.step}`:''))
    if (lane.requests.length) this.prompt(lane)
  }
  on_agent(lane,arg) {
    if (arg==='agy') arg='antigravity'
    if (!arg) return this.say('Agent\n\n'+Object.keys(this.bins).map(a=>`${a===lane.agent?'▶':'◻'} ${a}  ${names[a]}`).join('\n')+'\n\n/agent <名称> 切换')
    if (!Object.hasOwn(this.bins,arg)) return this.say('没有这个 Agent。可用 '+Object.keys(this.bins).join('、'))
    this.state.agent=arg
    this.switched(this.current())
  }
  on_dir(lane,arg) {
    const {state}=this
    if (!arg) return this.say('项目目录\n\n'+state.dirs.map((d,i)=>`${d===state.dir?'▶':'◻'} ${i+1}. ${d.replace(homedir(),'~')}`).join('\n')+'\n\n/dir <序号> 切换，/dir - 返回上一个')
    const wanted=arg==='-'?state.previous:/^\d+$/.test(arg)?state.dirs[arg-1]:
      arg.startsWith('~/')?join(homedir(),arg.slice(2)):resolve(lane.dir,arg)
    const real=wanted && this.root(wanted)
    if (!real) return this.say('不能切换到这个目录。它需要存在，并且在电脑启动时用 --project 允许的目录内。')
    if (!state.dirs.includes(real)) state.dirs.push(real)
    if (real!==state.dir) state.previous=state.dir
    state.dir=real
    this.switched(this.current())
  }
  on_send(lane,arg) {
    if (!arg) return this.say('用法：/send <文件路径>')
    const {real,error}=this.sendable(arg,lane.dir)
    if (error) return this.say('❌ '+error)
    this.push({file:real})
  }
  on_status(lane) {
    const others=[...this.lanes.values()].filter(l=>l!==lane && l.busy)
    this.say(this.overview(lane)+`\n模型：${lane.config.model||'CLI 默认'}\n状态：`+(lane.busy?`${lane.step}，已运行 ${Math.max(1,Math.round((Date.now()-lane.since)/60000))} 分钟，排队 ${lane.queue.length} 条`:'空闲')+
      others.map(l=>`\n\n[${basename(l.dir)} · ${names[l.agent]}] ${l.step}`).join(''))
  }
  on_help() {this.say(help)}

  // ---- typing indicator ----
  async refreshTicket() {
    if (!this.api || this.ticket && Date.now()-this.ticketTime<600_000) return
    try {
      this.ticket=await this.api.ticket(this.state.owner,this.state.context)
      this.ticketTime=Date.now()
      this.typing()
    } catch {}
  }
  typing() {
    const on=!this.closed && !!this.ticket && [...this.lanes.values()].some(l=>l.busy && !l.requests.length)
    if (on===!!this.typer) return
    const tell=()=>this.api.typing(this.state.owner,this.ticket,on).catch(()=>{})
    clearInterval(this.typer)
    this.typer=on?setInterval(tell,5000):null
    tell()
  }
  async close() {
    const busy=[...this.lanes.values()].filter(l=>l.busy)
    if (busy.length) this.say('⚠️ 电脑端已停止，正在执行的任务已中断。请重新启动后检查进度。')
    this.closed=true
    this.table?.close()
    clearInterval(this.typer)
    clearTimeout(this.stageTimer)
    for (const lane of this.lanes.values()) this.drop(lane)
    await Promise.race([this.outbox,new Promise(r=>setTimeout(r,3000).unref())])
    this.save()
  }
}

// Polls until the signal aborts.
export async function poll({api,hub,state,save,signal,log=()=>{},onReady=()=>{},sleep}) {
  sleep ||= ms=>new Promise(resolve=>{
    const t=setTimeout(resolve,ms)
    signal.addEventListener('abort',()=>{clearTimeout(t);resolve()},{once:true})
  })
  let delay=1000,ready=false,warned=false
  while (!signal.aborted) {
    let r
    try {
      r=await api.updates(state.cursor,signal)
      if (r.errcode===-14 || r.ret===-14) {
        log('微信登录已失效。请按 Ctrl+C 停止，再用 --login 重新扫码。一小时后会自动重试一次')
        await sleep(3600_000)
        continue
      }
      if (r.ret || r.errcode) throw Error(`微信网关返回 ret=${r.ret} errcode=${r.errcode}`)
    } catch(e) {
      if (signal.aborted) return
      if (!warned) log('连接微信失败，正在重试: '+e.message)
      warned=true
      await sleep(delay)
      delay=Math.min(delay*2,30000)
      continue
    }
    if (warned) log('微信连接已恢复')
    delay=1000
    warned=false
    if (!ready) {ready=true;onReady()}
    for (const m of r.msgs||[]) {
      try {await hub.receive(m)} catch(e) {log('处理消息失败: '+e.message)}
    }
    if (r.get_updates_buf) {
      state.cursor=r.get_updates_buf
      save()
    }
    hub.polled(!r.msgs?.length)
  }
}
