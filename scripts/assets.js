// Collects the files that make up the app's page. Used by the APK build and by the browser test.
import {copyFileSync,mkdirSync,readdirSync,readFileSync,writeFileSync} from 'node:fs'
import {join} from 'node:path'

export function assets(to,root=join(import.meta.dirname,'..')) {
  const copy=(from,name=from.split('/').pop())=>copyFileSync(join(root,from),join(to,name))
  mkdirSync(to,{recursive:true})
  for (const f of readdirSync(join(root,'app'))) copy('app/'+f)
  for (const f of ['protocol.js','privacy.js','pair.svg']) copy('ui/'+f)
  copy('node_modules/jsqr/dist/jsQR.js')
  copy('node_modules/jsqr/LICENSE','jsqr-LICENSE.txt')
  const katex='node_modules/katex/'
  copy(katex+'dist/katex.min.js','katex.js')
  copy(katex+'LICENSE','katex-LICENSE.txt')
  for (const f of readdirSync(join(root,katex,'dist/fonts'))) if (f.endsWith('.woff2')) copy(katex+'dist/fonts/'+f)
  // Every WebView since Android 9 reads woff2, so the larger formats stay out.
  const css=readFileSync(join(root,katex,'dist/katex.min.css'),'utf8').replace(/url\(fonts\/([\w-]+\.woff2)\) format\("woff2"\)[^;}]*/g,'url($1) format("woff2")')
  if (/fonts\//.test(css)) throw Error('KaTeX 的样式表格式有变化')
  writeFileSync(join(to,'katex.css'),css)
}
if (process.argv[1]===import.meta.filename) assets(process.argv[2])
