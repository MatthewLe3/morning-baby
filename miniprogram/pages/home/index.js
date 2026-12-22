const common=require('../../utils/page')
const base=common()
const store=require('../../utils/store')
const outbox=require('../../utils/outbox')
const sync=require('../../utils/sync')
const records=require('../../utils/records')
const {types,day,clock}=require('../../utils/model')
function toast(title){wx.showToast({title,icon:'none',duration:2600})}
Page({
  ...base,
  data:{...base.data,editor:null,value:'',whenDate:'',whenTime:'',editingId:'',editingAuthor:'',editingDay:'',draftId:'',
    sheet:'',handoffTo:'',handoffNote:'',membersPick:[],syncItems:[],lastSync:''},
  async onShow(){
    this.syncTab()
    this.refreshSync()
    await this.reload()
    this.refreshSync()
  },
  refreshSync(){
    const items=outbox.list()
    this.setData({syncItems:items,lastSync:store.getSyncedAt()?clock(store.getSyncedAt()):''})
  },
  judge(message){
    return new Promise(resolve=>{
      if(typeof wx.showActionSheet!=='function'){resolve('');return}
      wx.showActionSheet({alertText:String(message||'').slice(0,80),itemList:[sync.JUDGE,sync.SEPARATE,sync.CANCEL],
        success:r=>resolve(['same','separate',''][r.tapIndex]||''),fail:()=>resolve('')})
    })
  },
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
      const res=await sync.record({judge:msg=>this.judge(msg)},store.send,{uid:me,child,label},op,data)
      if(res.state)this.setData(common.describe(res.state))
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
        }catch(err){toast(err.message||'撤回失败，请重试');await this.reload()}
        finally{this.setData({busy:false});this.refreshSync()}
      }})
  },
  async syncNow(){
    if(this.data.busy)return
    this.setData({busy:true})
    try{
      const res=await sync.flush(store.send,{judge:msg=>this.judge(msg)})
      if(res.state)this.setData(common.describe(res.state))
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
      const res=await sync.resolve(key,choice,store.send)
      if(res.state)this.setData(common.describe(res.state))
      if(!res.ok)toast(res.message||'处理失败')
    }finally{this.setData({busy:false});this.refreshSync()}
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
  closeSheet(){if(!this.data.busy)this.setData({sheet:'',handoffTo:'',handoffNote:''})},
  async startHandoff(){
    if(this.data.busy||!this.data.care||!this.data.care.canStart)return
    const id='ho-'+Date.now().toString(36)+'-'+Math.random().toString(36).slice(2,6)
    const ok=await this.action('handoff',{action:'start',to:this.data.handoffTo||'',note:this.data.handoffNote,id})
    if(ok)this.setData({sheet:'',handoffTo:'',handoffNote:''})
  }
})
