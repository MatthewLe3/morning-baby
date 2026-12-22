// 待同步队列只保存在本次运行内存中：不把真实家庭资料写到本机磁盘。
let seq=0
let items=[]
const listeners=new Set()
function emit(){for(const fn of listeners)try{fn(list())}catch(e){}}
function notify(fn){listeners.add(fn);return ()=>listeners.delete(fn)}
function list(){
  return items.map(x=>({...x,statusText:{pending:'待同步',failed:'同步失败',conflict:'需核对',synced:'已同步'}[x.status]||x.status,
    similar:x.status==='conflict'&&/^相似提醒/.test(x.error||'')}))
}
function enqueue(item){
  const key=item.id+'-'+(++seq)
  if(!items.some(x=>x.id===item.id&&x.status!=='synced')){
    items.push({status:'pending',tries:0,error:'',...item,key})
    emit()
  }
  return key
}
function patch(key,fields){
  const x=items.find(i=>i.key===key)
  if(x)Object.assign(x,fields)
  emit()
}
function mark(key,status,error){
  const x=items.find(i=>i.key===key)
  if(x){x.status=status;if(error!==undefined)x.error=error;x.tries=(x.tries||0)+1}
  emit()
}
function settle(id,status){
  for(const x of items)if(x.id===id&&x.status!=='synced'){x.status=status;x.error=''}
  emit()
}
function dismiss(key){
  items=items.filter(i=>i.key!==key)
  emit()
}
function clear(){items=[];seq=0;emit()}
module.exports={list,notify,enqueue,patch,mark,settle,dismiss,clear}
