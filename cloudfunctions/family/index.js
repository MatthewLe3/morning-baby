const cloud=require('wx-server-sdk')
const {run,BUCKET}=require('./domain')
const {userError,toClientError}=require('./errors')
cloud.init({env:cloud.DYNAMIC_CURRENT_ENV})
// wx-server-sdk 5 / node-sdk 4.2 的事务内 doc.get() 在文档不存在时可能抛错；保留参数兼容旧版。
const db=cloud.database({throwOnNotFound:false})
// PG Document 对单文档读取缺失时返回 -501001 + 该固定文案（单文档 get 或单条等值查询）；仅精确匹配这一形态才按不存在处理。
const MISSING_DOCUMENT=/^(?:document|collection)\.get:fail\b.*\bDocument not found\b/i
function isMissingDocument(error){
  if(!error||typeof error!=='object')return false
  const code=error.errCode!=null?error.errCode:error.code
  if(Number(code)!==-501001)return false
  const message=String(error.message||error.errMsg||'')
  return MISSING_DOCUMENT.test(message)
}
const gateway=envId=>'https://'+envId+'.api.tcloudbasegateway.com'
function objectPath(path){return path.split('/').map(encodeURIComponent).join('/')}
function uploadSignEndpoint(envId,path){
  return gateway(envId)+'/v1/storages/object/upload/sign/'+BUCKET+'/'+objectPath(path)
}
function downloadSignEndpoint(envId,path){
  return gateway(envId)+'/v1/storages/object/sign/'+BUCKET+'/'+objectPath(path)
}
function absoluteSignUrl(url,envId){
  if(typeof url!=='string'||!url)throw Error('empty sign url')
  if(/^https?:\/\//i.test(url))return url
  const relative=url.startsWith('/')?url:'/'+url
  return relative.startsWith('/v1/')?gateway(envId)+relative:gateway(envId)+'/v1/storages'+relative
}
// 只接受云端存储 API 返回的 https 签名地址；缺少 token 时补齐，便于小程序直接 PUT 到单个随机路径。
function signedUploadUrl(payload,envId,path){
  if(!payload||typeof payload!=='object')throw Error('invalid sign payload')
  const token=typeof payload.token==='string'?payload.token:''
  let url=typeof payload.fullURL==='string'&&payload.fullURL?payload.fullURL:(typeof payload.url==='string'?payload.url:'')
  if(!url&&token)url=uploadSignEndpoint(envId,path)
  if(!url)throw Error('empty sign url')
  url=absoluteSignUrl(url,envId)
  const parsed=new URL(url)
  if(parsed.protocol!=='https:')throw Error('invalid sign protocol')
  if(token&&!parsed.searchParams.has('token'))parsed.searchParams.set('token',token)
  return parsed.toString()
}
function signedDownloadUrl(payload,envId,path){
  if(!payload||typeof payload!=='object')throw Error('invalid sign payload')
  const url=typeof payload.fullSignedURL==='string'&&payload.fullSignedURL?payload.fullSignedURL:(typeof payload.signedURL==='string'?payload.signedURL:'')
  if(!url)throw Error('empty sign url')
  const parsed=new URL(absoluteSignUrl(url,envId))
  if(parsed.protocol!=='https:')throw Error('invalid sign protocol')
  return parsed.toString()
}
// 使用云函数环境注入的 API Key（service_role）向 PG 存储申请单路径、约 60 秒有效的签名上传地址；密钥只留在服务端。
async function createUploadUrl(envId,path){
  const apiKey=process.env.CLOUDBASE_APIKEY
  if(!envId||!apiKey)throw userError('上传服务暂不可用，请稍后重试')
  let res
  try{
    res=await fetch(uploadSignEndpoint(envId,path),{
      method:'POST',
      headers:{authorization:'Bearer '+apiKey},
      signal:typeof AbortSignal!=='undefined'&&AbortSignal.timeout?AbortSignal.timeout(8000):undefined
    })
  }catch(e){
    console.error('upload sign error','network')
    throw userError('上传许可生成失败，请稍后重试')
  }
  if(!res||!res.ok){
    console.error('upload sign error',res&&res.status)
    throw userError('上传许可生成失败，请稍后重试')
  }
  let payload
  try{payload=await res.json()}catch(e){throw userError('上传许可生成失败，请稍后重试')}
  try{return signedUploadUrl(payload,envId,path)}catch(e){
    console.error('upload sign error','payload')
    throw userError('上传许可生成失败，请稍后重试')
  }
}
// 使用服务端 API Key 为单个私有对象签发短期下载地址；读取内容或临时链接都走该接口，避免旧版 downloadFile 与 PG fileID 不兼容。
async function createDownloadUrl(envId,path,expiresIn=300){
  const apiKey=process.env.CLOUDBASE_APIKEY
  if(!envId||!apiKey)throw Error('download sign unavailable')
  let res
  try{
    res=await fetch(downloadSignEndpoint(envId,path),{
      method:'POST',
      headers:{authorization:'Bearer '+apiKey,'content-type':'application/json'},
      body:JSON.stringify({expiresIn}),
      signal:typeof AbortSignal!=='undefined'&&AbortSignal.timeout?AbortSignal.timeout(8000):undefined
    })
  }catch(e){
    console.error('download sign error','network')
    throw Error('download sign failed')
  }
  if(!res||!res.ok){
    console.error('download sign error',res&&res.status)
    throw Error('download sign failed')
  }
  let payload
  try{payload=await res.json()}catch(e){throw Error('download sign failed')}
  try{return signedDownloadUrl(payload,envId,path)}catch(e){
    console.error('download sign error','payload')
    throw Error('download sign failed')
  }
}

exports.main=async event=>{
  try{
    // V2 通过 WX_CONTEXT_KEYS 环境变量提供微信上下文；非小程序来源缺少 OPENID 时直接拒绝，不开启数据库事务。
    const ctx=cloud.getWXContext()
    const {OPENID}=ctx
    if(!OPENID)return {ok:false,message:'请用微信打开'}
    const envId=ctx.ENV||process.env.TCB_ENV||process.env.SCF_NAMESPACE||''
    const transact=verifiedSize=>db.runTransaction(async tx=>{
      const ref=(table,id)=>tx.collection(table).doc(id)
      const get=async(table,id)=>{
        try{
          const result=await ref(table,id).get()
          return result&&result.data?result.data.payload:null
        }catch(e){
          if(!isMissingDocument(e))throw e
          // 缺文档后若事务仍可继续，用同事务内的 _id 等值单条查询确认；该查询在 PG 下同样可能报缺文档，仅精确匹配时按 null。
          try{
            const result=await tx.collection(table).where({_id:id}).limit(1).get()
            const doc=result&&Array.isArray(result.data)?result.data[0]:null
            return doc&&doc.payload?doc.payload:null
          }catch(e2){
            if(isMissingDocument(e2))return null
            throw e2
          }
        }
      }
      return run({
        verifiedSize,
        get,
        put(table,id,payload){return ref(table,id).set({data:{payload}})}
      },OPENID,event)
    })
    const data=await transact()
    if(event&&event.op==='reserve'){
      if(!envId)throw userError('上传许可生成失败，请稍后重试')
      const uploadUrl=await createUploadUrl(envId,data.path)
      return {ok:true,data:{...data,ref:'cloud://'+envId+'.'+BUCKET+'/'+data.path,uploadUrl}}
    }
    if(event&&event.op==='mediaUrl'){
      let url
      try{
        url=await createDownloadUrl(envId,data.path,300)
      }catch(e){
        throw userError('文件暂不可读')
      }
      if(!url)throw userError('文件暂不可读')
      return {ok:true,data:{url}}
    }
    if(event&&event.op==='letterOpen'&&data&&data.letter){
      // 开信已通过服务端时间与可见成员校验；这里只为信内音频签发短时链接，文字始终可读。
      const audio=data.letter.audio
      if(audio&&audio.ref){
        const path=audio.path
        delete audio.path
        try{
          const url=await createDownloadUrl(envId,path,300)
          if(url)data.letter.audioUrl=url
        }catch(e){console.error('letter audio sign error')}
      }
      return {ok:true,data}
    }
    if(event&&event.op==='verify'){
      // 先校验家庭归属、上传许可和当前宝宝，再读取私有对象，避免持有效家庭身份读取未许可的 fileID。
      let downloadUrl
      try{
        downloadUrl=await createDownloadUrl(envId,data.path,120)
      }catch(e){
        throw userError('文件未上传或已失效')
      }
      let file
      try{
        file=await fetch(downloadUrl,{
          method:'GET',
          signal:typeof AbortSignal!=='undefined'&&AbortSignal.timeout?AbortSignal.timeout(15000):undefined
        })
      }catch(e){
        console.error('download error','network')
        throw userError('文件未上传或已失效')
      }
      if(!file||!file.ok){
        console.error('download error',file&&file.status)
        throw userError('文件未上传或已失效')
      }
      let buffer
      try{buffer=Buffer.from(await file.arrayBuffer())}catch(e){
        throw userError('文件未上传或已失效')
      }
      const size=buffer.length
      if(!Number.isInteger(size)||size<=0||size>20971520)throw userError('文件大小不符')
      return {ok:true,data:await transact(size)}
    }
    return {ok:true,data}
  }catch(e){
    console.error('family error',e&&(e.errCode||e.code),e&&e.message)
    return {ok:false,message:toClientError(e)}
  }
}
exports.isMissingDocument=isMissingDocument
exports.signedUploadUrl=signedUploadUrl
exports.signedDownloadUrl=signedDownloadUrl
