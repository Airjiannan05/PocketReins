import {createHash,randomBytes,createCipheriv,createDecipheriv} from 'node:crypto'
import {readFileSync,writeFileSync,mkdirSync,renameSync,existsSync,chmodSync,unlinkSync} from 'node:fs'
import {join} from 'node:path'
import {homedir} from 'node:os'

export function storage(cwd,demo,root=join(homedir(),'.local','share','connect-pocket')) {
  const id=createHash('sha256').update(JSON.stringify([cwd,demo])).digest('hex').slice(0,24)
  const dir=join(root,id)
  mkdirSync(dir,{recursive:true,mode:0o700})
  chmodSync(dir,0o700)
  const lock=join(dir,'pid')
  if (existsSync(lock)) {
    try { process.kill(Number(readFileSync(lock,'utf8')),0); throw Error('此项目已在运行，请先退出之前的进程') }
    catch(e) { if (e.code!=='ESRCH') throw e }
    unlinkSync(lock)
  }
  writeFileSync(lock,String(process.pid),{flag:'wx',mode:0o600})
  const release=()=>{try {unlinkSync(lock)} catch {}}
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
