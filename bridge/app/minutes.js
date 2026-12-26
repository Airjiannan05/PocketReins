// A meeting as Markdown, for keeping outside of the App.
import {basename} from 'node:path'
import {names,safeName} from '../wechat/hub.js'

// Only the labels are translated. What was said stays in the language it was said in.
const labels={
  zh:{title:'圆桌会议',colon:'：',comma:'、',project:'项目',time:'时间',round:n=>`第 ${n} 轮`,you:'用户',minutes:'会议总结',files:'附件',failed:'没能发言',effort:e=>'思考强度 '+e},
  en:{title:'Round table',colon:': ',comma:', ',project:'Project',time:'Time',round:n=>`Round ${n}`,you:'User',minutes:'Minutes',files:'Attached',failed:'Could not speak',
    effort:e=>'thinking '+({不思考:'none',极低:'minimal',低:'low',中:'medium',高:'high',很高:'very high',最高:'maximum',极限:'extreme'}[e]||e)}
}
const time=t=>{
  const d=new Date(t),two=n=>String(n).padStart(2,'0')
  return `${d.getFullYear()}-${two(d.getMonth()+1)}-${two(d.getDate())} ${two(d.getHours())}:${two(d.getMinutes())}`
}

export function minutes(m,dir,language) {
  const w=Object.hasOwn(labels,language)?labels[language]:labels.zh
  const parts=['# '+w.title+w.colon+m.title,`- ${w.project}${w.colon}${basename(dir)}\n- ${w.time}${w.colon}${time(m.started)}`]
  let round=0
  for (const c of m.cards) {
    if (c.round!==round) parts.push('## '+w.round(round=c.round))
    const who=c.who==='you'?w.you+(c.to?' → '+names[c.to]:''):names[c.who]+(c.kind==='sum'?' · '+w.minutes:'')
    parts.push('### '+who,`*${[time(c.time),c.model,c.effort && w.effort(c.effort)].filter(Boolean).join(' · ')}*`,c.failed?`> ${w.failed}${w.colon}${c.text}`:c.text)
    if (c.files) parts.push(w.files+w.colon+c.files.map(f=>basename(f.path)).join(w.comma))
  }
  const subject=m.title.replace(/[^\p{L}\p{N}]+/gu,'-').slice(0,30).replace(/^-+|-+$/g,'')
  return {name:safeName([w.title.replace(' ','-'),time(m.started).slice(0,10),subject].filter(Boolean).join('-')),text:parts.join('\n\n')+'\n'}
}
