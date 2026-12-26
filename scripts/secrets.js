// Looks for leaked keys before anything is published. Findings never show the secret itself.
//   node scripts/secrets.js            what git would upload, plus the whole history
//   node scripts/secrets.js --staged   only what is about to be committed
//   node scripts/secrets.js <folder>   any folder, for example an unpacked release
import {execFileSync,spawnSync} from 'node:child_process'
import {createDecipheriv,createHash} from 'node:crypto'
import {cpSync,existsSync,lstatSync,mkdirSync,mkdtempSync,readFileSync,readdirSync,renameSync,rmSync} from 'node:fs'
import {homedir,tmpdir} from 'node:os'
import {join,relative,resolve} from 'node:path'

const root=resolve(import.meta.dirname,'..'),version='8.30.1'
const builds={x64:['x64','551f6fc83ea457d62a0d98237cbad105af8d557003051f41f3e7ca7b3f2470eb'],
  arm64:['arm64','e4a487ee7ccd7d3a7f7ec08657610aa3606637dab924210b3aee62570fb4b080']}
const work=mkdtempSync(join(tmpdir(),'connect-secrets-'))
process.on('exit',()=>rmSync(work,{recursive:true,force:true}))
const stop=text=>{console.error('❌ '+text);process.exit(1)}

// A fixed version with a known checksum, kept out of the repository.
function scanner() {
  const dir=join(root,'.build/tools/gitleaks-'+version),bin=join(dir,'gitleaks')
  if (existsSync(bin)) return bin
  const build=process.platform==='linux' && builds[process.arch]
  if (!build) stop('这个检查目前只支持 Linux x64 和 arm64')
  const file=join(work,'gitleaks.tar.gz'),out=join(work,'bin')
  console.log(`首次使用，正在下载 gitleaks ${version}（约 8 MB）`)
  try {execFileSync('curl',['-fsSL','--max-time','120','-o',file,`https://github.com/gitleaks/gitleaks/releases/download/v${version}/gitleaks_${version}_linux_${build[0]}.tar.gz`])}
  catch {stop('gitleaks 下载失败，请检查网络后重试')}
  if (createHash('sha256').update(readFileSync(file)).digest('hex')!==build[1]) stop('gitleaks 的校验值不符，已停止')
  mkdirSync(out)
  execFileSync('tar',['xzf',file,'-C',out,'gitleaks'])
  mkdirSync(dir,{recursive:true})
  cpSync(join(out,'gitleaks'),bin+'.new')
  renameSync(bin+'.new',bin)
  return bin
}
const git=(args,options={})=>execFileSync('git',args,{cwd:root,stdio:['ignore','pipe','ignore'],maxBuffer:1<<28,...options})
const repository=()=>{try {return resolve(git(['rev-parse','--show-toplevel']).toString().trim())===root} catch {return false}}
// The files that git would upload, ignored ones left out. Works before `git init` as well.
function upload() {
  let where=[]
  if (!repository()) {
    git(['init','-q',join(work,'probe')])
    where=['--git-dir='+join(work,'probe/.git'),'--work-tree='+root]
  }
  return git([...where,'ls-files','-z','-c','-o','--exclude-standard']).toString().split('\0').filter(f=>f && existsSync(join(root,f)))
}
// The real keys on this computer, so that a leak is found whatever the text around it looks like.
function real() {
  const found=new Map(),add=(name,value)=>{if (typeof value==='string' && value.length>=16) found.set(value,name)}
  const bytes=(name,b)=>{found.set(b.toString('latin1'),name);for (const f of ['hex','base64','base64url']) add(name,b.toString(f).replace(/=+$/,''))}
  const signing=process.env.CONNECT_SIGN_DIR||join(homedir(),'.local/share/connect-signing')
  try {add('APK 签名密码',readFileSync(join(signing,'password'),'utf8').trim())} catch {}
  try {found.set(readFileSync(join(signing,'release.p12')).toString('latin1'),'APK 签名密钥')} catch {}
  const store=join(homedir(),'.local/share/connect-pocket')
  for (const name of existsSync(store)?readdirSync(store):[]) try {
    const key=readFileSync(join(store,name,'key')),data=readFileSync(join(store,name,'history'))
    bytes('本机存储密钥',key)
    const c=createDecipheriv('aes-256-gcm',key,data.subarray(0,12))
    c.setAuthTag(data.subarray(12,28))
    const {wechat:w={}}=JSON.parse(Buffer.concat([c.update(data.subarray(28)),c.final()]))
    add('手机配对密钥',w.app?.key)
    add('微信登录凭据',w.token)
  } catch {}
  return found
}
function* walk(dir) {
  for (const e of readdirSync(dir,{withFileTypes:true})) {
    const path=join(dir,e.name)
    if (e.isDirectory()) yield* walk(path)
    else if (e.isFile()) yield path
  }
}
let bad=false
const keys=real()
function known(text,where) {
  for (const [value,name] of keys) if (text.includes(value)) {
    console.error(`❌ ${where} 含有这台电脑的${name}`)
    bad=true
  }
}
function leaks(args,cwd,what) {
  const r=spawnSync(scanner(),[...args,'--config',join(root,'.gitleaks.toml'),'--redact','--no-banner','--log-level','warn','--verbose'],{cwd,encoding:'utf8',maxBuffer:1<<28})
  if (r.error) stop('gitleaks 无法运行: '+r.error.message)
  if (r.status===0) return console.log('✅ '+what)
  console.error(`❌ ${what}\n${r.stdout}${r.stderr}`)
  bad=true
}
function folder(dir,what) {
  let n=0
  for (const f of walk(dir)) {known(readFileSync(f).toString('latin1'),relative(dir,f));n++}
  if (!n) stop('没有可检查的文件')
  leaks(['dir','.'],dir,`${what}（${n} 个文件）`)
}

const mode=process.argv[2]
if (mode==='--staged') {
  if (!repository()) stop('这里还不是 git 仓库')
  known(git(['diff','--cached','--no-ext-diff','--text']).toString('latin1'),'准备提交的内容')
  leaks(['git','--staged','.'],root,'准备提交的内容')
} else if (mode) folder(resolve(mode),mode)
else {
  const copy=join(work,'upload')
  for (const f of upload()) if (lstatSync(join(root,f)).isFile()) cpSync(join(root,f),join(copy,f))
  folder(copy,'会上传到 GitHub 的文件')
  let commits=false
  if (repository()) try {git(['rev-parse','HEAD']);commits=true} catch {}
  if (commits) {
    known(git(['log','-p','--all','--text','--no-ext-diff']).toString('latin1'),'git 历史')
    leaks(['git','--log-opts=--all','.'],root,'git 历史')
  }
}
if (bad) stop('发现疑似密钥，请先处理再提交或发布。已经上传过的密钥必须更换，只删除文件不够。')
console.log(`没有发现密钥${keys.size?`，也不含这台电脑上的真实密钥`:''}。`)
