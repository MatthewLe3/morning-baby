const outbox=require('./outbox')
const JUDGE='补充同一次记录'
const SEPARATE='这是另一次'
const CANCEL='先不记录'
const KEEP_EXISTING='以已有记录为准'
const KEEP_NEW='以本次填写为准'
const retryable=e=>!!(e&&e.retryable)
const isSimilarResult=r=>!!(r&&r.similar&&r.similar.code==='RECORD_SIMILAR')
function numbersDiffer(a,b){
  const x=parseFloat(String(a==null?'':a)),y=parseFloat(String(b==null?'':b))
  return Number.isFinite(x)&&Number.isFinite(y)&&x!==y
}
// 服务端以明确结果码（RECORD_SIMILAR）返回相似记录与匹配标识，客户端在此请家人判定：
// 同一次（合并为一组，只保留一个代表值）、另一次（各自统计）或先不记录（不新增）。
async function decide(io,res,op,draftValue){
  const info=res.similar
  const choice=typeof io.judge==='function'?await io.judge(info.message||'发现相似记录，请选择补充同一次或另一次'):''
  if(choice==='same'){
    const extra={duplicate:'same',matchId:info.matchId}
    if(op==='add'&&info.kind==='milk'&&numbersDiffer(info.matchValue,draftValue)){
      let keep=''
      if(typeof io.chooseValue==='function')keep=await io.chooseValue(info.matchValue,draftValue)
      if(keep!=='match'&&keep!=='new')return {cancel:true}
      extra.keep=keep
    }
    return extra
  }
  if(choice==='separate')return {duplicate:'separate'}
  return {cancel:true}
}
async function record(io,send,scope,op,data){
  let extra={}
  for(let i=0;i<4;i++){
    try{
      const next=await send(op,{...data,...extra})
      if(op==='add'&&isSimilarResult(next)&&!extra.duplicate){
        const decision=await decide(io,next,op,data.value)
        if(decision.cancel)return {ok:false,cancel:true,message:'已取消，本次未记录'}
        extra={...extra,...decision}
        continue
      }
      if(op==='add')outbox.settle(data.id,'synced')
      return {ok:true,state:next,saved:next&&next.saved}
    }catch(e){
      const message=(e&&e.message)||'保存失败，请重试'
      if(op==='add'&&retryable(e)){
        outbox.enqueue({id:data.id,op,data:{...data,...extra},label:scope.label||'记录',uid:scope.uid,child:scope.child,error:message})
        return {ok:false,queued:true,message:'网络未连接，已列入本次打开期间的待同步，稍后重试（退出可能丢失）'}
      }
      return {ok:false,message}
    }
  }
  return {ok:false,message:'相似记录仍未确认，请重试'}
}
// 重试前先读取最新身份与当前宝宝；不一致、只读或权限变化时标为需核对，不盲目重发。
async function guardScope(send,item){
  let fresh
  try{fresh=await send('read')}
  catch(e){return {error:(e&&e.message)||'暂时无法连接，待同步内容保留，请稍后再试'}}
  if(!fresh||fresh.me!==item.uid||fresh.child!==item.child)return {conflict:'身份或宝宝已变化，请核对后重新记录'}
  if(fresh.role==='viewer')return {conflict:'当前为只读成员，不能补记'}
  return {fresh}
}
async function flush(send,io){
  const pending=outbox.list().filter(x=>x.status==='pending'||x.status==='failed')
  if(!pending.length)return {empty:true}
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
      if(item.op==='add'&&isSimilarResult(next)&&!item.data.duplicate){
        outbox.patch(item.key,{status:'conflict',similar:next.similar,error:next.similar.message||'发现相似记录，需家人确认同一次或另一次'})
        continue
      }
      outbox.settle(item.id,'synced')
      state=next;ok++
    }catch(e){
      const message=(e&&e.message)||'同步失败，请重试'
      if(retryable(e))outbox.mark(item.key,'failed',message)
      else outbox.mark(item.key,'conflict',message)
    }
  }
  return {state,ok}
}
// 对需核对的相似记录由家人选择同一次/另一次：先复核最新身份、权限与宝宝，再沿用原请求号重发。
async function resolve(key,choice,send,io){
  const item=outbox.list().find(x=>x.key===key)
  if(!item)return {ok:false,message:'这条待同步已不存在'}
  if(!['same','separate'].includes(choice))return {ok:false,message:'请选择如何处理'}
  const guard=await guardScope(send,item)
  if(guard.error)return {ok:false,message:guard.error}
  if(guard.conflict){outbox.mark(key,'conflict',guard.conflict);return {ok:false,message:guard.conflict}}
  const data={...item.data}
  if(choice==='same'){
    const info=item.similar
    if(!info||!info.matchId)return {ok:false,message:'请先点「重试同步」取得最新匹配项'}
    if(info.kind==='milk'&&numbersDiffer(info.matchValue,data.value)){
      let keep=''
      if(typeof io.chooseValue==='function')keep=await io.chooseValue(info.matchValue,data.value)
      if(keep!=='match'&&keep!=='new')return {ok:false,message:'已取消，未同步'}
      data.keep=keep
    }
    data.duplicate='same'
    data.matchId=info.matchId
  }else{
    data.duplicate='separate'
    delete data.matchId
    delete data.keep
  }
  try{
    const next=await send(item.op,data)
    if(item.op==='add'&&isSimilarResult(next)){
      outbox.patch(key,{status:'conflict',similar:next.similar,error:next.similar.message||'发现新的相似记录，请重新选择'})
      return {ok:false,message:'匹配记录已变化，请重新选择处理方式'}
    }
    outbox.settle(item.id,'synced')
    return {ok:true,state:next,saved:next&&next.saved}
  }catch(e){
    const message=(e&&e.message)||'同步失败，请重试'
    outbox.mark(key,retryable(e)?'failed':'conflict',message)
    return {ok:false,message}
  }
}
module.exports={record,flush,resolve,JUDGE,SEPARATE,CANCEL,KEEP_EXISTING,KEEP_NEW,isSimilarResult}
