const store=require('./store')
const {roles,types}=require('./model')
const {ages}=require('./age')
function toast(title){wx.showToast({title,icon:'none'})}
function describe(s) {
  if(s.status!=='ready') return {s,loading:false,error:''}
  const when=new Date(s.date+'T00:00:00Z')
  const dateLabel=(when.getUTCMonth()+1)+'月'+when.getUTCDate()+'日  星期'+'日一二三四五六'[when.getUTCDay()]
  const age=s.baby.birthday?ages(s.baby.birthday,s.baby.earlyDays,s.date):null
  const options=types.map(t=>({...t,on:s.enabled.includes(t.id)}))
  const records=s.records.map(r=>({...r,label:types.find(t=>t.id===r.kind).label,key:r.author+'-'+r.id}))
  return {s,age,dateLabel,options,records,shortcuts:options.filter(t=>t.on),loading:false,error:'',
    members:s.members.map(m=>({...m,caption:roles[m.role]}))}
}
module.exports=()=>({
  data:{demo:store.demo,s:{status:'loading'},loading:true,error:'',busy:false},
  onShow(){this.reload()},
  onPullDownRefresh(){this.reload().finally(()=>wx.stopPullDownRefresh())},
  async reload(){
    if(this.refreshing)return
    this.refreshing=true
    try{this.setData(describe(await store.send()))}
    catch(e){this.setData({loading:false,s:{status:'error'},error:e.message||'读取失败，请重试'})}
    finally{this.refreshing=false}
  },
  async action(op,data){
    if(this.data.busy)return false
    this.setData({busy:true})
    try{
      this.setData(describe(await store.send(op,{version:this.data.s.version,...data})))
      return true
    }catch(e){toast(e.message||'未保存，请重试');await this.reload();return false}
    finally{this.setData({busy:false})}
  },
  profile(){wx.navigateTo({url:'/pages/profile/index'})},
  family(){wx.switchTab({url:'/pages/family/index'})},
  noop(){}
})
