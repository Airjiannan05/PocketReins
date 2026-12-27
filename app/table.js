// The round table: a room in pixels, and below it every card that lies on the table.
import {language,remarks,say,tr} from './i18n.js'
import {portrait,Scene} from './scene.js'

export function roundTable({$,el,button,option,sheet,closeSheet,load,markdown,chip,ask,toast,copy,ago,clock,span,tray,preview,save,hand,online}) {
  const list=$('cards'),input=$('speech'),drafts={}
  let open=false,table=null,cards=[],to='',sending=false,dir=''
  const pins=tray($('pins'),()=>controls())
  const name=who=>who==='you'?say`你`:table?.seats.find(s=>s.id===who)?.name||who
  const agents=()=>table.seats.filter(s=>s.id)
  const show=id=>{
    const node=list.querySelector(`[data-card="${id}"]`)
    node?.scrollIntoView({block:'center',behavior:'smooth'})
    node?.classList.add('lit')
    setTimeout(()=>node?.classList.remove('lit'),1200)
  }
  const scene=new Scene($('scene'),{pick({card,seat}) {
    if (card) return show(card)
    const s=table?.seats[seat]
    if (!s) return
    if (!s.id) return toast(say`这个座位还空着，以后可以请新的 Agent 入座`)
    to=to===s.id?'':s.id
    people()
    controls()
  }})
  function people() {
    $('to').replaceChildren(...[{id:'',name:say`问大家`},...agents().map(s=>({id:s.id,name:say`只问 ${s.name}`}))].map(s=>button(s.name,s.id===to?'on':'',()=>{
      to=s.id
      people()
      controls()
    })))
    $('tags').replaceChildren(...table.seats.map((s,i)=>el('span','tag seat'+i+(s.id?'':' free')+(s.busy?' busy':''),s.id?s.name:say`空位`)),el('span','tag me',say`你`))
  }
  function note(c) {
    const box=el('article','note '+c.who+(c.kind==='sum'?' sum':'')+(c.failed?' failed':'')),top=el('header')
    box.dataset.card=c.id
    top.append(portrait(c.who),el('b','',c.kind==='sum'?say`${name(c.who)} 的会议总结`:c.to?say`你问 ${name(c.to)}`:name(c.who)),el('small','',clock(c.time)))
    box.append(top,c.failed?el('p','',say`没能发言：${tr(c.text)}`):markdown(remarks(c.text),chip),...(c.files||[]).map(chip))
    if (c.who!=='you' && !c.failed) {
      const foot=el('div','foot')
      foot.append(button(say`复制`,'',()=>copy(c.text)))
      if (c.model||c.effort) foot.append(el('small','',setup(c)))
      if (c.kind==='sum') foot.append(button(say`保存记录`,'',keep),...agents().map(a=>button(say`交给 ${a.name} 去做`,'',()=>hand(a.id,say`请按圆桌会议的结论执行：`+'\n\n'+c.text))))
      box.append(foot)
    }
    return box
  }
  const nearEnd=()=>list.scrollHeight-list.scrollTop-list.clientHeight<90
  function drawCards(jump) {
    const end=jump||nearEnd(),top=list.scrollTop,parts=[]
    let round=0
    for (const c of cards) {
      if (c.round!==round) parts.push(el('div','turn',say`第 ${round=c.round} 轮`))
      parts.push(note(c))
    }
    if (!cards.length) {
      const box=el('div','note hint')
      box.append(el('b','',say`桌面还是空的`),el('p','',say`提出一个关于这个项目的问题。大家先各自写下看法，再互相回应。所有发言都放在桌面上，每个人都能看到。`),
        el('p','',say`会议里的 Agent 只读项目，不会修改文件。每一轮会用掉每位 Agent 一次对话的额度。`))
      parts.push(box)
    }
    const live=el('div')
    live.id='speaking'
    list.replaceChildren(...parts,live)
    drawLive()
    list.scrollTop=end?list.scrollHeight:top
  }
  function drawLive() {
    const end=nearEnd()
    $('speaking')?.replaceChildren(...agents().filter(s=>s.busy).map(s=>{
      const box=el('article','note live '+s.id),top=el('header')
      top.append(portrait(s.id),el('b','',s.name),el('small','',say`${tr(s.step)} · ${span(Date.now()-s.since)}`))
      box.append(top)
      if (s.partial) box.append(markdown(s.partial,p=>el('p','','📎 '+p)))
      else if (s.detail) box.append(el('p','step',s.detail))
      return box
    }))
    if (end) list.scrollTop=list.scrollHeight
  }
  function controls() {
    if (!open) return
    const ready=online() && !!table,job=table?.job
    input.placeholder=!ready?say`等待电脑连接…`:job?say`随时可以插话，下一位会看到…`:to?say`只问 ${name(to)}…`:cards.length?say`说说你的看法…`:say`今天讨论什么？`
    $('speak').disabled=!ready || sending || !pins.ready || !input.value.trim() && !pins.list.length
    $('again').hidden=$('more').hidden=$('sum').hidden=!!job || !cards.length
    $('halt').hidden=!job
    $('halt').textContent=table?.run?say`停止讨论（第 ${table.run.at} 轮，共 ${table.run.total} 轮）`:say`停止讨论`
    for (const id of ['again','more','sum','halt','meetings','tune','pin']) $(id).disabled=!ready
    input.style.height='auto'
    input.style.height=input.scrollHeight+'px'
  }
  input.oninput=controls
  $('speak').onclick=async()=>{
    const text=input.value,files=pins.ids
    sending=true
    controls()
    if (await ask('table-say',{text:text.trim()?text:say`请看我放到桌面上的文件。`,to,files})) {
      pins.release(files)
      if (input.value===text) input.value=''
      list.scrollTop=list.scrollHeight
    }
    sending=false
    controls()
  }
  const end=()=>{list.scrollTop=list.scrollHeight}
  $('again').onclick=()=>{end();ask('table-again')}
  // More rounds than one cost more than a tap may cost by accident, so the number is chosen each time.
  $('more').onclick=()=>sheet(say`连续讨论几轮？`,el('p','',say`大家自动接着回应，到数就停。每一轮会用掉每位 Agent 一次对话的额度。你可以随时插话或停止；有人没能发言时会提前停下。`),
    ...[2,3].map(n=>option(say`连续 ${n} 轮`,'',false,()=>{closeSheet();end();ask('table-again',{rounds:n})})))
  $('pin').onclick=pins.pick
  $('halt').onclick=()=>ask('table-stop')
  $('sum').onclick=()=>sheet(say`请谁来总结？`,el('p','',say`总结会写明结论、共识、分歧和下一步，并放到桌面上。`),
    ...agents().map(s=>option(s.name,'',false,()=>{closeSheet();end();ask('table-sum',{by:s.id})})))
  const keep=()=>load(say`保存会议记录`,say`正在整理…`,'table-export',{language:language()},r=>[
    el('p','',say`Markdown 文件，包含这次会议的全部发言。`),el('p','path',r.name),
    ...(save?[button(say`保存到手机`,'primary',()=>{closeSheet();save(r.path)})]:[]),
    button(say`存到项目文件夹`,'quiet',async()=>{
      const kept=await ask('table-export',{place:'project',language:language()})
      if (kept) {closeSheet();toast(say`已存到项目：${kept.name}`)}
    }),button(say`查看`,'quiet',()=>preview(r.path))])
  const fresh=async()=>{closeSheet();await ask('table-new')}
  $('meetings').onclick=()=>load(say`会议`,say`正在读取…`,'table-list',{},all=>[
    button(say`开新会议`,'primary',fresh),...(cards.length?[button(say`保存这次会议的记录`,'quiet',keep)]:[]),
    ...all.map(m=>option(m.title,say`${m.cards} 张卡片 · ${ago(m.time)}`,m.here,()=>{closeSheet();if (!m.here) ask('table-open',{meeting:m.id})})),
    el('p','',say`每个项目保留最近 10 次会议。`)])
  const setup=s=>[s.model||say`默认模型`,s.effort?say`思考强度 ${tr(s.effort)}`:''].filter(Boolean).join(' · ')
  // One panel per agent: another model brings other levels, so it is read again after a change.
  const tune=s=>load(s.name,say`正在读取可用选项…`,'table-options',{agent:s.id},o=>{
    const set=async(name,value)=>{if (await ask('table-set',{agent:s.id,name,value})) tune(s)}
    // The levels come first: the list of models can be long.
    const levels=el('div','picks')
    levels.append(button(o.model?say`默认`:say`和普通对话一样`,o.effort?'':'on',()=>set('effort','')),...o.efforts.map(e=>button(tr(e.name),e.id===o.effort?'on':'',()=>set('effort',e.id))))
    return [el('h3','',say`思考强度`),o.efforts.length?levels:el('p','',say`当前模型不支持调整思考强度。`),
      el('h3','',say`模型`),option(say`和普通对话一样`,o.usual.model||say`默认模型`,!o.model,()=>set('model','')),
      ...o.models.map(m=>option(m,'',m===o.model,()=>set('model',m)))]
  })
  $('tune').onclick=()=>{
    if (table.job) return toast(say`请等这一轮讨论结束，再调整模型`)
    sheet(say`模型和思考强度`,el('p','',say`每个座位可以单独选择，只影响这个项目的圆桌会议。从下一次发言起生效。`),
      ...agents().map(s=>option(s.name,setup(s),false,()=>tune(s))))
  }
  $('rise').onclick=()=>api.show(false)

  const api={
    get open() {return open},
    show(on) {
      open=on
      $('table').hidden=!on
      $('desk').hidden=on
      if (on) scene.start()
      else {
        scene.stop()
        // The computer sends everything again on return, perhaps for another project or in another language.
        table=null
        cards=[]
        list.replaceChildren()
        $('tags').replaceChildren()
        scene.set([],[])
      }
      controls()
      // The computer sends the cards only to those who sit at the table.
      if (online()) ask('sync')
    },
    update(state) {
      const t=state.table
      if (!t || !open) return
      if (t.dir!==dir) {
        // What was typed before the first meeting arrived belongs to this one.
        const first=!dir
        if (!first) drafts[dir]=input.value
        dir=t.dir
        if (!first) input.value=drafts[dir]||''
        to=''
        cards=[]
      }
      const moved=!table || table.dir!==t.dir
      table=t
      if (to && !agents().some(s=>s.id===to)) to=''
      $('about').textContent=t.title||state.projects.find(p=>p.dir===t.dir)?.name||''
      people()
      if (t.cards) {
        const more=t.cards.length>cards.length
        cards=t.cards
        drawCards(moved||more && nearEnd())
      } else drawLive()
      scene.set(t.seats,cards)
      controls()
    },
    // After a change of the language or the connection.
    redraw() {
      if (!open || !table) return controls()
      people()
      drawCards()
      pins.draw()
    },
    controls,
    tick() {if (open && table?.job) drawLive()}
  }
  return api
}
