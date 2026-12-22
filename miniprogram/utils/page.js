const store=require('./store')
const tabbar=require('./tabbar')
const {roles,types}=require('./model')
const {ages}=require('./age')
function toast(title){wx.showToast({title,icon:'none'})}
function describe(s) {
  if(s.status!=='ready') return {s,loading:false,error:'',care:null,prefs:{},records:[],tasks:[],options:[],shortcuts:[],members:[],age:null,breakfast:'',dateLabel:''}
  const when=new Date(s.date+'T00:00:00Z')
  const dateLabel=(when.getUTCMonth()+1)+'月'+when.getUTCDate()+'日  星期'+'日一二三四五六'[when.getUTCDay()]
  const age=s.baby.birthday?ages(s.baby.birthday,s.baby.earlyDays,s.date):null
  const options=types.map(t=>({...t,on:s.enabled.includes(t.id)}))
  const records=s.records.map(r=>({...r,label:types.find(t=>t.id===r.kind).label,key:r.author+'-'+r.id}))
  const tasks=((s.space&&s.space.tasks)||[]).filter(t=>!t.done&&(t.pin||t.date<=s.date)).slice(0,3)
  const f=s.space&&s.space.food
  const r=f&&require('./food').catalog(f).find(v=>v.id===f.plan[s.date+'_0'])
  const breakfast=r&&!require('./food').reason(r,f,s)?r.title:''
  return {s:{...s,space:null,history:[]},age,tasks,breakfast,care:s.care||null,dateLabel,options,records,
    shortcuts:options.filter(t=>t.on),loading:false,error:'',prefs:(s.space&&s.space.prefs)||{},
    members:s.members.map(m=>({...m,caption:roles[m.role]}))}
}
function factory(){return {
  data:{demo:store.demo,s:{status:'loading'},loading:true,error:'',busy:false,prefs:{}},
  onShow(){this.syncTab();this.reload()},
  onPullDownRefresh(){this.reload().finally(()=>wx.stopPullDownRefresh())},
  syncTab(){
    const prefs=(this.data.s&&this.data.s.space&&this.data.s.space.prefs)||this.data.prefs||{}
    tabbar.sync(this,this.route,!!prefs.large)
  },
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
