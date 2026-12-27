// Every Chinese text that can reach the app's screen has an English version.
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import test from 'node:test'
import {remarks,say,setLanguage,tr} from '../app/i18n.js'

const read=f=>readFileSync(new URL('../'+f,import.meta.url),'utf8')
const chinese=/[\u4e00-\u9fff（）：？，。「」]/
// The string constants of a source file. Values inside templates become {1}, {2} …, and are searched as well.
function texts(source) {
  const found=[]
  const template=i=>{
    let text='',n=0
    for (;source[i]!=='`';) {
      if (source[i]==='\\') {text+=source[i+1]==='n'?'\n':source[i+1];i+=2}
      else if (source.startsWith('${',i)) {
        text+=`{${++n}}`
        i=code(i+2,'}')+1
      } else text+=source[i++]
    }
    found.push(text)
    return i
  }
  const code=(i,end)=>{
    for (let depth=0;i<source.length;i++) {
      const c=source[i]
      if (c===end && !depth) return i
      if (c==='{') depth++
      else if (c==='}') depth--
      else if (c==='`') i=template(i+1)
      else if (c==="'" || c==='"') {
        let text='',j=i+1
        for (;source[j]!==c;j++) text+=source[j]==='\\'?(source[++j]==='n'?'\n':source[j]):source[j]
        found.push(text)
        i=j
      } else if (c==='/' && source[i+1]==='/') i=source.indexOf('\n',i)
      else if (c==='/' && /[(,=:[!&|?{};\n]\s*$/.test(source.slice(Math.max(0,i-3),i))) {
        for (let set=false;source[++i]!=='/' || set;) {
          if (source[i]==='\\') i++
          else if (source[i]==='[') set=true
          else if (source[i]===']') set=false
        }
      }
    }
    return i
  }
  code(0)
  return found.filter(x=>chinese.test(x))
}
const untranslated=list=>[...new Set(list)].filter(x=>[x,x.replace(/\{(\d)\}/g,'$1')].every(x=>chinese.test(remarks(tr(x)))))

test('English covers the app, the connection, the page and what the computer reports',()=>{
  setLanguage('en')
  const html=read('app/index.html')
  const page=[...html.matchAll(/data-t[^>]*>([^<]+)</g),...html.matchAll(/aria-label="([^"]+)"[^>]*data-t/g)].map(m=>m[1])
  assert.ok(page.length>15)
  // In both languages on purpose, only used for Chinese, only sent to WeChat, or part of a longer text that has its own entry.
  const both=['语言 / Language','执行失败',' 天',' 小时','✅ 已在 App 中处理。',' 亿',' 万','{1} 月 {2} 日','中文']
  const all={page,app:texts(read('app/app.js')),table:texts(read('app/table.js')),scene:texts(read('app/scene.js')),
    host:texts(read('bridge/app/table.js')).filter(x=>!/^圆桌会议( · |出错)|^\[|^💬|^的总结写好了$|^这一轮讨论完了$|^读取选项$/.test(x)),link:texts(read('app/link.js')),protocol:texts(read('ui/protocol.js')),
    desk:texts(read('bridge/app/desk.js')),changes:texts(['changes','undo','track'].map(n=>read(`bridge/app/${n}.js`)).join('\n')).filter(x=>x!=='开始记录改动').map(x=>x.replace(/: $/,': X')),
    projects:texts(read('bridge/app/projects.js')).filter(x=>!/--allow|^找不到目录 $/.test(x)),
    // What sessions tell the agent, and the lines from which a stored message is read back, never reach the screen.
    sessions:texts(read('bridge/wechat/sessions.js').replace(/\nfunction asked[\s\S]*?\n}\nfunction withFiles[\s\S]*?\n}/,'')),
    // `say` in Java comes with its English.
    java:texts(['InstallReceiver','MainActivity','LinkService'].map(n=>read(`android/src/app/connect/remote/${n}.java`)).join('').replace(/say\([\w.]+,\s*"[^"]*",\s*"[^"\u4e00-\u9fff]+"\)/g,'x'))
      // Java joins the reason to the end.
      .map(x=>x.replace(/: $/,': X'))}
  assert.ok(all.app.length>150 && all.desk.length>25 && all.sessions.length>30 && all.java.length>8)
  for (const [where,list] of Object.entries(all)) {
    const left=untranslated(list).filter(x=>!both.includes(x) && !['发送','读取','请查看我发来的文件。'].includes(x))
    assert.deepEqual(left.filter(x=>!/^\n…|^\n# 目录|^…|# 目录|已截断|回复提前结束/.test(x)),[],where)
  }
})
test('English covers the parts of the hub that the app shows',()=>{
  setLanguage('en')
  const hub=texts(read('bridge/wechat/hub.js'))
  for (const x of ['正在启动','等待你确认','继续执行','暂时读不到之前的对话','上下文已压缩，可以继续对话。','操作被拒绝，本轮已结束。请告诉我接下来怎么做。','请在电脑上检查登录和会话。',
    'Agent 进程意外退出。请在电脑上确认 CLI 可以正常运行。若会话无法恢复，可新建会话。','只能发送项目目录内的文件','文件为空或超过 50 MB','当前任务还在执行，请先停止或等待完成','新会话还没有内容，不需要压缩','当前任务结束后生效。','下一条消息起生效。']) {
    assert.ok(hub.includes(x),'still used by the hub: '+x)
    assert.ok(!chinese.test(remarks(tr(x))),x)
  }
  for (const [from,to] of [['读取历史超时','Loading history timed out'],['找不到文件 图/a.png','File not found: 图/a.png'],['5 小时','5 hours'],['1 天','1 day'],
    ['账户里有 1 次免费重置机会，需要在电脑上使用。','Your account has 1 free reset, to be used on the computer.'],['更新失败: INSTALL_FAILED','Update failed: INSTALL_FAILED']]) assert.equal(tr(from),to)
})
test('messages of people and agents stay as they were written',()=>{
  setLanguage('en')
  for (const x of ['继续','设置','把第 5 天的数据画成图','运行 `x` 后报错：找不到文件 a.txt']) assert.equal(remarks(x),x)
  assert.equal(remarks('看图\n[附 1 个文件]'),'看图\n[1 file attached]')
  assert.equal(remarks('npm test\n# 目录 /home/me/项目'),'npm test\n# Folder /home/me/项目')
  assert.equal(remarks('长文\n…（已截断，全文共 9000 字）'),'长文\n… (cut off, 9000 characters in total)')
})
test('values keep their place, and Chinese is untouched',()=>{
  setLanguage('en')
  assert.equal(say`已保存 ${'$& {1}.txt'}`,'Saved $& {1}.txt')
  assert.equal(say`${3} 天前`,'3 days ago')
  setLanguage('zh')
  assert.equal(say`已保存 ${'a.txt'}`,'已保存 a.txt')
  assert.equal(tr('在线'),'在线')
  assert.equal(remarks('（无标题）'),'（无标题）')
  setLanguage('constructor')
  assert.equal(tr('在线'),'在线')
})
