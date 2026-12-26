import {Link} from './link.js'
import {markdown} from './markdown.js'
import {decode,encode,parseAppInvitation,uid} from './protocol.js'

const $=id=>document.getElementById(id)
const native=window.ConnectNative
const icons={plus:'M12 5v14M5 12h14',down:'m7 10 5 5 5-5',up:'M12 20V4m-7 7 7-7 7 7',close:'M6 6l12 12M6 18 18 6',
  grid:'M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h6v6h-6z',
  pulse:'M3 12h4l3-8 4 16 3-8h4',clock:'M12 7v5l3 2M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0',
  chart:'M5 20V11M12 20V4M19 20v-6',folder:'M3 18V6q0-1 1-1h5l2 3h9q1 0 1 1v9q0 1-1 1H4q-1 0-1-1z',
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
  return s<60?s+' 秒':Math.floor(s/60)+' 分 '+s%60+' 秒'
}
const ago=t=>{
  const m=Math.round((Date.now()-t)/60000)
  return m<1?'刚刚':m<60?m+' 分钟前':m<1440?Math.round(m/60)+' 小时前':Math.round(m/1440)+' 天前'
}

let state,view,turns=[],saved,toastTimer,stream,scanTimer
// The answer being composed for the open question, so that an update does not wipe it.
let draft={}
const drafts={},input=$('message'),feed=$('feed')
const place=()=>view?view.agent+':'+view.dir:''
function toast(text) {
  clearTimeout(toastTimer)
  $('toast').textContent=text
  $('toast').hidden=false
  toastTimer=setTimeout(()=>$('toast').hidden=true,4000)
}
const link=new Link({
  status(text) {
    $('status').textContent=text
    $('status').className=link.online?'online':''
    controls()
  },
  state:update,
  persist(info) {
    if (native && !native.save(JSON.stringify(info))) throw Error('save')
    saved=info
  },
  failed(text) {show(false);toast(text)}
})
link.context=()=>({view,epoch:state?.epoch})
// Resolves to undefined after telling the user about a failure.
async function ask(op,params) {
  try {
    const data=await link.call(op,params)
    return data===undefined?true:data
  } catch(e) {toast(e.message)}
}

