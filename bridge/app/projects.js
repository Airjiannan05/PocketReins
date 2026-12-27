// The list of projects, changed from the phone. New ones come only from folders that were chosen on the computer.
import {existsSync,readdirSync,realpathSync,statSync} from 'node:fs'
import {homedir} from 'node:os'
import {basename,dirname,isAbsolute,join,relative,resolve} from 'node:path'

const most=50
const clutter=new Set(['node_modules','__pycache__','venv'])
const inside=(root,path)=>{
  const r=relative(root,path)
  return r==='' || r!=='..' && !r.startsWith('../') && !isAbsolute(r)
}
const real=path=>{
  try {
    const r=realpathSync(path)
    return statSync(r).isDirectory()?r:null
  } catch {return null}
}
// What was given as --allow. `none` takes the permission back.
export function allowed(list) {
  if (list.length===1 && list[0]==='none') return []
  return [...new Set(list.map(p=>{
    const dir=real(p.replace(/^~(?=\/|$)/,homedir()))
    if (!dir) throw Error('找不到目录 '+p)
    if (inside(dir,real(homedir())||homedir())) throw Error(`--allow ${p} 的范围太大，请指定更具体的目录，例如 ~/Projects`)
    return dir
  }))]
}
const bases=hub=>(hub.state.allow||[]).map(real).filter(Boolean)
// Hidden folders hold settings and keys, so they never become a project from the phone.
function find(hub,path) {
  const dir=typeof path==='string' && isAbsolute(path) && real(path),base=dir && bases(hub).find(b=>inside(b,dir))
  if (!base || relative(base,dir).split('/').some(n=>n.startsWith('.') || clutter.has(n))) throw Error('只能从电脑上允许的目录里添加项目')
  return {dir,base}
}
export function folders(hub,path) {
  const all=bases(hub),{state}=hub
  if (!all.length) throw Error('电脑上还没有允许从手机添加项目')
  const entry=dir=>({dir,name:basename(dir),added:state.dirs.includes(dir),git:existsSync(join(dir,'.git'))})
  if (!path && all.length>1) return {path:'',name:'',up:null,entries:all.map(entry),hidden:0}
  const {dir,base}=find(hub,path||all[0]),list=[]
  for (const e of readdirSync(dir,{withFileTypes:true}))
    if (e.isDirectory() && !e.name.startsWith('.') && !clutter.has(e.name)) list.push(e.name)
  list.sort((a,b)=>a.localeCompare(b,'zh-CN',{numeric:true}))
  return {path:dir,name:basename(dir),can:dir!==base && !state.dirs.includes(dir),added:state.dirs.includes(dir),up:dir!==base?dirname(dir):all.length>1?'':null,
    entries:list.slice(0,300).map(n=>entry(join(dir,n))),hidden:Math.max(0,list.length-300)}
}
export function addProject(hub,path) {
  const {dir,base}=find(hub,path),{state}=hub
  if (dir===base) throw Error('请选择里面的一个目录')
  if (!state.dirs.includes(dir)) {
    if (state.dirs.length>=most) throw Error(`最多 ${most} 个项目，请先移除不用的`)
    if (!state.projects.some(p=>inside(p,dir))) state.projects.push(dir)
    state.dirs.push(dir)
    hub.save()
    hub.onchange()
  }
  return {dir}
}
// Only the permission goes. Files stay, and so do the conversations for the case that the project comes back.
export function removeProject(hub,dir) {
  const {state,table}=hub
  if (!state.dirs.includes(dir)) throw Error('这个项目已经不在列表里')
  if (state.dirs.length===1) throw Error('至少要保留一个项目')
  const lanes=[...hub.lanes.values()].filter(l=>l.dir===dir)
  if (lanes.some(l=>l.busy || l.queue.length) || table?.busy(dir)) throw Error('这个项目还有任务在执行，请先停止或等待完成')
  table?.forget(dir)
  for (const l of lanes) {
    hub.drop(l)
    hub.lanes.delete(l.key)
  }
  state.dirs=state.dirs.filter(d=>d!==dir)
  const left=state.projects.filter(p=>p!==dir)
  // Folders inside of it that are listed on their own keep their permission.
  state.projects=[...left,...state.dirs.filter(d=>!left.some(p=>inside(p,d)))]
  if (!state.dirs.includes(state.dir)) state.dir=state.dirs[0]
  if (state.previous===dir) delete state.previous
  if (state.appView?.dir===dir) delete state.appView
  hub.save()
  hub.onchange()
}
// Whether somebody is working in this folder, in one inside of it or in one around it.
export const occupied=(hub,dir)=>[...hub.lanes.values()].some(l=>l.busy && (inside(dir,l.dir) || inside(l.dir,dir)))
