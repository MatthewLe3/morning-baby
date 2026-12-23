const store=require('./store')
const tabbar=require('./tabbar')
const ui=require('./ui')
const food=require('./food')
const sleepLib=require('./sleep')
const stats=require('./stats')
const {roles,types,clock}=require('./model')
const {ages}=require('./age')
function toast(title){wx.showToast({title,icon:'none'})}
const empty=()=>({s:{status:'loading'},loading:false,error:'',care:null,prefs:{},records:[],timeline:[],tasks:[],options:[],shortcuts:[],quickActions:[],moreItems:[],members:[],age:null,breakfast:'',dateLabel:'',
  sleep:null,sleepActive:null,summary:{milk:'未记录',meals:'未记录',sleepText:'未记录'},statMilk:{value:'未记录',unit:'',recorded:false},statMeals:{value:'未记录',unit:'',recorded:false},statSleep:{value:'未记录',unit:'',recorded:false},nextMeal:null,nextMealRecorded:false,upcoming:[],activities:[],messages:[],firsts:[],order:ui.ORDER.slice(),large:false})
function describe(s) {
  // 非 ready 状态（新用户、待审批、被拒绝、被移出等）保留服务端允许展示的状态与通知，
  // 同时清空旧家庭资料，避免把上一份宝宝/记录继续显示在页面上。
  if(!s||s.status!=='ready'){
    const out=empty();out.briefAge=null
    const status=s&&typeof s.status==='string'?s.status:'loading'
    out.s={status}
    if(s&&typeof s.notice==='string'&&s.notice)out.s.notice=s.notice
    out.loading=status==='loading'
    return out
  }
  const space=s.space||{}
  const prefs=space.prefs||{}
  const when=new Date(s.date+'T00:00:00Z')
  const dateLabel=(when.getUTCMonth()+1)+'月'+when.getUTCDate()+'日  星期'+'日一二三四五六'[when.getUTCDay()]
  const age=s.baby.birthday?ages(s.baby.birthday,s.baby.earlyDays,s.date):null
  const options=types.map(t=>({...t,on:s.enabled.includes(t.id)}))
  const records=s.records.map((r,i)=>({...r,label:(types.find(t=>t.id===r.kind)||{label:r.kind}).label,key:r.author+'-'+r.id,srcIndex:i}))
  // 同一餐（同一 group）在首页时间轴只展示一次，避免重复；原始记录仍在成长记录与编辑弹层中保留。
  const seenGroups=new Set()
  const timeline=records.filter(r=>{const g=r.group||r.id;if(seenGroups.has(g))return false;seenGroups.add(g);return true})
  const mealTypes=['milk','meal','diaper','play','sleep','message']
  const typeLabel={milk:'喝奶',meal:'辅食',diaper:'排便',play:'亲子活动',sleep:'睡眠补记',message:'留言'}
  const enabled=mealTypes.filter(k=>s.enabled.includes(k))
  const quickOrder=['milk','meal','play','sleep','diaper','message']
  const quickLabel={milk:'记奶',meal:'记辅食',play:'记陪伴',sleep:'记睡眠',diaper:'记排便',message:'记留言'}
  const monthLabel=x=>x.replace(/^([1-9]\d*)个月\d+天$/, '$1 个月')
  const briefAge=age?{actual:monthLabel(age.actual),corrected:monthLabel(age.corrected)}:null
  const quickActions=quickOrder.filter(k=>enabled.includes(k)).slice(0,3).map((k,i)=>({kind:k,label:quickLabel[k],icon:'/assets/'+k+'.svg',tone:k==='play'?'green':k==='meal'?'peach':'apricot'}))
  const moreItems=enabled.map((k,i)=>({key:'type:'+k,label:typeLabel[k],icon:'/assets/'+k+'.svg',tone:i%2?'green':'apricot'})).concat([{key:'first',label:'第一次',icon:'/assets/play.svg',tone:'green'},...(s.role!=='viewer'?[{key:'settings',label:'记录设置',icon:'/assets/message.svg',tone:'apricot'}]:[])])
  const upcoming=((space.tasks)||[]).filter(t=>t&&!t.done)
    .sort((a,b)=>String((a.date||'')+(a.clock||'')).localeCompare(String((b.date||'')+(b.clock||'')))).slice(0,5)
    .map(t=>({...t,overdue:!!t.date&&t.date<s.date&&!t.pin,when:(t.date===s.date?'今天':t.date||'')+' '+(t.clock||'')}))
  const tasks=upcoming.slice(0,3)
  const f=space.food
  // 下一餐按当前时刻计算；首页标题旁的菜谱入口显示实际下一餐而不是固定早餐。
  const nextMeal=food.nextMeal(s,f,Date.now())
  const breakfast=nextMeal?nextMeal.title:''
  // 统一记录汇总（当天）
  // 与报告/趋势/导出共用同一口径：同一次记录按代表值计一份，旧「用餐」日志仅未被统一记录覆盖时计入。
  const milk=stats.milkTotal(records)
  const milkCount=records.some(r=>r.kind==='milk')
  const mealCount=stats.mealCount(records,space.logs||[],s.date,s.date)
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
  const nextMealRecorded=!!(nextMeal&&records.some(r=>r.kind==='meal'&&r.plan&&r.plan.key===nextMeal.key))
  const milkVal=milkCount?{value:String(Math.round(milk)),unit:'ml',recorded:true}:{value:'未记录',unit:'',recorded:false}
  const mealVal=mealCount?{value:String(mealCount),unit:'次',recorded:true}:{value:'未记录',unit:'',recorded:false}
  const sleepVal=daySleep.total>0?{hours:Math.floor(Math.round(daySleep.total)/60),minutes:Math.round(daySleep.total)%60,value:sleepLib.fmt(Math.round(daySleep.total)),unit:'',recorded:true}:{value:'未记录',unit:'',recorded:false}
  return {s:{...s,space:null,history:[]},briefAge,age,tasks,breakfast,care:s.care||null,dateLabel,options,records,timeline,
    quickActions,moreItems,
    shortcuts:options.filter(t=>t.on),loading:false,error:'',prefs,large,order:uiPrefs.order,
    sleep:{sessions:(sl.sessions||[]).length,dayTotal:Math.round(daySleep.total),dayText:daySleep.total>0?sleepLib.fmt(daySleep.total):'未记录',nightText:daySleep.night>0?sleepLib.fmt(daySleep.night):''},
    sleepActive,statMilk:milkVal,statMeals:mealVal,statSleep:sleepVal,summary:{milk:milkCount?Math.round(milk)+' ml':'未记录',meals:mealCount?mealCount+' 次':'未记录',sleepText:daySleep.total>0?sleepLib.fmt(Math.round(daySleep.total)):'未记录'},
    nextMeal,nextMealRecorded,upcoming,activities,messages,firsts,
    members:s.members.map(m=>({...m,caption:roles[m.role]}))}
}
function factory(){return {
  ...require('./share'),
  data:{demo:store.demo,s:{status:'loading'},loading:true,error:'',busy:false,prefs:{},large:false,order:ui.ORDER.slice()},
  onShow(){this.syncTab();this.reload()},
  onPullDownRefresh(){return this.reload().finally(()=>wx.stopPullDownRefresh())},
  onResize(){this.setData({topStyle:require('./layout').headerStyle()})},
  syncTab(){if(!this.data.topStyle)this.onResize();tabbar.sync(this,this.route,!!this.data.large)},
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
  growth(){wx.navigateTo({url:'/pages/growth/index?group=records'})},
  section(e){wx.switchTab({url:'/pages/'+e.currentTarget.dataset.page+'/index'})},
  family(){wx.switchTab({url:'/pages/family/index'})},
  noop(){}
}}
factory.describe=describe
module.exports=factory
