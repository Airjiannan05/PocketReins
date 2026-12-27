import {language,languages,remarks,say,setLanguage,tr} from './i18n.js'
import {Link} from './link.js'
import {markdown} from './markdown.js'
import {decode,encode,parseAppInvitation,uid} from './protocol.js'
import {roundTable} from './table.js'

const $=id=>document.getElementById(id)
const native=window.ConnectNative
const icons={back:'M19 12H5m6-6-6 6 6 6',table:'M3 9a9 4 0 1 0 18 0a9 4 0 1 0-18 0M12 13v7M8 20h8',plus:'M12 5v14M5 12h14',down:'m7 10 5 5 5-5',up:'M12 20V4m-7 7 7-7 7 7',close:'M6 6l12 12M6 18 18 6',
  grid:'M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h6v6h-6z',
  pulse:'M3 12h4l3-8 4 16 3-8h4',clock:'M12 7v5l3 2M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0',
  chart:'M5 20V11M12 20V4M19 20v-6',folder:'M3 18V6q0-1 1-1h5l2 3h9q1 0 1 1v9q0 1-1 1H4q-1 0-1-1z',
  diff:'M12 4v10M7 9h10M7 19h10',
  shrink:'M4 9h5V4M20 9h-5V4M4 15h5v5M20 15h-5v5',spark:'M12 3l2 7 7 2-7 2-2 7-2-7-7-2 7-2z',list:'M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01',
  chat:'M4 17V6q0-2 2-2h12q2 0 2 2v10q0 2-2 2H9l-5 3z',
  gear:'M4 6h9m4 0h3M4 12h3m4 0h9M4 18h8m4 0h4M17 6a2 2 0 1 1-4 0 2 2 0 1 1 4 0M11 12a2 2 0 1 1-4 0 2 2 0 1 1 4 0M16 18a2 2 0 1 1-4 0 2 2 0 1 1 4 0'}
function icon(node,name) {
  const svg=document.createElementNS('http://www.w3.org/2000/svg','svg')
  svg.setAttribute('viewBox','0 0 24 24')
  const p=svg.appendChild(document.createElementNS(svg.namespaceURI,'path'))
  for (const [k,v] of Object.entries({d:icons[name],fill:'none',stroke:'currentColor','stroke-width':2,'stroke-linecap':'round','stroke-linejoin':'round'})) p.setAttribute(k,v)
  node.append(svg)
  return node
}
for (const node of document.querySelectorAll('[data-i]')) icon(node,node.dataset.i)
// The words in the page itself. Buttons with a picture carry them in their label.
const fixed=[...document.querySelectorAll('[data-t]')].map(n=>[n,n.getAttribute('aria-label')||n.textContent])
function speak(to) {
  setLanguage(to)
  document.documentElement.lang=language()==='en'?'en':'zh-CN'
  for (const [n,text] of fixed) {
    if (n.hasAttribute('aria-label')) n.setAttribute('aria-label',tr(text))
    else n.textContent=tr(text)
  }
}
function el(tag,cls,text) {
  const n=document.createElement(tag)
  if (cls) n.className=cls
  if (text) n.textContent=text
  return n
}
function button(text,cls,act) {
  const b=el('button',cls,text)
  b.type='button'
  b.onclick=act
  return b
}
const modeNames={default:'逐次询问',edit:'自动改文件',plan:'只分析',yolo:'跳过审批'}
const span=ms=>{
  const s=Math.max(0,Math.round(ms/1000))
  return s<60?say`${s} 秒`:say`${Math.floor(s/60)} 分 ${s%60} 秒`
}
const clock=t=>new Date(t).toLocaleTimeString(language()==='en'?'en-GB':'zh-CN',{hour:'2-digit',minute:'2-digit',hourCycle:'h23'})
const ago=time=>{
  const m=Math.round((Date.now()-time)/60000)
  return m<1?say`刚刚`:m<60?say`${m} 分钟前`:m<1440?say`${Math.round(m/60)} 小时前`:say`${Math.round(m/1440)} 天前`
}

let table,state,view,turns=[],saved,linked='连接中',toastTimer,stream,scanTimer
// The answer being composed for the open question, so that an update does not wipe it.
let draft={}
const drafts={},input=$('message'),feed=$('feed')
const place=()=>view?view.agent+':'+view.dir:''
function toast(text) {
  clearTimeout(toastTimer)
  $('toast').textContent=tr(text)
  $('toast').hidden=false
  toastTimer=setTimeout(()=>$('toast').hidden=true,4000)
}
let told=false,fresh=false
const link=new Link({
  status(text) {
    linked=text
    $('status').textContent=tr(text)
    $('status').className=link.online?'online':''
    controls()
    table?.controls()
    // The lasting notification starts with the first contact and then follows the connection.
    if (link.online?!told:told) native?.linked?.(told=link.online)
    if (link.online && !document.hidden) offer()
  },
  state:update,
  persist(info) {
    if (native && !native.save(JSON.stringify(info))) throw Error('save')
    saved=info
    fresh=true
  },
  failed(text) {show(false);toast(text)}
})
// Allowed only now, in the dialog or in the system settings: the background connection can start.
window.noticesAllowed=()=>{if (link.online) native?.linked?.(true)}
link.kept=()=>!!native?.keeps?.() && native.notificationsEnabled()
// Right after pairing: without notifications nobody hears that a task is done.
function offer() {
  if (!fresh) return
  fresh=false
  if (native && !native.notificationsEnabled()) sheet(say`任务有结果时通知你？`,el('p','',say`任务结束或需要你确认时，手机会弹出通知。通知里不显示内容。`),
    button(say`开启通知`,'primary',()=>{closeSheet();native.requestNotifications()}),button(say`以后再说`,'plain',closeSheet))
}
link.context=()=>({view,epoch:state?.epoch,seated:!!table?.open})
// Resolves to undefined after telling the user about a failure.
async function ask(op,params) {
  try {
    const data=await link.call(op,params)
    return data===undefined?true:data
  } catch(e) {toast(e.message)}
}

