// Small Markdown view. Builds elements only, never HTML from text.
function el(tag,cls,text) {
  const n=document.createElement(tag)
  if (cls) n.className=cls
  if (text) n.textContent=text
  return n
}
// Formulas. A wrong or unknown command shows up as text instead of breaking the answer.
function math(tex,block) {
  const node=el(block?'div':'span',block?'math':'')
  try {
    window.katex.render(tex.replace(/\\label\s*\{[^}]*\}/g,'').trim(),node,
      {displayMode:block,output:'html',throwOnError:false,errorColor:'#9a5b00',strict:'ignore',trust:false,maxExpand:500,maxSize:20})
  } catch {node.replaceChildren(el('code','',tex))}
  return node
}
// A dollar sign is only a formula when it hugs its content, so that prices and $VARIABLES stay text.
const dollar=String.raw`(?<!\\)\$(?![\s$])((?:\\.|[^$\\\n])+?)(?<!\s)\$(?!\d)`
const variable=/^[A-Z_]{2,}\W?$/
const environment=String.raw`\\begin\{((?:equation|align|alignat|gather|aligned|gathered|cases|split|array|CD|[bBpvV]?matrix)\*?)\}`
const opening=new RegExp(String.raw`^\s*(?:\$\$|\\\[|${environment})`)
// Returns the formula that starts at line i, where it ends and what follows it on the last line.
function formula(lines,i) {
  const m=lines[i].match(opening)
  if (!m) return
  const close=m[1]?`\\end{${m[1]}}`:m[0].trim()==='$$'?'$$':'\\]',first=lines[i].slice(m[0].length),body=[]
  for (let n=i;n<lines.length && n<i+80;n++) {
    const line=n===i?first:lines[n],at=line.indexOf(close)
    if (at<0) {if (line.trim()) body.push(line);continue}
    body.push(line.slice(0,at))
    const tex=body.join('\n')
    return {tex:m[1]?m[0].trim()+tex+close:tex,next:n+1,rest:line.slice(at+close.length)}
  }
}
// Splits a table row at the bars that are not part of code, a formula or escaped.
function cells(row) {
  const kept=new RegExp('`[^`]*`|\\\\\\||'+dollar,'g')
  return row.trim().replace(kept,s=>s==='\\|'?'\u0001':s.replaceAll('|','\u0001')).replace(/^\||\|$/g,'').split('|').map(c=>c.replaceAll('\u0001','|').trim())
}
export function inline(node,text) {
  const rule=new RegExp('`([^`\\n]+)`|\\*\\*((?:'+dollar.replace('((?:','(?:(?:')+'|[^*\\n])+)\\*\\*|!?\\[([^\\]\\n]*)\\]\\(([^)\\s]+)\\)|'+
    String.raw`\$\$([^$]+)\$\$|\\\[([\s\S]+?)\\\]|\\\(([\s\S]+?)\\\)|`+dollar,'g')
  let at=0
  for (const m of text.matchAll(rule)) {
    node.append(text.slice(at,m.index))
    const tex=m[7]||m[8]
    if (m[5]||m[6]) node.append(math(m[5]||m[6],true))
    else if (tex) node.append(m[8] && variable.test(tex)?m[0]:math(tex))
    else if (m[1]) node.append(el('code','',m[1]))
    else if (m[2]) inline(node.appendChild(el('strong')),m[2])
    else {
      // The app opens no pages. Show where a link leads instead.
      inline(node.appendChild(el('span','ref')),m[3]||m[4])
      if (/^https?:/.test(m[4]) && m[4]!==m[3]) node.append(' ('+m[4]+')')
    }
    at=m.index+m[0].length
  }
  node.append(text.slice(at))
  return node
}
export function markdown(text,attach) {
  const box=el('div','md'),lines=text.split('\n')
  let i=0,m
  const special=/^\s*(```|#{1,6}\s|>|[-*+]\s|\d+[.)]\s|\||\[\[send:|(-{3,}|\*{3,})\s*$|\$\$|\\\[|\\begin\{)/
  while (i<lines.length) {
    const line=lines[i]
    const found=formula(lines,i)
    if (found) {
      box.append(math(found.tex,true))
      i=found.next
      if (found.rest.trim() && !/^\s*[.,;，。；]\s*$/.test(found.rest)) lines[--i]=found.rest
    } else if (!line.trim()) i++
    else if (/^\s*```/.test(line)) {
      const code=[],kind=line.trim().slice(3).trim()
      for (i++;i<lines.length && !/^\s*```\s*$/.test(lines[i]);i++) code.push(lines[i])
      i++
      box.append(/^(math|katex)$/i.test(kind)?math(code.join('\n'),true):el('pre','',code.join('\n')))
    } else if (m=line.match(/^\s*\[\[send:(.+?)\]\]\s*$/)) {box.append(attach(m[1].trim()));i++}
    else if (m=line.match(/^\s*#{1,6}\s+(.*)/)) {box.append(inline(el('h3'),m[1]));i++}
    else if (/^\s*(-{3,}|\*{3,})\s*$/.test(line)) {box.append(el('hr'));i++}
    else if (/^\s*\|/.test(line)) {
      const rows=[]
      for (;i<lines.length && /^\s*\|/.test(lines[i]);i++)
        if (!/^[\s|:-]+$/.test(lines[i])) rows.push(cells(lines[i]))
      const table=el('table')
      rows.forEach((r,k)=>{
        const tr=table.appendChild(el('tr'))
        for (const c of r) inline(tr.appendChild(el(k?'td':'th')),c)
      })
      box.appendChild(el('div','scroll')).append(table)
    } else if (/^\s*>/.test(line)) {
      const q=[]
      for (;i<lines.length && /^\s*>/.test(lines[i]);i++) q.push(lines[i].replace(/^\s*>\s?/,''))
      box.append(inline(el('blockquote'),q.join('\n')))
    } else if (m=line.match(/^(\s*)([-*+]|\d+[.)])\s+(.*)/)) {
      const item=el('div','item')
      item.style.marginLeft=Math.min(m[1].length,8)*7+'px'
      const body=[m[3]]
      for (i++;i<lines.length && lines[i].trim() && !special.test(lines[i]);i++) body.push(lines[i].trim())
      item.append(el('i','',/\d/.test(m[2])?m[2]:'•'),inline(el('span'),body.join('\n')))
      box.append(item)
    } else {
      const p=[line]
      for (i++;i<lines.length && lines[i].trim() && !special.test(lines[i]);i++) p.push(lines[i])
      box.append(inline(el('p'),p.join('\n')))
    }
  }
  return box
}
