const legacyKey='morning.outing.saved.v1'
const demoKey='morning.outing.demo.v2'
const cacheKey='outing.personal.cache.v1'
const consent='morning.outing.consent.v2'
const defaults=()=>({favorites:[],bookmarks:[],liked:[],trips:[],prefs:{months:12,mode:0,duration:0,budget:0,stage:0,facility:0,interest:0}})
const settings=[
 ['stage','当前阶段',['不限','爬行','扶走','独立行走']],
 ['mode','出行方式',['不限','步行','公交','自驾']],
 ['duration','单程时间',['不限','30 分钟内','1 小时内','2 小时内']],
 ['budget','出行预算',['不限','免费','100 元以内','300 元以内']],
 ['facility','优先设施',['不限','推车通行','母婴室','停车场']],
 ['interest','喜欢的地方',['不限','公园','海洋馆','动物园','儿童图书馆','亲子农场','儿童乐园','亲子餐厅','博物馆']]
].map(([field,label,choices])=>({field,label,choices}))
const demo=!!wx.offlinePreview
function load(k){try{return wx.getStorageSync(k)}catch(e){return null}}
function confirmed(title,content){
 return new Promise(resolve=>wx.showModal({title,content,confirmText:'确认',success:r=>resolve(r.confirm),fail:()=>resolve(false)}))
}
function legacy(){
 const v=load(legacyKey)||{}
 return {favorites:Array.isArray(v.favorites)?v.favorites.filter(id=>Number.isInteger(id)&&id>=0&&id<6):[],
 bookmarks:Array.isArray(v.bookmarks)?v.bookmarks.filter(b=>b&&typeof b.name==='string'&&Number.isFinite(b.lat)&&Number.isFinite(b.lng)):[]}
}
function hasLegacy(){const v=legacy();return !!(v.favorites.length+v.bookmarks.length)}
function same(a,b){return a.name===b.name&&a.lat===b.lat&&a.lng===b.lng}
function tripOf(s){
 if(!s.realPlan)return {area:s.area,dest:s.dest,start:s.start}
 const {name,address,city,lat,lng,travel,kind}=s.realPlan
 return {venue:{name,address,city,lat,lng},travel,kind,start:s.start}
}
function sameTrip(a,b){
 if(b.realPlan)b=tripOf(b)
 if(a.venue||b.venue)return !!(a.venue&&b.venue&&same(a.venue,b.venue)&&a.start===b.start)
 return a.area===b.area&&a.start===b.start&&a.dest===b.dest}
