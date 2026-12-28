const cloud=require('wx-server-sdk')
const {run}=require('./domain')
cloud.init({env:cloud.DYNAMIC_CURRENT_ENV})
const db=cloud.database({throwOnNotFound:false})
exports.main=async event=>{
 const {OPENID,APPID}=cloud.getWXContext()
 if(!OPENID||APPID!=='wx2c4c9cc93ae92480')return {error:'请在微信小程序内打开'}
 try{return await db.runTransaction(tx=>run(tx,OPENID,event))}
 catch(e){return {error:'同步未完成，请刷新后重试'}}
}
