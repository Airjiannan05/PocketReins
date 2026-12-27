// What the phone app can see and do. Shares projects, conversations and tasks with WeChat.
import {randomBytes} from 'node:crypto'
import {appendFileSync,closeSync,mkdirSync,openSync,readdirSync,readFileSync,readSync,rmSync,statSync,writeFileSync} from 'node:fs'
import {readdir,stat} from 'node:fs/promises'
import {homedir,hostname} from 'node:os'
import {basename,dirname,join,relative,resolve,sep} from 'node:path'
import {imageType,mimeOf,names,safeName} from '../wechat/hub.js'
import {maxMedia} from '../wechat/ilink.js'
import {modes} from '../wechat/sessions.js'
import {changes,diff,valid} from './changes.js'
import {addProject,folders,occupied,removeProject} from './projects.js'
import {Table} from './table.js'
import {track} from './track.js'
import {redo,revert,undone} from './undo.js'

const queueLimit=5,fileLimit=10
// Raw bytes per message. Small enough that a stop or an approval never waits long behind one.
export const pieceSize=256*1024
const cut=(text,n)=>text.length>n?text.slice(0,n)+`\n…（已截断，全文共 ${text.length} 字）`:text

// Installed packages and caches, and what LaTeX leaves next to a paper.
const clutter=new Set(['node_modules','__pycache__','venv'])
const leftover=/\.(aux|log|out|toc|lof|lot|bbl|blg|bcf|fls|fdb_latexmk|synctex\.gz|run\.xml|pyc|tmp|swp)$|~$/i
const shown=name=>!name.startsWith('.') && !clutter.has(name)
// The files changed last, nearest folders first. Bounded, so that a huge project cannot hold up the answer.
export async function recent(root,{limit=8,most=20000,time=1000}={}) {
  const found=[],folders=[root],end=Date.now()+time
  let seen=0
  for (let i=0;i<folders.length && seen<most && Date.now()<end;i++) {
    const list=(await readdir(folders[i],{withFileTypes:true}).catch(()=>[])).filter(e=>shown(e.name))
    seen+=list.length
    // Links are not followed: they may lead out of the project or in circles.
    folders.push(...list.filter(e=>e.isDirectory()).map(e=>join(folders[i],e.name)))
    const files=list.filter(e=>e.isFile() && !leftover.test(e.name)).slice(0,most)
    found.push(...(await Promise.all(files.map(async e=>{
      const path=join(folders[i],e.name),s=await stat(path).catch(()=>null)
      return s && {path:relative(root,path),name:e.name,size:s.size,time:s.mtimeMs}
    }))).filter(Boolean))
    found.sort((a,b)=>b.time-a.time).splice(limit)
  }
  return found
}

