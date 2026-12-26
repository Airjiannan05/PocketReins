import assert from 'node:assert/strict'
import test from 'node:test'
import {Hub} from '../bridge/wechat/hub.js'
import {Desk} from '../bridge/app/desk.js'
import {mkdtempSync,realpathSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'

const tick=()=>new Promise(r=>setTimeout(r,5))
function setup(state={}) {
  const root=realpathSync(mkdtempSync(join(tmpdir(),'connect-table-'))),made=[],said=[]
  const hub=new Hub({api:{async send(_,__,item) {said.push(item.text_item.text)},async typing() {}},state:Object.assign(state,{projects:[root],owner:'me',welcomed:true}),save() {},
    bins:{codex:'x',antigravity:'y'},inbox:join(root,'inbox'),create(agent,o) {
      const s={agent,...o,prompts:[],send(text) {this.prompts.push(text);this.emit({type:'session',session:o.session||agent+'-'+made.length})},
        async models() {return ['fast','deep']},async efforts() {return this.model==='fast'?[]:[{id:'low',name:'低'},{id:'high',name:'高'}]},
        async interrupt() {this.emit({type:'done',interrupted:true})},close() {this.closed=true},
        answer(text) {this.emit({type:'done',ok:true,text});return tick()}}
      made.push(s)
      return s
    }})
  const desk=new Desk(hub),client={}
  const call=(op,p={})=>desk.handle(client,{op,epoch:desk.epoch,seated:true,visible:false,...p})
  return {root,hub,desk,client,call,made,said,state,table:()=>{client.table=null;client.seated=true;return desk.snapshot(client).table},
    of:a=>made.findLast(s=>s.agent===a),async close() {await hub.close();rmSync(root,{recursive:true,force:true})}}
}
const cards=t=>t.cards.map(c=>c.who+':'+c.text)

test('the first round is written independently, later ones in turn and with everything on the table',async()=>{
  const t=setup()
  await assert.rejects(t.call('table-again'),/还是空的/)
  await t.call('table-say',{text:'要不要换成 SQLite？'})
  assert.equal(t.made.length,2)
  for (const s of t.made) {
    assert.equal(s.mode,'plan','always read-only')
    assert.match(s.prompts[0],/^圆桌会议 · 要不要换成 SQLite？/)
    assert.match(s.prompts[0],/opening round/)
  }
  await t.of('codex').answer('先别换')
  assert.doesNotMatch(t.of('antigravity').prompts[0],/先别换/)
  assert.equal(t.table().job,'round')
  await assert.rejects(t.call('table-again'),/还没有结束/)
  await t.of('antigravity').answer('建议换')
  assert.deepEqual(cards(t.table()),['you:要不要换成 SQLite？','codex:先别换','antigravity:建议换'])
  assert.equal(t.table().job,null)
  assert.match(t.said.join(),/这一轮讨论完了/)

  await t.call('table-again')
  const [a,b]=[t.of('codex'),t.of('antigravity')].sort((x,y)=>y.prompts.length-x.prompts.length)
  assert.equal(b.prompts.length,1,'the second one waits')
  assert.match(a.prompts[1],a.agent==='codex'?/\[Antigravity\]\n建议换/:/\[Codex\]\n先别换/)
  assert.doesNotMatch(a.prompts[1],/要不要换成|You are/,'only what is new')
  await a.answer('我改主意了')
  assert.match(b.prompts[1],/我改主意了/)
  await b.answer('同意')
  assert.equal(t.table().cards.length,5)
  assert.equal(t.table().round,2)
  await t.close()
})
test('one agent can be asked alone, and the user can speak during a round',async()=>{
  const t=setup()
  await t.call('table-say',{text:'问题',to:'codex'})
  assert.equal(t.made.length,1)
  await t.call('table-say',{text:'补充一点'})
  assert.equal(t.table().cards.length,2)
  await t.of('codex').answer('回答')
  assert.equal(t.table().job,'round','a further round answers the remark')
  assert.ok(t.made.some(s=>s.agent==='antigravity') || /补充一点/.test(t.of('codex').prompts[1]))
  await t.call('table-stop')
  assert.equal(t.table().job,null)
  assert.ok(t.table().seats.every(s=>!s.busy))
  await assert.rejects(t.call('table-say',{text:'x',to:'claude'}),/空着/)
  await assert.rejects(t.call('table-say',{text:' '}),/请输入/)
  await t.close()
})
test('nothing is ever approved at the table, and a failure does not stop the others',async()=>{
  const t=setup(),answers=[]
  await t.call('table-say',{text:'问题'})
  t.of('codex').emit({type:'request',id:1,tool:'运行命令',detail:'rm x',answer:r=>answers.push(r)})
  t.of('codex').emit({type:'request',id:2,questions:[{key:'q'}],answer:r=>answers.push(r)})
  assert.deepEqual(answers,[{allow:false},{allow:false,answers:{}}])
  // Refused and silent: asked once more for an answer instead of leaving an empty seat.
  t.of('codex').emit({type:'done',ok:true,text:''})
  await tick()
  assert.match(t.of('codex').prompts[1],/Commands are refused/)
  t.of('codex').emit({type:'done',ok:false,text:'额度已用完'})
  await t.of('antigravity').answer('我的看法')
  const c=t.table().cards
  assert.ok(c.find(x=>x.who==='codex').failed)
  await t.call('table-again')
  await t.of('antigravity').answer('继续')
  await tick()
  assert.doesNotMatch(t.made.flatMap(s=>s.prompts).join(),/额度已用完/,'failures are not part of the discussion')
  assert.match(t.of('codex').prompts[0],/You are Codex[\s\S]*我的看法/,'starts over with the whole table')
  await t.close()
})
test('minutes, past meetings and a restart',async()=>{
  const t=setup()
  await t.call('table-say',{text:'第一场'})
  await t.of('codex').answer('甲')
  await t.of('antigravity').answer('乙')
  await t.call('table-sum',{by:'antigravity'})
  assert.match(t.of('antigravity').prompts.at(-1),/Write the minutes/)
  await t.of('antigravity').answer('结论')
  assert.equal(t.table().cards.at(-1).kind,'sum')
  await t.call('table-new')
  assert.equal(t.table().cards.length,0)
  await t.call('table-say',{text:'第二场',to:'codex'})
  await assert.rejects(t.call('table-new'),/还没有结束/)
  await t.of('codex').answer('丙')
  const list=await t.call('table-list')
  assert.deepEqual(list.map(m=>[m.title,m.here]),[['第二场',true],['第一场',false]])
  await t.call('table-open',{meeting:list[1].id})
  const kept=JSON.parse(JSON.stringify(t.state))
  await t.close()

  const u=setup(kept)
  // Same folder name in the stored state as before.
  u.state.tables[u.root]=u.state.tables[t.root]
  assert.deepEqual(cards(u.table()),['you:第一场','codex:甲','antigravity:乙','antigravity:结论'])
  await u.call('table-say',{text:'接着说',to:'codex'})
  assert.match(u.of('codex').session,/^codex-/,'the conversation is resumed')
  assert.doesNotMatch(u.of('codex').prompts[0],/You are/)
  assert.match(u.of('codex').prompts[0],/结论[\s\S]*接着说/)
  await u.close()
})
test('the phone gets the cards once and only at the table; the third seat is empty',async()=>{
  const t=setup()
  await t.call('table-say',{text:'问题',to:'codex'})
  t.client.table=null
  assert.equal(t.desk.snapshot(t.client).table.cards.length,1)
  assert.equal(t.desk.snapshot(t.client).table.cards,undefined)
  t.of('codex').emit({type:'step',step:'读取文件',detail:'a.js'})
  const v=t.desk.snapshot(t.client).table
  assert.equal(v.cards,undefined)
  assert.deepEqual(v.seats.map(s=>[s.id,s.step||'']),[['codex','读取文件'],['antigravity',''],[null,'']])
  await t.call('sync',{seated:false})
  const s=t.desk.snapshot(t.client)
  assert.equal(s.table,undefined)
  assert.equal(s.round.busy,true)
  // A meeting full of long cards still fits into one message.
  t.state.tables[t.root][0].cards=Array.from({length:80},(_,i)=>({id:''+i,who:'codex',text:'长'.repeat(20000)}))
  assert.ok(Buffer.byteLength(JSON.stringify(t.table()))<1_500_000)
  await t.close()
})
test('each seat has its own model and thinking, apart from the normal conversation',async()=>{
  const t=setup(),lane=t.hub.lane(t.root,'codex')
  Object.assign(lane.config,{model:'usual',effort:'low'})
  const seat=a=>t.table().seats.find(s=>s.id===a)
  assert.deepEqual([seat('codex').model,seat('codex').effort],['usual','低'],'the normal conversation is the default')
  const o=await t.call('table-options',{agent:'codex'})
  assert.deepEqual(o,{models:['fast','deep'],efforts:[{id:'low',name:'低'},{id:'high',name:'高'}],model:'',effort:'',usual:{model:'usual',effort:'低'}})
  await t.call('table-set',{agent:'codex',name:'model',value:'deep'})
  assert.deepEqual([seat('codex').model,seat('codex').effort],['deep',''],'a level is not taken along to another model')
  await t.call('table-set',{agent:'codex',name:'effort',value:'high'})
  assert.equal(lane.config.model,'usual','the normal conversation keeps its own')
  await t.call('table-say',{text:'问题'})
  const [c,a]=[t.of('codex'),t.of('antigravity')]
  assert.deepEqual([c.model,c.effort,a.model,a.effort],['deep','high',undefined,undefined])
  assert.match(c.prompts[0],/You are Codex/)
  for (const op of [['table-options',{}],['table-set',{name:'model',value:'fast'}]]) await assert.rejects(t.call(op[0],{agent:'codex',...op[1]}),/还没有结束/)
  await c.answer('甲')
  await a.answer('乙')
  const said=t.table().cards
  assert.deepEqual([said[1].model,said[1].effort,said[2].model],['deep','高',''],'the card says what it was written with')
  // A change carries the same conversation on.
  await t.call('table-set',{agent:'codex',name:'model',value:'fast'})
  assert.ok(c.closed)
  await t.call('table-say',{text:'继续',to:'codex'})
  const n=t.of('codex')
  assert.deepEqual([n.model,n.effort,n.session],['fast',undefined,said && t.state.tables[t.root][0].seats.codex.session])
  assert.doesNotMatch(n.prompts[0],/You are Codex/)
  await n.answer('丙')
  // Back to the normal conversation, which has changed meanwhile.
  await t.call('table-set',{agent:'codex',name:'model',value:''})
  lane.config.model='newer'
  await t.call('table-say',{text:'再来',to:'codex'})
  assert.deepEqual([t.of('codex').model,t.of('codex').effort],['newer','low'])
  await t.of('codex').answer('丁')
  for (const bad of [{agent:'codex',name:'model',value:'a b;c'},{agent:'codex',name:'mode',value:'yolo'},{agent:'codex',name:'effort'},{agent:'constructor',name:'model',value:'x'}]) await assert.rejects(t.call('table-set',bad))
  await t.close()
})