// ---- state from the computer ----
function update(s) {
  // A late answer about a project that is no longer on screen.
  if (view && (s.view.dir!==view.dir || s.view.agent!==view.agent) && s.projects.some(p=>p.dir===view.dir) && s.agents.some(a=>a.id===view.agent)) return
  const before=state
  state=s
  const moved=place()!==s.view.agent+':'+s.view.dir
  view=s.view
  if (moved) input.value=drafts[place()]||''
  if (s.turns) {
    turns=s.turns
    drawFeed(moved || before?.session!==s.session)
  } else if (before?.loading!==s.loading || before?.trouble!==s.trouble) drawFeed()
  if (document.hidden && before && (s.request && s.request.key!==before.request?.key || before.busy && !s.busy)) native?.notifyDone()
  $('project').firstChild.textContent=s.projects.find(p=>p.dir===view.dir)?.name||view.dir
  $('agents').replaceChildren(...s.agents.map(a=>button(a.name,a.id===view.agent?'on':'',()=>go({dir:view.dir,agent:a.id}))))
  $('mode').textContent=modeNames[s.mode]||s.mode
  $('mode').className='chip'+(s.mode==='yolo'?' hot':'')
  $('model').textContent=s.model||'默认模型'
  $('sessions').lastChild.textContent=s.session?'会话':'新会话'
  $('tasks').replaceChildren(...s.tasks.map(t=>button(`${t.name} · ${s.agents.find(a=>a.id===t.agent)?.name}：${t.ask?'等待你确认':t.step}`,t.ask?'ask':'',()=>go(t))))
  $('queue').replaceChildren(...s.queue.map(q=>{
    const row=el('div')
    row.append(el('span','','排队：'+q.text),button('取消','',()=>ask('cancel',{target:q.id})))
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
  feed.replaceChildren(empty('正在打开…'))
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
    if (!bytes.length) throw Error('文件不完整，请重试')
    ;({size,stamp}=r)
    offset+=bytes.length
    await each(bytes,r,offset)
  }
  return true
}
async function preview(path,back) {
  const note=el('p','','正在读取…'),mark=sheet(path.split('/').pop(),note),parts=[],where=view
  const buttons=()=>[...(native?.createFile?[button('保存到手机','quiet',()=>save(path,where))]:[]),...(back?[button('返回','plain',()=>showFile(path,back))]:[])]
  let mime
  try {
    if (isText(path)) {
      // The first piece is plenty to read on a phone.
      const r=await link.call('get',{path,offset:0,at:where}),bytes=decode(r.data)
      if (!mark.isConnected) return
      return $('content').replaceChildren(el('pre','filetext',new TextDecoder().decode(bytes,{stream:true})),
        ...(r.size>bytes.length?[el('p','',`只显示开头 ${megabytes(bytes.length)}，全文 ${megabytes(r.size)}，请保存后查看。`)]:[]),...buttons())
    }
    if (!await fetchFile(path,where,(bytes,r,done)=>{
      parts.push(bytes)
      mime=r.mime
      note.textContent=`正在读取 ${megabytes(done)} / ${megabytes(r.size)}`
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
  if (saving || updating) return toast(updating?'正在下载更新，请稍候':'正在保存另一个文件，请稍候')
  const name=path.split('/').pop()
  // The system asks where to put the file, so the app needs no storage permission.
  const place=new Promise(resolve=>{saving=resolve})
  let opened=false
  try {
    if (!native?.createFile?.(name)) throw Error('无法打开系统的保存界面')
    if (!await place) return
    opened=true
    // Wait until the app is back in front and connected.
    for (let i=0;i<50 && !link.online;i++) await new Promise(r=>setTimeout(r,300))
    await fetchFile(path,where,(bytes,r,done)=>{
      if (!native.writeFile(btoa(Array.from(bytes,b=>String.fromCharCode(b)).join('')))) throw Error('写入失败，请检查手机存储空间')
      toast(`正在保存 ${megabytes(done)} / ${megabytes(r.size)}`)
    })
    opened=false
    if (!native.closeFile(true)) throw Error('写入失败，请检查手机存储空间')
    toast('已保存 '+name)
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
  if (r && !updating) $('update').textContent=`App 有新版本 ${r.version}，点此更新`
}
async function install(r) {
  if (saving || updating) return toast('正在传输另一个文件，请稍候')
  updating=true
  closeSheet()
  try {
    if (!native.beginUpdate()) throw Error('无法写入更新包，请检查手机存储空间')
    for (let offset=0;offset<r.size;) {
      const bytes=decode((await link.call('apk',{offset,sha256:r.sha256})).data)
      if (!bytes.length) throw Error('更新包不完整，请重试')
      if (!native.writeFile(btoa(Array.from(bytes,b=>String.fromCharCode(b)).join('')))) throw Error('写入失败，请检查手机存储空间')
      offset+=bytes.length
      $('update').textContent=`正在下载更新 ${Math.floor(offset/r.size*100)}%`
    }
    const problem=native.installUpdate(r.sha256)
    if (problem) throw Error(problem)
    toast('已交给系统安装，如有提示请确认')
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
  if (!native.canInstall()) return sheet('允许 PocketReins 安装更新',el('p','','安卓要求先允许一次。打开「允许来自此来源的应用」后返回，再点一次更新。'),
    button('去设置','primary',()=>{closeSheet();native.allowInstall()}))
  sheet('更新到 '+r.version+'？',el('p','',`当前是 ${mine.name}。更新包 ${megabytes(r.size)}，从你的电脑加密下载。`),
    el('p','','安装时 App 会关闭，完成后请重新打开。配对会保留，电脑上的任务继续执行。'),
    button('下载并安装','primary',()=>install(r)),button('以后再说','quiet',closeSheet))
}
const chip=path=>{
  const row=el('div','file')
  row.append(el('span','','📎 '+path.split('/').pop()))
  if (/\.(png|jpe?g|gif|webp)$/i.test(path)) row.append(button('查看','',()=>preview(path)))
  if (native?.createFile) row.append(button('保存','',()=>save(path)))
  if (state.wechat) row.append(button('发到微信','',async()=>{
    const r=await ask('share',{path})
    if (r) toast(r)
  }))
  return row
}
const nearEnd=()=>feed.scrollHeight-feed.scrollTop-feed.clientHeight<90
function drawFeed(jump) {
  const end=jump || nearEnd(),top=feed.scrollTop
  const parts=[]
  if (state.trouble) parts.push(el('div','meta','⚠️ '+state.trouble))
  if (!turns.length) parts.push(state.loading?empty('正在读取对话…'):state.session?empty('这个会话还没有内容'):
    empty('开始新会话','告诉 '+(state.agents.find(a=>a.id===view.agent)?.name||'Agent')+' 你想在这个项目里做什么。'))
  else if (state.loading) parts.push(el('div','meta','正在读取之前的对话…'))
  for (const t of turns) {
    if (t.user) parts.push(el('div','user',t.user))
    if (t.status==='running') {
      const live=el('div')
      live.id='live'
      parts.push(live)
      continue
    }
    const answer=el('div','answer '+t.status)
    answer.append(markdown(t.answer||(t.status==='stopped'?'⏹ 已停止。已写入的改动不会回滚。':t.status==='other'?'这一轮正在电脑上执行。':'（没有文字回复）'),chip))
    parts.push(answer)
    const foot=el('div','meta foot')
    if (t.ended) foot.append(el('span','',new Date(t.ended).toLocaleTimeString('zh-CN',{hour:'2-digit',minute:'2-digit'})+' · 用时 '+span(t.ended-t.started)))
    if (t.answer) foot.append(button('复制','',()=>copy(t.answer)))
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
  top.append(el('span','dot'),el('span','',b.step+' · '+span(Date.now()-b.since)),button('停止','',()=>ask('stop',{target:b.id})))
  box.replaceChildren(top,...b.steps.filter(s=>s.detail).slice(-4).map(s=>el('div','step',s.step+'  '+s.detail)))
  if (b.partial) box.appendChild(el('div','text')).append(markdown(b.partial,p=>el('p','','📎 '+p)))
  if (end) feed.scrollTop=feed.scrollHeight
}
setInterval(()=>{
  const label=document.querySelector('#live .top span:nth-child(2)')
  if (label && state?.busy) label.textContent=state.busy.step+' · '+span(Date.now()-state.busy.since)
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
    row.append(button('拒绝','no',()=>answer({choice:'no'})),button('允许','yes',()=>answer({choice:'yes'})))
    box.replaceChildren(el('h2','','需要你确认：'+r.tool),el('pre','detail',r.detail||'（没有提供内容）'),row,
      button('本次会话都允许','plain',()=>answer({choice:'all'})))
    box.scrollTop=0
    return
  }
  const parts=[]
  for (const q of r.questions) {
    parts.push(el('h2','',q.text))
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
      free.placeholder=q.options.length?'或输入其他回答':'输入回答'
      free.oninput=()=>{
        draft[q.key]=free.value.trim()?[free.value.trim()]:[]
        options.forEach(n=>n.classList.remove('on'))
      }
    }
    parts.push(...options,...(free?[free]:[]))
  }
  const row=el('div','row')
  row.append(button('提交','yes',()=>{
    if (r.questions.some(q=>!draft[q.key]?.length)) return toast('请回答所有问题')
    answer({answers:draft})
  }))
  box.replaceChildren(...parts,row)
}

// ---- files to the computer ----
let attached=[]
function drawFiles() {
  $('files').replaceChildren(...attached.map(a=>{
    const box=el('div',a.failed?'bad':'')
    if (a.thumb) box.appendChild(el('img')).src=a.thumb
    box.append(el('span','',a.name+' · '+(a.failed||(a.ready?megabytes(a.size):Math.floor(a.sent/a.size*100)+'%'))),
      icon(button('','',()=>detach(a)),'close'))
    box.lastChild.setAttribute('aria-label','移除 '+a.name)
    return box
  }))
  controls()
}
function release(a) {
  if (a.thumb) URL.revokeObjectURL(a.thumb)
  attached=attached.filter(x=>x!==a)
}
function detach(a) {
  release(a)
  drawFiles()
  if (link.online) link.call('drop',{file:a.id}).catch(()=>{})
}
async function upload(a) {
  try {
    // Picking a file sends the app to the background for a moment.
    for (let i=0;i<50 && !link.online;i++) await new Promise(r=>setTimeout(r,300))
    while (a.sent<a.size) {
      const data=encode(new Uint8Array(await a.file.slice(a.sent,a.sent+piece).arrayBuffer()))
      if (!attached.includes(a)) return
      await link.call('put',{file:a.id,name:a.name,size:a.size,offset:a.sent,data})
      a.sent=Math.min(a.sent+piece,a.size)
      drawFiles()
    }
    a.ready=true
  } catch(e) {
    a.failed='上传失败'
    toast(e.message||'无法读取这个文件')
  }
  drawFiles()
}
let line=Promise.resolve()
function add(files) {
  for (const file of files) {
    if (attached.length>=10) {toast('一次最多发送 10 个文件');break}
    if (!file.size || file.size>50*1048576) {toast(file.name+' 为空或超过 50 MB');continue}
    const a={id:uid(),file,name:file.name||'file.bin',size:file.size,sent:0,thumb:/^image\//.test(file.type)?URL.createObjectURL(file):''}
    attached.push(a)
    line=line.then(()=>upload(a))
  }
  drawFiles()
}
for (const id of ['pickImage','pickFile']) $(id).onchange=e=>{
  add([...e.target.files])
  e.target.value=''
}
$('attach').onclick=()=>sheet('添加到消息',option('图片','从相册选择，可多选',false,()=>{closeSheet();$('pickImage').click()}),
  option('文件','每个不超过 50 MB',false,()=>{closeSheet();$('pickFile').click()}))

// ---- composer ----
function controls() {
  input.placeholder=!state?'等待电脑连接…':state.busy?'继续输入，会排在当前任务之后…':'输入任务…'
  $('send').disabled=!link.online || !!input.sending || attached.some(a=>!a.ready) || !input.value.trim() && !attached.length
  input.style.height='auto'
  input.style.height=input.scrollHeight+'px'
}
input.oninput=controls
$('send').onclick=async()=>{
  const text=input.value,where=place()
  input.sending=true
  controls()
  const sent=attached.slice()
  const ok=await ask('send',{text,files:sent.map(a=>a.id)})
  input.sending=false
  if (ok) {
    sent.forEach(release)
    drawFiles()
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
  if ($('veil').hidden) return false
  closeSheet()
  return true
}
$('project').onclick=()=>{
  if (state) sheet('项目',...state.projects.map(p=>option(p.name,p.path,p.dir===view.dir,()=>go({dir:p.dir,agent:view.agent}))),
    el('p','','要增加项目，请在电脑上停止程序，再用 --project 加上目录重新启动。'))
}
$('mode').onclick=()=>{
  if (!state) return
  const set=async value=>{
    const r=await ask('set',{name:'mode',value})
    if (r) {closeSheet();toast(r)}
  }
  sheet('权限模式',...Object.entries(state.modes).map(([id,text])=>option(modeNames[id]||id,text,id===state.mode,()=>{
    if (id!=='yolo') return set(id)
    sheet('跳过所有审批？',el('p','','Agent 可以不经确认运行任何命令、修改或删除任何文件。用完请切回「逐次询问」。'),
      button('确认跳过审批','danger',()=>set(id)),button('取消','quiet',closeSheet))
  })))
}
$('model').onclick=async()=>{
  if (!state) return
  const mark=sheet('模型',el('p','','正在读取可用模型…'))
  const models=await ask('models')
  if (!mark.isConnected) return
  if (!Array.isArray(models)) return closeSheet()
  const set=async value=>{
    const r=await ask('set',{name:'model',value})
    if (r) {closeSheet();toast(r)}
  }
  sheet('模型',option('默认模型','使用电脑上 CLI 的设置',!state.model,()=>set('')),...models.map(m=>option(m,'',m===state.model,()=>set(m))))
}
$('sessions').onclick=async()=>{
  if (!state) return
  const fresh=button('开始新会话','primary',async()=>{if (await ask('new')) closeSheet()})
  const mark=sheet('会话',fresh,el('p','','正在读取会话列表…'))
  const list=await ask('sessions')
  if (!mark.isConnected) return
  if (!Array.isArray(list)) return closeSheet()
  $('content').replaceChildren(fresh,...(list.length?list.map(s=>option(s.title,ago(s.time),s.id===state.session,async()=>{
    if (s.id===state.session || await ask('switch',{session:s.id})) closeSheet()
  })):[el('p','','这个项目还没有会话。')]))
}
// ---- tools: everything that needed a typed command before ----
const row=(k,v)=>{
  const n=el('div','row2')
  n.append(el('span','',k),el('b','',v))
  return n
}
const tokens=n=>n>=1e8?(n/1e8).toFixed(1)+' 亿':n>=1e4?(n/1e4).toFixed(1)+' 万':String(n)
const when=t=>{
  const d=new Date(t),time=d.toLocaleTimeString('zh-CN',{hour:'2-digit',minute:'2-digit',hour12:false})
  return d.toDateString()===new Date().toDateString()?time:`${d.getMonth()+1} 月 ${d.getDate()} 日 ${time}`
}
async function copy(text) {
  try {await navigator.clipboard.writeText(text)} catch {
    const area=document.body.appendChild(el('textarea'))
    area.value=text
    area.select()
    const ok=document.execCommand('copy')
    area.remove()
    if (!ok) return toast('复制失败')
  }
  toast('已复制')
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
  const u=state.usage,nodes=[el('h3','','当前会话')]
  if (u?.size) {
    const part=Math.round(u.used/u.size*100)
    nodes.push(meter('上下文',part,`${tokens(u.used)} / ${tokens(u.size)}（${part}%）`,part>=90?'bad':part>=70?'warn':''))
  } else nodes.push(el('p','',u?`上下文 ${tokens(u.used)} tokens`:'完成一轮对话后，这里会显示上下文占用。'))
  if (u?.count) nodes.push(row(u.label,tokens(u.count)+' tokens'))
  const wait=el('p','','正在读取账户额度…')
  sheet('模型用量',...nodes,el('h3','','账户额度'),wait)
  let q
  try {q=await link.call('usage')} catch(e) {wait.textContent=e.message;return}
  if (!wait.isConnected) return
  const parts=q.notes.map(n=>el('p','note',n.text+(n.until?when(n.until)+' 到期。':'')))
  for (const g of q.groups) {
    if (q.groups.length>1) parts.push(el('b','',g.name))
    for (const w of g.windows) parts.push(meter(w.name,w.left,`剩余 ${w.left}%${w.resets?' · '+when(w.resets)+' 重置':''}`,w.left<10?'bad':w.left<30?'warn':''))
  }
  if (q.week!==null) parts.push(row('近 7 天',tokens(q.week)+' tokens'))
  wait.replaceWith(...parts,button('刷新','quiet',showUsage))
}
function showTurn(t,back) {
  const answer=el('div','answer')
  answer.append(markdown(t.answer||(t.running?'（正在执行）':'（没有文字回复）'),chip))
  sheet('对话详情',...(t.user?[el('div','user',t.user)]:[]),answer,...(t.answer?[button('复制回复','quiet',()=>copy(t.answer))]:[]),button('返回列表','plain',back))
}
const flat=(text,n)=>{
  const line=text.replace(/\[\[send:.+?\]\]/g,'').replace(/[#*`]/g,'').replace(/\s+/g,' ').trim()
  return line.length>n?line.slice(0,n)+'…':line
}
function showHistory(count=20) {
  if (!state.session) return sheet('历史记录',el('p','','当前是新会话，还没有对话。'),button('查看其他会话','quiet',()=>$('sessions').click()))
  const render=r=>{
    const draw=()=>r.turns.length?[...r.turns.map(t=>option(flat(t.user,60)||'（无文字）',flat(t.answer,90)||(t.running?'正在执行':'没有文字回复'),false,
      ()=>showTurn(t,()=>sheet('历史记录',...draw())))),...(r.more?[button('加载更早的对话','quiet',()=>showHistory(Math.min(60,count+20)))]:[])]:[el('p','','这个会话还没有对话内容。')]
    return draw()
  }
  load('历史记录','正在读取对话…','history',{count},render)
}
function showStatus() {
  load('任务状态','正在读取…','status',{},r=>{
    return [...r.lanes.map(l=>option(`${l.name} · ${state.agents.find(a=>a.id===l.agent)?.name}${l.here?'（当前）':''}`,
      [l.ask?'等待你确认':l.step,l.since && '已运行 '+span(Date.now()-l.since),l.queue && `排队 ${l.queue} 条`,l.task].filter(Boolean).join(' · '),l.here,()=>l.here?closeSheet():go(l))),
    ...(state.busy?[button('停止当前任务','danger',()=>{ask('stop',{target:state.busy?.id});closeSheet()})]:[]),
    row('权限模式',modeNames[state.mode]||state.mode),row('模型',state.model||'默认'),row('电脑端已运行',span(r.up).replace(/(\d+) 分.*/,(_,m)=>m>=60?`${Math.floor(m/60)} 小时 ${m%60} 分`:m+' 分')),
    ...(r.resume?[button('复制在电脑上继续的命令','quiet',()=>copy(r.resume))]:[])]
  })
}
const isImage=n=>/\.(png|jpe?g|gif|webp)$/i.test(n)
// Looking into another project does not move the conversation there.
function showFiles(path='') {
  load('项目文件','正在读取…','files',{path},r=>{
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
    if (r.recent?.length) nodes.push(el('h3','','最近修改'),...r.recent.map(e=>{
      const folder=e.path.split('/').slice(0,-1).join('/')
      return option('📄 '+e.name,[ago(e.time),megabytes(e.size),folder].filter(Boolean).join(' · '),false,()=>showFile(r.path+'/'+e.path,r.path))
    }),el('h3','','全部文件'))
    nodes.push(...r.entries.map(e=>option((e.dir?'📁 ':'📄 ')+e.name,e.dir?'':megabytes(e.size)+' · '+ago(e.time),false,()=>
      e.dir?showFiles(r.path+'/'+e.name):showFile(r.path+'/'+e.name,r.path))))
    if (!r.entries.length) nodes.push(el('p','','这个目录里没有可显示的文件。'))
    if (r.hidden) nodes.push(el('p','',`还有 ${r.hidden} 项没有显示。`))
    if (!inner.length) nodes.push(el('p','','没有看到想要的项目？在电脑上停止程序，再用 --project 加上它的目录重新启动。'))
    return nodes
  })
}
const isText=n=>/\.(txt|md|tex|bib|cls|sty|csv|tsv|json|jsonl|ya?ml|toml|ini|cfg|xml|html|css|js|mjs|ts|tsx|jsx|py|sh|c|h|cc|cpp|hpp|java|kt|go|rs|rb|sql|r|m|log)$/i.test(n)
function showFile(path,back) {
  const name=path.split('/').pop()
  sheet(name,el('p','path',path),
    ...(isImage(name)||isText(name)?[button('查看','primary',()=>preview(path,back))]:[]),
    ...(native?.createFile?[button('保存到手机','quiet',()=>{closeSheet();save(path)})]:[]),
    button('在消息里提到它','quiet',()=>{closeSheet();write(path+' ')}),
    ...(state.wechat?[button('发到微信','quiet',async()=>{closeSheet();const t=await ask('share',{path});if (t) toast(t)})]:[]),
    button('返回','plain',()=>showFiles(back)))
}
function showEffort() {
  const set=async value=>{
    const r=await ask('set',{name:'effort',value})
    if (r) {closeSheet();toast(r)}
  }
  load('思考强度','正在读取可用选项…','efforts',{},list=>list.length?[el('p','','越高越仔细，也更慢、更耗额度。切换模型后会恢复默认。'),
    option('默认','使用模型的默认设置',!state.effort,()=>set('')),...list.map(e=>option(e.name,e.id,e.id===state.effort,()=>set(e.id)))]:[el('p','','当前模型不支持调整思考强度。')])
}
function showCompact() {
  if (!state.session) return toast('新会话还没有内容，不需要压缩')
  if (state.busy) return toast('请等待当前任务完成')
  sheet('压缩上下文？',el('p','','把之前的对话总结成摘要，腾出空间继续聊。Agent 可能会忘记部分细节，这个操作会用掉一些额度。'),
    button('开始压缩','primary',async()=>{closeSheet();await ask('compact')}),button('取消','quiet',closeSheet))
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
  tile('pulse','任务状态',state.busy?state.busy.step:'空闲',showStatus)
  tile('clock','历史记录','当前会话',()=>showHistory())
  tile('chart','模型用量',u?.size?`上下文 ${Math.round(u.used/u.size*100)}%`:'额度和上下文',showUsage)
  tile('folder','项目文件',state.projects.find(p=>p.dir===view.dir)?.name||'查看和保存',()=>showFiles())
  tile('spark','思考强度',state.effort||'默认',showEffort)
  tile('shrink','压缩上下文','腾出空间',showCompact)
  tile('list','常用指令','填入输入框',()=>sheet('常用指令',...phrases.map(([name,text])=>option(name,text,false,()=>{closeSheet();write(text)}))))
  tile('plus','新会话','从头开始',()=>state.busy?toast('请等待当前任务完成'):sheet('开始新会话？',el('p','','之前的对话会保留，可以在「会话」里找回。'),
    button('开始新会话','primary',async()=>{if (await ask('new')) closeSheet()}),button('取消','quiet',closeSheet)))
  sheet('功能',grid)
}
$('settings').onclick=()=>{
  const nodes=[row('电脑',state?.computer||'未连接'),row('地址',saved?.host||''),row('加密','端到端加密，经 Tailscale 连接'),
    row('微信提醒',state?state.wechat?'已开启，App 不在前台时提醒':'电脑端未登录微信':'未知')]
  nodes.push(row('版本',`App ${mine.name||'未知'} · 电脑端 ${state?.version||'未知'}`))
  if (newer()) nodes.push(button('更新 App 到 '+newer().version,'primary',()=>$('update').click()))
  if (native && !native.notificationsEnabled()) nodes.push(button('开启系统通知','quiet',()=>{native.requestNotifications();closeSheet()}))
  nodes.push(button('重新连接','quiet',()=>{closeSheet();link.start(saved)}),button('移除配对','danger',()=>
    sheet('移除这台电脑？',el('p','','手机上的密钥会被删除。电脑上的任务继续执行。重新配对时，请在电脑的启动命令后加 --pair。'),
      button('确认移除','danger',()=>{
        link.stop()
        if (!native || native.clear()) location.reload()
        else toast('清除失败，请在系统设置中清除应用数据')
      }))))
  sheet('设置',...nodes)
}

// ---- pairing ----
function show(desk) {
  $('welcome').hidden=desk
  $('desk').hidden=!desk
}
function check(code) {
  let invite
  try {invite=parseAppInvitation(code.trim())}
  catch(e) {return toast(/配对码|Tailscale/.test(e.message)?e.message:'配对码不完整或无效')}
  const name=el('div','row2')
  name.append(el('span','','电脑地址'),el('b','',invite.host))
  sheet('连接这台电脑？',name,el('p','','请核对这是你自己的电脑。只扫描自己终端里显示的二维码。'),button('确认配对','primary',()=>{
    closeSheet()
    show(true)
    feed.replaceChildren(empty('正在配对…','请保持手机上的 Tailscale 已连接。'))
    link.start(null,invite).catch(()=>link.failed('无法开始配对，请更新 Android System WebView'))
  }))
}
$('manual').onclick=()=>{
  const code=el('textarea')
  code.id='code'
  code.rows=5
  code.placeholder='粘贴以 C3. 开头的配对码'
  sheet('输入配对码',code,button('下一步','primary',()=>check(code.value)))
  code.focus()
}
$('scan').onclick=async()=>{
  const video=el('video')
  video.muted=video.playsInline=true
  sheet('扫描配对码',video,el('p','','对准电脑终端里的二维码。扫不出来时，把终端字体调小或窗口放大。'))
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
  } catch {closeSheet();toast('无法打开摄像头，请允许相机权限或手动输入')}
}
document.addEventListener('visibilitychange',()=>{
  if (!document.hidden) link.wake?.()
  else {
    if (stream) closeSheet()
    // Tells the computer that reminders should go to WeChat again.
    if (link.online) link.call('sync').catch(()=>{})
  }
})
try {saved=JSON.parse(native?.read()||'null')} catch {saved={}}
if (saved?.host && saved.key) {
  show(true)
  feed.replaceChildren(empty('正在连接电脑…','请保持手机上的 Tailscale 已连接，电脑端程序正在运行。'))
  link.start(saved)
} else if (saved) $('old').hidden=false
