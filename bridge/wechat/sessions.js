// Long-lived CLI sessions. Unlike the one-shot runner in ../agents.js these stay
// open during a turn so that permission requests can be answered from the phone.
import {execFile,spawn} from 'node:child_process'
import {createInterface} from 'node:readline'
import {accessSync,constants,cpSync,existsSync,readFileSync} from 'node:fs'
import {homedir} from 'node:os'
import {join} from 'node:path'
import {promisify} from 'node:util'
import {agentEnvironment,detect} from '../agents.js'

// The Antigravity desktop app installs its CLI outside PATH.
export async function findAgents({failed=()=>{},patience=90000}={}) {
  const found=detect(['codex'])
  const dirs=[...(process.env.PATH||'').split(':').filter(d=>d.startsWith('/')),join(homedir(),'.gemini','bin')]
  const agy=dirs.map(d=>join(d,'agy')).find(p=>{try {accessSync(p,constants.X_OK);return true} catch {return false}})
  if (agy) {
    // Oldest release checked with the ACP working directory.
    // Takes a moment as a rule, but more than ten seconds while a computer is still busy starting up.
    const {stdout}=await promisify(execFile)(agy,['--version'],{timeout:patience,env:environment()}).catch(e=>{
      failed(e)
      return {stdout:''}
    })
    const [major,minor,patch]=(stdout.match(/\d+/g)||[0,0,0]).map(Number)
    if (major>1 || major===1 && (minor>6 || minor===6 && patch>=4)) found.antigravity=agy
  }
  return found
}

export const modes={
  default:'默认，敏感操作逐次询问',edit:'自动接受项目内的文件编辑',plan:'只分析，不修改',yolo:'跳过所有审批（危险）'
}
const guide=`You are connected to the user's phone through PocketReins. Your final reply is delivered automatically, so just reply normally.
The user reads on a phone: be concise and avoid wide tables.
To deliver a local image or file to the user, put this on a line of its own in your final reply, one line per file:
[[send:/absolute/path/to/file]]
Only files inside the current project or the system temp directory can be delivered. Use it only for files the user asked for or needs.`

function clip(text,max) {
  text=String(text ?? '')
  return text.length>max?`${text.slice(0,max)}\n…（已截断，全文共 ${text.length} 字符）`:text
}
const steps={commandExecution:'运行命令',fileChange:'修改文件',webSearch:'检索资料',mcpToolCall:'使用工具',reasoning:'思考',agentMessage:'整理回复',
  read:'读取文件',edit:'编辑文件',delete:'删除文件',move:'移动文件',search:'检索代码',execute:'运行命令',think:'思考',fetch:'读取网页'}

function environment() {
  return {...agentEnvironment(),AGY_CLI_DISABLE_AUTO_UPDATE:'true'}
}

const effortNames={none:'不思考',minimal:'极低',low:'低',medium:'中',high:'高',xhigh:'很高',max:'最高',ultra:'极限'}
export const effort=id=>({id,name:effortNames[id]||id})

class Process {
  constructor(options) {
    Object.assign(this,options)
    this.active=false
  }
  start(args) {
    const child=this.child=spawn(this.bin,args,{cwd:this.cwd,env:this.env||environment(),detached:true,stdio:['pipe','pipe','ignore']})
    child.stdin.on('error',()=>{})
    createInterface({input:child.stdout,crlfDelay:Infinity}).on('line',line=>{
      let message
      try {message=JSON.parse(line)} catch {return}
      if (this.child===child) this.receive(message)
    })
    let ended=false
    const gone=()=>{
      if (ended) return
      ended=true
      clearTimeout(child.killer)
      if (this.child!==child) return
      this.child=null
      this.gone?.()
      const active=this.active
      this.active=false
      this.emit({type:'exit',active})
    }
    child.on('error',gone)
    child.on('close',gone)
  }
  write(value) {
    if (!this.child?.stdin.writable) throw Error('Agent 进程已退出')
    this.child.stdin.write(JSON.stringify(value)+'\n')
  }
  finish(result) {
    if (!this.active && !result.text) return
    this.active=false
    this.emit({type:'done',...result})
    this.stopped?.()
  }
  // Resolves once the turn has really ended. Kills the process if it does not react.
  async interrupt() {
    if (!this.active) return
    const ended=new Promise(resolve=>{this.stopped=resolve})
    const timer=setTimeout(()=>{
      this.close()
      this.finish({interrupted:true})
    },5000)
    try {this.askStop()} catch {}
    await ended
    clearTimeout(timer)
    this.stopped=null
  }
  close() {
    const child=this.child
    this.child=null
    this.gone?.()
    if (!child?.pid) return
    const kill=signal=>{try {process.kill(-child.pid,signal)} catch {}}
    child.stdin.end()
    kill('SIGTERM')
    child.killer=setTimeout(()=>kill('SIGKILL'),3500)
  }
}