// ---- state from the computer ----
// What the user should hear about while the app is not on screen, in this conversation and in all others.
function news(before,s) {
  const was=t=>before.tasks.find(o=>o.dir===t.dir && o.agent===t.agent),all=new Set()
  if (s.request && s.request.key!==before.request?.key || s.tasks.some(t=>t.ask && !was(t)?.ask)) all.add('ask')
  if (before.busy && !s.busy || s.tasks.some(t=>!t.busy && was(t)?.busy)) all.add('done')
  if (before.round?.busy && !s.round?.busy) all.add('round')
  return all
}
function update(s) {
  // A late answer about a project that is no longer on screen.
  if (view && (s.view.dir!==view.dir || s.view.agent!==view.agent) && s.projects.some(p=>p.dir===view.dir) && s.agents.some(a=>a.id===view.agent)) return
  const before=state
  state=s
  const moved=place()!==s.view.agent+':'+s.view.dir
  view=s.view
  // Text that was shared before the first contact stays.
  if (moved) input.value=drafts[place()]||(before?'':input.value)
  if (s.turns) {
    turns=s.turns
    drawFeed(moved || before?.session!==s.session)
  } else if (before?.loading!==s.loading || before?.trouble!==s.trouble) drawFeed()
  if (document.hidden && before && !moved) for (const kind of news(before,s)) native?.notify(kind)
  $('round').hidden=!s.round
  $('round').classList.toggle('on',!!s.round?.busy)
  table.update(s)
  $('project').firstChild.textContent=s.projects.find(p=>p.dir===view.dir)?.name||view.dir
  $('agents').replaceChildren(...s.agents.map(a=>button(a.name,a.id===view.agent?'on':'',()=>go({dir:view.dir,agent:a.id}))))
  $('mode').textContent=tr(modeNames[s.mode]||s.mode)
  $('mode').className='chip'+(s.mode==='yolo'?' hot':'')
  $('model').textContent=s.model||say`默认模型`
  $('sessions').lastChild.textContent=s.session?say`会话`:say`新会话`
  $('tasks').replaceChildren(...s.tasks.map(t=>button(say`${t.name} · ${s.agents.find(a=>a.id===t.agent)?.name}：${t.ask?say`等待你确认`:tr(t.step)}`,t.ask?'ask':'',()=>go(t))))
  $('queue').replaceChildren(...s.queue.map(q=>{
    const row=el('div')
    row.append(el('span','',say`排队：${remarks(q.text)}`),button(say`取消`,'',()=>ask('cancel',{target:q.id})))
    return row
  }))
  drawUpdate()
  drawLive()
  if (before?.request?.key!==s.request?.key) drawAsk()
  controls()
}
function go(to) {
  drafts[place()]=input.value
  closeSheet()
  view={dir:to.dir,agent:to.agent}
  input.value=drafts[place()]||''
  turns=[]
  feed.replaceChildren(empty(say`正在打开…`))
  $('ask').hidden=true
  if (state) state.request=null
  ask('sync',{reload:true})
}
function empty(title,text) {
  const box=el('div','empty')
  box.append(el('h2','',title))
  if (text) box.append(el('p','',text))
  return box
}
// ---- files from the computer ----
const piece=256*1024,megabytes=n=>n<1048576?Math.max(1,Math.round(n/1024))+' KB':(n/1048576).toFixed(1)+' MB'
// Hands over one piece after another. Stops as soon as the user leaves (`going` turns false).
async function fetchFile(path,where,each,going=()=>true) {
  for (let offset=0,size=1,stamp;offset<size;) {
    const r=await link.call('get',{path,offset,stamp,at:where})
    if (!going()) return false
    const bytes=decode(r.data)
    if (!bytes.length) throw Error(say`文件不完整，请重试`)
    ;({size,stamp}=r)
    offset+=bytes.length
    await each(bytes,r,offset)
  }
  return true
}
async function preview(path,back) {
  const note=el('p','',say`正在读取…`),mark=sheet(path.split('/').pop(),note),parts=[],where=view
  const buttons=()=>[...(native?.createFile?[button(say`保存到手机`,'quiet',()=>save(path,where))]:[]),...(back?[button(say`返回`,'plain',()=>showFile(path,back))]:[])]
  let mime
  try {
    if (isText(path)) {
      // The first piece is plenty to read on a phone.
      const r=await link.call('get',{path,offset:0,at:where}),bytes=decode(r.data)
      if (!mark.isConnected) return
      return $('content').replaceChildren(el('pre','filetext',new TextDecoder().decode(bytes,{stream:true})),
        ...(r.size>bytes.length?[el('p','',say`只显示开头 ${megabytes(bytes.length)}，全文 ${megabytes(r.size)}，请保存后查看。`)]:[]),...buttons())
    }
    if (!await fetchFile(path,where,(bytes,r,done)=>{
      parts.push(bytes)
      mime=r.mime
      note.textContent=say`正在读取 ${megabytes(done)} / ${megabytes(r.size)}`
    },()=>mark.isConnected)) return
    const img=el('img','preview')
    img.src=URL.createObjectURL(new Blob(parts,{type:mime}))
    img.onload=img.onerror=()=>URL.revokeObjectURL(img.src)
    if (!mark.isConnected) return
    $('content').replaceChildren(img,...buttons())
  } catch(e) {
    if (mark.isConnected) closeSheet()
    toast(e.message)
  }
}
let saving
window.fileReady=ok=>saving?.(ok)
async function save(path,where=view) {
  if (saving || updating) return toast(updating?say`正在下载更新，请稍候`:say`正在保存另一个文件，请稍候`)
  const name=path.split('/').pop()
  // The system asks where to put the file, so the app needs no storage permission.
  const place=new Promise(resolve=>{saving=resolve})
  let opened=false
  try {
    if (!native?.createFile?.(name)) throw Error(say`无法打开系统的保存界面`)
    if (!await place) return
    opened=true
    // Wait until the app is back in front and connected.
    for (let i=0;i<50 && !link.online;i++) await new Promise(r=>setTimeout(r,300))
    await fetchFile(path,where,(bytes,r,done)=>{
      if (!native.writeFile(btoa(Array.from(bytes,b=>String.fromCharCode(b)).join('')))) throw Error(say`写入失败，请检查手机存储空间`)
      toast(say`正在保存 ${megabytes(done)} / ${megabytes(r.size)}`)
    })
    opened=false
    if (!native.closeFile(true)) throw Error(say`写入失败，请检查手机存储空间`)
    toast(say`已保存 ${name}`)
  } catch(e) {
    // Never leave half a file that looks complete.
    if (opened) native.closeFile(false)
    toast(e.message)
  } finally {saving=null}
}
// ---- updates of this app, fetched from the computer ----
let mine={},updating=false
try {mine=JSON.parse(native?.version?.()||'{}')} catch {}
const newer=()=>mine.code && state?.release?.code>mine.code?state.release:null
window.installResult=text=>toast(text)
function drawUpdate() {
  const r=newer()
  $('update').hidden=!r
  if (r && !updating) $('update').textContent=say`App 有新版本 ${r.version}，点此更新`
}
async function install(r) {
  if (saving || updating) return toast(say`正在传输另一个文件，请稍候`)
  updating=true
  closeSheet()
  try {
    if (!native.beginUpdate()) throw Error(say`无法写入更新包，请检查手机存储空间`)
    for (let offset=0;offset<r.size;) {
      const bytes=decode((await link.call('apk',{offset,sha256:r.sha256})).data)
      if (!bytes.length) throw Error(say`更新包不完整，请重试`)
      if (!native.writeFile(btoa(Array.from(bytes,b=>String.fromCharCode(b)).join('')))) throw Error(say`写入失败，请检查手机存储空间`)
      offset+=bytes.length
      $('update').textContent=say`正在下载更新 ${Math.floor(offset/r.size*100)}%`
    }
    const problem=native.installUpdate(r.sha256)
    if (problem) throw Error(problem)
    toast(say`已交给系统安装，如有提示请确认`)
  } catch(e) {
    native.closeFile(false)
    toast(e.message)
  } finally {
    updating=false
    drawUpdate()
  }
}
$('update').onclick=()=>{
  const r=newer()
  if (!r || updating) return
  if (!native.canInstall()) return sheet(say`允许 PocketReins 安装更新`,el('p','',say`安卓要求先允许一次。打开「允许来自此来源的应用」后返回，再点一次更新。`),
    button(say`去设置`,'primary',()=>{closeSheet();native.allowInstall()}))
  sheet(say`更新到 ${r.version}？`,el('p','',say`当前是 ${mine.name}。更新包 ${megabytes(r.size)}，从你的电脑加密下载。`),
    el('p','',say`安装时 App 会关闭，完成后请重新打开。配对会保留，电脑上的任务继续执行。`),
    button(say`下载并安装`,'primary',()=>install(r)),button(say`以后再说`,'quiet',closeSheet))
}
const chip=path=>{
  const row=el('div','file')
  row.append(el('span','','📎 '+path.split('/').pop()))
  if (/\.(png|jpe?g|gif|webp)$/i.test(path)) row.append(button(say`查看`,'',()=>preview(path)))
  if (native?.createFile) row.append(button(say`保存`,'',()=>save(path)))
  if (state.wechat) row.append(button(say`发到微信`,'',async()=>{
    const r=await ask('share',{path})
    if (r) toast(r)
  }))
  return row
}
const nearEnd=()=>feed.scrollHeight-feed.scrollTop-feed.clientHeight<90
function drawFeed(jump) {
  const end=jump || nearEnd(),top=feed.scrollTop
  const parts=[]
  if (state.trouble) parts.push(el('div','meta','⚠️ '+tr(state.trouble)))
  if (!turns.length) parts.push(state.loading?empty(say`正在读取对话…`):state.session?empty(say`这个会话还没有内容`):
    empty(say`开始新会话`,say`告诉 ${state.agents.find(a=>a.id===view.agent)?.name||'Agent'} 你想在这个项目里做什么。`))
  else if (state.loading) parts.push(el('div','meta',say`正在读取之前的对话…`))
  for (const t of turns) {
    if (t.user) parts.push(el('div','user',remarks(t.user)))
    if (t.status==='running') {
      const live=el('div')
      live.id='live'
      parts.push(live)
      continue
    }
    const answer=el('div','answer '+t.status)
    answer.append(markdown(remarks(t.answer)||(t.status==='stopped'?say`⏹ 已停止。已写入的改动不会回滚。`:t.status==='other'?say`这一轮正在电脑上执行。`:say`（没有文字回复）`),chip))
    parts.push(answer)
    const foot=el('div','meta foot')
    if (t.ended) foot.append(el('span','',say`${clock(t.ended)} · 用时 ${span(t.ended-t.started)}`))
    if (t.answer) foot.append(button(say`复制`,'',()=>copy(t.answer)))
    if (t.ended && t===turns.at(-1)) foot.append(button(say`看改动`,'',()=>showChanges()))
    if (foot.firstChild) parts.push(foot)
  }
  feed.replaceChildren(...parts)
  drawLive()
  feed.scrollTop=end?feed.scrollHeight:top
}
function drawLive() {
  const box=$('live'),b=state.busy
  if (!box || !b) return
  const end=nearEnd(),top=el('div','top')
  top.append(el('span','dot'),el('span','',tr(b.step)+' · '+span(Date.now()-b.since)),button(say`停止`,'',()=>ask('stop',{target:b.id})))
  box.replaceChildren(top,...b.steps.filter(s=>s.detail).slice(-4).map(s=>el('div','step',tr(s.step)+'  '+s.detail)))
  if (b.partial) box.appendChild(el('div','text')).append(markdown(b.partial,p=>el('p','','📎 '+p)))
  if (end) feed.scrollTop=feed.scrollHeight
}
setInterval(()=>{
  const label=document.querySelector('#live .top span:nth-child(2)')
  if (label && state?.busy) label.textContent=tr(state.busy.step)+' · '+span(Date.now()-state.busy.since)
  table.tick()
},1000)

