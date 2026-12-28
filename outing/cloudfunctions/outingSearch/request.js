const {createHash}=require('node:crypto')

// Tencent signs the exact path and sorted, unescaped parameter values.
function requestURL(path,params,key,secret){
  const url=new URL('https://apis.map.qq.com/ws/'+path)
  const values={...params,key}
  const names=Object.keys(values).sort()
  if(secret){
    const raw=names.map(name=>name+'='+values[name]).join('&')
    values.sig=createHash('md5').update(url.pathname+'?'+raw+secret,'utf8').digest('hex')
    names.push('sig')
  }
  url.search=names.map(name=>name+'='+encodeURIComponent(values[name])).join('&')
  return url
}
module.exports={requestURL}
