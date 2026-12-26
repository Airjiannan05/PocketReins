import assert from 'node:assert/strict'
import test from 'node:test'
import {spawn} from 'node:child_process'
import {once} from 'node:events'
import {mkdtempSync,readdirSync,rmSync,writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {basename,join} from 'node:path'
import {storage} from '../bridge/storage.js'

test('a lock left by a crash does not block the start, a running copy does',async()=>{
  const root=mkdtempSync(join(tmpdir(),'connect-store-')),first=storage('x',false,root),lock=join(root,readdirSync(root)[0],'pid')
  first.state.kept=1
  first.save()
  first.close()
  // Numbers that now belong to nobody, to another program, to a program of root, and to this one after a reboot.
  const other=spawn('sleep',['20'])
  for (const pid of [4_194_300,other.pid,1,process.pid]) {
    writeFileSync(lock,String(pid))
    const s=storage('x',false,root)
    assert.equal(s.state.kept,1)
    s.close()
  }
  other.kill()
  const same=spawn(process.execPath,['-e','setTimeout(()=>{},20000)','x',join('/elsewhere',basename(process.argv[1]))])
  await once(same,'spawn')
  await new Promise(r=>setTimeout(r,150))
  writeFileSync(lock,String(same.pid))
  assert.throws(()=>storage('x',false,root),/已在运行/)
  same.kill()
  rmSync(root,{recursive:true})
})
