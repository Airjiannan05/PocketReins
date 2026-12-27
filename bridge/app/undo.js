// Takes back what changed in one file. What was there before is kept outside of the project, so that this can be taken back as well.
import {createHash,randomBytes} from 'node:crypto'
import {chmodSync,copyFileSync,lstatSync,mkdirSync,readdirSync,readFileSync,readlinkSync,renameSync,rmSync,symlinkSync,unlinkSync,writeFileSync} from 'node:fs'
import {basename,dirname,join} from 'node:path'
import {apart,git,mark,need,plain,sides,valid} from './changes.js'

const keepDays=30,keepMost=50,sizeLimit=200*1024*1024
const look=path=>{
  try {return lstatSync(path)} catch(e) {
    if (e.code==='ENOENT') return null
    throw e
  }
}
// A folder that is really a link could lead out of the project.
function target(dir,path) {
  valid(path)
  const parts=path.split('/')
  for (let i=1;i<parts.length;i++) {
    const s=look(join(dir,...parts.slice(0,i)))
    if (!s) break
    if (!s.isDirectory()) throw Error('这个文件所在的目录是链接或已被替换，请在电脑上处理')
  }
  const full=join(dir,path),s=look(full)
  if (s && !s.isFile() && !s.isSymbolicLink()) throw Error('这里现在是一个目录，请在电脑上处理')
  if (s?.isFile() && s.size>sizeLimit) throw Error('文件超过 200 MB，请在电脑上处理')
  return {full,now:s}
}
const place=(folder,dir)=>join(folder,createHash('sha256').update(dir).digest('hex').slice(0,16))
function entries(folder,dir) {
  const box=place(folder,dir)
  let names=[]
  try {names=readdirSync(box)} catch {}
  return names.map(id=>{
    try {return {...JSON.parse(readFileSync(join(box,id,'about.json'),'utf8')),id,box:join(box,id)}} catch {return null}
  }).filter(Boolean).sort((a,b)=>b.time-a.time)
}
function keep(folder,dir,path,{full,now},kind) {
  const id=Date.now().toString(36)+randomBytes(4).toString('hex'),box=join(place(folder,dir),id)
  mkdirSync(box,{recursive:true,mode:0o700})
  try {
    if (now?.isFile()) {
      copyFileSync(full,join(box,'content'))
      chmodSync(join(box,'content'),0o600)
    }
    const about={path,time:Date.now(),kind,was:!now?'gone':now.isFile()?'file':'link',mode:now?now.mode&0o777:0,...(now?.isSymbolicLink()?{to:readlinkSync(full)}:{})}
    writeFileSync(join(box,'about.json'),JSON.stringify(about),{mode:0o600})
  } catch(e) {
    rmSync(box,{recursive:true,force:true})
    throw Error('无法备份这个文件，没有做任何改动: '+e.message)
  }
  entries(folder,dir).forEach((e,i)=>{if (i>=keepMost || Date.now()-e.time>keepDays*86400_000) rmSync(e.box,{recursive:true,force:true})})
  return {id,box}
}
const kindOf=async(dir,path)=>{
  if ((await need(dir,['ls-files','-u','-z','--',path])).out) throw Error('这个文件有合并冲突，请先处理冲突')
  const [head]=await sides(dir)
  const all=(await apart(dir,index=>need(dir,['diff',...plain,'--name-status','-z',head,'--',path],index))).out.split('\0')
  // The name may also stand for a folder of the last commit. Only the file itself counts.
  const kind=all.find((_,i)=>i%2===0 && all[i+1]===path)?.[0]
  // Only files that git does not ignore: nothing disappears that the list did not show.
  if (!kind && (await need(dir,['ls-files','-o','--exclude-standard','-z','--',path])).out===path+'\0') return 'N'
  if (!kind) throw Error('这个文件没有可以撤销的改动')
  return kind
}

export async function revert(dir,{path,stamp},folder) {
  const file=target(dir,path)
  if (stamp!==mark(file.full)) throw Error('这个文件刚刚又有变化，请重新查看后再撤销')
  const kind=await kindOf(dir,path)
  // The checks above took a moment.
  if (stamp!==mark(file.full)) throw Error('这个文件刚刚又有变化，请重新查看后再撤销')
  const {box}=keep(folder,dir,path,file,kind)
  let done
  if (kind==='N') done={code:0}
  else if (kind==='A') done=await git(dir,['rm','--cached','-q','-f','--',path])
  else done=await git(dir,['restore','--source=HEAD','--staged','--worktree','--',path])
  if (done.code) {
    if (stamp===mark(file.full)) rmSync(box,{recursive:true,force:true})
    throw Error('撤销没有成功，可能有其他程序正在使用 git，请稍后再试')
  }
  if ('NA'.includes(kind) && look(file.full)) unlinkSync(file.full)
  // Tells later whether somebody has worked on the file since.
  writeFileSync(join(box,'after'),mark(file.full),{mode:0o600})
  return {}
}
export const undone=(dir,folder)=>({list:entries(folder,dir).slice(0,30).map(({id,path,time,kind,was})=>({id,path,time,kind,was}))})
export function redo(dir,{undone:id},folder) {
  const e=entries(folder,dir).find(e=>e.id===id)
  if (!e) throw Error('没有找到这份备份，可能已经恢复过了')
  const file=target(dir,e.path)
  let after
  try {after=readFileSync(join(e.box,'after'),'utf8')} catch {}
  if (after!==mark(file.full)) keep(folder,dir,e.path,file,'M')
  if (e.was==='gone') {
    if (file.now) unlinkSync(file.full)
  } else {
    mkdirSync(dirname(file.full),{recursive:true})
    // In one step, so that nobody ever sees half a file.
    const fresh=join(dirname(file.full),`.${basename(file.full).slice(0,60)}.${randomBytes(4).toString('hex')}`)
    try {
      if (e.was==='link') symlinkSync(e.to,fresh)
      else {
        copyFileSync(join(e.box,'content'),fresh)
        chmodSync(fresh,e.mode)
      }
      renameSync(fresh,file.full)
    } catch(error) {
      rmSync(fresh,{force:true})
      throw Error('恢复没有成功: '+error.message)
    }
  }
  rmSync(e.box,{recursive:true,force:true})
  return {path:e.path}
}
