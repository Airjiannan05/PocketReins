#!/usr/bin/env node
import {parseArgs} from 'node:util'
import {createInterface} from 'node:readline/promises'
import {readFileSync,realpathSync,statSync} from 'node:fs'
import {dirname,join} from 'node:path'
import QRCode from 'qrcode'
import {proxyAgent} from '../proxy.js'
import {renew,report,setup} from '../service-state.js'
import {storage} from '../storage.js'
import {Ilink,login} from './ilink.js'
import {Hub,poll} from './hub.js'
import {bringBack,findAgents} from './sessions.js'
import {createServer} from 'node:http'
import {Desk} from '../app/desk.js'
import {allowed} from '../app/projects.js'
import {findRelease} from '../app/release.js'
import {serveApp} from '../app/server.js'
import {findHost} from '../app/tailscale.js'
import {checkHost} from '../../ui/protocol.js'

process.umask(0o077)
const service=process.env.CONNECT_SERVICE
function stop(reason,code=1) {
  console.error(reason)
  process.exit(code)
}
let args
try {
  args=parseArgs({options:{project:{type:'string',multiple:true},agent:{type:'string'},login:{type:'boolean'},
    logout:{type:'boolean'},app:{type:'boolean'},pair:{type:'boolean'},unpair:{type:'boolean'},port:{type:'string',default:'8766'},allow:{type:'string',multiple:true},check:{type:'boolean'},'show-ip':{type:'boolean'},help:{type:'boolean'}}}).values
} catch(e) {stop(e.message)}
if (args.help) {
  console.log(`PocketReins · 用手机操作电脑上的 Agent

  ./pocketreins app --project /项目A --project /项目B
                    通过 Tailscale 连接手机 App。已登录微信时，微信用来提醒
  --allow ~/Projects
                    允许从手机添加这个目录里的项目，可多次指定。--allow none 取消
  --pair            撤销旧手机，重新生成 App 配对码
  --unpair          撤销手机 App 的授权并退出
  --port 8766       本机监听端口

  ./pocketreins service install         在后台运行，登录电脑后自动启动。详见 ./pocketreins service

  ./pocketreins wechat --project /项目A --project /项目B
  ./pocketreins wechat                 沿用上次的项目和登录

  --project 目录    允许从手机使用的目录，可多次指定，会替换上次的列表
  --agent 名称      初始 Agent，codex 或 antigravity
  --login           重新扫码登录
  --logout          删除本机保存的微信登录信息并退出
  --show-ip         回传内容中保留 IP 地址，默认遮盖

首次运行 wechat 会显示二维码，用手机微信扫码。只有扫码的微信号可以下达指令。`)
  process.exit(0)
}
let store
try {store=storage('connect:wechat',false)} catch(e) {stop(e.message)}
const {save}=store
const state=store.state.wechat ||= {}
const credentials=['token','bot','owner','base','cursor','context','seen','held']
if (args.logout) {
  for (const k of credentials) delete state[k]
  save()
  console.log('本机的微信登录信息已删除。也请在手机微信中删除这个机器人')
  process.exit(0)
}
if (args.unpair) {
  delete state.app
  save()
  console.log('手机 App 的授权已撤销')
  process.exit(0)
}
// Nobody is there to scan a code in the background.
if ((service || args.check) && !state.app) stop('还没有配对手机。请先运行 ./pocketreins app --project 项目目录，用 App 扫码配对，然后按 Ctrl+C 停止',setup)
const port=Number(args.port)
if (!Number.isInteger(port) || port<1024 || port>65535) stop('--port 需要是 1024 至 65535 之间的端口')
let host
if (args.app) {
  if (process.env.CONNECT_APP_HOST) {
    host=process.env.CONNECT_APP_HOST
    try {checkHost(host)} catch(e) {stop(e.message)}
  } else {
    const found=await findHost(port)
    if (found.problem) stop(found.problem+'\n完成后重新运行同一条命令即可')
    host=found.host
  }
}
if (process.env.NODE_TLS_REJECT_UNAUTHORIZED==='0') stop('请启用 TLS 证书验证')
let agent
try {agent=proxyAgent()} catch(e) {stop(e.message)}
if (args.project) {
  state.projects=[...new Set(args.project.map(p=>{
    try {
      const real=realpathSync(p)
      if (statSync(real).isDirectory()) return real
    } catch {}
    stop('找不到项目目录 '+p)
  }))]
  if (!state.projects.includes(state.dir)) state.dir=state.projects[0]
}
if (!state.projects?.length) stop('请用 --project 指定允许从手机使用的项目目录',setup)
if (args.allow) {
  try {state.allow=allowed(args.allow)} catch(e) {
    // In the background nobody could answer, and the projects that are already there still work.
    if (!service) stop(e.message)
    console.log('⚠️ '+e.message)
  }
}
// One folder that was moved must not keep the phone away from all others.
const there=p=>!!statSync(p,{throwIfNoEntry:false})?.isDirectory(),missing=state.projects.filter(p=>!there(p))
if (missing.length===state.projects.length) stop('项目目录已不存在，请重新指定 --project: '+missing.join('、'))
const bins=await findAgents({failed:e=>console.log(e.killed?'⚠️ Antigravity 一直没有响应，这次先不使用。重新启动后会再试':'⚠️ Antigravity 无法运行，这次先不使用: '+(e.code??e.message))})
if (!Object.keys(bins).length) stop('未找到可用的 codex 或 agy (1.6.4 以上)，请先安装并在电脑上登录')
if (args.check) process.exit(0)
if (args.agent) {
  if (!bins[args.agent]) stop('没有可用的 Agent '+args.agent)
  state.agent=args.agent
}
if (args.login) for (const k of credentials) delete state[k]
save()
if (!state.returned && bins.antigravity) {
  const ids=Object.entries(state.lanes||{}).filter(([k,l])=>k.startsWith('antigravity:') && l.session).map(([,l])=>l.session)
  try {await bringBack(ids)} catch(e) {stop('无法把 Antigravity 对话移回命令行的对话库: '+e.message)}
  state.returned=true
  save()
}
if (!state.token && (!args.app || args.login)) {
  if (!process.stdin.isTTY) stop('需要扫码登录，请在终端中运行')
  const rl=createInterface({input:process.stdin,output:process.stdout})
  rl.on('SIGINT',()=>stop('\n已取消登录'))
  try {
    Object.assign(state,await login({agent,log:console.log,ask:q=>rl.question(q),async show(url) {
      console.log('\n请用手机微信扫码，并在手机上确认\n')
      console.log(await QRCode.toString(url,{type:'terminal',small:true}))
      console.log('无法显示时，可在手机微信中打开: '+url+'\n')
    }}))
  } catch(e) {stop('登录失败: '+e.message)} finally {rl.close()}
  save()
  console.log('✅ 微信已连接。请在微信里给机器人发送 /help 开始使用')
}

