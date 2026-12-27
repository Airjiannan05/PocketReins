import assert from 'node:assert/strict'
import test from 'node:test'
import {mkdirSync,symlinkSync} from 'node:fs'
import {homedir} from 'node:os'
import {dirname,join} from 'node:path'
import {allowed} from '../bridge/app/projects.js'
import {fixture} from './desk.js'

function setup() {
  const f=fixture(),client={},base=join(f.root,'work')
  for (const d of ['one/sub','two','.hidden','node_modules']) mkdirSync(join(base,d),{recursive:true})
  symlinkSync(f.projects[0],join(base,'link'))
  const view={dir:f.projects[0],agent:'codex'}
  const call=(op,p={})=>f.desk.handle(client,{op,epoch:f.desk.epoch,visible:true,view,...p})
  return {...f,base,call,client,view,names:()=>f.desk.snapshot({view}).projects.map(p=>p.name)}
}
test('only chosen folders can be allowed, and never the whole home',()=>{
  const f=setup()
  assert.deepEqual(allowed([f.base,f.base+'/']),[f.base])
  assert.deepEqual(allowed(['none']),[])
  for (const p of ['/','~',homedir(),dirname(homedir())]) assert.throws(()=>allowed([p]),/范围太大/)
  assert.throws(()=>allowed([f.base+'/missing']),/找不到目录/)
  return f.close()
})
test('the phone adds projects from allowed folders and nowhere else',async()=>{
  const f=setup()
  assert.equal(f.desk.snapshot({view:f.view}).adds,false)
  await assert.rejects(f.call('folders'),/还没有允许/)
  await assert.rejects(f.call('project-add',{dir:f.base+'/one'}),/只能从/)
  f.state.allow=[f.base]
  assert.equal(f.desk.snapshot({view:f.view}).adds,true)
  let r=await f.call('folders')
  assert.deepEqual([r.can,r.up,r.entries.map(e=>e.name)],[false,null,['one','two']])
  r=await f.call('folders',{path:f.base+'/one'})
  assert.deepEqual([r.can,r.up,r.entries.map(e=>e.name)],[true,f.base,['sub']])
  for (const dir of [f.base,f.root,'/etc',f.base+'/.hidden',f.base+'/node_modules',f.base+'/link',f.base+'/../paper','one',f.base+'/none',null])
    await assert.rejects(f.call('project-add',{dir}),undefined,String(dir))
  assert.deepEqual(await f.call('project-add',{dir:f.base+'/one'}),{dir:f.base+'/one'})
  await f.call('project-add',{dir:f.base+'/one'})
  assert.deepEqual(f.names(),['paper','website','one'])
  assert.equal(f.hub.root(f.base+'/one/sub'),f.base+'/one/sub')
  assert.equal(f.hub.root(f.base+'/two'),undefined)
  // Several allowed folders are offered first.
  f.state.allow.push(f.projects[1])
  r=await f.call('folders')
  assert.deepEqual([r.path,r.entries.map(e=>e.name)],['',['work','website']])
  assert.equal((await f.call('folders',{path:f.base})).up,'')
  await f.close()
})
test('a project is removed, with its permission but without its files or conversations',async()=>{
  const f=setup(),[paper,site]=f.projects
  mkdirSync(join(paper,'part'))
  f.state.dirs.push(join(paper,'part'))
  await f.call('send',{text:'go'})
  await assert.rejects(f.call('project-remove',{dir:paper}),/还有任务/)
  f.sessions.findLast(s=>s.sent.length).emit({type:'done',ok:true,text:'ok'})
  const {session}=f.state.lanes['codex:'+paper]
  assert.ok(session)
  await f.call('project-remove',{dir:paper})
  assert.deepEqual(f.names(),['website','part'],'a folder listed on its own stays')
  assert.deepEqual([f.hub.root(paper),f.hub.root(join(paper,'part'))],[undefined,join(paper,'part')])
  assert.equal(f.state.dir,site)
  assert.equal(f.state.lanes['codex:'+paper].session,session)
  assert.equal(f.desk.snapshot(f.client).view.dir,site,'the phone moves on')
  await f.call('project-remove',{dir:join(paper,'part')})
  await assert.rejects(f.call('project-remove',{dir:site}),/至少要保留/)
  await assert.rejects(f.call('project-remove',{dir:paper}),/已经不在/)
  await f.close()
})
