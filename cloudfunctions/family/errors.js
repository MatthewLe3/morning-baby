const GENERIC='操作未完成，请下拉刷新后重试'
function userError(message){
  const error=new Error(message)
  error.expose=true
  return error
}
// 只把明确标记的业务校验错误返回给客户端；SDK、数据库和运行时异常统一脱敏。
function toClientError(error){
  if(error&&error.expose===true&&typeof error.message==='string'){
    const message=error.message.trim()
    if(message&&message.length<=60)return message
  }
  const code=String((error&&(error.errCode!=null?error.errCode:error.code))||'')
  const text=String((error&&error.message)||'')
  const detail=code+' '+text
  if(/COLLECTION_NOT_EXIST|collection.*not exist|集合不存在|-502005|42P01|relation .* does not exist|pgdoc.*(?:not exist|未启用)/i.test(detail)){
    return '家庭服务尚未初始化，请稍后重试'
  }
  if(/TRANSACTION|WRITE_CONFLICT|write conflict|事务|40001|deadlock/i.test(detail)){
    return '操作冲突，请刷新后重试'
  }
  return GENERIC
}
module.exports={userError,toClientError}
