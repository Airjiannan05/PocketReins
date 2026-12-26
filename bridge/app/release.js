// The phone app that ships with this copy of the program. The phone fetches it from here.
import {createHash} from 'node:crypto'
import {readFileSync} from 'node:fs'
import {join} from 'node:path'
import {maxMedia} from '../wechat/ilink.js'

// Read once, so that a build running later cannot mix two versions in one download.
export function findRelease(dir,log=()=>{}) {
  let info
  try {info=JSON.parse(readFileSync(join(dir,'latest.json'),'utf8'))} catch(e) {
    if (e.code!=='ENOENT') log('无法读取 App 更新信息: '+e.message)
    return null
  }
  try {
    const {version,code,file,sha256}=info
    if (!/^\d+(\.\d+){1,3}$/.test(version) || !Number.isSafeInteger(code) || code<1 || !/^[\w.-]+\.apk$/.test(file)) throw Error('格式不正确')
    const data=readFileSync(join(dir,file))
    if (!data.length || data.length>maxMedia) throw Error('安装包为空或超过 50 MB')
    if (createHash('sha256').update(data).digest('hex')!==sha256) throw Error('安装包与记录的校验值不一致')
    return {version,code,size:data.length,sha256,data}
  } catch(e) {
    log('已忽略 App 更新: '+e.message)
    return null
  }
}
