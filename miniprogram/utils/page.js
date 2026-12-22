const store=require('./store')
const tabbar=require('./tabbar')
const ui=require('./ui')
const food=require('./food')
const sleepLib=require('./sleep')
const {roles,types,clock}=require('./model')
const {ages}=require('./age')
function toast(title){wx.showToast({title,icon:'none'})}
const empty=()=>({s:{status:'loading'},loading:false,error:'',care:null,prefs:{},records:[],tasks:[],options:[],shortcuts:[],members:[],age:null,breakfast:'',dateLabel:'',
  sleep:null,sleepActive:null,summary:{milk:'未记录',meals:'未记录',sleepText:'未记录'},nextMeal:null,upcoming:[],activities:[],messages:[],firsts:[],order:ui.ORDER.slice(),large:false})
function describe(s) {
  if(s.status!=='ready') return empty()
  const space=s.space||{}
  const prefs=space.prefs||{}
  const when=new Date(s.date+'T00:00:00Z')
  const dateLabel=(when.getUTCMonth()+1)+'月'+when.getUTCDate()+'日  星期'+'日一二三四五六'[when.getUTCDay()]
  const age=s.baby.birthday?ages(s.baby.birthday,s.baby.earlyDays,s.date):null
  const options=types.map(t=>({...t,on:s.enabled.includes(t.id)}))
  const records=s.records.map(r=>({...r,label:types.find(t=>t.id===r.kind).label,key:r.author+'-'+r.id}))
  const upcoming=((space.tasks)||[]).filter(t=>t&&!t.done)
    .sort((a,b)=>String((a.date||'')+(a.clock||'')).localeCompare(String((b.date||'')+(b.clock||'')))).slice(0,5)
    .map(t=>({...t,overdue:!!t.date&&t.date<s.date&&!t.pin,when:(t.date===s.date?'今天':t.date||'')+' '+(t.clock||'')}))
  const tasks=upcoming.slice(0,3)
  const f=space.food
  // 下一餐按当前时刻计算；首页标题旁的菜谱入口显示实际下一餐而不是固定早餐。
  const nextMeal=food.nextMeal(s,f,Date.now())
  const breakfast=nextMeal?nextMeal.title:''
  // 统一记录汇总（当天）
  const milk=records.filter(r=>r.kind==='milk').reduce((a,r)=>a+(parseFloat(r.value)||0),0)
  const milkCount=records.filter(r=>r.kind==='milk').length
  const mealGroups=new Set(records.filter(r=>r.kind==='meal').map(r=>r.group||r.id))
  const sl=sleepLib.ensure(JSON.parse(JSON.stringify(space.sleep||sleepLib.fresh())))
  const daySleep=sleepLib.minutesOn(sl,s.date)
  const active=sl.active
  const sleepActive=active?{id:active.id,start:active.start,startText:clock(active.start),byName:active.byName,wakes:(active.wakes||[]).length}:null
  const activities=((space.care&&space.care.done)||[]).filter(x=>x&&x.date===s.date).map(x=>({title:x.title,by:x.by||'',type:x.type||''}))
  const messages=records.filter(r=>r.kind==='message').slice(0,3)
  const firsts=(space.firsts||[]).slice().sort((a,b)=>String((b.date||'')+(b.createdAt||'')).localeCompare(String((a.date||'')+(a.createdAt||''))))
    .map(x=>({...x,isToday:x.date===s.date}))
  const uiPrefs=ui.get(s.me)
  const large=ui.largeFor(s.me,prefs)
  return {s:{...s,space:null,history:[]},age,tasks,breakfast,care:s.care||null,dateLabel,options,records,
    shortcuts:options.filter(t=>t.on),loading:false,error:'',prefs,large,order:uiPrefs.order,
    sleep:{sessions:(sl.sessions||[]).length,dayTotal:Math.round(daySleep.total),dayText:daySleep.total>0?sleepLib.fmt(daySleep.total):'未记录',nightText:daySleep.night>0?sleepLib.fmt(daySleep.night):''},
    sleepActive,summary:{milk:milkCount?Math.round(milk)+' ml':'未记录',meals:mealGroups.size?mealGroups.size+' 次':'未记录',sleepText:daySleep.total>0?sleepLib.fmt(Math.round(daySleep.total)):'未记录'},
    nextMeal,upcoming,activities,messages,firsts,
    members:s.members.map(m=>({...m,caption:roles[m.role]}))}
}
function factory(){return {
  data:{demo:store.demo,s:{status:'loading'},loading:true,error:'',busy:false,prefs:{},large:false,order:ui.ORDER.slice()},
  onShow(){this.syncTab();this.reload()},
  onPullDownRefresh(){this.reload().finally(()=>wx.stopPullDownRefresh())},
  syncTab(){tabbar.sync(this,this.route,!!this.data.large)},
  async reload(){
    if(this.refreshing)return
    this.refreshing=true
    try{
      this.setData(describe(await store.send('read',{slip:true})))
      this.syncTab()
    }
    catch(e){
      if(e&&e.retryable&&this.data.s&&this.data.s.status==='ready'){toast('网络未连接，显示上次同步内容');return}
      this.setData({loading:false,s:{status:'error'},error:e.message||'读取失败，请重试'})
    }
    finally{this.refreshing=false}
  },
  async action(op,data){
    if(this.data.busy)return false
    this.setData({busy:true})
    try{
      this.setData(describe(await store.send(op,{version:this.data.s.version,...data})))
      this.syncTab()
      return true
    }catch(e){toast(e.message||'未保存，请重试');await this.reload();return false}
    finally{this.setData({busy:false})}
  },
  profile(){wx.navigateTo({url:'/pages/profile/index'})},
  growth(){wx.navigateTo({url:'/pages/growth/index'})},
  section(e){wx.switchTab({url:'/pages/'+e.currentTarget.dataset.page+'/index'})},
  family(){wx.switchTab({url:'/pages/family/index'})},
  noop(){}
}}
factory.describe=describe
module.exports=factory
