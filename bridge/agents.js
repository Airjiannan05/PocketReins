// Finds the agents' programs and prepares the environment they run in.
import { accessSync, constants } from 'node:fs'
import { delimiter, isAbsolute, join } from 'node:path'

export function detect(names) {
  const result = {}
  for (const name of names) for (const path of (process.env.PATH||'').split(delimiter).filter(isAbsolute)) {
    const bin = join(path,name)
    try { accessSync(bin,constants.X_OK); result[name]=bin; break } catch {}
  }
  return result
}
export function agentEnvironment() {
  return Object.fromEntries(Object.entries(process.env).filter(([k])=>
    !k.startsWith('CONNECT_') && !k.startsWith('CODEX_INTERNAL_') &&
    !['CODEX_THREAD_ID','CODEX_SESSION_ID','CODEX_TOOL_CALL_ID','CODEX_PERMISSION_PROFILE'].includes(k)))
}
