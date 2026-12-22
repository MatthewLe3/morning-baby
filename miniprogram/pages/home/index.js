const common=require('../../utils/page')
const base=common()
const store=require('../../utils/store')
const outbox=require('../../utils/outbox')
const sync=require('../../utils/sync')
const records=require('../../utils/records')
const sleepLib=require('../../utils/sleep')
const ui=require('../../utils/ui')
const memories=require('../../utils/memories')
const {ages}=require('../../utils/age')
const wechat=require('../../utils/wechat')
const {ioFor}=wechat
const {types,day,clock}=require('../../utils/model')
function toast(title){wx.showToast({title,icon:'none',duration:2600})}
const clone=v=>JSON.parse(JSON.stringify(v))
// 身份失效或撤权类错误需要清除家庭资料并回到主状态；其余非必需读取失败只忽略回忆模块。
function authFailure(e){
  const msg=String((e&&e.message)||'')
  return /请先创建或加入家庭|请重新加入家庭|还没有家庭访问权限|请用微信打开|请等待管理员批准/.test(msg)
}
Page({
  ...base,
  data:{...base.data,editor:null,value:'',whenDate:'',whenTime:'',editingId:'',editingAuthor:'',editingDay:'',draftId:'',
    sheet:'',handoffTo:'',handoffNote:'',membersPick:[],syncItems:[],lastSync:'',playing:null,memory:null,memoriesOn:true,syncError:'',hasConflict:false,pendingSave:false,
    sleepTickText:'',sleepFix:null,first:null,mediaBusy:false},
  onLoad(){this.io=ioFor(this)},
  async onShow(){
    this.isVisible=true
    this.syncTab()
    this.refreshSync()
    await this.reload()
    this.refreshSync()
    this.refreshPlayer()
    this.startTick()
    await this.loadMemory()
    this.startReconcile()
  },
  // 一年前的今天：只在存在真实往年记录时显示；隐藏/关闭只记本机偏好，不删除历史。
  async loadMemory(force){
    const s=this.data.s
    if(!s||s.status!=='ready'){this.setData({memory:null});return}
    const pref=ui.memoryPrefs(s.me)
    this.setData({memoriesOn:!pref.off})
    if(pref.off){this.setData({memory:null});return}
    const past=memories.pastDate(s.date)
    if(!past){this.setData({memory:null});return}
    // 出生日期之前的往年同日没有可回忆的记录，直接跳过，避免无效请求打破主页面状态。
    const birthday=s.baby&&typeof s.baby.birthday==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(s.baby.birthday)?s.baby.birthday:''
    if(birthday&&past<birthday){this.setData({memory:null});return}
    const st=store.getState()
    let res=st
    if(force||!st||!st.archive||st.archive.exact!==past){
      try{res=await store.query('history',{date:past})}
      catch(e){
        this.setData({memory:null})
        // 撤权/身份失效时立即刷新主状态清除家庭资料；网络或业务失败不破坏主页面。
        if(authFailure(e))await this.reload()
        return
      }
    }
    const d=(res.archive&&res.archive.days||[]).find(x=>x.date===past)
    const recs=memories.visible(d?d.records:[],past,pref.hidden)
    if(!recs.length){this.setData({memory:null});return}
    let age=null
    try{if(s.baby.birthday)age=ages(s.baby.birthday,s.baby.earlyDays,past)}catch(e){}
    this.setData({memory:{date:past,age,items:recs.map(r=>({id:r.id,kindLabel:(types.find(t=>t.id===r.kind)||{label:r.kind}).label,value:r.value,stamp:r.stamp||'',by:r.by||''}))}})
  },
  closeMemories(){ui.setMemories(this.data.s.me,{off:true});this.setData({memory:null,memoriesOn:false})},
  hideMemory(e){
    const id=e.currentTarget.dataset.id,m=this.data.memory
    if(!m||!id)return
    ui.hideMemory(this.data.s.me,memories.key(m.date,id))
    const items=m.items.filter(x=>x.id!==id)
    this.setData({memory:items.length?{...m,items}:null})
  },
  async toggleMemories(e){
    const on=!!e.detail.value
    ui.setMemories(this.data.s.me,{off:!on})
    this.setData({memoriesOn:on,memory:on?this.data.memory:null})
    if(on)await this.loadMemory(true)
  },
  refreshPlayer(){const st=wechat.playerState();this.setData({playing:st&&st.active?{title:st.active.title,playing:!!st.playing}:null})},
  async togglePlaying(){wechat.playerAction('toggle');this.refreshPlayer()},
  async nextPlaying(){wechat.playerAction('next');this.refreshPlayer()},
  // 首页刷新（含下拉刷新）：同步状态、待同步提示与睡眠计时；不覆盖编辑中表单由 base.reload 的请求顺序保证。
  async reload(){
    await base.reload.call(this)
    this.refreshSync()
    this.syncSleepTimer()
  },
  onHide(){this.isVisible=false;this.stopTick();this.stopReconcile()},
  onUnload(){this.isVisible=false;this.stopTick();this.stopReconcile()},
  who(){const s=this.data.s;return {id:s.me,name:s.name,role:s.role}},
  rawSpace(key,def){
    const st=store.getState()
    return st&&st.space&&st.space[key]!==undefined?clone(st.space[key]):clone(def)
  },
  refreshSync(){
    const items=outbox.list()
    const s=this.data.s
    const pendingSave=s&&s.me&&s.status==='ready'?ui.pendingPref(s.me):false
    this.setData({syncItems:items,hasConflict:items.some(x=>x.status==='conflict'),lastSync:store.getSyncedAt()?clock(store.getSyncedAt()):'',pendingSave})
  },
  // 前台数据核对：仅在页面可见、空闲且没有编辑/弹层时每 20 秒静默核对一次；后台停止，回前台由 onShow 立即刷新。
  startReconcile(){this.stopReconcile();this.reconTimer=setInterval(()=>{if(this.isVisible!==false)this.reconcile()},20000)},
  stopReconcile(){if(this.reconTimer){clearInterval(this.reconTimer);this.reconTimer=null}},
  async reconcile(){
    if(this.reconciling){return false}
    const s=this.data.s
    if(!s||s.status!=='ready')return false
    if(this.data.busy||this.data.editor||this.data.sheet||this.data.mediaBusy)return false
    const sigOf=d=>JSON.stringify({c:d.care&&d.care.caregiver&&d.care.caregiver.id,p:d.care&&d.care.pending&&d.care.pending.id,v:d.s.version,k:d.s.child,n:d.records.length,first:d.records[0]&&d.records[0].id})
    const before=sigOf(this.data)
    this.reconciling=true
    try{
      const st=await store.send('read',{slip:true})
      // 请求期间若已打开编辑表单或弹层，丢弃本次结果，避免覆盖输入。
      if(this.data.busy||this.data.editor||this.data.sheet||this.data.mediaBusy)return false
      const desc=common.describe(st)
      this.setData({...desc,syncError:''})
      this.syncTab();this.refreshSync();this.refreshPlayer();this.syncSleepTimer()
      if(before!==sigOf(this.data))toast('已更新家人的最新内容')
      if(this.data.memory)await this.loadMemory(true)
      return true
    }catch(e){
      // 身份失效/撤权时 store 已清除就绪状态：立即刷新页面清空家庭资料，不保留旧宝宝内容。
      const cur=store.getState()
      if(!cur||cur.status!=='ready'){try{await this.reload()}catch(err){}return false}
      this.setData({syncError:(e&&e.message)||'暂时无法核对，显示上次同步内容'})
      return false
    }finally{this.reconciling=false}
  },
  async togglePending(e){
    const on=!!e.detail.value
    const s=this.data.s
    if(!s||s.status!=='ready')return
    ui.setPending(s.me,on)
    outbox.configure({uid:s.me,child:s.child,persist:on})
    this.setData({pendingSave:on})
    toast(on?'已开启本机暂存：同步成功后自动清理':'已关闭本机暂存：待同步仅留在内存，退出小程序可能丢失')
    this.refreshSync()
  },
  judge(message){
    return new Promise(resolve=>{
      if(typeof wx.showActionSheet!=='function'){resolve('');return}
      wx.showActionSheet({alertText:String(message||'发现相似记录').slice(0,40),itemList:[sync.JUDGE,sync.SEPARATE,sync.CANCEL],
        success:r=>resolve(['same','separate',''][r.tapIndex]||''),fail:()=>resolve('')})
    })
  },
  chooseValue(existing,current){
    return new Promise(resolve=>{
      if(typeof wx.showActionSheet!=='function'){resolve('');return}
      wx.showActionSheet({alertText:'两次奶量不同，请选择以哪次为准',itemList:['已有：'+String(existing==null?'':existing),'本次：'+String(current==null?'':current)],
        success:r=>resolve(r.tapIndex===0?'match':r.tapIndex===1?'new':''),fail:()=>resolve('')})
    })
  },
  // —— 快速记录（含补记、修改、相似提醒与待同步）——
  start(e){
    if(this.data.s.role==='viewer')return
    const editor=types.find(t=>t.id===e.currentTarget.dataset.kind)
    const now=Date.now()
    this.draftId='rec-'+now.toString(36)+'-'+Math.random().toString(36).slice(2,8)
    this.setData({editor,value:'',whenDate:day(now),whenTime:clock(now),editingId:'',editingAuthor:'',editingDay:'',draftId:this.draftId})
  },
  edit(e){
    const r=this.data.records[e.currentTarget.dataset.index]
    if(!r||!r.canEdit||this.data.busy)return
    const editor=types.find(t=>t.id===r.kind)
    this.setData({editor,value:r.kind==='milk'?String(r.value).replace(/ ml$/,''):r.value,
      whenDate:r.day,whenTime:clock(r.time),editingId:r.id,editingAuthor:r.author,editingDay:r.day})
  },
  input(e){this.setData({value:e.detail.value})},
  whenDate(e){this.setData({whenDate:e.detail.value})},
  whenTime(e){this.setData({whenTime:e.detail.value})},
  close(){if(!this.data.busy)this.setData({editor:null,value:'',editingId:'',editingAuthor:'',editingDay:''})},
  async save(){
    const {editor,value,whenDate,whenTime,editingId,editingAuthor,editingDay,draftId,busy}=this.data
    if(busy||!editor||!String(value).trim())return
    const at=records.timeOf(whenDate,whenTime)
    if(!Number.isFinite(at)){toast('请选择发生日期和时间');return}
    if(at>Date.now()+60000){toast('发生时间不能晚于现在');return}
    if(Date.now()-at>records.BACKFILL){toast('只能补记近 62 天内的记录');return}
    const editing=!!editingId
    const data=editing?{id:editingId,author:editingAuthor,date:editingDay,value,at}:{id:draftId,kind:editor.id,value,at}
    const ok=await this.submit(editing?'edit':'add',data,editor.label+'记录')
    if(ok)this.close()
  },
  async submit(op,data,label){
    if(this.data.busy)return false
    const {me,child}=this.data.s
    this.setData({busy:true})
    try{
      const res=await sync.record({judge:msg=>this.judge(msg),chooseValue:(a,b)=>this.chooseValue(a,b)},store.send,{uid:me,child,label},op,data)
      if(res.state)this.setData(common.describe(res.state))
      this.syncSleepTimer()
      if(res.ok||res.queued)return true
      if(!res.cancel)toast(res.message)
      return false
    }finally{this.setData({busy:false});this.refreshSync()}
  },
  async undo(e){
    const r=this.data.records[e.currentTarget.dataset.index]
    if(!r||!r.canUndo||this.data.busy)return
    wx.showModal({title:'撤回这条记录？',content:r.label+' · '+r.value,confirmText:'撤回',
      success:async res=>{
        if(!res.confirm)return
        this.setData({busy:true})
        try{
          const next=await store.send('undo',{id:r.id,author:r.author,date:r.day})
          this.setData(common.describe(next))
          this.syncSleepTimer()
        }catch(err){toast(err.message||'撤回失败，请重试');await this.reload()}
        finally{this.setData({busy:false});this.refreshSync()}
      }})
  },
  async syncNow(){
    if(this.data.busy)return
    this.setData({busy:true})
    try{
      const res=await sync.flush(store.send,{judge:msg=>this.judge(msg),chooseValue:(a,b)=>this.chooseValue(a,b)})
      if(res.state)this.setData(common.describe(res.state))
      this.syncSleepTimer()
      if(res.error)toast(res.error)
      else if(res.ok)toast('已同步 '+res.ok+' 条')
      else if(!res.empty)toast('仍有待核对的记录')
    }finally{this.setData({busy:false});this.refreshSync()}
  },
  async itemAction(e){
    const {key,action,choice}=e.currentTarget.dataset
    if(this.data.busy)return
    if(action==='drop'){outbox.dismiss(key);this.refreshSync();return}
    if(!choice)return
    this.setData({busy:true})
    try{
      const res=await sync.resolve(key,choice,store.send,{judge:msg=>this.judge(msg),chooseValue:(a,b)=>this.chooseValue(a,b)})
      if(res.state)this.setData(common.describe(res.state))
      this.syncSleepTimer()
      if(!res.ok)toast(res.message||'处理失败')
    }finally{this.setData({busy:false});this.refreshSync()}
  },
  // —— 一键入睡 / 醒来 / 夜醒 / 修正时间（不同照护人可接力）——
  // 睡眠计时由当前 sleepActive 派生：远端入睡/改开始时间/醒来、前后台、下拉刷新与切换宝宝后统一对齐；
  // 同一段睡眠不重复创建定时器，切换或结束后清理旧文字与定时器。
  startTick(){this.syncSleepTimer()},
  syncSleepTimer(){
    const a=this.data.sleepActive
    if(!a){
      this.stopTick();this.tickId=''
      if(this.data.sleepTickText)this.setData({sleepTickText:''})
      return
    }
    if(this.timer&&this.tickId===a.id){this.syncTick();return}
    this.stopTick()
    this.tickId=a.id
    this.syncTick()
    this.timer=setInterval(()=>this.syncTick(),1000)
  },
  stopTick(){if(this.timer){clearInterval(this.timer);this.timer=null}},
  syncTick(){
    const a=this.data.sleepActive
    if(!a)return
    const mins=Math.floor(Math.max(0,Date.now()-a.start)/60000)
    if(this.data.sleepTickText!==sleepLib.fmt(mins))this.setData({sleepTickText:sleepLib.fmt(mins)})
  },
  async toggleSleep(){
    if(this.data.busy||this.data.s.role==='viewer')return
    const v=sleepLib.ensure(this.rawSpace('sleep',sleepLib.fresh()))
    const who=this.who()
    try{
      if(!v.active){sleepLib.start(v,who,Date.now());await this.saveSleep(v,'已开始记录睡眠')}
      else{sleepLib.wake(v,who,Date.now());await this.saveSleep(v,'已记录醒来')}
    }catch(e){toast(e.message||'未保存，请重试')}
  },
  async saveSleep(value,msg){
    const ok=await this.action('saveSpace',{key:'sleep',value})
    if(ok){toast(msg);this.startTick()}
  },
  async addWake(){
    if(this.data.busy||this.data.s.role==='viewer')return
    const v=sleepLib.ensure(this.rawSpace('sleep',sleepLib.fresh()))
    try{sleepLib.addWake(v,this.who(),Date.now(),'');await this.saveSleep(v,'已记录夜醒')}
    catch(e){toast(e.message||'未保存，请重试')}
  },
  openSleepFix(e){
    if(this.data.s.role==='viewer')return
    const id=e.currentTarget.dataset.id
    const v=sleepLib.ensure(this.rawSpace('sleep',sleepLib.fresh()))
    const target=v.active&&v.active.id===id?v.active:v.sessions.find(x=>x.id===id)
    if(!target)return
    const active=!target.end
    const end=active?Date.now():target.end
    this.setData({sheet:'sleep',sleepFix:{id,active,startDate:day(target.start),startTime:clock(target.start),endDate:day(end),endTime:clock(end),edits:(target.edits||[]).length}})
  },
  fixDate(e){const k=e.currentTarget.dataset.k;this.setData({['sleepFix.'+k]:e.detail.value})},
  async saveSleepFix(){
    const {sleepFix,busy}=this.data
    if(busy||!sleepFix)return
    const start=records.timeOf(sleepFix.startDate,sleepFix.startTime)
    const end=sleepFix.active?undefined:records.timeOf(sleepFix.endDate,sleepFix.endTime)
    if(!Number.isFinite(start)||(!sleepFix.active&&!Number.isFinite(end))){toast('请选择起止日期和时间');return}
    const v=sleepLib.ensure(this.rawSpace('sleep',sleepLib.fresh()))
    try{
      sleepLib.correct(v,this.who(),{id:sleepFix.id,start,end},Date.now())
      const ok=await this.action('saveSpace',{key:'sleep',value:v})
      if(ok){toast('已修正睡眠时间');this.setData({sheet:'',sleepFix:null});this.startTick()}
    }catch(e){toast(e.message||'无法修正，请检查时间')}
  },
  // —— 第一次（成长树、纪念册与周报共用同一份数据）——
  openFirst(){
    if(this.data.s.role==='viewer')return
    this.setData({sheet:'first',first:{title:'',date:this.data.s.date,note:'',media:null}})
  },
  firstField(e){const k=e.currentTarget.dataset.k;this.setData({['first.'+k]:e.detail.value})},
  async firstMedia(e){
    if(this.data.busy||this.data.mediaBusy||!this.data.first)return
    const type=e.currentTarget.dataset.type
    const file=await this.io.pick(type)
    if(!file)return
    if(file.size>20971520){toast('单个文件上限 20 MB');return}
    this.setData({mediaBusy:true})
    try{
      const asset=await this.io.persist(file)
      this.setData({'first.media':asset})
    }catch(err){toast(err.message||'媒体上传失败，请重试')}
    finally{this.setData({mediaBusy:false})}
  },
  clearFirstMedia(){this.setData({'first.media':null})},
  async saveFirst(){
    const {first,busy}=this.data
    if(busy||!first)return
    if(!first.title.trim()||!first.date){toast('请填写第一次的内容和日期');return}
    if(first.date>this.data.s.date){toast('日期不能晚于今天');return}
    const list=this.rawSpace('firsts',[])
    const now=Date.now()
    list.unshift({id:'ft-'+now.toString(36)+'-'+Math.random().toString(36).slice(2,6),title:first.title.trim().slice(0,40),date:first.date,note:String(first.note||'').trim().slice(0,200),media:first.media||undefined,by:this.data.s.name,createdAt:now})
    const ok=await this.action('saveSpace',{key:'firsts',value:list})
    if(ok){toast('已记下第一次');this.setData({sheet:'',first:null})}
  },
  // —— 每位成员自己的首页模块顺序与长辈模式 ——
  openSort(){this.setData({sheet:'sort'})},
  moveModule(e){
    const {key,dir}=e.currentTarget.dataset
    const order=ui.move(this.data.order,key,Number(dir))
    ui.save(this.data.s.me,{order})
    this.setData({order})
  },
  toggleLarge(){
    const large=!this.data.large
    ui.save(this.data.s.me,{large})
    this.setData({large})
    this.syncTab()
  },
  // —— 今天谁陪我：照护人、交接与交接单 ——
  async claimCare(){if(!this.data.busy)await this.action('handoff',{action:'claim'})},
  async acceptHandoff(){if(!this.data.busy)await this.action('handoff',{action:'accept'})},
  async cancelHandoff(){if(!this.data.busy)await this.action('handoff',{action:'cancel'})},
  openHandoff(){
    const {s,care}=this.data
    if(!care||!care.canStart)return
    const membersPick=s.members.filter(m=>m.id!==s.me&&m.role!=='viewer').map(m=>({...m,caption:m.role==='admin'?'管理员':'照护成员'}))
    this.setData({sheet:'handoff',membersPick,handoffTo:'',handoffNote:''})
  },
  openSlip(){
    if(!this.data.care)return
    this.setData({sheet:'handoff',membersPick:[],handoffTo:'',handoffNote:''})
  },
  pickTo(e){
    const id=e.currentTarget.dataset.id||''
    this.setData({handoffTo:this.data.handoffTo===id?'':id})
  },
  note(e){this.setData({handoffNote:e.detail.value})},
  closeSheet(){if(!this.data.busy&&!this.data.mediaBusy)this.setData({sheet:'',handoffTo:'',handoffNote:'',sleepFix:null,first:null})},
  async startHandoff(){
    if(this.data.busy||!this.data.care||!this.data.care.canStart)return
    const id='ho-'+Date.now().toString(36)+'-'+Math.random().toString(36).slice(2,6)
    const ok=await this.action('handoff',{action:'start',to:this.data.handoffTo||'',note:this.data.handoffNote,id})
    if(ok)this.setData({sheet:'',handoffTo:'',handoffNote:''})
  }
})