export class Desk {
  constructor(hub,{version='',release=null,root=''}={}) {
    Object.assign(this,{hub,version,release,root})
    // Commands made for an earlier run of this program are refused.
    this.epoch=randomBytes(9).toString('hex')
    this.uploads=new Map()
    this.table=new Table(hub)
    this.kept=join(dirname(hub.inbox),'undone')
    this.writing=Promise.resolve()
  }
  // Files arrive in order, piece by piece, into the same private folder as those from WeChat.
  put({file,name,size,offset,data}) {
    if (typeof file!=='string' || !/^[\w-]{22}$/.test(file) || typeof data!=='string') throw Error('文件数据无效')
    if (!Number.isSafeInteger(size) || size<1 || size>maxMedia) throw Error('文件为空或超过 50 MB')
    const piece=Buffer.from(data,'base64url')
    if (!piece.length || piece.length>pieceSize) throw Error('文件数据无效')
    let u=this.uploads.get(file)
    if (offset===0) {
      if (u) this.discard(file)
      // Forgotten uploads make room for new ones.
      while (this.uploads.size>=2*fileLimit) this.discard(this.uploads.keys().next().value)
      const dir=join(this.hub.inbox,randomBytes(6).toString('hex'))
      mkdirSync(dir,{mode:0o700})
      u={path:join(dir,safeName(name)),size,got:0}
      writeFileSync(u.path,'',{mode:0o600})
      this.uploads.set(file,u)
    }
    if (!u || u.got!==offset || u.size!==size || u.got+piece.length>size) throw Error('文件传输中断，请重新添加')
    if (!offset) Object.assign(u,{type:imageType(piece)})
    appendFileSync(u.path,piece)
    u.got+=piece.length
  }
  discard(file) {
    const u=this.uploads.get(file)
    this.uploads.delete(file)
    if (u) rmSync(dirname(u.path),{recursive:true,force:true})
  }
  take(ids=[]) {
    if (!Array.isArray(ids) || ids.length>fileLimit) throw Error(`一次最多发送 ${fileLimit} 个文件`)
    const found=[...new Set(ids)].map(id=>this.uploads.get(id))
    if (found.some(u=>!u || u.got!==u.size)) throw Error('有文件没有传完，请重新添加')
    for (const id of ids) this.uploads.delete(id)
    return found.map(u=>({path:u.path,size:u.size,image:!!u.type,mime:u.type && mimeOf('x'+u.type)}))
  }
  // One piece of a file that the agent named. Every request passes the same path rules.
  get(lane,{path,offset,stamp}) {
    const {real,error}=this.hub.sendable(String(path),lane.dir)
    if (error) throw Error(error.replace('发送','读取'))
    const s=statSync(real),now=`${s.size}-${s.mtimeMs}`
    if (!Number.isSafeInteger(offset) || offset<0 || offset>=s.size) throw Error('文件位置无效')
    if (offset && stamp!==now) throw Error('文件在传输时被修改了，请重试')
    const buffer=Buffer.alloc(Math.min(pieceSize,s.size-offset)),fd=openSync(real,'r')
    let n
    try {n=readSync(fd,buffer,0,buffer.length,offset)} finally {closeSync(fd)}
    return {name:basename(real),size:s.size,mime:mimeOf(real),stamp:now,data:buffer.subarray(0,n).toString('base64url')}
  }
  // One piece of the app's own update. The hash ties every piece to the version the phone was offered.
  apk({offset,sha256}) {
    const r=this.release
    if (!r || r.sha256!==sha256) throw Error('电脑上的更新包已变化，请重试')
    if (!Number.isSafeInteger(offset) || offset<0 || offset>=r.size) throw Error('文件位置无效')
    return {data:r.data.subarray(offset,offset+pieceSize).toString('base64url')}
  }
  // Folder contents for the file browser. Same boundary as everything else: the allowed projects.
  async files(lane,path) {
    const dir=this.hub.root(resolve(lane.dir,String(path||'.')))
    if (!dir) throw Error('只能查看允许的项目目录')
    const all=[]
    for (const name of readdirSync(dir)) {
      if (!shown(name)) continue
      // Broken links and unreadable entries are left out.
      try {
        const s=statSync(join(dir,name))
        if (s.isDirectory() || s.isFile()) all.push({name,dir:s.isDirectory(),size:s.size,time:s.mtimeMs})
      } catch {}
    }
    all.sort((a,b)=>b.dir-a.dir || a.name.localeCompare(b.name,'zh-CN',{numeric:true}))
    const root=this.hub.state.dirs.filter(d=>dir===d || dir.startsWith(d+sep)).sort((a,b)=>b.length-a.length)[0]||dir
    return {path:dir,root,recent:dir===root?await recent(root):[],name:basename(dir),up:this.hub.root(dirname(dir))||null,entries:all.slice(0,300),hidden:Math.max(0,all.length-300)}
  }
  // Stored turns, newest first. Bounded so that the answer always fits into one message.
  async history(lane,count) {
    if (!Number.isSafeInteger(count) || count<1 || count>60) throw Error('轮数无效')
    if (!lane.config.session) return {turns:[],more:false}
    const past=(await this.hub.past(lane,count)).reverse(),turns=[]
    let more=past.length===count && count<60
    let room=300_000
    // Compacting leaves a turn without any text.
    for (const t of past) if (t.user||t.answer||t.running) {
      const turn={user:cut(t.user,4000),answer:cut(t.answer,20000),running:!!t.running}
      room-=turn.user.length+turn.answer.length
      if (room<0) {more=false;break}
      turns.push(turn)
    }
    return {turns,more}
  }
  // The version on disk. Another one than the running version means that a restart is due.
  installed() {
    try {return JSON.parse(readFileSync(join(this.root,'package.json'),'utf8')).version} catch {return this.version}
  }
  status(lane) {
    const {hub}=this,newest=this.root?this.installed():this.version,id=lane.config.session,quote=s=>`'${s.replaceAll("'","'\\''")}'`
    return {service:!!this.service,leaving:!!this.service?.leaving,newer:newest===this.version?'':newest,active:hub.active(),resume:id?`cd ${quote(lane.dir)} && ${quote(hub.bins[lane.agent])} ${lane.agent==='codex'?'resume':'--conversation'} ${id}`:'',up:Date.now()-hub.started,lanes:[...hub.lanes.values()].filter(l=>l===lane || l.busy || l.unseen).map(l=>({dir:l.dir,agent:l.agent,name:basename(l.dir),
      here:l===lane,busy:!!l.busy,ask:!!l.requests.length,step:l.busy?l.step:l.unseen?'已结束，还没查看':'空闲',since:l.busy?l.since:null,
      task:l.busy?cut(l.busy.text,120):'',queue:l.queue.length}))}
  }
  // Changes files of the project. One after another, and never while an agent is at work there.
  write(dir,work) {
    const mine=this.writing.then(()=>{
      if (occupied(this.hub,dir)) throw Error('Agent 正在这个项目里工作，请等任务结束')
      return work()
    })
    this.writing=mine.catch(()=>{})
    return mine
  }
  // The project itself, or a folder inside of it that has a git of its own.
  repo(lane,name) {
    if (!name) return lane.dir
    valid(name)
    const dir=join(lane.dir,name)
    if (this.hub.root(dir)!==dir) throw Error('只能查看允许的项目目录')
    return dir
  }
  known(v) {return !!v && this.hub.state.dirs.includes(v.dir) && Object.hasOwn(this.hub.bins,v.agent)}
  lane(view) {
    const {hub}=this
    // A phone that just opened the app has no view yet: it continues where it was.
    const v=view||hub.state.appView
    return this.known(v)?hub.lane(v.dir,v.agent):hub.current()
  }
  // `client.sent` remembers which conversation the phone already has.
  snapshot(client) {
    const {hub}=this,lane=this.lane(client.view),r=lane.requests[0],turn=lane.busy?.turn
    const rev=`${this.epoch}/${lane.key}/${lane.feed}`
    const fresh=client.sent!==rev
    client.sent=rev
    if (!client.seated) client.table=null
    return {
      round:{busy:this.table.busy(lane.dir)},table:client.seated?this.table.view(lane.dir,client):undefined,
      epoch:this.epoch,computer:hostname(),wechat:!!hub.api,modes,version:this.version,
      release:this.release && {version:this.release.version,code:this.release.code,size:this.release.size,sha256:this.release.sha256},
      projects:hub.state.dirs.map(d=>({dir:d,name:basename(d),path:d.replace(homedir(),'~')})),
      adds:!!hub.state.allow?.length,
      agents:Object.keys(hub.bins).map(id=>({id,name:names[id]})),
      view:{dir:lane.dir,agent:lane.agent},
      mode:lane.config.mode||'default',model:lane.config.model||'',effort:lane.config.effort||'',usage:lane.config.usage||null,session:lane.config.session||'',approveAll:!!lane.approveAll,
      busy:turn?{id:turn.id,step:lane.step,since:lane.since,steps:turn.steps.slice(-12),partial:turn.partial||''}:null,
      queue:lane.queue.map(t=>({id:t.id,text:cut(t.text||'（文件）',300)+(t.files?.length?` [${t.files.length} 个文件]`:'')})),
      request:r?{key:r.key,tool:r.tool,detail:r.detail||'',questions:r.questions}:null,waiting:lane.requests.length,
      tasks:[...hub.lanes.values()].filter(l=>l!==lane && (l.busy || l.unseen))
        .map(l=>({dir:l.dir,agent:l.agent,name:basename(l.dir),step:l.busy?l.step:'已结束',ask:!!l.requests.length,busy:!!l.busy})),
      loading:!!lane.loading,trouble:lane.trouble||'',rev,
      turns:fresh?lane.turns.map(({id,user,answer,status,started,ended,steps})=>
        ({id,user:cut(user,4000),answer:cut(answer,20000),status,started,ended,steps:steps?.length||0})):undefined
    }
  }
  look(client,view) {
    client.view=view
    const lane=this.lane(view),{state}=this.hub
    if (this.known(view) && (state.appView?.dir!==view.dir || state.appView.agent!==view.agent)) {
      state.appView={dir:view.dir,agent:view.agent}
      this.hub.save()
    }
    if (client.visible) lane.unseen=false
    this.hub.load(lane)
    return lane
  }
  // Returns data for the phone, or throws an error that is shown there.
  async handle(client,m) {
    const {hub}=this
    client.visible=!!m.visible
    client.seated=!!m.seated
    const lane=this.look(client,m.view)
    if (m.op==='sync') {
      if (m.reload) client.sent=client.table=null
      return
    }
    if (m.epoch!==this.epoch) throw Error('电脑端已重启，请核对后再操作一次')
    const free=()=>{if (lane.busy) throw Error('当前任务还在执行，请先停止或等待完成')}
    if (m.op==='send') {
      if (typeof m.text!=='string' || !m.text.trim() && !m.files?.length || m.text.length>20000) throw Error('请输入 1 至 20000 个字符')
      if (lane.busy && lane.queue.length>=queueLimit) throw Error(`排队已满（${queueLimit} 条），请等待当前任务完成`)
      const task={id:randomBytes(6).toString('hex'),text:m.text.trim()||'请查看我发来的文件。',files:this.take(m.files),from:'app'}
      if (lane.busy) {
        lane.queue.push(task)
        hub.onchange()
      } else hub.run(lane,task)
    } else if (m.op==='put') this.put(m)
    else if (m.op==='drop') this.discard(m.file)
    else if (m.op==='get') return this.get(this.lane(m.at),m)
    else if (m.op==='apk') return this.apk(m)
    else if (m.op==='stop') {
      if (lane.busy?.turn.id!==m.target) throw Error('这个任务已经结束')
      await hub.halt(lane)
    } else if (m.op==='cancel') {
      const before=lane.queue.length
      lane.queue=lane.queue.filter(t=>t.id!==m.target)
      if (lane.queue.length===before) throw Error('这条消息已经开始执行')
      hub.onchange()
    } else if (m.op==='answer') {
      const r=lane.requests[0]
      if (!r || r.key!==m.key) throw Error('这项请求已经处理过了')
      if (r.questions) {
        const answers={}
        for (const q of r.questions) {
          const a=m.answers?.[q.key]
          if (!Array.isArray(a) || !a.length || !a.every(x=>typeof x==='string' && x.trim() && x.length<4000)) throw Error('请回答所有问题')
          if (q.strict && !(a.length===1 && q.options.some(o=>o.label===a[0]))) throw Error('请选择一个选项')
          answers[q.key]=a
        }
        hub.resolve(lane,{allow:true,answers})
      } else {
        if (!['yes','no','all'].includes(m.choice)) throw Error('无效的选择')
        if (m.choice==='all') lane.approveAll=true
        if (m.choice==='no') lane.denied=true
        hub.resolve(lane,{allow:m.choice!=='no'})
      }
      if (r.shown) hub.say('✅ 已在 App 中处理。')
    } else if (m.op==='sessions') return (await hub.fetchList(lane)).map(s=>({...s,title:cut(s.title,120)}))
    else if (m.op==='switch') {
      free()
      if (!(lane.listed||[]).some(s=>s.id===m.session)) throw Error('没有找到这个会话，请刷新列表')
      if (m.session!==lane.config.session) hub.choose(lane,m.session)
      hub.load(lane)
    } else if (m.op==='new') {
      free()
      await hub.renew(lane)
      hub.load(lane)
    } else if (m.op==='models') return hub.session(lane).models()
    else if (m.op==='efforts') return hub.session(lane).efforts()
    else if (m.op==='usage') return hub.quota(lane)
    else if (m.op==='history') return this.history(lane,m.count)
    else if (m.op==='status') return this.status(lane)
    else if (m.op==='restart') {
      if (!this.service) throw Error('电脑端不在后台运行，请在电脑上重新启动')
      this.service.leave()
    } else if (m.op==='files') return this.files(lane,m.path)
    else if (m.op==='folders') return folders(hub,m.path)
    else if (m.op==='project-add') return addProject(hub,m.dir)
    else if (m.op==='project-remove') removeProject(hub,m.dir)
    else if (['changes','diff','track','revert','undone','redo'].includes(m.op)) {
      const dir=this.repo(lane,m.repo),read=p=>hub.sendable(p,dir)
      if (m.op==='changes') return {...await changes(dir,m.rev,read),undone:undone(dir,this.kept).list.length}
      if (m.op==='diff') return diff(dir,m,read)
      if (m.op==='undone') return undone(dir,this.kept)
      return this.write(dir,()=>m.op==='track'?track(dir,{start:m.start===true}):m.op==='revert'?revert(dir,m,this.kept):redo(dir,m,this.kept))
    }
    else if (m.op==='compact') hub.compact(lane,'app')
    else if (m.op==='set') {
      if (m.name==='mode' && Object.hasOwn(modes,m.value)) lane.config.mode=m.value
      else if (m.name==='model' && (m.value==='' || /^[a-zA-Z0-9][\w.:/[\]-]{0,80}$/.test(m.value))) {
        // The levels differ from model to model.
        delete lane.config.effort
        if (m.value) lane.config.model=m.value
        else delete lane.config.model
      } else if (m.name==='effort' && m.value==='') delete lane.config.effort
      else if (m.name==='effort' && /^[a-z]{2,12}$/.test(m.value)) lane.config.effort=m.value
      else throw Error('无效的设置')
      return hub.setting(lane)
    } else if (m.op==='table-say') {
      if (typeof m.text!=='string' || !m.text.trim() && !m.files?.length || m.text.length>8000) throw Error('请输入 1 至 8000 个字符')
      this.table.say(lane.dir,m.text.trim()||'请看我放到桌面上的文件。',m.to||undefined,()=>this.take(m.files))
    } else if (m.op==='table-again') this.table.again(lane.dir,m.rounds)
    else if (m.op==='table-export') return this.table.export(lane.dir,m.place,m.language)
    else if (m.op==='table-sum') this.table.sum(lane.dir,m.by)
    else if (m.op==='table-stop') await this.table.stop(lane.dir)
    else if (m.op==='table-new') this.table.fresh(lane.dir)
    else if (m.op==='table-options') return this.table.options(lane.dir,String(m.agent))
    else if (m.op==='table-set') this.table.set(lane.dir,String(m.agent),m.name,m.value)
    else if (m.op==='table-list') return this.table.list(lane.dir)
    else if (m.op==='table-open') this.table.open(lane.dir,m.meeting)
    else if (m.op==='share') {
      // An explicit tap. Files named by the agent are never sent to WeChat from here on their own.
      if (!hub.api) throw Error('电脑端没有连接微信')
      const {real,error}=hub.sendable(String(m.path),lane.dir)
      if (error) throw Error(error)
      hub.push({file:real})
      return '正在发到微信'
    } else throw Error('电脑端不支持这个操作，请更新')
  }
}