function snapshot(s){const {favorites,bookmarks,liked,trips,prefs}=s;return {favorites,bookmarks,liked,trips,prefs}}
function update(list,item,add,eq=(a,b)=>a===b){
 const rest=list.filter(x=>!eq(x,item))
 return add?[item,...rest]:rest
}
async function request(cmd){
 if(demo){
   const stored=load(demoKey)||{version:'',data:defaults()}
   if(cmd.op==='read')return stored
   if(stored.version!==cmd.version)throw Error('页面数据已过期，请刷新')
   if(cmd.op==='delete'){wx.removeStorageSync(demoKey);return {version:'',data:defaults()}}
   const next={version:String(Date.now()),data:cmd.data}
   wx.setStorageSync(demoKey,next)
   return next
 }
 if(!wx.cloud)throw Error('当前微信版本不支持云同步')
 let response
 try{
   initCloud()
   response=await wx.cloud.callFunction({name:'outingProfile',data:cmd})
 }catch(e){throw Error('无法连接个人云服务，请检查网络和部署状态')}
 const r=response.result
 if(!r||!r.data)throw Error(r&&r.error||'同步失败，请重试')
 return r
}
let initialized=false
function initCloud(){
 if(!initialized){wx.cloud.init({env:'morning-baby-d2gxs9pun5e0db88b',traceUser:false});initialized=true}
}
function restore(s){
 if(!demo&&load(consent)){
   const d=load(cacheKey)
   if(d&&d.prefs&&['favorites','bookmarks','liked','trips'].every(k=>Array.isArray(d[k])))Object.assign(s,snapshot(d))
 }
}
function accept(s,r){
 if(!demo&&load(consent))try{wx.setStorageSync(cacheKey,snapshot(r.data))}catch(e){}

 const changeDefault=!s.busy&&!s.results.length&&s.prefs.interest!==r.data.prefs.interest
 Object.assign(s,r.data,{version:r.version,connected:true,profileError:'',kind:changeDefault?Math.max(0,r.data.prefs.interest-1):s.kind})
}
async function perform(s,a,n,option,refresh,onDeleted=()=>{}){
 if(s.syncing)return
 const trip=tripOf(s)
 const item=a==='remove'?s.bookmarks[n]:s.results[n]
 const game=s.game,pick=s.pick
 const addPlace=!s.favorites.includes(pick),addGame=!s.liked.includes(game)
 const addMap=a==='bookmark'&&item&&!s.bookmarks.some(b=>same(b,item))
 const removeTrip=s.trips[n]
 const addTrip=!s.trips.some(t=>sameTrip(t,trip))
 const field=settings[n]
 s.syncing=true;s.profileError='';refresh()
 try{
   if(a==='erase'&&!await confirmed('删除个人数据？',demo?'将删除本浏览器的演示收藏、行程、偏好、宝宝档案、挑战和旧收藏，无法撤销。':'将删除本微信账号的云端和本机的宝宝档案、挑战、成就、收藏、行程及偏好。不会删除原家庭数据。'))return
   if(a==='import'&&!await confirmed('导入旧收藏？',demo?'将旧收藏合并到本浏览器的演示数据。':'确认这些本机收藏属于你。将合并到当前微信账号，成功后移除旧副本。'))return
   if(!s.connected||a==='refresh'||a==='erase'){
     if(!demo&&!load(consent)&&a!=='erase'&&!await confirmed('开启个人云同步？','使用当前微信身份保存地点、玩法、行程和出行偏好。无需手机号。可在“我的”删除个人数据。'))return
     const r=await request({op:'read'})
     accept(s,r)
     if(!demo&&a!=='erase'){wx.setStorageSync(consent,true);try{wx.setStorageSync(cacheKey,snapshot(r.data))}catch(e){}}
   }
   if(a==='refresh')return
   if(a==='erase'){
     await request({op:'delete',version:s.version})
     onDeleted()
     Object.assign(s,defaults(),{realPlan:null,forecast:null,center:-1,weatherNote:'',connected:false,version:'',kind:0,group:0,profileError:'',results:[],live:false,status:'',area:0,game:0,start:0,dest:0,pick:0,scope:0,filter:0})
     s.baby={birth:'',due:'',premature:false}
     s.packed=[]
     wx.removeStorageSync('outing.calendar.v1')
     wx.removeStorageSync(cacheKey);wx.removeStorageSync(legacyKey);wx.removeStorageSync(consent)
     return
   }
   const d=snapshot(s)
   if(a==='save')d.favorites=update(d.favorites,pick,addPlace)
   if(a==='like')d.liked=update(d.liked,game,addGame)
   if(a==='bookmark'||a==='remove'){
     if(!item)return
     const {name,address,lat,lng,city}=item
     d.bookmarks=update(d.bookmarks,{name,address,lat,lng,city},addMap,same)
   }
   if(a==='saveTrip')d.trips=update(d.trips,trip,addTrip,sameTrip)
   if(a==='dropTrip'&&removeTrip)d.trips=update(d.trips,removeTrip,false,sameTrip)
   if(a==='pref'&&field&&field.choices[option])d.prefs={...d.prefs,[field.field]:option}
   if(a==='import'){
     const old=legacy()
     for(const id of old.favorites)d.favorites=update(d.favorites,id,true)
     for(const b of old.bookmarks)d.bookmarks=update(d.bookmarks,b,true,same)
   }
   accept(s,await request({op:'save',version:s.version,data:d}))
   if(a==='import')wx.removeStorageSync(legacyKey)
 }catch(e){s.profileError=e.message||'保存失败，请重试';wx.showToast({title:s.profileError,icon:'none'})}
 finally{s.syncing=false;s.legacy=hasLegacy();refresh()}
}
module.exports={restore,request,confirmed,demo,defaults,settings,sameTrip,perform,hasLegacy,initCloud,auto:()=>demo||!!load(consent)}