// ---- approvals ----
function drawAsk() {
  const r=state.request,box=$('ask')
  draft={}
  box.hidden=!r
  if (!r) return box.replaceChildren()
  const answer=async(params,node)=>{
    for (const b of box.querySelectorAll('button')) b.disabled=true
    if (!await ask('answer',{key:r.key,...params})) for (const b of box.querySelectorAll('button')) b.disabled=false
  }
  if (!r.questions) {
    const row=el('div','row')
    row.append(button(say`拒绝`,'no',()=>answer({choice:'no'})),button(say`允许`,'yes',()=>answer({choice:'yes'})))
    box.replaceChildren(el('h2','',say`需要你确认：${tr(r.tool)}`),el('pre','detail',remarks(r.detail)||say`（没有提供内容）`),row,
      button(say`本次会话都允许`,'plain',()=>answer({choice:'all'})))
    box.scrollTop=0
    return
  }
  const parts=[]
  for (const q of r.questions) {
    parts.push(el('h2','',remarks(q.text)))
    const options=q.options.map(o=>{
      const b=button('','option',()=>{
        const now=draft[q.key]||[]
        draft[q.key]=q.multi?(now.includes(o.label)?now.filter(x=>x!==o.label):[...now,o.label]):[o.label]
        options.forEach((n,i)=>n.classList.toggle('on',draft[q.key].includes(q.options[i].label)))
        if (free) free.value=''
      })
      const text=b.appendChild(el('span','',o.label))
      if (o.description) text.append(el('small','',o.description))
      return b
    })
    const free=q.strict?null:el('input')
    if (free) {
      free.placeholder=q.options.length?say`或输入其他回答`:say`输入回答`
      free.oninput=()=>{
        draft[q.key]=free.value.trim()?[free.value.trim()]:[]
        options.forEach(n=>n.classList.remove('on'))
      }
    }
    parts.push(...options,...(free?[free]:[]))
  }
  const row=el('div','row')
  row.append(button(say`提交`,'yes',()=>{
    if (r.questions.some(q=>!draft[q.key]?.length)) return toast(say`请回答所有问题`)
    answer({answers:draft})
  }))
  box.replaceChildren(...parts,row)
}

