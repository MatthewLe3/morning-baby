// 待同步队列默认只保存在本次运行内存中；成员可选开启「本机暂存」：
// - 仅保存尚未同步的最少量待办，按家庭成员（uid）与当前宝宝（child）隔离；
// - 同一运行期切换成员/宝宝只切换当前视图，不销毁其它作用域的内存待同步项，切回即可恢复；
// - 使用设备随机密钥做简单混淆后写入独立存储键，不在日志或普通明文缓存中保存记录内容；
// - 同步成功或移除后立即清理对应存储；关闭开关时清除当前作用域的本机暂存副本。
let seq=0
const queues=new Map()
let cfg={uid:'',child:'',persist:false}
let configured=false
const listeners=new Set()
const KEY_PREFIX='morning.pending.'
const SECRET_KEY='morning.pending.k'
function utf8(str){
  const out=[]
  for(let i=0;i<str.length;i++){
    const c=str.charCodeAt(i)
    if(c<128)out.push(c)
    else if(c<2048)out.push(192|(c>>6),128|(c&63))
    else if(c>=0xD800&&c<=0xDBFF){
      const c2=str.charCodeAt(++i),cp=0x10000+((c-0xD800)<<10)+(c2-0xDC00)
      out.push(240|(cp>>18),128|((cp>>12)&63),128|((cp>>6)&63),128|(cp&63))
    }else if(c>=0xDC00&&c<=0xDFFF)out.push(63)
    else out.push(224|(c>>12),128|((c>>6)&63),128|(c&63))
  }
  return out
}
function fromUtf8(arr){
  let s=''
  for(let i=0;i<arr.length;){
    const b=arr[i++]
    if(b<128)s+=String.fromCharCode(b)
    else if(b<224)s+=String.fromCharCode(((b&31)<<6)|(arr[i++]&63))
    else if(b<240)s+=String.fromCharCode(((b&15)<<12)|((arr[i++]&63)<<6)|(arr[i++]&63))
    else{
      const cp=(((b&7)<<18)|((arr[i++]&63)<<12)|((arr[i++]&63)<<6)|(arr[i++]&63))-0x10000
      s+=String.fromCharCode(0xD800+(cp>>10),0xDC00+(cp&1023))
    }
  }
  return s
}
function scramble(text,key){
  const bytes=utf8(text),k=utf8(key)
  let out=''
  for(let i=0;i<bytes.length;i++)out+=(bytes[i]^k[i%k.length]^((i*29)&255)).toString(16).padStart(2,'0')
  return out
}
function unscramble(hex,key){
  const k=utf8(key),arr=[]
  for(let i=0;i+1<hex.length;i+=2)arr.push(parseInt(hex.slice(i,i+2),16)^k[(i/2)%k.length]^((((i/2)*29)&255)))
  return fromUtf8(arr)
}
function store(){return typeof wx!=='undefined'&&wx&&typeof wx.getStorageSync==='function'&&typeof wx.setStorageSync==='function'?wx:null}
function deviceKey(){
  const w=store()
  if(!w)return ''
  try{
    let k=w.getStorageSync(SECRET_KEY)
    if(typeof k!=='string'||k.length<16){
      k=Array.from({length:24},()=>Math.floor(Math.random()*36).toString(36)).join('')
      w.setStorageSync(SECRET_KEY,k)
    }
    return k
  }catch(e){return ''}
}
function scopeOf(uid,child){return uid&&child?KEY_PREFIX+uid+'.'+child:''}
function activeKey(){return scopeOf(cfg.uid,cfg.child)}
function bucket(key){
  if(!queues.has(key))queues.set(key,[])
  return queues.get(key)
}
function removeStored(key){
  const w=store()
  if(!w||!key)return
  try{if(typeof w.removeStorageSync==='function')w.removeStorageSync(key);else w.setStorageSync(key,'')}catch(e){}
}
function persistKey(key){
  const q=queues.get(key),w=store()
  if(!w||!key)return
  try{
    const keep=(q||[]).filter(x=>x.status!=='synced'&&x.uid&&x.child)
    if(!keep.length){removeStored(key);return}
    const k=deviceKey()
    if(!k)return
    w.setStorageSync(key,scramble(JSON.stringify(keep),k))
  }catch(e){}
}
function restore(key,uid,child){
  const w=store()
  if(!w||!key)return
  try{
    const raw=w.getStorageSync(key)
    if(typeof raw!=='string'||!raw)return
    const k=deviceKey()
    if(!k)return
    const arr=JSON.parse(unscramble(raw,k))
    if(!Array.isArray(arr))return
    const q=bucket(key)
    for(const it of arr){
      if(!it||typeof it.id!=='string'||typeof it.op!=='string'||!it.data)continue
      if(it.uid!==uid||it.child!==child)continue
      if(q.some(x=>x.id===it.id&&x.status!=='synced'))continue
      q.push({status:it.status==='conflict'?'conflict':it.status==='failed'?'failed':'pending',tries:Number(it.tries)||0,error:String(it.error||''),...it,key:it.key||(it.id+'-'+(++seq)),uid,child})
    }
  }catch(e){}
}
// 由 store 在状态就绪后调用；切换成员或宝宝只切换当前作用域视图，不清空其它作用域的内存待同步项。
function configure(next){
  const uid=next&&typeof next.uid==='string'?next.uid:''
  const child=next&&typeof next.child==='string'?next.child:''
  const keepOn=!!(next&&next.persist)
  const oldKey=activeKey(),oldPersist=cfg.persist
  const nextKey=scopeOf(uid,child)
  if(oldKey&&oldPersist&&oldKey!==nextKey)persistKey(oldKey)
  cfg={uid,child,persist:keepOn}
  configured=true
  // 关闭本机暂存时清理当前作用域已保存的暂存副本；其它成员/宝宝作用域的存储不受影响。
  if(!keepOn&&oldPersist&&oldKey&&oldKey===nextKey)removeStored(oldKey)
  if(keepOn&&nextKey){restore(nextKey,uid,child);persistKey(nextKey)}
}
function emit(){
  const key=activeKey()
  if(key&&cfg.persist)persistKey(key)
  for(const fn of listeners)try{fn(list())}catch(e){}
}
function notify(fn){listeners.add(fn);return ()=>listeners.delete(fn)}
function currentItems(){
  const key=activeKey()
  if(key)return queues.get(key)||[]
  if(configured)return []
  // 兼容未配置作用域的直接模块测试：汇总当前内存里的全部队列。
  const all=[]
  for(const q of queues.values())all.push(...q)
  return all
}
function list(){
  return currentItems().map(x=>{
    const similar=x.similar&&typeof x.similar==='object'?x.similar:((x.status==='conflict'&&/^相似提醒/.test(x.error||''))?{code:'RECORD_SIMILAR'}:null)
    return {...x,statusText:{pending:'待同步',failed:'同步失败',conflict:'需核对',synced:'已同步'}[x.status]||x.status,similar,similarFlag:!!similar}
  })
}
// 某个成员全部作用域里尚未同步的项数（用于导出前提示先同步，不把本机待同步当作云端已备份）。
function unsynced(uid){
  const out=[]
  for(const q of queues.values())for(const x of q)if(x&&x.status!=='synced'&&(!uid||x.uid===uid))out.push(x)
  return out
}
function enqueue(item){
  const uid=item.uid||cfg.uid,child=item.child||cfg.child
  const key=scopeOf(uid,child)||activeKey()||'legacy'
  const q=bucket(key)
  // 同一作用域内同一请求号只保留一条未同步项。
  const existing=q.find(x=>x.id===item.id&&x.status!=='synced')
  if(existing)return existing.key||(existing.key=item.id+'-'+(++seq))
  const itemKey=item.id+'-'+(++seq)
  q.push({status:'pending',tries:0,error:'',...item,uid,child,key:itemKey})
  emit()
  return itemKey
}
function locate(key){
  return currentItems().find(i=>i.key===key)
}
function patch(key,fields){
  const x=locate(key)
  if(x)Object.assign(x,fields)
  emit()
}
function mark(key,status,error,extra){
  const x=locate(key)
  if(x){x.status=status;if(error!==undefined)x.error=error;x.tries=(x.tries||0)+1;if(extra)Object.assign(x,extra)}
  emit()
}
function settle(id,status){
  for(const x of currentItems())if(x.id===id&&x.status!=='synced'){x.status=status;x.error='';delete x.similar}
  emit()
}
function dismiss(key){
  const keyName=activeKey()
  const lists=keyName?[queues.get(keyName)||[]]:(configured?[]:[...queues.values()])
  for(const q of lists){
    const i=q.findIndex(x=>x.key===key)
    if(i>=0){q.splice(i,1);break}
  }
  emit()
}
function clear(){
  for(const key of queues.keys())removeStored(key)
  queues.clear()
  seq=0
  const w=store()
  if(w&&typeof w.getStorageInfoSync==='function'){
    try{const keys=(w.getStorageInfoSync().keys||[]);for(const k of keys)if(String(k).startsWith(KEY_PREFIX)&&k!==SECRET_KEY)removeStored(k)}catch(e){}
  }
  emit()
}
module.exports={list,notify,enqueue,patch,mark,settle,dismiss,clear,configure,unsynced,scramble,unscramble}
