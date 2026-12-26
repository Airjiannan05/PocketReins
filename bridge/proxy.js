import {HttpsProxyAgent} from 'https-proxy-agent'

// Returns undefined for a direct connection. Throws rather than silently bypassing a bad proxy.
export function proxyAgent(env=process.env) {
  const proxy=env.HTTPS_PROXY ?? env.https_proxy
  if (proxy===undefined && env.CONNECT_REQUIRE_PROXY!=='1') return
  try {
    const u=new URL(proxy)
    if (!['http:','https:'].includes(u.protocol) || u.pathname!=='/' || u.search || u.hash ||
        (u.protocol==='http:' && !['localhost','127.0.0.1','[::1]'].includes(u.hostname))) throw Error()
    return new HttpsProxyAgent(u)
  } catch {throw Error('HTTPS_PROXY 缺失或无效，已停止连接。请使用本机 HTTP 代理或 HTTPS 代理')}
}
