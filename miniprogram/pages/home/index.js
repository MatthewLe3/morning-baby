const common=require('../../utils/page')
const base=common()
const {setOverlay,panelState,panelEvents}=require('../../utils/tabbar')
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
  ...panelEvents,
  data:{...base.data,...panelState,editor:null,value:'',recordError:'',whenDate:'',whenTime:'',editingId:'',editingAuthor:'',editingDay:'',draftId:'',
    sheet:'',handoffTo:'',handoffNote:'',membersPick:[],syncItems:[],lastSync:'',playing:null,memory:null,memoriesOn:true,syncError:'',hasConflict:false,pendingSave:false,storageNote:'',legacyCount:0,legacyStored:false,legacyError:'',
    sleepTickText:'',sleepFix:null,first:null,mediaBusy:false,sleepCompact:false,showAllRecords:false,sleepAdd:null,moreTime:''},
  onLoad(){this.io=ioFor(this)},
  layerBack(){if(this.data.editor)this.close();else if(this.data.sheet)this.closeSheet()},
  onResize(){base.onResize.call(this);this.resizePanel()},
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
  // 顶部宝宝名：多宝宝时可切换，否则进入宝宝档案。
  async openBaby(){
    const s=this.data.s
    if(!s||s.status!=='ready')return
    const kids=Array.isArray(s.children)?s.children:[]
    if(kids.length<=1||typeof wx.showActionSheet!=='function'){this.profile();return}
    wx.showActionSheet({itemList:kids.map(k=>k.name+' · 切换').concat(['宝宝档案']),success:async r=>{
      if(r.tapIndex===kids.length){this.profile();return}
      const target=kids[r.tapIndex]
      if(!target)return
      const ok=await this.action('selectChild',{target:target.id})
      if(ok){this.syncSleepTimer();await this.loadMemory(true)}
    },fail:()=>{}})
  },
  openCare(){
    const c=this.data.care
    if(!c)return
    setOverlay(this,{sheet:'handoff',handoffTo:'',handoffNote:'',membersPick:c.canStart?this.data.s.members.filter(m=>m.id!==this.data.s.me&&m.role!=='viewer').map(m=>({...m,caption:m.role==='admin'?'管理员':'照护成员'})):[]})
  },
  openMore(){
    if(this.data.s.role==='viewer')return
    setOverlay(this,{sheet:'more',moreTime:clock(Date.now())})
  },
  moreTap(e){
    const key=String(e.currentTarget.dataset.key||'')
    if(!key)return
    if(key==='type:sleep'){this.openSleepAdd()}
    else if(key.startsWith('type:')){const kind=key.slice(5);this.start({currentTarget:{dataset:{kind}}})}
    else if(key==='first'){this.openFirst()}
    else if(key==='settings'){setOverlay(this,{sheet:''});this.gotoSettings()}
  },
  gotoSettings(){
    if(typeof wx.navigateTo==='function')wx.navigateTo({url:'/pages/growth/index?group=display',fail:()=>{if(wx.switchTab)wx.switchTab({url:'/pages/family/index'})}})
  },
  openSleepAdd(){
    if(!this.data.s||this.data.s.role==='viewer')return
    const now=Date.now(),start=now-30*60000
    setOverlay(this,{sheet:'sleepAdd',sleepAdd:{startDate:day(start),startTime:clock(start),endDate:day(now),endTime:clock(now)}})
  },
  sleepAddField(e){const k=e.currentTarget.dataset.k;this.setData({['sleepAdd.'+k]:e.detail.value})},
  async saveSleepAdd(){
    const a=this.data.sleepAdd
    if(!a||this.data.busy)return
    const start=records.timeOf(a.startDate,a.startTime),end=records.timeOf(a.endDate,a.endTime)
    if(!Number.isFinite(start)||!Number.isFinite(end)){toast('请选择起止日期和时间');return}
    const v=sleepLib.ensure(this.rawSpace('sleep',sleepLib.fresh()))
    try{
      sleepLib.backfill(v,this.who(),start,end,Date.now())
      const ok=await this.action('saveSpace',{key:'sleep',value:v})
      if(ok){setOverlay(this,{sheet:'',sleepAdd:null});toast('已补记睡眠')}
    }catch(e){toast(e.message||'无法补记睡眠')}
  },
  openSleepMenu(){if(!this.data.sleepActive)return;setOverlay(this,{sheet:'sleepMenu'})},
  wakeFromMenu(){setOverlay(this,{sheet:''});this.addWake()},
  fixFromMenu(){const id=this.data.sleepActive&&this.data.sleepActive.id;setOverlay(this,{sheet:''});if(id)this.openSleepFix({currentTarget:{dataset:{id}}})},
  openTasks(){if(this.data.upcoming.length)setOverlay(this,{sheet:'tasks'})},
  toggleTimeline(){this.setData({showAllRecords:!this.data.showAllRecords})},
  closeAndTimeline(){setOverlay(this,{sheet:'',showAllRecords:true})},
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
    const cap=outbox.capability()
    const info=s&&s.me&&s.status==='ready'?outbox.legacyInfo():{count:0,stored:false,error:''}
    this.setData({syncItems:items,hasConflict:items.some(x=>x.status==='conflict'),lastSync:store.getSyncedAt()?clock(store.getSyncedAt()):'',pendingSave:!!(info.count||info.stored),storageNote:cap.message,legacyCount:info.count,legacyStored:info.stored,legacyError:info.error})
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
    const cap=outbox.capability()
    if(on){
      // 运行环境不满足安全持久化要求：禁止新写入，不能把落盘失败显示为已保存。
      ui.setPending(s.me,false)
      this.setData({pendingSave:false})
      toast(cap.message+'；当前设备不支持安全的本机暂存，仅本次打开期间保留，未保存到本机')
      this.refreshSync()
      return
    }
    const info=outbox.legacyInfo()
    if(info.count||info.stored){
      const ok=await new Promise(resolve=>wx.showModal({title:'清理本机旧暂存副本？',content:'关闭将清理当前成员与宝宝在本机的旧版暂存副本'+(info.count?'（'+info.count+' 条）':'')+'；当前内存里的未同步记录会保留，但退出小程序后仍可能丢失。',confirmText:'清理并关闭',cancelText:'先保留',success:r=>resolve(!!r.confirm),fail:()=>resolve(false)}))
      if(!ok){this.setData({pendingSave:true});return}
      outbox.clearLegacyScope()
      ui.setPending(s.me,false)
      this.setData({pendingSave:false})
      toast('已清理本机旧副本；当前内存未同步记录仍保留，退出可能丢失')
    }else{
      ui.setPending(s.me,false)
      toast(cap.message)
    }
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
    if(this.data.s.role==='viewer'||this.data.busy)return
    const editor=types.find(t=>t.id===e.currentTarget.dataset.kind)
    if(!editor)return
    const now=Date.now()
    this.draftId='rec-'+now.toString(36)+'-'+Math.random().toString(36).slice(2,8)
    setOverlay(this,{sheet:'',editor,value:'',recordError:'',whenDate:day(now),whenTime:clock(now),editingId:'',editingAuthor:'',editingDay:'',draftId:this.draftId})
  },
  edit(e){
    const r=this.data.records[e.currentTarget.dataset.index]
    if(!r||!r.canEdit||this.data.busy)return
    const editor=types.find(t=>t.id===r.kind)
    setOverlay(this,{editor,recordError:'',value:r.kind==='milk'?String(r.value).replace(/ ml$/,''):r.value,
      whenDate:r.day,whenTime:clock(r.time),editingId:r.id,editingAuthor:r.author,editingDay:r.day})
  },
  input(e){if(this.data.editor&&!this.data.busy)this.setData({value:e.detail.value,recordError:''})},
  confirmRecord(e){
    if(typeof e.detail.value==='string')this.input(e)
    return this.save()
  },
  whenDate(e){this.setData({whenDate:e.detail.value,recordError:''})},
  whenTime(e){this.setData({whenTime:e.detail.value,recordError:''})},
  close(){if(!this.data.busy)setOverlay(this,{editor:null,value:'',recordError:'',editingId:'',editingAuthor:'',editingDay:''})},
  async save(){
    const {editor,value,whenDate,whenTime,editingId,editingAuthor,editingDay,draftId,busy}=this.data
    if(busy||!editor)return
    const invalid=recordError=>this.setData({recordError})
    if(!String(value).trim())return invalid('请先填写'+(editor.id==='play'?'陪伴':editor.label)+'内容')
    const at=records.timeOf(whenDate,whenTime)
    if(!Number.isFinite(at))return invalid('请选择发生日期和时间')
    if(at>Date.now()+60000)return invalid('发生时间不能晚于现在')
    if(Date.now()-at>records.BACKFILL)return invalid('只能补记近 62 天内的记录')
    const editing=!!editingId
    const data=editing?{id:editingId,author:editingAuthor,date:editingDay,value,at}:{id:draftId,kind:editor.id,value,at}
    const ok=await this.submit(editing?'edit':'add',data,editor.label+'记录')
    if(ok)this.close()
  },
  async submit(op,data,label){
    if(this.data.busy)return false
    const {me,child}=this.data.s
    this.setData({busy:true,recordError:''})
    try{
      if(typeof wx.hideKeyboard==='function')wx.hideKeyboard()
      const res=await sync.record({judge:msg=>this.judge(msg),chooseValue:(a,b)=>this.chooseValue(a,b)},store.send,{uid:me,child,label},op,data)
      if(res.state)this.setData(common.describe(res.state))
      this.syncSleepTimer()
      if(res.ok||res.queued){
        toast(res.queued?'已加入待同步，联网后请重试':op==='edit'?'已保存修改':'已保存记录')
        return true
      }
      if(!res.cancel)this.setData({recordError:res.message||'保存失败，请重试'})
      return false
    }catch(err){
      this.setData({recordError:err.message||'保存失败，请重试'})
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
      if(this.data.sleepTickText||this.data.sleepCompact)this.setData({sleepTickText:'',sleepMinutes:0,sleepCompact:false})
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
    const compact=mins>=300
    if(this.data.sleepTickText!==sleepLib.fmt(mins)||!!this.data.sleepCompact!==compact)this.setData({sleepTickText:sleepLib.fmt(mins),sleepMinutes:mins,sleepCompact:compact})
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
    setOverlay(this,{sheet:'sleep',sleepFix:{id,active,startDate:day(target.start),startTime:clock(target.start),endDate:day(end),endTime:clock(end),edits:(target.edits||[]).length}})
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
      if(ok){toast('已修正睡眠时间');setOverlay(this,{sheet:'',sleepFix:null});this.startTick()}
    }catch(e){toast(e.message||'无法修正，请检查时间')}
  },
  // —— 第一次（成长树、纪念册与周报共用同一份数据）——
  openFirst(){
    if(this.data.s.role==='viewer')return
    setOverlay(this,{sheet:'first',first:{title:'',date:this.data.s.date,note:'',media:null}})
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
    if(busy||this.data.mediaBusy||!first)return
    if(!first.title.trim()||!first.date){toast('请填写第一次的内容和日期');return}
    if(first.date>this.data.s.date){toast('日期不能晚于今天');return}
    const list=this.rawSpace('firsts',[])
    const now=Date.now()
    list.unshift({id:'ft-'+now.toString(36)+'-'+Math.random().toString(36).slice(2,6),title:first.title.trim().slice(0,40),date:first.date,note:String(first.note||'').trim().slice(0,200),media:first.media||undefined,by:this.data.s.name,createdAt:now})
    const ok=await this.action('saveSpace',{key:'firsts',value:list})
    if(ok){toast('已记下第一次');setOverlay(this,{sheet:'',first:null})}
  },
  // —— 每位成员自己的首页模块顺序与长辈模式 ——
  openSort(){setOverlay(this,{sheet:'sort'})},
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
    this.resizePanel()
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
    setOverlay(this,{sheet:'handoff',membersPick,handoffTo:'',handoffNote:''})
  },
  openSlip(){
    if(!this.data.care)return
    setOverlay(this,{sheet:'handoff',membersPick:[],handoffTo:'',handoffNote:''})
  },
  pickTo(e){
    const id=e.currentTarget.dataset.id||''
    this.setData({handoffTo:this.data.handoffTo===id?'':id})
  },
  note(e){this.setData({handoffNote:e.detail.value})},
  closeSheet(){if(!this.data.busy&&!this.data.mediaBusy)setOverlay(this,{sheet:'',handoffTo:'',handoffNote:'',sleepFix:null,first:null,sleepAdd:null})},
  async startHandoff(){
    if(this.data.busy||!this.data.care||!this.data.care.canStart)return
    const id='ho-'+Date.now().toString(36)+'-'+Math.random().toString(36).slice(2,6)
    const ok=await this.action('handoff',{action:'start',to:this.data.handoffTo||'',note:this.data.handoffNote,id})
    if(ok)setOverlay(this,{sheet:'',handoffTo:'',handoffNote:''})
  }
})
