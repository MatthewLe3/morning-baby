const outbox=require('./outbox')
const similar=e=>/^相似提醒/.test((e&&e.message)||'')
const retryable=e=>!!(e&&e.retryable)
const JUDGE='补充同一次记录'
const SEPARATE='这是另一次'
const CANCEL='先不记录'
// 提交记录：相似先由家人判定；网络失败进入待同步队列并保留同一请求号，重试不会新增。
async function record(io,send,scope,op,data){
  const attempt=async extra=>{
    try{
      const next=await send(op,{...data,...extra})
      if(op==='add')outbox.settle(data.id,'synced')
      return {ok:true,state:next}
    }catch(e){
      const message=(e&&e.message)||'保存失败，请重试'
      if(similar(e)&&!(extra&&extra.duplicate)){
        const choice=typeof io.judge==='function'?await io.judge(message):''
        if(choice==='same'||choice==='separate')return attempt({duplicate:choice})
        return {ok:false,cancel:true,message:'已取消，本次未记录'}
      }
      if(op==='add'&&retryable(e)){
        outbox.enqueue({id:data.id,op,data:{...data,...extra},label:scope.label||'记录',uid:scope.uid,child:scope.child,error:message})
        return {ok:false,queued:true,message:'网络未连接，已列为待同步，稍后重试'}
      }
      return {ok:false,message}
    }
  }
  return attempt({})
}
// 重试前先读取最新身份与当前宝宝；不一致或权限变化时标为需核对，不盲目重发。
async function flush(send,io){
  const keys=outbox.list().filter(x=>x.status==='pending'||x.status==='failed')
  if(!keys.length)return {empty:true}
  let fresh
  try{fresh=await send('read')}
  catch(e){return {error:(e&&e.message)||'暂时无法连接，待同步内容保留，请稍后再试'}}
  let state=fresh,ok=0
  for(const item of outbox.list()){
    if(item.status!=='pending'&&item.status!=='failed')continue
    if(item.uid!==fresh.me||item.child!==fresh.child){
      outbox.mark(item.key,'conflict','身份或宝宝已变化，请核对后重新记录');continue
    }
    if(fresh.role==='viewer'){
      outbox.mark(item.key,'conflict','当前为只读成员，不能补记');continue
    }
    try{
      const next=await send(item.op,{...item.data})
      outbox.settle(item.id,'synced')
      state=next;ok++
    }catch(e){
      const message=(e&&e.message)||'同步失败，请重试'
      if(similar(e)){
        outbox.mark(item.key,'conflict',message)
        if(typeof io.judge==='function'){
          const choice=await io.judge(message+' 请核对后选择如何处理这条待同步记录。')
          if(choice==='same'||choice==='separate'){
            try{
              const next=await send(item.op,{...item.data,duplicate:choice})
              outbox.settle(item.id,'synced');state=next;ok++
            }catch(e2){outbox.mark(item.key,'conflict',(e2&&e2.message)||'同步失败')}
          }
        }
      }else if(retryable(e))outbox.mark(item.key,'failed',message)
      else outbox.mark(item.key,'conflict',message)
    }
  }
  return {state,ok}
}
// 对「相似提醒」冲突项由家人选择同一次/另一次后重发；同一次记录号保持不变。
async function resolve(key,choice,send){
  const item=outbox.list().find(x=>x.key===key)
  if(!item)return {ok:false,message:'这条待同步已不存在'}
  if(!['same','separate'].includes(choice))return {ok:false,message:'请选择如何处理'}
  try{
    const next=await send(item.op,{...item.data,duplicate:choice})
    outbox.settle(item.id,'synced')
    return {ok:true,state:next}
  }catch(e){
    const message=(e&&e.message)||'同步失败，请重试'
    outbox.mark(key,retryable(e)?'failed':'conflict',message)
    return {ok:false,message}
  }
}
module.exports={record,flush,resolve,JUDGE,SEPARATE,CANCEL}
