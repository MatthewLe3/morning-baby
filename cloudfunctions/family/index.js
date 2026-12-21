const cloud=require('wx-server-sdk')
const {run}=require('./domain')
cloud.init({env:cloud.DYNAMIC_CURRENT_ENV})
const db=cloud.database()
exports.main=async event=>{
  const {OPENID}=cloud.getWXContext()
  try{
    const transact=verifiedSize=>db.runTransaction(async tx=>{
      const ref=(table,id)=>tx.collection(table).doc(id)
      return run({
        verifiedSize,
        async get(table,id){
          try{
            const result=await ref(table,id).get()
            return result.data?result.data.payload:null
          }catch(e){
            if(/document (does not exist|not found)|指定的文档不存在/i.test(e.message||''))return null
            throw e
          }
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
