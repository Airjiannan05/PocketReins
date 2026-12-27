import assert from 'node:assert/strict'
import test from 'node:test'
import {execFileSync} from 'node:child_process'
import {mkdirSync,readFileSync,statSync,symlinkSync,utimesSync,writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {fixture} from './desk.js'

const env={...process.env,GIT_CONFIG_GLOBAL:'/dev/null',GIT_CONFIG_SYSTEM:'/dev/null'}
const run=(dir,...a)=>execFileSync('git',['-c','user.name=t','-c','user.email=t@example.com','-c','commit.gpgsign=false',...a],{cwd:dir,env,stdio:'pipe'}).toString()
function setup() {
  const f=fixture(),dir=f.projects[0],client={},put=(n,t)=>writeFileSync(join(dir,n),t)
  const call=(op,p={})=>f.desk.handle(client,{op,epoch:f.desk.epoch,visible:true,view:{dir,agent:'codex'},...p})
  return {...f,dir,put,call,git:(...a)=>run(dir,...a)}
}
const text=(d,k)=>d.hunks.flatMap(h=>h.lines).flat().filter(p=>p[0]===k).map(p=>p[1])

test('a project without git says so',async()=>{
  const t=setup()
  assert.deepEqual(await t.call('changes'),{git:false,inner:[],undone:0})
  await t.close()
})
test('changes before the first commit, and after it',async()=>{
  const t=setup()
  t.git('init','-q','-b','main')
  t.put('论文 一.tex','甲\n乙\n')
  t.put('b.js','one\ntwo\n')
  let r=await t.call('changes')
  assert.equal(r.branch,'main')
  assert.deepEqual(r.commits,[])
  assert.deepEqual(r.files.map(f=>[f.path,f.kind,f.add??'binary']),[['论文 一.tex','N',2],['b.js','N',2],['plot.png','N','binary']])
  t.git('add','b.js')
  assert.equal((await t.call('changes')).files.find(f=>f.path==='b.js').kind,'A','staged but without any commit')
  t.git('add','.')
  t.git('commit','-qm','第一版')
  t.put('b.js','one\n2\nthree\n')
  t.put('论文 一.tex','我们提出 a new method，效果很好。\n乙\n')
  t.put('plot.png',Buffer.from([0,1,2]))
  // Touched only, as text and as a picture: not a change.
  t.put('same.md','x\n')
  t.put('same.png',Buffer.from([0,1]))
  t.git('add','same.md','same.png')
  t.git('commit','-qm','second')
  for (const n of ['same.md','same.png']) utimesSync(join(t.dir,n),1,1)
  const index=statSync(join(t.dir,'.git/index')).mtimeMs
  r=await t.call('changes')
  assert.deepEqual(r.files.map(f=>[f.path,f.kind,f.binary?'binary':`+${f.add} -${f.del}`]),[['论文 一.tex','M','+1 -1'],['b.js','M','+2 -1'],['plot.png','M','binary']])
  assert.deepEqual([r.add,r.del,r.total],[3,2,3])
  assert.deepEqual(r.commits.map(c=>c.title),['second','第一版'])

  let d=await t.call('diff',{path:'b.js'})
  assert.equal(d.words,false)
  assert.deepEqual(d.hunks[0].lines,[[[' ','one']],[['-','two']],[['+','2']],[['+','three']]])
  assert.equal((await t.call('diff',{path:'plot.png'})).binary,true)
  assert.equal(statSync(join(t.dir,'.git/index')).mtimeMs,index,'the index is never written')
  // A commit, the very first one included.
  r=await t.call('changes',{rev:r.commits[1].id})
  assert.equal(r.files.length,3)
  assert.ok(r.files.every(f=>f.kind==='A'))
  d=await t.call('diff',{path:'b.js',rev:r.rev})
  assert.deepEqual(text(d,'+'),['one','two'])
  for (const rev of ['HEAD','--output=x','f'.repeat(40),5]) await assert.rejects(t.call('changes',{rev}),/没有找到这次提交/)
  await t.close()
})
test('papers are compared word by word, Chinese character by character',async()=>{
  const t=setup()
  t.git('init','-q')
  const long='context '.repeat(200)
  t.put('p.tex',`We \\emph{show} a small gain.\n我们的方法很好。\n${long}old end.\n`)
  t.git('add','.')
  t.git('commit','-qm','x')
  t.put('p.tex',`We \\textbf{show} a large gain.\n我们的方法更好。\n${long}new end.\n`)
  const d=await t.call('diff',{path:'p.tex'})
  assert.equal(d.words,true)
  assert.deepEqual(text(d,'-'),['\\emph','small','很','old'])
  assert.deepEqual(text(d,'+'),['\\textbf','large','更','new'])
  assert.ok(text(d,' ').every(x=>x.length<360),'long unchanged text is shortened')
  assert.equal((await t.call('diff',{path:'p.tex',words:false})).hunks[0].lines.length,6)
  await t.close()
})
test('only the project is read, and nothing of its configuration is run',async()=>{
  const t=setup(),mark=join(t.root,'ran')
  t.git('init','-q')
  t.put('a.txt','1\n')
  t.git('add','.')
  t.git('commit','-qm','x')
  t.put('a.txt','2\n')
  t.put('.gitattributes','*.txt diff=evil\n')
  writeFileSync(join(t.root,'evil'),`#!/bin/sh\ntouch ${mark}\n`,{mode:0o755})
  for (const k of ['diff.external','diff.evil.command','diff.evil.textconv','core.fsmonitor','core.pager']) t.git('config',k,join(t.root,'evil'))
  // The temp folder itself may be read, so the link leads elsewhere.
  symlinkSync('/etc/hostname',join(t.dir,'link.txt'))
  const r=await t.call('changes')
  assert.equal(r.files.find(f=>f.path==='link.txt').binary,true)
  await assert.rejects(t.call('diff',{path:'link.txt'}),/只能读取/)
  for (const path of ['../secret.txt',join(t.root,'secret.txt'),'','a\0b',7]) await assert.rejects(t.call('diff',{path}),/路径无效/)
  assert.deepEqual(text(await t.call('diff',{path:'a.txt',words:false}),'+'),['2'])
  assert.throws(()=>readFileSync(mark),/ENOENT/)
  await t.close()
})
test('a change right after a commit is seen even when the size stays the same',async()=>{
  const t=setup()
  t.git('init','-q')
  for (let i=0;i<12;i++) {
    t.put('a.txt',i%2?'1\n':'2\n')
    t.git('add','.')
    t.git('commit','-qm','x')
    t.put('a.txt',i%2?'3\n':'4\n')
    assert.deepEqual((await t.call('changes')).files.map(f=>f.path),['a.txt'],'attempt '+i)
  }
  await t.close()
})
test('a project inside a repository shows only its own part, and huge changes are cut',async()=>{
  const t=setup()
  run(t.root,'init','-q')
  mkdirSync(join(t.dir,'sub'))
  t.put('sub/x.js','a\n')
  run(t.root,'add','paper/sub','website')
  run(t.root,'commit','-qm','x')
  writeFileSync(join(t.root,'outside.txt'),'x')
  t.put('sub/x.js',Array.from({length:60000},(_,i)=>'line '+i).join('\n'))
  const r=await t.call('changes')
  assert.deepEqual(r.files.map(f=>f.path),['plot.png','sub/x.js'])
  const d=await t.call('diff',{path:'sub/x.js'})
  assert.equal(d.cut,true)
  assert.ok(JSON.stringify(d).length<700_000)
  await t.close()
})
