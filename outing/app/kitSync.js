const K=require('./kit'),profile=require('./profile')
const key='outing.kit.sync.v1'
let timer,busy=false,again=false,epoch=0,listener=null,message='',conflict=false
function meta(){try{return wx.getStorageSync(key)||null}catch(e){return null}}
function status(){return {enabled:!!meta(),busy,conflict,message:message||(meta()?'已开启探索同步':'探索资料仅保存在本机')}}
function update(){if(listener)listener(status())}
function watch(fn){listener=fn}
function stop(){
 clearTimeout(timer);epoch++;again=false;conflict=false;message=''
 wx.removeStorageSync(key);update()
}
function changed(){
 const m=meta()
 if(!m)return
 wx.setStorageSync(key,{...m,dirty:true})
 if(conflict)return
 message='已保存 · 等待同步'
 clearTimeout(timer);timer=setTimeout(()=>sync(),700)
}
async function sync(choice=''){
 let m=meta()
 if(busy){again=true;return}
 if(!m&&choice!=='enable'||profile.demo)return
 const id=epoch
 clearTimeout(timer);busy=true;message='同步中…';update()
 try{
  if(!m){
   if(!await profile.confirmed('开启探索资料同步？','请确认你是监护人。多宝档案、身高和作息、互动进度、地点与足迹、清单、预算和方案将保存在当前微信账号。主宝宝基本档案另行开启同步。不会上传出发坐标。')){message='';return}
   m={account:'',rev:'',dirty:!!wx.getStorageSync(K.storage)}
   wx.setStorageSync(key,m)
  }
  const {data:r}=await profile.request({op:'kitRead'})
  if(id!==epoch)return
  if(!r.account||m.account&&m.account!==r.account)throw Error('账号已变更，请检查当前微信身份')
  m=meta()
  if(!m)return
  if(choice==='enable'&&wx.getStorageSync(K.storage)&&!r.rev)m.dirty=true
  if(m.rev!==r.rev&&m.dirty&&choice!=='local'&&choice!=='cloud'){
   conflict=true;message='本机与云端资料不同，请选择保留哪一份';return
  }
  if(choice==='cloud'||!m.dirty&&m.rev!==r.rev){
   if(r.record)K.save(r.record)
   else wx.removeStorageSync(K.storage)
   wx.setStorageSync(key,{account:r.account,rev:r.rev,dirty:false})
  }else if(m.dirty||choice==='local'){
   const record=JSON.parse(JSON.stringify(K.load()))
   const saved=await profile.request({op:'kitSave',account:r.account,rev:r.rev,record})
   if(id!==epoch)return
   const dirty=JSON.stringify(record)!==JSON.stringify(K.load())
   wx.setStorageSync(key,{account:r.account,rev:saved.data.rev,dirty})
   if(dirty)again=true
  }else wx.setStorageSync(key,{...m,account:r.account})
  conflict=false;message='探索资料已同步'
 }catch(e){message=e.message||'同步失败，请重试'}
 finally{busy=false;update();if(again){again=false;changedRetry()}}
}
function changedRetry(){clearTimeout(timer);timer=setTimeout(()=>sync(),400)}
async function clearChildren(){
 const m=meta()
 if(!m)return
 if(busy)throw Error('同步中')
 clearTimeout(timer)
 const {data:r}=await profile.request({op:'kitClearChildren',rev:m.rev,account:m.account})
 wx.setStorageSync(key,{...m,rev:r.rev})
}
module.exports={status,watch,stop,changed,sync,clearChildren,key}
