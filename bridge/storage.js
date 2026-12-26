import {createHash,randomBytes,createCipheriv,createDecipheriv} from 'node:crypto'
import {readFileSync,writeFileSync,mkdirSync,renameSync,existsSync,chmodSync,unlinkSync} from 'node:fs'
import {basename,join} from 'node:path'
import {homedir} from 'node:os'

const held=new Set()
// After a crash or a power cut the number in the lock may belong to some other program by now.
function running(pid,lock) {
  if (held.has(lock)) return true
  try {process.kill(pid,0)} catch(e) {if (e.code==='ESRCH') return false}
  try {
    const args=readFileSync(`/proc/${pid}/cmdline`,'utf8').split('\0')
    return pid!==process.pid && args.some(a=>basename(a)===basename(process.argv[1]||''))
  } catch(e) {
    // Without /proc the number is all there is. With it, the program has just ended.
    return !existsSync('/proc/self/cmdline')
  }
}
export function storage(cwd,demo,root=join(homedir(),'.local','share','connect-pocket')) {
  const id=createHash('sha256').update(JSON.stringify([cwd,demo])).digest('hex').slice(0,24)
  const dir=join(root,id)
  mkdirSync(dir,{recursive:true,mode:0o700})
  chmodSync(dir,0o700)
  const lock=join(dir,'pid')
  if (existsSync(lock)) {
    if (running(Number(readFileSync(lock,'utf8')),lock)) throw Error('PocketReins 已在运行。在终端里运行的，请先按 Ctrl+C 停止；在后台运行的，请先运行 ./pocketreins service stop')
    unlinkSync(lock)
  }
  writeFileSync(lock,String(process.pid),{flag:'wx',mode:0o600})
  held.add(lock)
  const release=()=>{
    held.delete(lock)
    try {unlinkSync(lock)} catch {}
  }
  process.once('exit',release)
  const keyPath=join(dir,'key')
  const file=join(dir,'history')
  if (!existsSync(keyPath)) writeFileSync(keyPath,randomBytes(32),{flag:'wx',mode:0o600})
  const key=readFileSync(keyPath)
  const state={jobs:[],sessions:{}}
  if (existsSync(file)) {
    const data=readFileSync(file)
    const cipher=createDecipheriv('aes-256-gcm',key,data.subarray(0,12))
    cipher.setAuthTag(data.subarray(12,28))
    Object.assign(state,JSON.parse(Buffer.concat([cipher.update(data.subarray(28)),cipher.final()])))
  }
  function save() {
    const iv=randomBytes(12)
    const cipher=createCipheriv('aes-256-gcm',key,iv)
    const content=Buffer.concat([cipher.update(JSON.stringify(state),'utf8'),cipher.final()])
    writeFileSync(file+'.new',Buffer.concat([iv,cipher.getAuthTag(),content]),{mode:0o600,flush:true})
    renameSync(file+'.new',file)
  }
  return {dir,state,save,close(){process.off('exit',release);release()}}
}