const codexModes={default:['on-request','read-only'],edit:['never','workspace-write'],plan:['never','read-only'],yolo:['never','danger-full-access']}
export class CodexSession extends Process {
  constructor(options) {
    super(options)
    this.waiting=new Map()
    this.items=new Map()
    this.serial=0
  }
  call(method,params) {
    const id=++this.serial
    this.write({id,method,params})
    return new Promise((resolve,reject)=>this.waiting.set(id,{resolve,reject}))
  }
  gone() {
    for (const w of this.waiting.values()) w.reject(Error('Codex 进程已退出'))
    this.waiting.clear()
    this.ready=this.loaded=null
  }
  open() {
    this.ready ||= (async()=>{
      this.start(['app-server'])
      await this.call('initialize',{clientInfo:{name:'connect-wechat',title:'PocketReins',version:'1.2.0'},
        capabilities:{experimentalApi:false,requestAttestation:false}})
      this.write({method:'initialized'})
    })()
    return this.ready
  }
  async load() {
    await this.open()
    if (this.loaded) return
    const [approvalPolicy,sandbox]=codexModes[this.mode]
    const options={cwd:this.cwd,approvalPolicy,sandbox,developerInstructions:guide,...(this.model?{model:this.model}:{})}
    const r=this.session?await this.call('thread/resume',{threadId:this.session,excludeTurns:true,...options}):
      await this.call('thread/start',options)
    this.loaded=this.session=r.thread.id
    this.emit({type:'session',session:this.session})
  }
  begin() {
    this.active=true
    this.halted=false
    this.turn=null
    this.answers=[]
    this.items.clear()
  }
  // Runs as a turn of its own: it reports steps, can be stopped and ends with `done`.
  async compact() {
    this.begin()
    try {
      await this.load()
      if (this.halted) return this.finish({interrupted:true})
      await this.call('thread/compact/start',{threadId:this.session})
      if (this.halted && this.active) this.askStop()
    } catch(e) {
      if (this.active) this.finish({ok:false,text:e.message})
    }
  }
  async send(prompt,files=[]) {
    this.begin()
    try {
      await this.load()
      if (this.halted) return this.finish({interrupted:true})
      const r=await this.call('turn/start',{threadId:this.session,input:[{type:'text',text:withFiles(prompt,files),text_elements:[]},
        ...files.filter(f=>f.image).map(f=>({type:'localImage',path:f.path}))],...(this.effort?{effort:this.effort}:{})})
      this.turn ||= r.turn.id
      if (this.halted && this.active) this.askStop()
    } catch(e) {
      if (this.active) this.finish({ok:false,text:e.message})
    }
  }
  receive(m) {
    if (m.id!==undefined && !m.method) {
      const w=this.waiting.get(m.id)
      this.waiting.delete(m.id)
      if (m.error) w?.reject(Error(m.error.message))
      else w?.resolve(m.result)
      return
    }
    const p=m.params || {}
    if (m.id!==undefined) return this.request(m.id,m.method,p)
    // Sub-agents run in their own threads. Only this conversation is relayed.
    if (p.threadId!==this.session) return
    if (m.method==='turn/started') {
      this.turn=p.turn.id
      // Stopped before the turn had a name.
      if (this.halted && this.active) this.askStop()
    } else if (m.method==='thread/tokenUsage/updated') {
      const {last,total,modelContextWindow}=p.tokenUsage
      this.emit({type:'usage',usage:{used:last.totalTokens,size:modelContextWindow||0,label:'本会话累计',count:total.totalTokens}})
    }
    else if (m.method==='item/started') {
      this.items.set(p.item.id,p.item)
      if (p.item.type==='agentMessage') this.partial=''
      if (steps[p.item.type]) this.emit({type:'step',step:steps[p.item.type],
        detail:p.item.command||p.item.query||p.item.changes?.map(c=>c.path).join('\n')||p.item.tool})
    } else if (m.method==='item/agentMessage/delta') {
      this.partial=(this.partial||'')+p.delta
      this.emit({type:'step',step:'整理回复',text:this.partial})
    } else if (m.method==='item/completed') {
      if (p.item.type==='agentMessage' && p.item.text) this.answers.push(p.item)
    } else if (m.method==='serverRequest/resolved') this.emit({type:'withdraw',id:p.requestId})
    else if (m.method==='turn/completed') {
      const final=this.answers.filter(a=>a.phase==='final_answer')
      const text=(final.length?final:this.answers.slice(-1)).map(a=>a.text).join('\n\n')
      const {status,error}=p.turn
      this.finish({ok:status==='completed',interrupted:status==='interrupted',text:status==='failed'?error?.message:text})
    }
  }
  request(id,method,p) {
    const reply=result=>this.write({id,result})
    const ours=p.threadId===this.session
    if (method==='item/commandExecution/requestApproval' || method==='item/fileChange/requestApproval') {
      if (!ours) return reply({decision:'decline'})
      const file=method.includes('fileChange')
      const changes=this.items.get(p.itemId)?.changes || []
      const detail=file?changes.map(c=>`${c.path}\n${clip(c.diff,1200)}`).join('\n\n') || p.grantRoot || '（Codex 未提供改动内容）':
        p.command?`${clip(p.command,3000)}\n# 目录 ${p.cwd||this.cwd}`:p.networkApprovalContext?`访问网络 ${p.networkApprovalContext.host}`:'（Codex 未提供命令内容）'
      this.emit({type:'request',id,tool:file?'修改文件':'运行命令',detail:detail+(p.reason?`\n# ${clip(p.reason,400)}`:''),
        answer:({allow})=>reply({decision:allow?'accept':'decline'})})
    } else if (method==='item/permissions/requestApproval') {
      if (!ours) return reply({permissions:{},scope:'turn'})
      const wanted=Object.fromEntries(Object.entries(p.permissions).filter(([,v])=>v))
      this.emit({type:'request',id,tool:'额外权限',detail:clip(JSON.stringify(wanted,null,1),2000)+(p.reason?`\n# ${p.reason}`:''),
        answer:({allow})=>reply({permissions:allow?wanted:{},scope:'turn'})})
    } else if (method==='item/tool/requestUserInput') {
      // Never ask for secrets over a chat service.
      if (!ours || p.questions.some(q=>q.isSecret)) return reply({answers:{}})
      this.emit({type:'request',id,tool:'提问',questions:p.questions.map(q=>({key:q.id,text:q.question,options:q.options||[]})),
        answer:({answers={}})=>reply({answers:Object.fromEntries(Object.entries(answers).map(([k,v])=>[k,{answers:v}]))})})
    } else if (method==='mcpServer/elicitation/request') reply({action:'decline',content:null,_meta:null})
    else this.write({id,error:{code:-32601,message:'method not found'}})
  }
  askStop() {
    this.halted=true
    if (this.turn) this.call('turn/interrupt',{threadId:this.session,turnId:this.turn}).catch(()=>{})
  }
  async sessions() {
    await this.open()
    const r=await this.call('thread/list',{cwd:this.cwd,limit:40,sortKey:'updated_at',sourceKinds:['cli','vscode','exec','appServer']})
    return r.data.map(t=>({id:t.id,title:t.name||t.preview||'（无标题）',time:t.updatedAt*1000}))
  }
  // Latest turns, oldest first. Reads stored history without calling a model.
  async history(id,count) {
    await this.open()
    const r=await this.call('thread/turns/list',{threadId:id,limit:count,sortDirection:'desc',itemsView:'summary'})
    return r.data.reverse().map(t=>{
      const said=t.items.filter(i=>i.type==='agentMessage' && i.text)
      const final=said.filter(i=>i.phase==='final_answer')
      return {user:asked(t.items.filter(i=>i.type==='userMessage').flatMap(i=>i.content).filter(c=>c.type==='text').map(c=>c.text).join('\n')),
        answer:t.status==='failed'?'❌ '+(t.error?.message||'执行失败'):(final.length?final:said.slice(-1)).map(i=>i.text).join('\n\n'),
        running:t.status==='inProgress'}
    })
  }
  async models() {
    await this.open()
    return (await this.call('model/list',{})).data.map(m=>m.model)
  }
  async efforts() {
    await this.open()
    const {data}=await this.call('model/list',{})
    const model=data.find(m=>m.model===this.model)||data.find(m=>m.isDefault)
    return (model?.supportedReasoningEfforts||[]).map(e=>effort(e.reasoningEffort))
  }
  // What is left of the account's allowance. Costs nothing.
  async quota() {
    await this.open()
    const [limits,usage]=await Promise.allSettled([this.call('account/rateLimits/read',{}),this.call('account/usage/read',{})])
    if (limits.status==='rejected') throw limits.reason
    return codexQuota(limits.value,usage.value)
  }
}

