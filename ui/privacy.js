// Match common address literals in prose, URLs, ports and CIDR. No DNS lookups.
// This filter is for accidental disclosure, not encoded or obfuscated data.
const hidden = '[IP 已隐藏]'
const v4 = /\d{1,3}(?:\.\d{1,3}){3}/g
const v6 = /[a-f\d:]+(?:(?:\.\d{1,3}){3})?/gi

function address6(value) {
  if (!value.includes(':') || value.length>45) return false
  try { new URL('https://['+value+']/'); return true } catch { return false }
}

export function maskAddresses(text) {
  return text.replace(v6,(token,index)=>{
    if (!token.includes(':') || token.indexOf(':')===token.lastIndexOf(':')) return token
    // Don't treat language qualifiers such as std::vector as IPv6.
    if (/^[a-f\d]{0,4}::[a-f\d]{0,4}$/i.test(token) &&
        (/[a-z_]/i.test(text[index-1]||'') || /[a-z_]/i.test(text[index+token.length]||''))) return token
    if (address6(token)) return hidden
    // A colon after a label (e.g. "ip:2001:db8::1") is punctuation.
    const sep=token.indexOf(':')
    if (address6(token.slice(sep+1))) return token.slice(0,sep+1)+hidden
    if (token.endsWith(':') && address6(token.slice(0,-1))) return hidden+':'
    return token
  }).replace(v4,token=>token.split('.').every(part=>Number(part)<=255)?hidden:token)
}
