const profile=require('./profile')
const guide=require('./guide')
const calendar=require('./calendar')
const key='outing.child.sync.v1'
const blank=()=>({baby:{birth:'',due:'',premature:false},guide:guide.defaults()})
const snapshot=s=>({baby:{birth:s.baby.birth,due:s.baby.due,premature:s.baby.premature},guide:{...guide.defaults(),...s.guide,days:s.guide.days.slice().sort()}})
const equal=(a,b)=>a===b||!!(a&&b&&typeof a==='object'&&typeof b==='object'&&Object.keys(a).length===Object.keys(b).length&&Object.keys(a).every(k=>equal(a[k],b[k])))
const read=()=>{try{return wx.getStorageSync(key)||null}catch(e){return null}}
function progress(days,now){
 let best=0,run=0,last=-Infinity
 for(const day of days){
   const n=Date.parse(day)/86400000
   run=n===last+1?run+1:1
   best=Math.max(best,run);last=n
 }
 const streak=Date.parse(now)/86400000-last<=1?run:0
 const titles=['初次探索','三日同行','陪伴一周','默契搭档','月度探险家']
 return {best,streak,totalDays:days.length,badges:[1,3,7,14,30].map((n,i)=>({n,name:titles[i],earned:best>=n}))}
}
// Dates are one unit. Merge independent fields and individual challenge days.
function merge(base,local,remote,choice){
 const conflicts=[]
 function pick(k,b,l,r){
   if(equal(b,l))return r
   if(equal(b,r)||equal(l,r))return l
   conflicts.push(k)
   return choice==='cloud'?r:l
 }
 const data=blank()
 data.baby=pick('日期',base.baby,local.baby,remote.baby)
 for(const k of ['name',...guide.choices.map(f=>f[0])]){
   data.guide[k]=pick(k,base.guide[k],local.guide[k],remote.guide[k])
 }
 const sets=[base,local,remote].map(x=>new Set(x.guide.days))
 data.guide.days=[...new Set([...local.guide.days,...remote.guide.days])].filter(d=>pick(d,...sets.map(x=>x.has(d)))).sort()
 return {data,conflicts}
}
let timer,queued=false
function install(s,record){
 calendar.calculate(record.baby)
 wx.setStorageSync(guide.key,record.guide)
 if(record.baby.birth)wx.setStorageSync(calendar.key,record.baby)
 else wx.removeStorageSync(calendar.key)
 Object.assign(s,record)
}
function reset(s){
 clearTimeout(timer);timer=null;queued=false
 wx.removeStorageSync(key)
 Object.assign(s,{childEnabled:false,childConflict:false,childNote:'仅保存在本机',childBusy:false})
}
function schedule(s,refresh){
 if(!s.childEnabled||profile.demo)return
 s.childNote='本机已保存 · 待同步'
 clearTimeout(timer)
 if(s.childBusy){queued=true;return}
 timer=setTimeout(()=>{timer=null;if(s.erasing){queued=true;return}sync(s,refresh)},500)
}
async function sync(s,refresh,choice=''){
 if(profile.demo||s.childBusy||s.erasing)return
 clearTimeout(timer);timer=null
 let meta=read()
 if(!meta&&choice!=='enable')return
 s.childBusy=true
 refresh()
 try{
   if(!meta){
     const ok=await profile.confirmed('开启宝宝档案云同步？','请确认你是宝宝的监护人。开启后，本机小名、预设头像、出生日期、早产情况与按孕周换算的日期、活动偏好、作息和挑战日期会与当前微信账号的云端档案合并，用于跨设备恢复和计算成就。仅本人可见，可在隐私与数据管理中删除。取消仍可本机使用。')
     if(!ok)return
     meta={base:blank(),rev:'',account:''}
     wx.setStorageSync(key,meta)
     s.childEnabled=true
   }
   const {data:r}=await profile.request({op:'childRead'})
   if(!r.account||r.rev===undefined)throw Error('服务暂不可用')
   if(meta.account&&meta.account!==r.account)throw Error('账号不一致')
   if(meta.rev&&!r.rev){
     if(!equal(snapshot(s),meta.base)){
       reset(s);s.childNote='云端已删除，本机修改未上传'
     }else{install(s,blank());reset(s)}
     return
   }
   const local=snapshot(s)
   const remote=r.record?snapshot(r.record):blank()
   const {data,conflicts}=merge(meta.base,local,remote,choice)
   if(conflicts.length&&!choice){
     s.childConflict=true;s.childNote='两端档案有不同修改，请选择冲突项的来源'
     return
   }
   let saved=r
   if(!equal(data,remote)){
     const result=await profile.request({op:'childSave',account:r.account,rev:r.rev,record:data})
     saved=result.data
     if(!saved.rev||!saved.record)throw Error('保存未确认')
     if(saved.createdVersion&&s.connected&&!s.version)s.version=saved.createdVersion
   }
   const base=saved.record?snapshot(saved.record):blank()
   const current=snapshot(s)
   const latest=equal(current,local)?base:merge(local,current,base,'local').data
   install(s,latest)
   wx.setStorageSync(key,{base,rev:saved.rev,account:saved.account})
   s.childConflict=false
   s.childNote='档案与挑战已同步'
 }catch(e){
   s.childNote=e.message==='账号不一致'?'账号不一致，已停止同步':e.message==='操作无效'?'云端暂未升级 · 本机已保存':'保留本机数据 · 点击重试同步'
 }finally{
   s.childBusy=false
   if(queued){queued=false;schedule(s,refresh)}
   refresh()
 }
}
async function remove(s,refresh){
 if(s.childBusy||s.erasing||s.syncing)return
 const meta=read()
 const pending=!!timer
 s.childBusy=true;s.erasing=true
 clearTimeout(timer);timer=null
 refresh()
 try{
   if(!await profile.confirmed('清除所有宝宝档案、足迹与挑战？',meta?'删除当前微信账号的云端档案、挑战及成就，同时清除本机副本。保留收藏、行程与出行偏好。':'清除本机档案、挑战和成就；已开启探索同步时同时清除云端多宝与足迹。'))return
   if(!profile.demo)await require('./kitSync').clearChildren()
   if(meta){
     const {data:r}=await profile.request({op:'childRead'})
     if(!r.account||meta.account&&meta.account!==r.account||r.rev&&r.rev!==meta.rev){
       s.childNote='云端档案有更新，请先同步再删除'
       return
     }
     if(r.rev)await profile.request({op:'childDelete',account:r.account,rev:r.rev})
   }
   reset(s)
   wx.removeStorageSync(calendar.key)
   wx.removeStorageSync(guide.key)
   const kit=wx.getStorageSync('outing.kit.v1')
   if(kit){delete kit.children;delete kit.active;wx.setStorageSync('outing.kit.v1',kit)}
   Object.assign(s,blank(),{turnTask:0})
   wx.showToast({title:'已清除档案与挑战',icon:'none'})
 }catch(e){s.childNote='清除未完成，请联网后重试'}
 finally{s.erasing=false;s.childBusy=false;if(pending&&s.childEnabled)schedule(s,refresh);refresh()}
}
function start(s,refresh){
 s.childEnabled=!!read()&&!profile.demo
 s.childNote=s.childEnabled?'正在恢复档案':'仅保存在本机'
 if(s.childEnabled)sync(s,refresh)
 if(!profile.demo&&wx.onAppShow)wx.onAppShow(()=>{
   if(s.childEnabled&&!s.childBusy)sync(s,refresh)
 })
 if(!profile.demo&&wx.onNetworkStatusChange)wx.onNetworkStatusChange(({isConnected})=>{
   if(isConnected&&s.childEnabled)sync(s,refresh)
 })
}
function resume(s,refresh){if(queued&&!s.childBusy&&!s.erasing){queued=false;schedule(s,refresh)}}
module.exports={resume,remove,start,schedule,sync,reset,progress,merge,blank,key}
