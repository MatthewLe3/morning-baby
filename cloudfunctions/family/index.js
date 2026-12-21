const cloud=require('wx-server-sdk')
const {run}=require('./domain')
cloud.init({env:cloud.DYNAMIC_CURRENT_ENV})
// 记录不存在时返回 data:null，避免依赖不同版本 SDK 的异常文案。
const db=cloud.database({throwOnNotFound:false})
const COLLECTIONS=['morning_users','morning_families','morning_invites','morning_days','morning_assets']
let ready=null
// 首次调用自动建集合；已存在导致的失败直接忽略，后续真实读写仍会暴露权限或环境问题。
function ensureCollections(){
  if(!ready)ready=Promise.all(COLLECTIONS.map(name=>Promise.resolve().then(()=>db.createCollection(name)).catch(()=>null))).then(()=>true)
  return ready
}
exports.main=async event=>{
  const {OPENID}=cloud.getWXContext()
  try{
    await ensureCollections()
    const transact=verifiedSize=>db.runTransaction(async tx=>{
      const ref=(table,id)=>tx.collection(table).doc(id)
      return run({
        verifiedSize,
        async get(table,id){
          const result=await ref(table,id).get()
          return result&&result.data?result.data.payload:null
        },
        put(table,id,payload){return ref(table,id).set({data:{payload}})}
      },OPENID,event)
    })
    const data=await transact()
    if(event.op==='mediaUrl'){
      const result=await cloud.getTempFileURL({fileList:[{fileID:data.ref,maxAge:300}]})
      const url=result.fileList[0].tempFileURL
      if(!url)throw Error('文件暂不可读')
      return {ok:true,data:{url}}
    }
    if(event.op==='verify'){
      const result=await cloud.downloadFile({fileID:event.ref})
      const size=result.fileContent.length
      if(!size||size>20971520)throw Error('文件大小不符')
      return {ok:true,data:await transact(size)}
    }
    return {ok:true,data}
  }catch(e){
    const message=e.message||''
    return {ok:false,message:/^[\u4e00-\u9fff，。、]+$/.test(message)&&message.length<=36?message:'操作未完成，请下拉刷新后重试'}
  }
}
