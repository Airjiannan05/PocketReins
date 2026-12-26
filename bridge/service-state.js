// What the running program tells `pocketreins service`, and the other way round.
import {spawn} from 'node:child_process'
import {readFileSync,renameSync,rmSync,writeFileSync} from 'node:fs'
import {homedir} from 'node:os'
import {join} from 'node:path'

// The exit code that tells systemd not to try again: the user has to do something first.
export const setup=78
export const statusFile=()=>join(homedir(),'.local','share','connect-pocket','service.json')

// systemd ends this program properly and starts it again at once. Should that fail, it is started after its end.
export const renew=unit=>spawn('systemctl',['--user','--no-block','restart',unit],{stdio:'ignore'})
  .on('error',()=>process.exit(1)).on('exit',code=>{if (code) process.exit(1)})

// Keeps the small status file up to date, and ends the program once nothing is running any more.
export function report({hub,version,exit,file=statusFile()}) {
  let last='',leaving=false,ended=false,timer,soon
  const busy=()=>hub.active()
  const write=()=>{
    const text=JSON.stringify({pid:process.pid,version,busy:busy(),leaving})
    if (text===last) return
    last=text
    // Only numbers: nothing about projects or conversations leaves the encrypted store.
    writeFileSync(file+'.new',text,{mode:0o600})
    renameSync(file+'.new',file)
  }
  const check=()=>{
    write()
    if (!leaving || ended || busy()) return
    ended=true
    clearInterval(timer)
    exit()
  }
  timer=setInterval(check,1000)
  timer.unref()
  write()
  return {
    get leaving() {return leaving},
    leave() {
      leaving=true
      // Not at once, so that the answer to the phone still gets out.
      soon ||= setTimeout(check,400)
    },
    close() {
      clearInterval(timer)
      clearTimeout(soon)
      try {if (JSON.parse(readFileSync(file,'utf8')).pid===process.pid) rmSync(file)} catch {}
    }
  }
}
