const cloud=require('wx-server-sdk')
const https=require('https')
const {search}=require('./search')
const {requestURL}=require('./request')
cloud.init({env:cloud.DYNAMIC_CURRENT_ENV})
let cityCache
async function get(path,params){
 const cacheable=path==='district/v1/list'
 if(cacheable&&cityCache&&cityCache.until>Date.now())return cityCache.value
 const url=requestURL(path,params,process.env.QQMAP_KEY,process.env.QQMAP_SK)
 const value=await new Promise((resolve,reject)=>{
   const req=https.get(url,res=>{
     let body=''
     res.setEncoding('utf8')
     res.on('data',c=>{body+=c})
     res.on('error',reject)
     res.on('end',()=>{
       try{
         const v=JSON.parse(body)
         if(res.statusCode!==200||v.status!==0){
           const error=Error('map')
           error.stage=path
           if(Number.isInteger(v.status))error.mapCode=v.status
           throw error
         }
         resolve(v)
       }catch(err){reject(err)}
     })
   })
   req.setTimeout(4000,()=>req.destroy(Error('timeout')))
   req.on('error',reject)
 })
 if(cacheable)cityCache={until:Date.now()+86400000,value}
 return value
}
exports.main=async event=>{
 if(!cloud.getWXContext().OPENID)return {error:'请在微信内打开'}
 if(!process.env.QQMAP_KEY)return {error:'尚未配置腾讯地图服务，暂时无法查询'}
 try{return await search(event,get)}
 catch(e){
   if(e.mapCode===121){
     const stage={'geocoder/v1/':'逆地址解析','district/v1/list':'行政区划','place/v1/search':'地点搜索'}[e.stage]||'地图查询'
     return {error:stage+'额度受限，'+(stage==='逆地址解析'?'请尝试手选城市':'请稍后重试'),code:121,stage}
   }
   if(e.mapCode===111)return {error:'地图服务签名验证失败，请联系管理员核对配置',code:111}
   return {error:'地图查询失败，请稍后重试或检查地图服务权限',code:e.mapCode||0}
 }
}