// ---- files to the computer ----
// One tray for the message and one for the round table. Uploads of both go one after another.
let line=Promise.resolve(),picking
function tray(box,changed) {
  const t={list:[],
    get ready() {return t.list.every(a=>a.ready)},
    get ids() {return t.list.map(a=>a.id)},
    draw() {
      box.replaceChildren(...t.list.map(a=>{
        const item=el('div',a.failed?'bad':'')
        if (a.thumb) item.appendChild(el('img')).src=a.thumb
        item.append(el('span','',a.name+' · '+(tr(a.failed)||(a.ready?megabytes(a.size):Math.floor(a.sent/a.size*100)+'%'))),
          icon(button('','',()=>{
            t.release([a.id])
            if (link.online) link.call('drop',{file:a.id}).catch(()=>{})
          }),'close'))
        item.lastChild.setAttribute('aria-label',say`移除 ${a.name}`)
        return item
      }))
      changed()
    },
    release(ids) {
      for (const a of t.list) if (ids.includes(a.id) && a.thumb) URL.revokeObjectURL(a.thumb)
      t.list=t.list.filter(a=>!ids.includes(a.id))
      t.draw()
    },
    async upload(a) {
      try {
        // Picking a file sends the app to the background for a moment.
        for (let i=0;i<100 && !link.online;i++) await new Promise(r=>setTimeout(r,300))
        while (a.sent<a.size) {
          const data=encode(new Uint8Array(await a.file.slice(a.sent,a.sent+piece).arrayBuffer()))
          if (!t.list.includes(a)) return
          await link.call('put',{file:a.id,name:a.name,size:a.size,offset:a.sent,data})
          a.sent=Math.min(a.sent+piece,a.size)
          t.draw()
        }
        a.ready=true
      } catch(e) {
        a.failed='上传失败'
        toast(e.message||say`无法读取这个文件`)
      }
      t.draw()
    },
    add(files) {
      for (const file of files) {
        if (t.list.length>=10) {toast(say`一次最多发送 10 个文件`);break}
        if (!file.size || file.size>50*1048576) {toast(say`${file.name} 为空或超过 50 MB`);continue}
        const a={id:uid(),file,name:file.name||'file.bin',size:file.size,sent:0,thumb:/^image\//.test(file.type)?URL.createObjectURL(file):''}
        t.list.push(a)
        line=line.then(()=>t.upload(a))
      }
      t.draw()
    },
    pick() {
      const from=id=>()=>{
        closeSheet()
        picking=t
        $(id).click()
      }
      sheet(say`添加图片或文件`,option(say`图片`,say`从相册选择，可多选`,false,from('pickImage')),option(say`文件`,say`每个不超过 50 MB`,false,from('pickFile')))
    }
  }
  return t
}
const attached=tray($('files'),()=>controls())
for (const id of ['pickImage','pickFile']) $(id).onchange=e=>{
  (picking||attached).add([...e.target.files])
  e.target.value=''
}
$('attach').onclick=attached.pick
// Shared from another app. It only lands in the composer: nothing is sent before the user says so.
window.received=async()=>{
  let r
  try {r=JSON.parse(native?.shared?.()||'null')} catch {}
  if (!r || !r.text && !r.files.length) return
  if (!saved?.key || !saved.host) return toast(say`请先连接电脑，再从其他 App 分享`)
  closeSheet()
  if (table.open) table.show(false)
  if (r.text) write(r.text.slice(0,20000))
  const files=[]
  for (const f of r.files) {
    if (f.size>50*1048576) {toast(say`${f.name} 为空或超过 50 MB`);continue}
    try {
      const answer=await fetch('shared/'+f.id)
      if (!answer.ok) throw 0
      files.push(new File([await answer.blob()],f.name,{type:f.type}))
    } catch {toast(say`无法读取分享的文件 ${f.name}`)}
  }
  attached.add(files)
  if (files.length || r.text) toast(say`已放进输入框，请核对项目后发送`)
}

// ---- composer ----
function controls() {
  input.placeholder=!state?say`等待电脑连接…`:state.busy?say`继续输入，会排在当前任务之后…`:say`输入任务…`
  $('send').disabled=!link.online || !!input.sending || !attached.ready || !input.value.trim() && !attached.list.length
  input.style.height='auto'
  input.style.height=input.scrollHeight+'px'
}
input.oninput=controls
$('send').onclick=async()=>{
  const text=input.value,where=place()
  input.sending=true
  controls()
  const sent=attached.ids
  const ok=await ask('send',{text:text.trim()?text:say`请查看我发来的文件。`,files:sent})
  input.sending=false
  if (ok) {
    attached.release(sent)
    if (place()===where && input.value===text) input.value=''
    if (drafts[where]===text) drafts[where]=''
    feed.scrollTop=feed.scrollHeight
  }
  controls()
}

// ---- sheets ----
function closeSheet() {
  clearTimeout(scanTimer)
  stream?.getTracks().forEach(t=>t.stop())
  stream=null
  $('veil').hidden=true
  $('content').replaceChildren()
}
function sheet(title,...nodes) {
  closeSheet()
  $('toast').hidden=true
  $('title').textContent=title
  $('content').replaceChildren(...nodes)
  $('veil').hidden=false
  // Lets a slow answer find out whether its sheet is still open.
  return $('content').firstChild
}
function option(title,note,on,act) {
  const b=button('','option'+(on?' on':''),act),text=b.appendChild(el('span','',title))
  if (note) text.append(el('small','',note))
  return b
}
$('close').onclick=closeSheet
$('veil').onclick=e=>{if (e.target===$('veil')) closeSheet()}
window.goBack=()=>{
  if (!$('veil').hidden) closeSheet()
  else if (table.open) table.show(false)
  else return false
  return true
}
// ---- round table ----
table=roundTable({$,el,button,option,sheet,closeSheet,load,markdown,chip,ask,toast,copy,ago,clock,span,tray,preview,save:native?.createFile?save:null,online:()=>link.online,
  // The minutes become an ordinary task, which the user can change before sending it.
  hand(agent,text) {
    table.show(false)
    drafts[agent+':'+view.dir]=text
    if (agent===view.agent) input.value=text
    else go({dir:view.dir,agent})
    controls()
    input.focus()
  }})
$('round').onclick=()=>table.show(true)
const projectNote=()=>el('p','',say`要从手机添加项目，先在电脑上运行一次 ./pocketreins service install --allow ~/Projects，把 ~/Projects 换成放项目的目录。`)
$('project').onclick=()=>{
  if (!state) return
  sheet(say`项目`,...state.projects.map(p=>option(p.name,p.path,p.dir===view.dir,()=>go({dir:p.dir,agent:view.agent}))),
    state.adds?button(say`添加项目`,'quiet',()=>showFolders()):projectNote(),
    ...(state.projects.length>1?[button(say`移除项目`,'plain',showRemove)]:[]))
}
// Folders on the computer from which projects may be added.
function showFolders(path='') {
  load(say`添加项目`,say`正在读取…`,'folders',{path},r=>{
    const nodes=[]
    if (r.path) nodes.push(el('p','path',r.path))
    if (r.can) nodes.push(button(say`添加「${r.name}」`,'primary',async()=>{
      const added=await ask('project-add',{dir:r.path})
      if (!added) return
      toast(say`已添加 ${r.name}`)
      go({dir:added.dir,agent:view.agent})
    }))
    else if (r.added) nodes.push(el('p','',say`这个目录已经在项目列表里。`))
    if (r.entries.length) nodes.push(el('h3','',r.can||r.added?say`或选择里面的文件夹`:say`选择文件夹`),
      ...r.entries.map(e=>option('📁 '+e.name,[e.added && say`已添加`,e.git && 'git'].filter(Boolean).join(' · '),false,()=>showFolders(e.dir))))
    else if (!r.can) nodes.push(el('p','',say`这里没有可以添加的文件夹。`))
    if (r.hidden) nodes.push(el('p','',say`还有 ${r.hidden} 项没有显示。`))
    if (r.up!==null) nodes.push(button(say`返回上一级`,'plain',()=>showFolders(r.up)))
    return nodes
  })
}
function showRemove() {
  sheet(say`移除哪个项目？`,...state.projects.map(p=>option(p.name,p.path,false,()=>sheet(say`移除「${p.name}」？`,
    el('p','',say`只是从手机上移除，电脑上的文件和对话都会保留。`),
    ...(state.adds?[]:[el('p','note',say`现在不能从手机添加项目，移除后要在电脑上才能加回来。`)]),
    button(say`确认移除`,'danger',async()=>{
      if (!await ask('project-remove',{dir:p.dir})) return
      closeSheet()
      toast(say`已移除 ${p.name}`)
    }),button(say`取消`,'quiet',closeSheet)))))
}
$('mode').onclick=()=>{
  if (!state) return
  const set=async value=>{
    const r=await ask('set',{name:'mode',value})
    if (r) {closeSheet();toast(r)}
  }
  sheet(say`权限模式`,...Object.entries(state.modes).map(([id,text])=>option(tr(modeNames[id]||id),tr(text),id===state.mode,()=>{
    if (id!=='yolo') return set(id)
    sheet(say`跳过所有审批？`,el('p','',say`Agent 可以不经确认运行任何命令、修改或删除任何文件。用完请切回「逐次询问」。`),
      button(say`确认跳过审批`,'danger',()=>set(id)),button(say`取消`,'quiet',closeSheet))
  })))
}
$('model').onclick=async()=>{
  if (!state) return
  const mark=sheet(say`模型`,el('p','',say`正在读取可用模型…`))
  const models=await ask('models')
  if (!mark.isConnected) return
  if (!Array.isArray(models)) return closeSheet()
  const set=async value=>{
    const r=await ask('set',{name:'model',value})
    if (r) {closeSheet();toast(r)}
  }
  sheet(say`模型`,option(say`默认模型`,say`使用电脑上 CLI 的设置`,!state.model,()=>set('')),...models.map(m=>option(m,'',m===state.model,()=>set(m))))
}
$('sessions').onclick=async()=>{
  if (!state) return
  const fresh=button(say`开始新会话`,'primary',async()=>{if (await ask('new')) closeSheet()})
  const mark=sheet(say`会话`,fresh,el('p','',say`正在读取会话列表…`))
  const list=await ask('sessions')
  if (!mark.isConnected) return
  if (!Array.isArray(list)) return closeSheet()
  $('content').replaceChildren(fresh,...(list.length?list.map(s=>option(remarks(s.title),ago(s.time),s.id===state.session,async()=>{
    if (s.id===state.session || await ask('switch',{session:s.id})) closeSheet()
  })):[el('p','',say`这个项目还没有会话。`)]))
}
// ---- tools: everything that needed a typed command before ----
const row=(k,v)=>{
  const n=el('div','row2')
  n.append(el('span','',k),el('b','',v))
  return n
}
const tokens=n=>{
  const [big,B,small,S]=language()==='en'?[1e6,'M',1e3,'K']:[1e8,' 亿',1e4,' 万']
  return n>=big?(n/big).toFixed(1)+B:n>=small?(n/small).toFixed(1)+S:String(n)
}
const when=t=>{
  const d=new Date(t),time=clock(t)
  return d.toDateString()===new Date().toDateString()?time:`${language()==='en'?d.toLocaleDateString('en-GB',{day:'numeric',month:'short'}):`${d.getMonth()+1} 月 ${d.getDate()} 日`} ${time}`
}
async function copy(text) {
  try {await navigator.clipboard.writeText(text)} catch {
    const area=document.body.appendChild(el('textarea'))
    area.value=text
    area.select()
    const ok=document.execCommand('copy')
    area.remove()
    if (!ok) return toast(say`复制失败`)
  }
  toast(say`已复制`)
}
// Opens a sheet, asks the computer and fills the sheet unless the user has left it.
async function load(title,wait,op,params,show) {
  const mark=sheet(title,el('p','',wait))
  const data=await ask(op,params)
  if (!mark.isConnected) return
  if (!data || data===true) return closeSheet()
  $('content').replaceChildren(...show(data))
}
function meter(name,part,note,low) {
  const box=el('div','meter'),bar=el('div','bar2'),fill=bar.appendChild(el('i'))
  fill.style.width=Math.min(100,Math.max(0,part))+'%'
  if (low) fill.className=low
  box.append(row(name,note),bar)
  return box
}
async function showUsage() {
  const u=state.usage,nodes=[el('h3','',say`当前会话`)]
  if (u?.size) {
    const part=Math.round(u.used/u.size*100)
    nodes.push(meter(say`上下文`,part,say`${tokens(u.used)} / ${tokens(u.size)}（${part}%）`,part>=90?'bad':part>=70?'warn':''))
  } else nodes.push(el('p','',u?say`上下文 ${tokens(u.used)} tokens`:say`完成一轮对话后，这里会显示上下文占用。`))
  if (u?.count) nodes.push(row(tr(u.label),tokens(u.count)+' tokens'))
  const wait=el('p','',say`正在读取账户额度…`)
  sheet(say`模型用量`,...nodes,el('h3','',say`账户额度`),wait)
  let q
  try {q=await link.call('usage')} catch(e) {wait.textContent=tr(e.message);return}
  if (!wait.isConnected) return
  const parts=q.notes.map(n=>el('p','note',n.until?say`${tr(n.text)} ${when(n.until)} 到期。`:tr(n.text)))
  for (const g of q.groups) {
    if (q.groups.length>1) parts.push(el('b','',tr(g.name)))
    for (const w of g.windows) parts.push(meter(tr(w.name),w.left,w.resets?say`剩余 ${w.left}% · ${when(w.resets)} 重置`:say`剩余 ${w.left}%`,w.left<10?'bad':w.left<30?'warn':''))
  }
  if (q.week!==null) parts.push(row(say`近 7 天`,tokens(q.week)+' tokens'))
  wait.replaceWith(...parts,button(say`刷新`,'quiet',showUsage))
}
function showTurn(t,back) {
  const answer=el('div','answer')
  answer.append(markdown(remarks(t.answer)||(t.running?say`（正在执行）`:say`（没有文字回复）`),chip))
  sheet(say`对话详情`,...(t.user?[el('div','user',remarks(t.user))]:[]),answer,...(t.answer?[button(say`复制回复`,'quiet',()=>copy(t.answer))]:[]),button(say`返回列表`,'plain',back))
}
const flat=(text,n)=>{
  const line=text.replace(/\[\[send:.+?\]\]/g,'').replace(/[#*`]/g,'').replace(/\s+/g,' ').trim()
  return line.length>n?line.slice(0,n)+'…':line
}
function showHistory(count=20) {
  if (!state.session) return sheet(say`历史记录`,el('p','',say`当前是新会话，还没有对话。`),button(say`查看其他会话`,'quiet',()=>$('sessions').click()))
  const render=r=>{
    const draw=()=>r.turns.length?[...r.turns.map(t=>option(flat(remarks(t.user),60)||say`（无文字）`,flat(remarks(t.answer),90)||(t.running?say`正在执行`:say`没有文字回复`),false,
      ()=>showTurn(t,()=>sheet(say`历史记录`,...draw())))),...(r.more?[button(say`加载更早的对话`,'quiet',()=>showHistory(Math.min(60,count+20)))]:[])]:[el('p','',say`这个会话还没有对话内容。`)]
    return draw()
  }
  load(say`历史记录`,say`正在读取对话…`,'history',{count},render)
}
function showStatus() {
  const called=l=>`${l.name} · ${state.agents.find(a=>a.id===l.agent)?.name}`
  load(say`任务状态`,say`正在读取…`,'status',{},r=>{
    const up=Math.floor(r.up/60000)
    return [...r.lanes.map(l=>option(l.here?say`${called(l)}（当前）`:called(l),
      [l.ask?say`等待你确认`:tr(l.step),l.since && say`已运行 ${span(Date.now()-l.since)}`,l.queue && say`排队 ${l.queue} 条`,remarks(l.task)].filter(Boolean).join(' · '),l.here,()=>l.here?closeSheet():go(l))),
    ...(state.busy?[button(say`停止当前任务`,'danger',()=>{ask('stop',{target:state.busy?.id});closeSheet()})]:[]),
    row(say`权限模式`,tr(modeNames[state.mode]||state.mode)),row(say`模型`,state.model||say`默认`),row(say`电脑端已运行`,up<1?span(r.up):up<60?say`${up} 分`:say`${Math.floor(up/60)} 小时 ${up%60} 分`),
    ...(r.newer?[el('p','note',r.service?say`电脑上已有新版本 ${r.newer}，重启电脑端后生效。`:say`电脑上已有新版本 ${r.newer}。请在运行电脑端的终端按 Ctrl+C，再重新启动。`)]:[]),
    ...(r.service?r.leaving?[el('p','',say`任务结束后，电脑端会自动重启。`)]:[button(say`重启电脑端`,'quiet',()=>sheet(say`重启电脑端？`,
      el('p','',r.active?say`还有 ${r.active} 项任务。全部结束后才会重启，不会中断任务。`:say`大约需要几秒，App 会自动重新连接。`),
      button(say`确认重启`,'primary',async()=>{closeSheet();if (await ask('restart')) toast(r.active?say`任务结束后，电脑端会自动重启。`:say`正在重启电脑端…`)}),button(say`取消`,'quiet',closeSheet)))]:[]),
    ...(r.resume?[button(say`复制在电脑上继续的命令`,'quiet',()=>copy(r.resume))]:[])]
  })
}
const isImage=n=>/\.(png|jpe?g|gif|webp)$/i.test(n)
// Looking into another project does not move the conversation there.
function showFiles(path='') {
  load(say`项目文件`,say`正在读取…`,'files',{path},r=>{
    const inner=r.path.slice(r.root.length).split('/').filter(Boolean),name=dir=>state.projects.find(p=>p.dir===dir)?.name||dir.split('/').pop()
    const nodes=[]
    if (state.projects.length>1) {
      const picks=el('div','picks')
      picks.append(...state.projects.map(p=>button(p.name,p.dir===r.root?'on':'',()=>showFiles(p.dir))))
      nodes.push(picks)
    }
    if (inner.length) {
      const crumbs=el('div','crumbs')
      ;[name(r.root),...inner].forEach((n,i)=>{
        if (i) crumbs.append(el('i','','/'))
        const b=button(n,'',()=>showFiles([r.root,...inner.slice(0,i)].join('/')))
        b.disabled=i===inner.length
        crumbs.append(b)
      })
      nodes.push(crumbs)
    }
    if (r.recent?.length) nodes.push(el('h3','',say`最近修改`),...r.recent.map(e=>{
      const folder=e.path.split('/').slice(0,-1).join('/')
      return option('📄 '+e.name,[ago(e.time),megabytes(e.size),folder].filter(Boolean).join(' · '),false,()=>showFile(r.path+'/'+e.path,r.path))
    }),el('h3','',say`全部文件`))
    nodes.push(...r.entries.map(e=>option((e.dir?'📁 ':'📄 ')+e.name,e.dir?'':megabytes(e.size)+' · '+ago(e.time),false,()=>
      e.dir?showFiles(r.path+'/'+e.name):showFile(r.path+'/'+e.name,r.path))))
    if (!r.entries.length) nodes.push(el('p','',say`这个目录里没有可显示的文件。`))
    if (r.hidden) nodes.push(el('p','',say`还有 ${r.hidden} 项没有显示。`))
    if (!inner.length) nodes.push(button(say`没有看到想要的项目？`,'plain',()=>$('project').click()))
    return nodes
  })
}
const isText=n=>/\.(txt|md|tex|bib|cls|sty|csv|tsv|json|jsonl|ya?ml|toml|ini|cfg|xml|html|css|js|mjs|ts|tsx|jsx|py|sh|c|h|cc|cpp|hpp|java|kt|go|rs|rb|sql|r|m|log)$/i.test(n)
function showFile(path,back) {
  const name=path.split('/').pop()
  sheet(name,el('p','path',path),
    ...(isImage(name)||isText(name)?[button(say`查看`,'primary',()=>preview(path,back))]:[]),
    ...(native?.createFile?[button(say`保存到手机`,'quiet',()=>{closeSheet();save(path)})]:[]),
    button(say`在消息里提到它`,'quiet',()=>{closeSheet();write(path+' ')}),
    ...(state.wechat?[button(say`发到微信`,'quiet',async()=>{closeSheet();const t=await ask('share',{path});if (t) toast(t)})]:[]),
    button(say`返回`,'plain',()=>showFiles(back)))
}
// ---- what changed in the project, from git ----
const kinds={N:'新文件',A:'新文件',D:'已删除',M:'已修改',T:'已修改'}
const amount=f=>{
  const box=el('span','amount')
  if (f.binary) box.append(say`图片或大文件`)
  else if (f.add!==undefined) box.append(el('b','add','+'+f.add),' ',el('b','del','−'+f.del))
  return box
}
// `at.repo` is a folder with a git of its own, inside of a project that only wraps such folders (`at.all`).
function showChanges(rev='',at={}) {
  load(say`代码改动`,say`正在读取…`,'changes',{rev,repo:at.repo},r=>{
    const nodes=[],picks=list=>{
      const box=el('div','picks')
      box.append(...list.map(repo=>button(repo,repo===at.repo?'on':'',()=>showChanges('',{repo,all:list}))))
      return box
    }
    if (!r.git) {
      if (r.inner.length===1) return setTimeout(()=>showChanges('',{repo:r.inner[0],all:r.inner})),[el('p','',say`正在读取…`)]
      if (r.inner.length) nodes.push(el('p','',say`这些文件夹各自用 git 管理，选一个查看：`),picks(r.inner))
      else nodes.push(el('p','',say`这个项目没有用 git 管理，所以看不到改动，也不能撤销。`))
      return [...nodes,button(say`开始记录改动`,r.inner.length?'quiet':'primary',showTrack)]
    }
    const commit=r.rev && r.commits.find(c=>c.id===r.rev)
    if (at.repo) nodes.push(picks(at.all))
    if (r.rev) nodes.push(button(say`返回还没提交的改动`,'quiet',()=>showChanges('',at)),el('p','',commit?commit.title+' · '+ago(commit.time):r.rev.slice(0,8)))
    if (r.total) {
      const sum=row(say`${r.total} 个文件`,'')
      sum.lastChild.replaceWith(amount(r))
      nodes.push(...(r.rev?[]:[el('h3','',r.branch?say`还没提交 · 分支 ${r.branch}`:say`还没提交`)]),sum,...r.files.map(f=>{
        const cut=f.path.lastIndexOf('/'),b=option(f.path.slice(cut+1),[tr(kinds[f.kind]||'已修改'),f.path.slice(0,Math.max(0,cut))].filter(Boolean).join(' · '),false,()=>showDiff(f,r.rev,undefined,at))
        b.classList.add('changed')
        b.append(amount(f))
        return b
      }))
      if (r.total>r.files.length) nodes.push(el('p','',say`只显示前 ${r.files.length} 个文件。`))
    } else nodes.push(el('p','',r.rev?say`这次提交没有改动这个项目的文件。`:say`没有还没提交的改动。`))
    if (!r.rev && r.undone) nodes.push(button(say`撤销过的改动（${r.undone}）`,'quiet',()=>showUndone(at)))
    if (!r.rev && r.commits.length) nodes.push(el('h3','',say`最近的提交`),...r.commits.map(c=>option(c.title,ago(c.time),false,()=>showChanges(c.id,at))))
    return nodes
  })
}
function showTrack() {
  load(say`开始记录改动？`,say`正在查看这个项目…`,'track',{},r=>[
    el('p','',say`会在这个项目里建立 git 记录，把现在的样子作为起点。之后就能看到每个文件改了什么，也能撤销。`),
    row(say`记录的文件`,say`${r.files} 个 · ${megabytes(r.size)}`),
    el('p','',say`只记录代码和文字。图片、PDF、数据、超过 1 MB 的文件和密码类文件不记录，也不能撤销。记录只留在电脑上，不会上传。`),
    ...(r.inner?[el('p','',say`里面有 ${r.inner} 个文件夹已经各自用 git 管理，不会重复记录。`)]:[]),
    button(say`开始记录`,'primary',async()=>{
      sheet(say`开始记录改动`,el('p','',say`正在记录…`))
      if (!await ask('track',{start:true})) return closeSheet()
      toast(say`已开始记录`)
      showChanges()
    }),button(say`取消`,'quiet',closeSheet)])
}
const undoNote={N:'这是新文件，撤销后会从项目里移走。',A:'这是新文件，撤销后会从项目里移走。',D:'这个文件被删除了，撤销后会恢复。'}
function showRevert(f,d,at) {
  sheet(say`撤销这个文件的改动？`,el('p','path',d.path),el('p','',tr(undoNote[f.kind]||'文件会恢复成上次提交时的样子，包括你自己还没提交的修改。')),
    el('p','',say`现在的内容会备份 30 天，可以在「撤销过的改动」里找回。`),
    button(say`确认撤销`,'danger',async()=>{
      if (!await ask('revert',{path:f.path,stamp:d.stamp,repo:at.repo})) return
      toast(say`已撤销 ${f.path.split('/').pop()}`)
      showChanges('',at)
    }),button(say`取消`,'quiet',()=>showDiff(f,'',undefined,at)))
}
function showUndone(at) {
  load(say`撤销过的改动`,say`正在读取…`,'undone',{repo:at.repo},r=>[...(r.list.length?r.list.map(e=>option(e.path.split('/').pop(),[ago(e.time),e.path.split('/').slice(0,-1).join('/')].filter(Boolean).join(' · '),false,()=>
    sheet(say`找回这份改动？`,el('p','path',e.path),el('p','',e.was==='gone'?say`撤销前这个文件是删除状态，找回后会再次删除。`:say`文件会换成撤销前的内容。如果之后又改过，现在的内容也会先备份。`),
      button(say`确认找回`,'primary',async()=>{
        if (!await ask('redo',{undone:e.id,repo:at.repo})) return
        toast(say`已找回 ${e.path.split('/').pop()}`)
        showChanges('',at)
      }),button(say`取消`,'quiet',()=>showUndone(at))))):[el('p','',say`没有撤销过的改动。`)]),button(say`返回`,'plain',()=>showChanges('',at))])
}
function showDiff(f,rev,words,at={}) {
  load(f.path.split('/').pop(),say`正在读取…`,'diff',{path:f.path,rev,words,repo:at.repo},d=>{
    const nodes=[el('p','path',d.path)]
    if (d.hunks.length) {
      const picks=el('div','picks'),box=el('div','diff'+(d.prose?' prose':''))
      picks.append(button(say`逐词对比`,d.words?'on':'',()=>showDiff(f,rev,true,at)),button(say`逐行对比`,d.words?'':'on',()=>showDiff(f,rev,false,at)))
      for (const h of d.hunks) {
        box.append(el('div','at',say`第 ${h.at} 行`+(h.title?' · '+h.title:'')))
        for (const l of h.lines) {
          const whole=l.length && l.every(p=>p[0]===l[0][0])?l[0][0]:' ',line=el('div',{'+':'add','-':'del',' ':''}[whole])
          line.append(...l.map(([k,t])=>k===' '||k===whole?t:el(k==='+'?'ins':'del','',t)))
          if (!line.textContent) line.append(' ')
          box.append(line)
        }
      }
      nodes.push(picks,box)
      if (d.cut) nodes.push(el('p','',say`改动太长，只显示开头部分。`))
    } else nodes.push(el('p','',d.binary?say`图片或大文件无法逐行对比，可以打开看现在的内容。`:say`内容没有变化。`))
    const open=isImage(d.path)||isText(d.path)
    if (f.kind!=='D' && !rev && open) nodes.push(button(say`查看整个文件`,'quiet',()=>preview(d.full)))
    if (!rev) nodes.push(button(say`在消息里提到它`,'quiet',()=>{closeSheet();write(d.full+' ')}))
    if (!rev && d.stamp!=='dir') nodes.push(button(say`撤销这个文件的改动`,'danger',()=>showRevert(f,d,at)))
    nodes.push(button(say`返回`,'plain',()=>showChanges(rev,at)))
    return nodes
  })
}
function showEffort() {
  const set=async value=>{
    const r=await ask('set',{name:'effort',value})
    if (r) {closeSheet();toast(r)}
  }
  load(say`思考强度`,say`正在读取可用选项…`,'efforts',{},list=>list.length?[el('p','',say`越高越仔细，也更慢、更耗额度。切换模型后会恢复默认。`),
    option(say`默认`,say`使用模型的默认设置`,!state.effort,()=>set('')),...list.map(e=>option(tr(e.name),e.id,e.id===state.effort,()=>set(e.id)))]:[el('p','',say`当前模型不支持调整思考强度。`)])
}
function showCompact() {
  if (!state.session) return toast(say`新会话还没有内容，不需要压缩`)
  if (state.busy) return toast(say`请等待当前任务完成`)
  sheet(say`压缩上下文？`,el('p','',say`把之前的对话总结成摘要，腾出空间继续聊。Agent 可能会忘记部分细节，这个操作会用掉一些额度。`),
    button(say`开始压缩`,'primary',async()=>{closeSheet();await ask('compact')}),button(say`取消`,'quiet',closeSheet))
}
// Puts text into the message without sending it.
function write(text) {
  input.value=input.value.trim()?input.value.replace(/\s*$/,'\n')+text:text
  controls()
  input.focus()
}
const phrases=[['继续','继续完成刚才的任务。'],['总结进展','总结一下目前的进展：已完成什么、还剩什么、有没有需要我决定的问题。'],
  ['检查改动','检查当前还没提交的改动，指出错误和风险，先不要修改文件。'],['运行测试','运行这个项目的测试，告诉我结果。如果失败，说明原因，先不要修改。'],
  ['发送成果文件','把刚才生成的主要成果文件发给我。'],['解释一下','用简单的话解释你刚才的回复。']]
$('tools').onclick=()=>{
  if (!state) return
  const u=state.usage,grid=el('div','grid')
  const tile=(name,title,note,act)=>{
    const b=icon(button('','',act),name)
    b.append(el('b','',title),el('small','',note))
    grid.append(b)
  }
  tile('pulse',say`任务状态`,state.busy?tr(state.busy.step):say`空闲`,showStatus)
  tile('clock',say`历史记录`,say`当前会话`,()=>showHistory())
  tile('chart',say`模型用量`,u?.size?say`上下文 ${Math.round(u.used/u.size*100)}%`:say`额度和上下文`,showUsage)
  tile('folder',say`项目文件`,state.projects.find(p=>p.dir===view.dir)?.name||say`查看和保存`,()=>showFiles())
  tile('diff',say`代码改动`,say`改了哪几行`,()=>showChanges())
  tile('spark',say`思考强度`,state.effort||say`默认`,showEffort)
  tile('shrink',say`压缩上下文`,say`腾出空间`,showCompact)
  tile('list',say`常用指令`,say`填入输入框`,()=>sheet(say`常用指令`,...phrases.map(([name,text])=>option(tr(name),tr(text),false,()=>{closeSheet();write(tr(text))}))))
  tile('plus',say`新会话`,say`从头开始`,()=>state.busy?toast(say`请等待当前任务完成`):sheet(say`开始新会话？`,el('p','',say`之前的对话会保留，可以在「会话」里找回。`),
    button(say`开始新会话`,'primary',async()=>{if (await ask('new')) closeSheet()}),button(say`取消`,'quiet',closeSheet)))
  sheet(say`功能`,grid)
}
$('settings').onclick=()=>{
  const nodes=[row(say`电脑`,state?.computer||say`未连接`),row(say`地址`,saved?.host||''),row(say`加密`,say`端到端加密，经 Tailscale 连接`),
    row(say`微信提醒`,state?state.wechat?say`已开启，App 不在前台时提醒`:say`电脑端未登录微信`:say`未知`)]
  const spoken=row(say`语言`,'')
  spoken.lastChild.replaceWith(drawLanguages(el('div','langs')))
  const look=row(say`外观`,''),looks=el('div','langs')
  const drawLooks=()=>looks.replaceChildren(...[['auto',say`自动`],['light',say`浅色`],['dark',say`深色`]].map(([id,name])=>button(name,window.theme.choice()===id?'on':'',()=>{
    window.theme.set(id)
    drawLooks()
  })))
  drawLooks()
  look.lastChild.replaceWith(looks)
  nodes.push(spoken,look,row(say`版本`,say`App ${mine.name||say`未知`} · 电脑端 ${state?.version||say`未知`}`))
  if (newer()) nodes.push(button(say`更新 App 到 ${newer().version}`,'primary',()=>$('update').click()))
  if (native && !native.notificationsEnabled()) nodes.push(button(say`开启系统通知`,'quiet',()=>{native.requestNotifications();closeSheet()}))
  if (native?.keeps && native.notificationsEnabled()) {
    const kept=row(say`后台连接`,''),picks=el('div','langs')
    const draw=()=>picks.replaceChildren(...[[true,say`开`],[false,say`关`]].map(([on,name])=>button(name,native.keeps()===on?'on':'',()=>{
      native.setKeeps(on)
      if (on) native.linked(link.online)
      draw()
    })))
    draw()
    kept.lastChild.replaceWith(picks)
    nodes.push(kept,el('p','',say`开启后，App 在后台也保持连接，任务有结果时弹出通知，通知栏会一直显示一条「已连接」。如果仍收不到，请在系统的电池设置里允许 App 在后台运行，不同手机的叫法不同。`),
      button(say`打开系统的应用设置`,'quiet',()=>native.openBattery()))
  }
  nodes.push(button(say`重新连接`,'quiet',()=>{closeSheet();link.start(saved)}),button(say`移除配对`,'danger',()=>
    sheet(say`移除这台电脑？`,el('p','',say`手机上的密钥会被删除。电脑上的任务继续执行。重新配对时，请在电脑的启动命令后加 --pair。`),
      button(say`确认移除`,'danger',()=>{
        link.stop()
        if (!native || native.clear()) location.reload()
        else toast(say`清除失败，请在系统设置中清除应用数据`)
      }))))
  sheet(say`设置`,...nodes)
}

// ---- language ----
function drawLanguages(box) {
  box.replaceChildren(...Object.entries(languages).map(([id,name])=>{
    const b=button(name,id===language()?'on':'',()=>{
      native?.setLanguage?.(id)
      speak(id)
      drawLanguages($('language'))
      redraw()
      if (!$('veil').hidden) $('settings').click()
    })
    b.lang=id
    return b
  }))
  return box
}
// Everything on screen once more, in the new language.
function redraw() {
  $('status').textContent=tr(linked)
  if (!state) return controls(),$('desk').hidden || feed.replaceChildren(waiting())
  drawFeed()
  update(state)
  drawAsk()
  attached.draw()
  table.redraw()
}
const waiting=()=>empty(say`正在连接电脑…`,say`请保持手机上的 Tailscale 已连接，电脑端程序正在运行。`)

// ---- pairing ----
function show(desk) {
  if (table.open) table.show(false)
  $('welcome').hidden=desk
  $('desk').hidden=!desk
}
function check(code) {
  let invite
  try {invite=parseAppInvitation(code.trim())}
  catch(e) {return toast(/配对码|Tailscale/.test(e.message)?e.message:say`配对码不完整或无效`)}
  const name=el('div','row2')
  name.append(el('span','',say`电脑地址`),el('b','',invite.host))
  sheet(say`连接这台电脑？`,name,el('p','',say`请核对这是你自己的电脑。只扫描自己终端里显示的二维码。`),button(say`确认配对`,'primary',()=>{
    closeSheet()
    show(true)
    feed.replaceChildren(empty(say`正在配对…`,say`请保持手机上的 Tailscale 已连接。`))
    link.start(null,invite).catch(()=>link.failed(say`无法开始配对，请更新 Android System WebView`))
  }))
}
$('manual').onclick=()=>{
  const code=el('textarea')
  code.id='code'
  code.rows=5
  code.placeholder=say`粘贴以 C3. 开头的配对码`
  sheet(say`输入配对码`,code,button(say`下一步`,'primary',()=>check(code.value)))
  code.focus()
}
$('scan').onclick=async()=>{
  const video=el('video')
  video.muted=video.playsInline=true
  sheet(say`扫描配对码`,video,el('p','',say`对准电脑终端里的二维码。扫不出来时，把终端字体调小或窗口放大。`))
  try {
    const media=await navigator.mediaDevices.getUserMedia({video:{facingMode:{ideal:'environment'},width:{ideal:1280}},audio:false})
    if (!video.isConnected) return media.getTracks().forEach(t=>t.stop())
    stream=video.srcObject=media
    await video.play()
    const canvas=el('canvas'),ctx=canvas.getContext('2d',{willReadFrequently:true})
    const frame=()=>{
      if (!stream) return
      if (video.readyState>=2 && video.videoWidth) {
        const scale=Math.min(1,1000/Math.max(video.videoWidth,video.videoHeight))
        const w=canvas.width=Math.round(video.videoWidth*scale),h=canvas.height=Math.round(video.videoHeight*scale)
        ctx.drawImage(video,0,0,w,h)
        const hit=window.jsQR(ctx.getImageData(0,0,w,h).data,w,h)?.data
        if (/^C\d\./.test(hit||'')) return check(hit)
      }
      scanTimer=setTimeout(frame,220)
    }
    frame()
  } catch {closeSheet();toast(say`无法打开摄像头，请允许相机权限或手动输入`)}
}
document.addEventListener('visibilitychange',()=>{
  if (!document.hidden) {
    link.wake?.()
    native?.seen?.()
    window.noticesAllowed()
    window.theme.draw()
  } else {
    if (stream) closeSheet()
    // Tells the computer that reminders should go to WeChat again.
    if (link.online) link.call('sync').catch(()=>{})
  }
})
// Another network: no need to wait for the next attempt.
addEventListener('online',()=>{if (!link.online && (!document.hidden || link.kept())) link.wake?.()})
speak(native?.language?.() ?? (navigator.language.startsWith('zh')?'zh':'en'))
drawLanguages($('language'))
try {saved=JSON.parse(native?.read()||'null')} catch {saved={}}
if (saved?.host && saved.key) {
  show(true)
  feed.replaceChildren(waiting())
  link.start(saved)
} else if (saved) $('old').hidden=false
window.received()