const windowName=minutes=>minutes===10080?'每周':minutes>=1440?Math.round(minutes/1440)+' 天':minutes?Math.round(minutes/60)+' 小时':'额度'
const left=used=>Math.round(Math.min(100,Math.max(0,100-used)))
export function codexQuota(r,usage) {
  const all=Object.values(r.rateLimitsByLimitId||{}).filter(Boolean)
  const notes=[],credits=r.rateLimitResetCredits
  if (r.ordinaryUsageAllowed===false) notes.push(/credits_depleted/.test(r.rateLimits?.rateLimitReachedType||'')?
    '工作区额度已用完，暂时不能使用。可等待重置，或联系工作区管理员。':'额度已用完，暂时不能使用。')
  if (credits?.availableCount) {
    const ends=(credits.credits||[]).filter(c=>c.status==='available' && c.expiresAt).map(c=>c.expiresAt*1000)
    notes.push({text:`账户里有 ${credits.availableCount} 次免费重置机会，需要在电脑上使用。`,until:ends.length?Math.min(...ends):null})
  }
  const days=(usage?.dailyUsageBuckets||[]).slice().sort((a,b)=>a.startDate<b.startDate?-1:1)
  const from=new Date(Date.now()-6*86400_000).toISOString().slice(0,10)
  return {notes:notes.map(n=>typeof n==='string'?{text:n}:n),
    groups:(all.length?all:[r.rateLimits]).filter(Boolean).map(l=>({name:l.limitName||'Codex',
      windows:[l.primary,l.secondary].filter(Boolean).map(w=>({name:windowName(w.windowDurationMins),left:left(w.usedPercent),resets:w.resetsAt?w.resetsAt*1000:null}))})),
    week:days.length?days.filter(d=>d.startDate>=from).reduce((n,d)=>n+Number(d.tokens),0):null}
}
export function agyQuota(r) {
  const groups=r?.command?.data?.groups
  if (!Array.isArray(groups)) throw Error('Antigravity 没有返回额度信息')
  const known={'Gemini Models':'Gemini 模型','Claude and GPT models':'Claude 和 GPT 模型'}
  return {notes:[],week:null,groups:groups.map(g=>({name:known[g.name]||g.name,
    windows:(g.buckets||[]).filter(b=>typeof b.remaining_fraction==='number').map(b=>({name:{weekly:'每周','5h':'5 小时'}[b.window]||b.window||b.name,
      left:left(100-b.remaining_fraction*100),resets:Date.parse(b.reset_time)||null}))}))}
}

