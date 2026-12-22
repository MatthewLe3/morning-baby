// 待同步队列默认只保存在本次运行内存中；成员可选开启「本机暂存」：
// - 仅保存尚未同步的最少量待办，按家庭成员（uid）与当前宝宝（child）隔离；
// - 使用设备随机密钥做简单混淆后写入独立存储键，不在日志或普通明文缓存中保存记录内容；
// - 同步成功或移除后立即清理对应存储；关闭开关时清除本机暂存副本。
let seq=0
let items=[]
let cfg={uid:'',child:'',persist:false}
let loadedKey=''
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
function scopeKey(){return cfg.uid&&cfg.child?KEY_PREFIX+cfg.uid+'.'+cfg.child:''}
function removeStored(key){
  const w=store()
  if(!w||!key)return
  try{if(typeof w.removeStorageSync==='function')w.removeStorageSync(key);else w.setStorageSync(key,'')}catch(e){}
}
function persist(){
  const key=scopeKey(),w=store()
  if(!cfg.persist||!w||!key)return
  try{
    const keep=items.filter(x=>x.status!=='synced'&&x.uid===cfg.uid&&x.child===cfg.child)
    if(!keep.length){removeStored(key);return}
    const k=deviceKey()
    if(!k)return
    w.setStorageSync(key,scramble(JSON.stringify(keep),k))
  }catch(e){}
}
function restore(){
  const key=scopeKey(),w=store()
  if(!cfg.persist||!w||!key)return
  try{
    const raw=w.getStorageSync(key)
    if(typeof raw!=='string'||!raw)return
    const k=deviceKey()
    if(!k)return
    const arr=JSON.parse(unscramble(raw,k))
    if(!Array.isArray(arr))return
    for(const it of arr){
      if(!it||typeof it.id!=='string'||typeof it.op!=='string'||!it.data)continue
      if(it.uid!==cfg.uid||it.child!==cfg.child)continue
      if(items.some(x=>x.id===it.id&&x.status!=='synced'))continue
      items.push({status:it.status==='conflict'?'conflict':'pending',tries:Number(it.tries)||0,error:String(it.error||''),...it,key:it.key||(it.id+'-'+(++seq)),uid:cfg.uid,child:cfg.child})
    }
  }catch(e){}
}
// 由 store 在状态就绪后调用；切换成员或宝宝会切换到各自隔离的暂存作用域。
function configure(next){
  const uid=next&&typeof next.uid==='string'?next.uid:''
  const child=next&&typeof next.child==='string'?next.child:''
  const keepOn=!!(next&&next.persist)
  const changed=uid!==cfg.uid||child!==cfg.child
  if(changed){persist();items=[];loadedKey=''}
  const oldPersist=cfg.persist,oldKey=scopeKey()
  cfg={uid,child,persist:keepOn}
  if(!keepOn&&oldPersist)removeStored(oldKey)
  const key=scopeKey()
  if(keepOn&&key&&loadedKey!==key){loadedKey=key;restore()}
  if(!keepOn)loadedKey=''
}
function emit(){persist();for(const fn of listeners)try{fn(list())}catch(e){}}
function notify(fn){listeners.add(fn);return ()=>listeners.delete(fn)}
function list(){
  return items.map(x=>{
    const similar=x.similar&&typeof x.similar==='object'?x.similar:((x.status==='conflict'&&/^相似提醒/.test(x.error||''))?{code:'RECORD_SIMILAR'}:null)
    return {...x,statusText:{pending:'待同步',failed:'同步失败',conflict:'需核对',synced:'已同步'}[x.status]||x.status,similar,similarFlag:!!similar}
  })
}
function enqueue(item){
  const existing=items.find(x=>x.id===item.id&&x.status!=='synced')
  if(existing)return existing.key
  const key=item.id+'-'+(++seq)
  items.push({status:'pending',tries:0,error:'',...item,key})
  emit()
  return key
}
function patch(key,fields){
  const x=items.find(i=>i.key===key)
  if(x)Object.assign(x,fields)
  emit()
}
function mark(key,status,error,extra){
  const x=items.find(i=>i.key===key)
  if(x){x.status=status;if(error!==undefined)x.error=error;x.tries=(x.tries||0)+1;if(extra)Object.assign(x,extra)}
  emit()
}
function settle(id,status){
  for(const x of items)if(x.id===id&&x.status!=='synced'){x.status=status;x.error='';delete x.similar}
  emit()
}
function dismiss(key){
  items=items.filter(i=>i.key!==key)
  emit()
}
function clear(){
  items=[]
  seq=0
  removeStored(scopeKey())
  emit()
}
module.exports={list,notify,enqueue,patch,mark,settle,dismiss,clear,configure,scramble,unscramble}
