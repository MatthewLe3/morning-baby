const cloud=require('wx-server-sdk')
const https=require('https')
const {search}=require('./search')
cloud.init({env:cloud.DYNAMIC_CURRENT_ENV})
let cityCache
async function get(path,params){
 const cacheable=path==='district/v1/list'
 if(cacheable&&cityCache&&cityCache.until>Date.now())return cityCache.value
 const url=new URL('https://apis.map.qq.com/ws/'+path)
 url.search=new URLSearchParams({...params,key:process.env.QQMAP_KEY}).toString()
 const value=await new Promise((resolve,reject)=>{
   const req=https.get(url,res=>{
     let body=''
     res.setEncoding('utf8')
     res.on('data',c=>{body+=c})
     res.on('error',reject)
     res.on('end',()=>{
       try{
         const v=JSON.parse(body)
         if(res.statusCode!==200||v.status!==0)throw Error('map')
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
 catch(e){return {error:'地图查询失败，请稍后重试或检查地图服务权限'}}
}
