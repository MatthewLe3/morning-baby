// 待同步队列：默认且仅保存在本次运行内存中，退出小程序可能丢失。
// 安全核实（基础库 3.18.2 / 微信开发者工具）：运行环境没有 globalThis.crypto.subtle 等认证加密 API，
// wx.getUserCryptoManager() 自 2.17.3 起提供的是带有效期（实测约 1 小时）且只能取最新版本的网络通道密钥，
// 并非可持久化的设备安全密钥；wx.setStorageSync 为应用可直接读取的普通存储。
// 因此不自创加密算法、不把密钥与数据放在同一缓存中，也不把新待同步正文写入本机存储；
// 仅保留对旧版本「随机值+简单混淆」副本的只读兼容流程，待本人核对身份、宝宝与权限后同步或明确清理。
const LEGACY_PREFIX='morning.pending.'
const LEGACY_SECRET='morning.pending.k'
let seq=0
const queues=new Map()
const loadedLegacy=new Set()
const legacyErrors=new Map()
let cfg={uid:'',child:'',persist:false}
let configured=false
const listeners=new Set()
const MESSAGE='当前仅本次打开期间保留，退出可能丢失'
const DETAIL='当前运行环境未提供可持久化的安全密钥保管与认证加密能力，已停用新的本机暂存写入；断网记录仅保存在本次打开期间。'
function capability(){return {supported:false,code:'NO_SAFE_PERSISTENCE',message:MESSAGE,detail:DETAIL}}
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
// 仅用于兼容读取旧版本（任务 003/004）已经写入本机的副本，以及本人确认清理旧副本时回写剩余项；新写入不再调用。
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
function deviceKey(create){
  const w=store()
  if(!w)return ''
  try{
    let k=w.getStorageSync(LEGACY_SECRET)
    if(typeof k!=='string'||k.length<16){
      if(!create)return ''
      return ''
    }
    return k
  }catch(e){return ''}
}
function scopeOf(uid,child){return uid&&child?LEGACY_PREFIX+uid+'.'+child:''}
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
function hasStored(key){
  const w=store()
  if(!w||!key)return false
  try{const v=w.getStorageSync(key);return typeof v==='string'&&v.length>0}catch(e){return false}
}
function cleanupLegacy(key){
  if(!key)return
  const q=queues.get(key)||[]
  const remaining=q.filter(x=>x.legacy&&x.legacyKey===key&&x.status!=='synced')
  const w=store()
  if(!w)return
  try{
    if(!remaining.length){removeStored(key);return}
    const k=deviceKey(false)
    if(!k)return
    const keep=remaining.map(x=>{const copy={...x};delete copy.legacy;delete copy.legacyKey;return copy})
    w.setStorageSync(key,scramble(JSON.stringify(keep),k))
  }catch(e){}
}
// 读取旧版本机副本：只解密到内存，不自动清理、覆盖或迁移；作用域不匹配/无法解密时保持原副本不动并记录原因。
function restoreLegacy(key,uid,child){
  if(!key||loadedLegacy.has(key))return
  const w=store()
  if(!w)return
  const raw=w.getStorageSync(key)
  if(typeof raw!=='string'||!raw)return
  loadedLegacy.add(key)
  try{
    const k=deviceKey(false)
    if(!k){legacyErrors.set(key,'缺少旧版本地密钥，无法读取旧版本机副本');return}
    if(!/^[0-9a-f]+$/i.test(raw)||raw.length%2){legacyErrors.set(key,'旧版本机副本格式无法识别');return}
    const arr=JSON.parse(unscramble(raw,k))
    if(!Array.isArray(arr)){legacyErrors.set(key,'旧版本机副本格式无法识别');return}
    const q=bucket(key)
    let bad=0
    for(const it of arr){
      if(!it||typeof it.id!=='string'||typeof it.op!=='string'||!it.data||it.uid!==uid||it.child!==child){bad++;continue}
      if(q.some(x=>x.id===it.id&&x.status!=='synced'))continue
      q.push({status:it.status==='conflict'?'conflict':it.status==='failed'?'failed':'pending',
        tries:Number(it.tries)||0,error:String(it.error||''),...it,key:it.key||(it.id+'-'+(++seq)),uid,child,
        legacy:true,legacyKey:key})
    }
    if(bad)legacyErrors.set(key,'旧版本机副本中有 '+bad+' 项与当前成员或宝宝不匹配，已保留未处理')
  }catch(e){
    legacyErrors.set(key,'旧版本机副本读取失败，已原样保留')
  }
}
// 由 store 在状态就绪后调用；切换成员/宝宝只切视图，不清空其它作用域的内存待同步项。
// 本机新持久化写入已停用：ignore persist=true，仅在当前作用域尝试兼容读取旧副本。
function configure(next){
  const uid=next&&typeof next.uid==='string'?next.uid:''
  const child=next&&typeof next.child==='string'?next.child:''
  cfg={uid,child,persist:false}
  configured=true
  const key=activeKey()
  if(key)restoreLegacy(key,uid,child)
}
function emit(){for(const fn of listeners)try{fn(list())}catch(e){}}
function notify(fn){listeners.add(fn);return ()=>listeners.delete(fn)}
function currentItems(){
  const key=activeKey()
  if(key)return queues.get(key)||[]
  if(configured)return []
  const all=[]
  for(const q of queues.values())all.push(...q)
  return all
}
function list(){
  return currentItems().map(x=>{
    const similar=x.similar&&typeof x.similar==='object'?x.similar:((x.status==='conflict'&&/^相似提醒/.test(x.error||''))?{code:'RECORD_SIMILAR'}:null)
    const pendingText=x.legacy&&(x.status==='pending'||x.status==='failed')?'旧版本机暂存 · 待同步':{pending:'待同步',failed:'同步失败',conflict:'需核对',synced:'已同步'}[x.status]||x.status
    return {...x,statusText:pendingText,similar,similarFlag:!!similar}
  })
}
function unsynced(uid){
  const out=[]
  for(const q of queues.values())for(const x of q)if(x&&x.status!=='synced'&&(!uid||x.uid===uid))out.push(x)
  return out
}
function legacyInfo(){
  const key=activeKey()
  const q=key?queues.get(key)||[]:[]
  const count=q.filter(x=>x.legacy&&x.status!=='synced').length
  const stored=!!key&&hasStored(key)
  return {count,stored,error:key?(legacyErrors.get(key)||''):'',key:key||''}
}
// 用户明确关闭本机暂存/确认清理旧副本：只清理当前作用域的旧版存储，内存未同步记录保留在当前队列中。
function clearLegacyScope(){
  const key=activeKey()
  if(!key)return 0
  const q=queues.get(key)||[]
  let n=0
  for(const x of q)if(x.legacy){if(x.status!=='synced')n++;x.legacy=false;x.legacyKey=''}
  removeStored(key)
  loadedLegacy.delete(key)
  const w=store()
  if(w&&typeof w.getStorageInfoSync==='function'){
    try{
      const keys=w.getStorageInfoSync().keys||[]
      if(!keys.some(k=>String(k).startsWith(LEGACY_PREFIX)&&k!==LEGACY_SECRET))removeStored(LEGACY_SECRET)
    }catch(e){}
  }
  emit()
  return n
}
function enqueue(item){
  const uid=item.uid||cfg.uid,child=item.child||cfg.child
  const key=scopeOf(uid,child)||activeKey()||'legacy'
  const q=bucket(key)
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
  const touched=[]
  for(const x of currentItems())if(x.id===id&&x.status!=='synced'){x.status=status;x.error='';delete x.similar;if(x.legacy)touched.push(x.legacyKey)}
  for(const k of new Set(touched))cleanupLegacy(k)
  emit()
}
function dismiss(key){
  const keyName=activeKey()
  const lists=keyName?[queues.get(keyName)||[]]:(configured?[]:[...queues.values()])
  let removed=null
  for(const q of lists){
    const i=q.findIndex(x=>x.key===key)
    if(i>=0){removed=q.splice(i,1)[0];break}
  }
  if(removed&&removed.legacy)cleanupLegacy(removed.legacyKey)
  emit()
}
function clear(){
  for(const key of queues.keys())removeStored(key)
  queues.clear()
  loadedLegacy.clear()
  legacyErrors.clear()
  seq=0
  const w=store()
  if(w&&typeof w.getStorageInfoSync==='function'){
    try{const keys=(w.getStorageInfoSync().keys||[]);for(const k of keys)if(String(k).startsWith(LEGACY_PREFIX)&&k!==LEGACY_SECRET)removeStored(k)}catch(e){}
  }
  emit()
}
module.exports={list,notify,enqueue,patch,mark,settle,dismiss,clear,configure,unsynced,scramble,unscramble,capability,legacyInfo,clearLegacyScope,MESSAGE}