// Agent Client Protocol over `agy acp`.
// Version 1.2 briefly kept conversations in the desktop app's store. Bring the ones in use
// back to the CLI store once. The desktop's copies stay as they are.
export async function bringBack(ids,home=homedir()) {
  const [from,to]=['antigravity','antigravity-cli'].map(d=>join(home,'.gemini',d))
  for (const id of ids) {
    const source=join(from,'conversations',id+'.db')
    if (!/^[\w-]+$/.test(id) || !existsSync(source)) continue
    const {DatabaseSync,backup}=await import('node:sqlite')
    const db=new DatabaseSync(source,{readOnly:true})
    try {await backup(db,join(to,'conversations',id+'.db'))} finally {db.close()}
    if (existsSync(join(from,'brain',id))) cpSync(join(from,'brain',id),join(to,'brain',id),{recursive:true})
  }
}
const agyModes={default:'default',edit:'accept-edits',plan:'plan'}
export class AgySession extends Process {
  constructor(options) {
    super(options)
    this.waiting=new Map()
    this.asked=new Map()
    this.tools=new Map()
    this.serial=0
  }
  call(method,params) {
    const id=++this.serial
    this.write({jsonrpc:'2.0',id,method,params})
    return new Promise((resolve,reject)=>this.waiting.set(id,{resolve,reject}))
  }
  gone() {
    for (const w of this.waiting.values()) w.reject(Error('Antigravity 进程已退出'))
    this.waiting.clear()
    this.asked.clear()
    this.ready=this.loaded=null
  }
  open() {
    this.ready ||= (async()=>{
      this.start(['acp',...(this.store?['--gemini-dir',this.store]:[]),'--add-dir',this.inbox,...(this.mode==='yolo'?['--dangerously-skip-permissions']:[])])
      await this.call('initialize',{protocolVersion:1,clientCapabilities:{},clientInfo:{name:'connect-wechat',version:'1.2.0'}})
    })()
    return this.ready
  }
  load() {
    this.loaded ||= (async()=>{
      await this.open()
      const where={cwd:this.cwd,mcpServers:[]}
      const r=this.session?await this.call('session/resume',{sessionId:this.session,...where}):await this.call('session/new',where)
      const id=this.session ||= r.sessionId
      this.available=r.models?.availableModels?.map(m=>m.modelId) || []
      // A mode that cannot be applied must fail the turn, never fall back to a looser one.
      if (agyModes[this.mode]) await this.call('session/set_mode',{sessionId:id,modeId:agyModes[this.mode]})
      if (this.model) await this.call('session/set_model',{sessionId:id,modelId:this.model})
      this.options ||= r.configOptions
      if (this.effort) await this.call('session/set_config_option',{sessionId:id,configId:'thought_level',value:this.effort})
    })()
    return this.loaded
  }
  // The CLI has its own command for this. It must be the whole message.
  compact() {return this.send('/compact',[],true)}
  async send(prompt,files=[],bare=false) {
    this.active=true
    this.halted=false
    this.text=''
    this.tools.clear()
    try {
      await this.load()
      this.emit({type:'session',session:this.session})
      if (this.halted) return this.finish({interrupted:true})
      const blocks=[{type:'text',text:withFiles(prompt,files)+(this.guided||bare?'':`\n\n<connect-instructions>\n${guide}\n</connect-instructions>`)},
        ...files.filter(f=>f.image && f.size<10_000_000).map(f=>({type:'image',mimeType:f.mime,data:readFileSync(f.path).toString('base64')}))]
      if (!bare) this.guided=true
      this.prompting=true
      const r=await this.call('session/prompt',{sessionId:this.session,prompt:blocks})
      const stopped=r.stopReason==='cancelled'
      if (this.active) this.finish({ok:!stopped,interrupted:stopped,
        text:this.text.trim()+(['end_turn','cancelled'].includes(r.stopReason)?'':`\n\n⚠️ 回复提前结束 (${r.stopReason})`)})
    } catch(e) {
      if (!this.prompting) this.loaded=null
      if (this.active) this.finish({ok:false,text:e.message})
    } finally {
      this.prompting=false
      this.asked.clear()
    }
  }
  receive(m) {
    if (!m.method) {
      const w=this.waiting.get(Number(m.id))
      this.waiting.delete(Number(m.id))
      if (m.error) w?.reject(Error([m.error.message,typeof m.error.data==='string'?m.error.data:m.error.data?.details].filter(Boolean).join(': ')))
      else w?.resolve(m.result||{})
      return
    }
    const p=m.params || {}
    if (m.id!==undefined) {
      const reply=result=>this.write({jsonrpc:'2.0',id:m.id,result})
      if (m.method!=='session/request_permission')
        return this.write({jsonrpc:'2.0',id:m.id,error:{code:-32601,message:'method not found'}})
      if (p.sessionId!==this.session || !this.prompting) return reply({outcome:{outcome:'cancelled'}})
      return this.ask(m.id,p,outcome=>{
        this.asked.delete(m.id)
        reply({outcome})
      })
    }
    if (this.replay && m.method==='session/update' && p.sessionId===this.replay.id) return this.replay.updates.push(p.update)
    if (m.method==='session/update' && p.sessionId===this.session) {
      const u=p.update,turn=u._meta?.antigravity?.turnUsage
      if (u.sessionUpdate==='config_option_update') this.options=u.configOptions
      if (u.sessionUpdate==='usage_update' && u.used>0)
        this.emit({type:'usage',usage:{used:u.used,size:u.size||0,...(turn?{label:'最近一轮',count:turn.totalTokens}:{})}})
    }
    // Ignore late updates outside a turn.
    if (m.method!=='session/update' || p.sessionId!==this.session || !this.prompting) return
    const u=p.update
    if (u.sessionUpdate==='agent_message_chunk' && u.content?.type==='text') {
      this.text+=u.content.text
      this.emit({type:'step',step:'整理回复',text:this.text})
    } else if (u.sessionUpdate==='tool_call') {
      // Text before a tool call is commentary. The final answer follows the last one.
      this.text=''
      this.tools.set(u.toolCallId,u)
      this.emit({type:'step',step:steps[u.kind]||'使用工具',detail:u.title,text:''})
    } else if (u.sessionUpdate==='tool_call_update') {
      const known=this.tools.get(u.toolCallId)
      if (known) for (const [k,v] of Object.entries(u)) if (v!=null) known[k]=v
    }
  }
  ask(id,p,done) {
    const tool={...this.tools.get(p.toolCall?.toolCallId),...p.toolCall}
    const options=p.options||[]
    const cancel=()=>done({outcome:'cancelled'})
    const choose=o=>o?done({outcome:'selected',optionId:o.optionId}):cancel()
    this.asked.set(id,cancel)
    const allows=options.filter(o=>o.kind==='allow_once')
    // Several one-time choices are a question to the user, not a yes or no.
    if (allows.length>1) return this.emit({type:'request',id,tool:'提问',
      questions:[{key:'choice',text:[tool.title,describe(tool)].filter(Boolean).join('\n'),strict:true,options:options.map(o=>({label:o.name}))}],
      answer:({answers})=>choose(options.find(o=>o.name===answers?.choice?.[0]))})
    this.emit({type:'request',id,tool:tool.title||steps[tool.kind]||tool.name||'工具',detail:describe(tool),
      answer:({allow})=>choose(options.find(o=>o.kind===(allow?'allow_once':'reject_once')))})
  }
  askStop() {
    this.halted=true
    if (!this.prompting) return
    this.write({jsonrpc:'2.0',method:'session/cancel',params:{sessionId:this.session}})
    for (const cancel of [...this.asked.values()]) cancel()
  }
  async sessions() {
    await this.open()
    const r=await this.call('session/list',{cwd:this.cwd})
    return r.sessions.filter(s=>!s.cwd || s.cwd===this.cwd).map(s=>({id:s.sessionId,title:s.title||'（无标题）',time:Date.parse(s.updatedAt)||0}))
      .sort((a,b)=>b.time-a.time).slice(0,40)
  }
  // A separate short-lived process replays the conversation, so a running turn is not disturbed.
  async history(id,count) {
    const reader=new AgySession({bin:this.bin,store:this.store,cwd:this.cwd,inbox:this.inbox,env:this.env,mode:'default',emit(){}})
    this.reader=reader
    reader.replay={id,updates:[]}
    try {
      await reader.open()
      await reader.call('session/load',{sessionId:id,cwd:this.cwd,mcpServers:[]})
    } finally {reader.close()}
    const turns=[]
    let last
    for (const u of reader.replay.updates) {
      const text=u.content?.type==='text'?u.content.text:''
      if (u.sessionUpdate==='user_message_chunk') {
        if (last!==u.sessionUpdate) turns.push({user:'',answer:''})
        turns.at(-1).user+=text
      } else if (turns.length && u.sessionUpdate==='agent_message_chunk') turns.at(-1).answer+=text
      else if (turns.length && u.sessionUpdate==='tool_call') turns.at(-1).answer=''
      last=u.sessionUpdate
    }
    return turns.slice(-count).map(t=>({...t,user:asked(t.user)}))
  }
  close() {
    this.reader?.close()
    this.reader=null
    super.close()
  }
  async models() {
    await this.load()
    return this.available
  }
  async efforts() {
    await this.load()
    return (this.options?.find(o=>o.id==='thought_level')?.options||[]).map(o=>effort(o.value))
  }
  async quota() {
    const {stdout}=await promisify(execFile)(this.bin,['usage','--json'],{cwd:homedir(),timeout:20000,env:this.env||environment()})
      .catch(()=>{throw Error('读取 Antigravity 额度失败，请稍后重试')})
    return agyQuota(JSON.parse(stdout))
  }
}
function describe(tool) {
  const input=tool.rawInput
  const parts=[]
  const command=input?.CommandLine ?? input?.command
  if (typeof command==='string') parts.push(clip(command,3000)+(input.Cwd||input.cwd?`\n# 目录 ${input.Cwd||input.cwd}`:''))
  for (const c of tool.content||[]) {
    if (c.type==='diff') parts.push(`${c.path}\n- ${clip(c.oldText||'',600)}\n+ ${clip(c.newText,1200)}`)
    else if (c.type==='content' && c.content?.type==='text') parts.push(clip(c.content.text,1200))
  }
  if (!parts.length && input) parts.push(clip(typeof input==='string'?input:JSON.stringify(input,null,1),1500))
  if (!parts.length) parts.push((tool.locations||[]).map(l=>l.path).join('\n'))
  return parts.filter(Boolean).join('\n\n') || '（Antigravity 未提供详细内容）'
}

// What the user typed, without the notes this bridge adds to a prompt.
function asked(text) {
  return text.replace(/\s*<connect-instructions>[\s\S]*?<\/connect-instructions>/g,'')
    .replace(/\s*（文件已保存到本机，请按需读取）\n([\s\S]*)$/,(_,paths)=>`\n[附 ${paths.trim().split('\n').length} 个文件]`).trim()
}
function withFiles(prompt,files) {
  if (!files.length) return prompt
  return (prompt||'请查看我发来的文件。')+'\n\n（文件已保存到本机，请按需读取）\n'+files.map(f=>f.path).join('\n')
}
export function createSession(agent,options) {
  return new (agent==='codex'?CodexSession:AgySession)(options)
}