const time=()=>new Date().toLocaleTimeString('zh-CN',{hour12:false})
const log=text=>console.log(`${time()}  ${text}`)
const api=state.token?new Ilink({token:state.token,base:state.base,agent}):null
const hub=new Hub({api,state,save,bins,log,showIp:args['show-ip'],inbox:join(dirname(store.dir),'wechat-inbox')})
console.log('PocketReins  ·  '+[args.app && 'App',api && '微信'].filter(Boolean).join(' + ')+'  ·  '+Object.keys(bins).join(' / '))
for (const p of state.projects) console.log(there(p)?'允许的目录: '+p:'⚠️ 目录已不存在，暂时不可用: '+p)
for (const p of state.allow||[]) console.log('可以从手机添加项目: '+p)
console.log(service?'正在后台运行':'保持此终端运行。按 Ctrl+C 停止')
const abort=new AbortController()
let server,leave,background
if (args.app) {
  server=createServer((_,res)=>{res.writeHead(404);res.end()})
  await new Promise((resolve,reject)=>server.once('error',reject).listen(port,'127.0.0.1',resolve))
    .catch(e=>stop(e.code==='EADDRINUSE'?`端口 ${port} 已被占用，可用 --port 换一个`:e.message))
  const root=join(import.meta.dirname,'../..'),{version}=JSON.parse(readFileSync(join(root,'package.json'),'utf8'))
  const release=findRelease(join(root,'dist'),log)
  const desk=new Desk(hub,{version,release,root})
  leave=await serveApp({server,desk,state,save,host,pair:args.pair,log,onInvite(code) {
    QRCode.toString(code,{type:'terminal',small:true,errorCorrectionLevel:'L'}).then(qr=>
      console.log(`\n用 PocketReins App 扫描下面的二维码配对，5 分钟内有效，请勿分享\n\n${qr}\n无法扫码时，在 App 里手动输入:\n${code}\n`))
  }})
  console.log('App 地址: '+host)
  if (release) console.log(`可更新到手机的 App 版本: ${release.version}`)
  if (service) {
    background=desk.service=report({hub,version,exit() {
      log('任务已结束，正在重启')
      renew(service)
    }})
    process.on('SIGUSR2',()=>background.leave())
  }
  if (!api) console.log('还没有登录微信，不会发提醒。需要时加 --login 运行一次')
}
let exiting=false
async function shutdown() {
  if (exiting) return
  exiting=true
  abort.abort()
  background?.close()
  leave?.()
  server?.close()
  await hub.close()
  // Leave time for stubborn child processes to be killed.
  setTimeout(()=>process.exit(0),hub.lanes.size?3600:0)
}
process.on('SIGINT',shutdown)
process.on('SIGTERM',shutdown)
process.on('SIGHUP',shutdown)
if (api) await poll({api,hub,state,save,signal:abort.signal,log,onReady:()=>log('已连接微信，等待消息')})
