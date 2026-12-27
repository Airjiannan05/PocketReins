#!/usr/bin/env node
// Runs the App side in the background as a systemd service of this user. No administrator rights are needed.
import {spawnSync} from 'node:child_process'
import {existsSync,mkdirSync,readFileSync,rmSync,writeFileSync} from 'node:fs'
import {createConnection} from 'node:net'
import {homedir,userInfo} from 'node:os'
import {join} from 'node:path'
import {fileURLToPath} from 'node:url'
import {allowed} from './app/projects.js'
import {setup,statusFile} from './service-state.js'

// The name and the folder can be changed for tests only.
const name=process.env.CONNECT_SERVICE_NAME||'pocketreins',unit=name+'.service'
const folder=process.env.CONNECT_SERVICE_DIR||join(process.env.XDG_CONFIG_HOME||join(homedir(),'.config'),'systemd','user')
const file=join(folder,unit),root=join(import.meta.dirname,'..')
const main=join(root,'bridge','wechat','main.js')
const help=`PocketReins · 后台运行

  ./pocketreins service install     安装并启动，以后登录电脑时自动启动
  --allow ~/Projects                安装时加上，允许从手机添加这个目录里的项目。--allow none 取消
  ./pocketreins service status      查看是否在运行，有没有任务
  ./pocketreins service restart     等任务结束后重启。加 --now 立即重启
  ./pocketreins service stop        停止，下次登录时仍会启动
  ./pocketreins service start       启动
  ./pocketreins service logs        查看最近的日志。加 -f 持续显示
  ./pocketreins service uninstall   停止并取消自动启动，配对和对话都保留

第一次使用前，请先运行一次 ./pocketreins app --project 项目目录，完成手机配对。`
const fail=text=>{
  console.error(text)
  process.exit(1)
}
const ctl=(...args)=>spawnSync('systemctl',['--user',...args],{encoding:'utf8'})
const must=(...args)=>{
  const r=ctl(...args)
  if (r.status) fail('systemctl 执行失败: '+(r.stderr||r.error?.message||'').trim())
  return r.stdout.trim()
}
const show=()=>Object.fromEntries(must('show',unit,'-p','LoadState,ActiveState,SubState,MainPID,Result,ExecMainStatus,NRestarts,UnitFileState').split('\n').map(l=>l.split(/=(.*)/s)))
const used=port=>new Promise(resolve=>{
  const s=createConnection({port,host:'127.0.0.1'},()=>{s.destroy();resolve(true)})
  s.on('error',()=>resolve(false))
})
const wait=ms=>new Promise(r=>setTimeout(r,ms))
const live=()=>{
  try {
    const s=JSON.parse(readFileSync(statusFile(),'utf8'))
    return Number(show().MainPID)===s.pid?s:null
  } catch {return null}
}
const ready=async(old,seconds=25)=>{
  for (let i=0;i<seconds*2;i++) {
    const s=live()
    if (s && s.pid!==old) return s
    if (show().ActiveState==='failed') break
    await wait(500)
  }
}
const why=()=>{
  const log=spawnSync('journalctl',['--user','-u',unit,'-n','12','--no-pager','-o','cat'],{encoding:'utf8'}).stdout?.trim()
  return log?'\n最近的日志:\n'+log:''
}
// systemd reads % as a placeholder, and quotes and backslashes as in C.
const quote=text=>'"'+text.replace(/[\\"]/g,'\\$&').replaceAll('%','%%').replaceAll('\n','\\n')+'"'
export function unitText({node,script,args=[],env,cwd}) {
  return `[Unit]
Description=PocketReins, the computer side for the phone App
StartLimitIntervalSec=0

[Service]
ExecStart=${[node,script,'--app',...args].map(a=>quote(a).replaceAll('$','$$$$')).join(' ')}
WorkingDirectory=${cwd.replaceAll('%','%%')}
${Object.entries(env).map(([k,v])=>`Environment=${quote(k+'='+v)}`).join('\n')}
Restart=always
# Soon at first, then less often, for example while Tailscale is not ready yet.
RestartSec=2
RestartSteps=6
RestartMaxDelaySec=60
RestartPreventExitStatus=${setup}
# The program closes its agents itself. Whatever is left afterwards is ended as well.
KillMode=mixed
TimeoutStopSec=20

[Install]
WantedBy=default.target
`
}
async function install(args) {
  const port=Number(args.port||8766)
  let allow=[]
  if (args.allow.length) {
    // Written out in full: the service starts in another folder.
    try {allow=allowed(args.allow)} catch(e) {fail(e.message)}
    allow=(allow.length?allow:['none']).flatMap(d=>['--allow',d])
  }
  const old=existsSync(file) && show().ActiveState==='active'
  if (!old && await used(port)) fail(`PocketReins 正在终端里运行（端口 ${port} 已被占用）。\n请等任务结束，在那个终端按 Ctrl+C 停止，再运行这条命令。`)
  if (!old) {
    const check=spawnSync(process.execPath,[main,'--app','--check',...(args.port?['--port',args.port]:[])],{encoding:'utf8'})
    if (check.status) fail((check.stderr||check.stdout).trim())
  }
  // A service does not read the shell's settings, so what the agents need is written down here.
  const env={CONNECT_SERVICE:unit,PATH:process.env.PATH}
  for (const k of ['HTTPS_PROXY','https_proxy','HTTP_PROXY','http_proxy','ALL_PROXY','all_proxy','NO_PROXY','no_proxy','CONNECT_REQUIRE_PROXY','CONNECT_APP_HOST','CODEX_HOME'])
    if (process.env[k]) env[k]=process.env[k]
  if (homedir()!==userInfo().homedir) env.HOME=homedir()
  mkdirSync(folder,{recursive:true})
  // Proxy addresses may contain a password.
  writeFileSync(file,unitText({node:process.execPath,script:main,args:[...(args.port?['--port',args.port]:[]),...allow],env,cwd:root}),{mode:0o600})
  must('daemon-reload')
  if (!process.env.CONNECT_SERVICE_DIR) must('enable',unit)
  if (old) return restart(false)
  must('restart',unit)
  if (!await ready()) fail('后台服务没有启动成功。'+why())
  const keeps=spawnSync('loginctl',['show-user',process.env.USER||'','-p','Linger','--value'],{encoding:'utf8'}).stdout?.trim()==='yes'
  console.log('✅ 已在后台运行，可以关闭这个终端。以后登录电脑时会自动启动。\n查看状态: ./pocketreins service status'+
    (keeps?'':'\n\n注销或重启电脑后，要等你登录一次才会启动。想开机就启动，可以运行: loginctl enable-linger'))
}
async function restart(now) {
  const s=live()
  if (show().ActiveState!=='active' || !s) {
    must('restart',unit)
    if (!await ready()) fail('后台服务没有启动成功。'+why())
    return console.log('✅ 已启动')
  }
  if (now) must('restart',unit)
  else {
    process.kill(s.pid,'SIGUSR2')
    if (s.busy) console.log(`还有 ${s.busy} 项任务在执行，全部结束后会自动重启。\n可以关闭这个终端，不影响重启。要立即重启并中断任务: ./pocketreins service restart --now`)
    // Without a limit: the user can leave at any time.
    while (live()?.pid===s.pid) await wait(500)
  }
  const n=await ready(s.pid)
  if (!n) fail('重启后没有启动成功。'+why())
  console.log(`✅ 已重启，版本 ${n.version}`)
}
async function run([command,...rest]) {
  if (process.platform!=='linux' || spawnSync('systemctl',['--version']).error) fail('后台运行需要带 systemd 的 Linux。其他系统请继续用 ./pocketreins app')
  const known=new Set(['--now','-f','--port','--allow']),flags=rest.filter(a=>a.startsWith('-')),port=rest[rest.indexOf('--port')+1]
  if (flags.some(f=>!known.has(f))) fail('不认识的参数。\n\n'+help)
  if (flags.includes('--allow') && !(rest[rest.lastIndexOf('--allow')+1]||'-').match(/^[^-]/)) fail('--allow 后面请写目录，例如 --allow ~/Projects')
  if (command==='install') return install({port:flags.includes('--port')?port:'',allow:rest.filter((_,i)=>rest[i-1]==='--allow')})
  if (!command || ['help','-h','--help'].includes(command)) return console.log(help)
  if (!['status','restart','stop','start','logs','uninstall'].includes(command)) fail(help)
  if (!existsSync(file)) fail('还没有安装后台服务，请先运行 ./pocketreins service install')
  if (command==='status') {
    const u=show(),s=live(),on=u.ActiveState==='active'
    const {version}=JSON.parse(readFileSync(join(root,'package.json'),'utf8'))
    console.log(on && s?`✅ 正在后台运行，版本 ${s.version}`:on||u.ActiveState==='activating'?'⏳ 正在启动，或出错后等待重试':'⏹ 没有运行')
    if (on && s) {
      console.log(s.busy?`任务: ${s.busy} 项正在执行`:'任务: 空闲')
      if (s.leaving) console.log('任务结束后会自动重启')
      else if (s.version!==version) console.log(`电脑上已有新版本 ${version}，运行 ./pocketreins service restart 后生效`)
    } else if (Number(u.ExecMainStatus)===setup) console.log('还没有配对手机。请先运行 ./pocketreins app 完成配对，按 Ctrl+C 停止后再启动服务')
    if (!on || !s) console.log(why().trim())
  } else if (command==='restart') await restart(flags.includes('--now'))
  else if (command==='start') {
    if (show().ActiveState==='active') return console.log('已经在运行')
    // Reports an error when there is nothing to reset.
    ctl('reset-failed',unit)
    must('start',unit)
    if (!await ready()) fail('没有启动成功。'+why())
    console.log('✅ 已启动')
  } else if (command==='stop') {
    const s=live()
    must('stop',unit)
    console.log('⏹ 已停止'+(s?.busy?`，中断了 ${s.busy} 项任务`:'')+'。下次登录电脑时仍会启动')
  } else if (command==='logs') spawnSync('journalctl',['--user','-u',unit,'-n','60','-o','cat',...(flags.includes('-f')?['-f']:['--no-pager'])],{stdio:'inherit'})
  else {
    ctl('stop',unit)
    if (!process.env.CONNECT_SERVICE_DIR) ctl('disable',unit)
    rmSync(file,{force:true})
    must('daemon-reload')
    console.log('已停止并取消自动启动。配对和对话都保留，可以继续用 ./pocketreins app')
  }
}
if (process.argv[1]===fileURLToPath(import.meta.url)) await run(process.argv.slice(2))
