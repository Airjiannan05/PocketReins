// Finds this computer's Tailscale name and checks that it leads to our loopback port.
// Reads only. Changing the network setup is left to the user.
import {execFile} from 'node:child_process'
import {promisify} from 'node:util'
import {checkHost} from '../../ui/protocol.js'

export async function findHost(port,run=promisify(execFile)) {
  const ask=async(...args)=>JSON.parse((await run('tailscale',args,{timeout:10000})).stdout||'{}')
  let status
  try {status=await ask('status','--json')} catch(e) {
    return {problem:e.code==='ENOENT'?'电脑上还没有安装 Tailscale。安装方法见 https://tailscale.com/download ，装好后运行 sudo tailscale up 登录':
      '无法读取 Tailscale 状态，请确认它正在运行'}
  }
  if (status.BackendState!=='Running') return {problem:'Tailscale 还没有登录或已停用，请运行 sudo tailscale up'}
  const host=(status.Self?.DNSName||'').replace(/\.$/,'').toLowerCase()
  try {checkHost(host)} catch {return {problem:'这台电脑没有 ts.net 名称，请在 Tailscale 管理后台的 DNS 页面开启 MagicDNS'}}
  const serve=await ask('serve','status','--json').catch(()=>({}))
  const proxy=serve.Web?.[host+':443']?.Handlers?.['/']?.Proxy
  if (serve.AllowFunnel?.[host+':443']) return {problem:'Tailscale Funnel 正在把这台电脑的 443 端口公开到互联网，请先关闭: sudo tailscale funnel reset'}
  if (!proxy || !new RegExp(`^http://(127\\.0\\.0\\.1|localhost):${port}/?$`).test(proxy))
    return {host,problem:(proxy?`Tailscale 的 443 端口目前转到 ${proxy}。如需改给 PocketReins，请运行`:'还差一步，请运行')+`: sudo tailscale serve --bg ${port}`}
  return {host}
}
