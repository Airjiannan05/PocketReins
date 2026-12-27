// What changed in a project, read from git. This file never writes there, and runs no hooks and no external programs of a diff.
import {execFile} from 'node:child_process'
import {closeSync,copyFileSync,existsSync,lstatSync,mkdtempSync,openSync,readdirSync,readSync,rmSync,statSync,utimesSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {isAbsolute,join,resolve} from 'node:path'

const fileLimit=300,textLimit=300_000,readLimit=1_000_000
const isProse=path=>/\.(tex|bib|md|markdown|txt|rst|org)$/i.test(path)
const env=()=>{
  const e={...process.env,GIT_OPTIONAL_LOCKS:'0',GIT_TERMINAL_PROMPT:'0',LC_ALL:'C.UTF-8'}
  // Left over when this program was started from a git hook, they would point to another project.
  for (const k of ['GIT_DIR','GIT_WORK_TREE','GIT_INDEX_FILE','GIT_PREFIX','GIT_EXTERNAL_DIFF']) delete e[k]
  return e
}
// Resolves to {code,out,cut}. A missing git or an endless run is an error.
export const git=(dir,args,index,{input,most=4_000_000,wait=15000}={})=>new Promise((resolve,reject)=>{
  const child=execFile('git',['--no-pager','--literal-pathspecs','-c','core.fsmonitor=false','-c','core.hooksPath=/dev/null','-c','core.quotePath=false',...args],
    {cwd:dir,env:{...env(),...(index?{GIT_INDEX_FILE:index}:{})},timeout:wait,maxBuffer:most,encoding:'utf8'},(e,out)=>{
      if (e?.code==='ENOENT') return reject(Error(existsSync(dir)?'电脑上没有安装 git，无法比较改动':'项目目录已不存在'))
      if (e?.code==='ERR_CHILD_PROCESS_STDIO_MAXBUFFER') return resolve({code:0,out,cut:true})
      if (e?.killed) return reject(Error('项目太大，读取改动超时'))
      resolve({code:e?e.code:0,out})
    })
  // Without this a git that ends early would end this program as well.
  child.stdin?.on('error',()=>{})
  child.stdin?.end(input||'')
})
export const need=async(dir,args,index)=>{
  const r=await git(dir,args,index)
  if (r.code) throw Error('git 无法读取这个项目的改动')
  return r
}
// Comparing refreshes the index of a project, even without being asked to. That happens in a copy,
// so that it never gets in the way of an agent that is using git at the same moment.
export async function apart(dir,work) {
  const from=resolve(dir,(await need(dir,['rev-parse','--git-path','index'])).out.replace(/\n$/,'')),box=mkdtempSync(join(tmpdir(),'connect-git-'))
  try {
    try {
      copyFileSync(from,join(box,'index'))
      // git looks closer at files that changed about when the index was written. A newer copy would hide them.
      const time=new Date(Math.floor(statSync(from).mtimeMs)-1)
      utimesSync(join(box,'index'),time,time)
    } catch(e) {if (e.code!=='ENOENT') throw e}
    return await work(join(box,'index'))
  } finally {rmSync(box,{recursive:true,force:true})}
}
export const plain=['--no-ext-diff','--no-textconv','--no-color','--no-renames','--relative']

export function valid(path) {
  if (typeof path!=='string' || !path || isAbsolute(path) || path.includes('\0') || path.split('/').some(n=>n==='..' || n==='.git')) throw Error('文件路径无效')
}
// Changes whenever the file does. Empty for a missing file.
export function mark(path) {
  try {
    const s=lstatSync(path)
    return s.isDirectory()?'dir':`${s.size}-${s.mtimeMs}-${s.ino}`
  } catch {return ''}
}
// The two sides to compare. Without a commit chosen: everything not committed yet.
export async function sides(dir,rev) {
  const none=async()=>(await need(dir,['hash-object','-t','tree','/dev/null'])).out.trim()
  const find=async name=>{
    const r=await git(dir,['rev-parse','--verify','-q',name])
    return r.code?null:r.out.trim()
  }
  if (rev===undefined || rev==='') return [await find('HEAD')||await none()]
  if (typeof rev!=='string' || !/^[0-9a-f]{40,64}$/.test(rev) || !await find(rev+'^{commit}')) throw Error('没有找到这次提交')
  return [await find(rev+'^1')||await none(),rev]
}
function lines(path) {
  try {
    if (statSync(path).size>readLimit) return null
    const text=start(path,readLimit)
    return text.includes(0)?null:text.toString('utf8').replace(/\n$/,'').split('\n')
  } catch {return null}
}
function start(path,n) {
  const fd=openSync(path,'r')
  try {
    const b=Buffer.alloc(Math.min(n,statSync(path).size))
    return b.subarray(0,readSync(fd,b,0,b.length,0))
  } finally {closeSync(fd)}
}

// Folders with a git of their own, for a project that only wraps them. Links are not followed.
function repositories(dir) {
  const found=[],look=(at,depth)=>{
    let list=[]
    try {list=readdirSync(join(dir,at),{withFileTypes:true})} catch {}
    for (const e of list) {
      if (!e.isDirectory() || e.name.startsWith('.') || e.name==='node_modules' || found.length>=30) continue
      const path=at?at+'/'+e.name:e.name
      if (existsSync(join(dir,path,'.git'))) found.push(path)
      else if (depth) look(path,depth-1)
    }
  }
  look('',1)
  return found.sort((a,b)=>a.localeCompare(b,'zh-CN',{numeric:true}))
}
export async function changes(dir,rev,sendable) {
  const inside=await git(dir,['rev-parse','--is-inside-work-tree'])
  if (inside.code || inside.out.trim()!=='true') return {git:false,inner:repositories(dir)}
  const which=await sides(dir,rev)
  const compare=(how,index)=>need(dir,['diff',...plain,how,'-z',...which,'--'],index)
  const [[counts,kinds],fresh,branch,log]=await Promise.all([
    apart(dir,async index=>[await compare('--numstat',index),await compare('--name-status',index)]),
    which[1]?{out:''}:need(dir,['ls-files','-o','--exclude-standard','-z']),
    git(dir,['symbolic-ref','--short','-q','HEAD']),git(dir,['log','-12','--format=%H%x1f%ct%x1f%s','-z','--','.'])])
  const kind={},parts=kinds.out.split('\0')
  for (let i=0;i+1<parts.length;i+=2) kind[parts[i+1]]=parts[i][0]
  const files=counts.out.split('\0').filter(Boolean).map(l=>{
    const [add,del,...path]=l.split('\t'),name=path.join('\t')
    return {path:name,kind:kind[name]||'M',...(add==='-'?{binary:true}:{add:Number(add),del:Number(del)})}
  })
  // A trailing slash is another repository inside this one.
  const added=fresh.out.split('\0').filter(p=>p && !p.endsWith('/'))
  // Counting must not hold up the program, so of very many or large new files the rest is only named.
  let room=20_000_000
  added.forEach((path,i)=>{
    if (i>=fileLimit || room<0) return files.push({path,kind:'N'})
    const {real}=sendable(path),text=real && lines(real)
    if (real) room-=Math.min(statSync(real,{throwIfNoEntry:false})?.size||0,readLimit)
    files.push({path,kind:'N',...(text?{add:text.length,del:0}:{binary:true})})
  })
  files.sort((a,b)=>a.path.localeCompare(b.path,'zh-CN',{numeric:true}))
  return {git:true,branch:branch.out.trim(),rev:which[1]||'',total:files.length,files:files.slice(0,fileLimit),
    add:files.reduce((n,f)=>n+(f.add||0),0),del:files.reduce((n,f)=>n+(f.del||0),0),
    commits:log.code?[]:log.out.split('\0').filter(Boolean).map(l=>{
      const [id,time,title]=l.replace(/^\n/,'').split('\x1f')
      return {id,time:time*1000,title:title.slice(0,120)}
    })}
}

// A paragraph is often one line: only the surroundings of a change are worth the space on a phone.
const near=(text,first,last)=>text.length<360?text:(first?'':text.slice(0,140))+' … '+(last?'':text.slice(-140))

// One line is a list of [kind, text]; kind is ' ', '+' or '-'.
function parse(out,words) {
  const hunks=[]
  let hunk,row=[]
  for (const l of out.split('\n')) {
    const head=/^@@ -\d+(?:,\d+)? \+(\d+)(?:,\d+)? @@ ?(.*)/.exec(l)
    if (head) {
      hunks.push(hunk={at:Number(head[1]),title:head[2].slice(0,120),lines:[]})
      row=[]
    } else if (!hunk || l[0]==='\\' || !l) continue
    else if (!words) hunk.lines.push([[l[0],l.slice(1)]])
    else if (l==='~') {
      hunk.lines.push(row)
      row=[]
    } else row.push([l[0],l.slice(1)])
  }
  if (words) for (const h of hunks) h.lines=h.lines.map(r=>r.some(p=>p[0]!==' ')?r.map(([k,t],i)=>[k,k===' '?near(t,!i,i===r.length-1):t]):r.map(([k,t])=>[k,t.length>200?t.slice(0,200)+' …':t]))
  return hunks
}

export async function diff(dir,{path,rev,words},sendable) {
  valid(path)
  const which=await sides(dir,rev),byWord=typeof words==='boolean'?words:isProse(path),result={path,full:join(dir,path),words:byWord,prose:isProse(path),stamp:mark(join(dir,path))}
  const out=await apart(dir,index=>need(dir,['diff',...plain,...(byWord?['-U1','--word-diff=porcelain','--word-diff-regex=\\\\[A-Za-z@]+|[A-Za-z0-9_]+|[^[:space:]]']:['-U3']),...which,'--',path],index))
  let hunks
  if (!out.out && !which[1] && (await need(dir,['ls-files','-o','--exclude-standard','-z','--',path])).out) {
    const {real,error}=sendable(path)
    if (error) throw Error(error.replace('发送','读取'))
    const text=lines(real)
    if (!text) return {...result,binary:true,hunks:[]}
    hunks=[{at:1,title:'',lines:text.map(t=>[['+',t]])}]
  } else {
    if (/^Binary files .* differ$/m.test(out.out.slice(0,3000)) && !/^@@ /m.test(out.out)) return {...result,binary:true,hunks:[]}
    hunks=parse(out.out,byWord)
  }
  // Bounded so that the answer always fits into one message.
  let room=textLimit,cut=!!out.cut
  for (const h of hunks) {
    const kept=[]
    for (const l of h.lines) {
      room-=l.reduce((n,p)=>n+p[1].length+10,10)
      if (room<0) {cut=true;break}
      kept.push(l)
    }
    h.lines=kept
  }
  return {...result,cut,hunks:hunks.filter(h=>h.lines.length)}
}
