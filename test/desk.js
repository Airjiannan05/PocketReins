// Hub with scripted agents and no WeChat, for the app tests.
import {mkdirSync,mkdtempSync,realpathSync,rmSync,writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {Hub} from '../bridge/wechat/hub.js'
import {Desk} from '../bridge/app/desk.js'

export function fixture({wechat=true,release=null}={}) {
  const root=realpathSync(mkdtempSync(join(tmpdir(),'connect-app-')))
  const projects=['paper','website'].map(n=>{mkdirSync(join(root,n));return join(root,n)})
  // A valid picture padded to several pieces.
  const png=Buffer.concat([Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==','base64'),Buffer.alloc(600_000,7)])
  writeFileSync(join(projects[0],'plot.png'),png)
  const said=[],sessions=[],files=[]
  const api=wechat?{async send(_,__,item) {said.push(item.text_item?.text??'file')},async upload(_,data,kind,name) {files.push(name);return {type:4}},
    async ticket() {return 't'},async typing() {}}:null
  const state={projects,owner:'me',context:'c',welcomed:true}
  let saves=0
  const save=()=>saves++
  const hub=new Hub({api,state,save,bins:{codex:'x',antigravity:'y'},inbox:join(root,'inbox'),retry:1,create(agent,o) {
    const s={agent,...o,sent:[],
      send(text,files) {this.sent.push(text);this.got=files;this.emit({type:'session',session:o.session||agent+'-new'})},
      async interrupt() {this.emit({type:'done',interrupted:true})},
      close() {this.closed=true},
      async sessions() {return [{id:'aaaa-1',title:'整理实验部分',time:Date.now()-60000},{id:'bbbb-2',title:'检查图表',time:Date.now()-7200_000}]},
      async history(id,n) {return [{user:'旧问题 '+id,answer:'旧回答'}].slice(-n)},
      async models() {return ['fast','deep']},
      async efforts() {return [{id:'low',name:'低'},{id:'high',name:'高'}]},
      async quota() {return {notes:[{text:'有 1 次免费重置机会。',until:Date.now()+3600_000}],week:12_345_678,
        groups:[{name:'Codex',windows:[{name:'5 小时',left:8,resets:Date.now()+600_000},{name:'每周',left:78,resets:null}]}]}},
      compact() {this.compacted=true}}
    sessions.push(s)
    return s
  }})
  return {root,png,projects,hub,desk:new Desk(hub,{version:'2.3.0',release}),state,save,said,files,sessions,
    async close() {await hub.close();rmSync(root,{recursive:true,force:true})}}
}
