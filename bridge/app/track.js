// Starts git in a project that has none, so that changes can be seen and taken back. Records text and code, no data and no pictures.
import {existsSync,mkdirSync,mkdtempSync,rmSync,statSync,writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {dirname,join} from 'node:path'
import {git,need} from './changes.js'

const largest=1_000_000,mostFiles=20_000,mostBytes=200_000_000,crowd=1000
const kinds=('tex bib cls sty bst md markdown rst org txt py ipynb js mjs cjs ts tsx jsx vue svelte html css scss java kt kts scala go rs rb php swift c h cc cpp cxx hpp cu cuh m mm '+
  'r R jl lua pl sh bash zsh fish sql yaml yml toml ini cfg conf json xml csv tsv cmake gradle make mk proto graphql tcl vhd v sv qasm').split(' ')
// Everything is left out except for these kinds. The order matters: the last matching line counts.
const base=`# Written by PocketReins: only text and code are recorded here.
*
!*/
${kinds.map(k=>'!*.'+k).join('\n')}
!Makefile
!Dockerfile
!LICENSE
.*
!.gitignore
node_modules/
__pycache__/
venv/
site-packages/
*credential*
*secret*
*password*
*token*.json
`
const exact=path=>'/'+path.replace(/[\\*?[\]!# ]/g,'\\$&')

async function scan(dir) {
  // The list is made with an empty repository somewhere else: looking leaves no trace in the project.
  const box=mkdtempSync(join(tmpdir(),'connect-git-'))
  try {
    await need(dir,['init','-q','--bare','--template=',box])
    mkdirSync(join(box,'info'),{recursive:true})
    writeFileSync(join(box,'info','exclude'),base)
    const r=await git(dir,['--git-dir='+box,'--work-tree='+dir,'ls-files','-o','--exclude-standard','-z'],undefined,{most:64_000_000,wait:25000})
    if (r.code || r.cut) throw Error('这个项目的文件太多，请在电脑上用 git 管理')
    const found=[],inner=[],groups=new Map()
    for (const path of r.out.split('\0')) if (path) {
      if (path.endsWith('/')) {inner.push(path);continue}
      const s=statSync(join(dir,path),{throwIfNoEntry:false})
      if (!s?.isFile()) continue
      found.push({path,size:s.size})
      groups.set(dirname(path),(groups.get(dirname(path))||0)+1)
    }
    // A thousand files side by side are data, whatever they are called.
    const data=[...groups].filter(([d,n])=>d!=='.' && n>crowd).map(([d])=>d+'/')
    const kept=found.filter(f=>!data.some(d=>f.path.startsWith(d))),large=kept.filter(f=>f.size>largest).map(f=>f.path)
    const files=kept.filter(f=>f.size<=largest)
    return {files:files.map(f=>f.path),size:files.reduce((n,f)=>n+f.size,0),inner:inner.length,data:data.length,
      exclude:base+[...data.map(d=>exact(d)),...large.map(exact)].map(l=>l+'\n').join('')}
  } finally {rmSync(box,{recursive:true,force:true})}
}

export async function track(dir,{start}) {
  if ((await git(dir,['rev-parse','--is-inside-work-tree'])).code===0) throw Error('这个项目已经在用 git 管理')
  const s=await scan(dir),about={files:s.files.length,size:s.size,inner:s.inner,data:s.data}
  if (!s.files.length) throw Error('这个目录里没有可以记录的代码或文字文件')
  if (s.files.length>mostFiles || s.size>mostBytes) throw Error('这个项目的文件太多，请在电脑上用 git 管理')
  if (!start) return about
  const own=join(dir,'.git')
  if (existsSync(own)) throw Error('这个项目里已有 .git，但 git 无法读取，请在电脑上检查')
  try {
    await need(dir,['-c','init.defaultBranch=main','init','-q','--template='])
    mkdirSync(join(own,'info'),{recursive:true})
    writeFileSync(join(own,'info','exclude'),s.exclude)
    const long={wait:25000},done=async(args,o)=>{
      const r=await git(dir,args,undefined,{...long,...o})
      if (r.code) throw Error('git 没有完成记录')
    }
    await done(['add','--pathspec-from-file=-','--pathspec-file-nul'],{input:s.files.join('\0')})
    const named=(await git(dir,['config','user.email'])).out.trim()
    await done([...(named?[]:['-c','user.name=PocketReins','-c','user.email=pocketreins@localhost']),'-c','commit.gpgSign=false','commit','-q','--no-verify','-m','开始记录改动'])
  } catch(e) {
    // It did not exist before, so nothing of the user's is lost.
    rmSync(own,{recursive:true,force:true})
    throw e
  }
  return about
}
