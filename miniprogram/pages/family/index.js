const base=require('../../utils/page')()
const baseReload=base.reload
Page({
  ...base,
  data:{...base.data,alias:'',code:'',invite:''},
  onLoad(options){
    const code=options&&typeof options.code==='string'?options.code.trim().toUpperCase():''
    if(/^[A-F0-9]{16}$/.test(code)){this.setData({code});this.sharedCode=true}
  },
  async onShow(){
    if(this.syncTab)this.syncTab()
    const app=typeof getApp==='function'?getApp():null
    const shared=app&&app.globalData&&app.globalData.invite
    if(shared){this.setData({code:shared});app.globalData.invite='';this.sharedCode=true}
    await this.reload()
    if(this.sharedCode){
      this.sharedCode=false
      if(this.data.s&&this.data.s.status==='new')wx.showToast({title:'已填入邀请码，请填写称呼后申请加入',icon:'none'})
    }
  },
  async reload(){
    const before=this.data.s&&this.data.s.status
    await baseReload.call(this)
    if(before==='pending'&&this.data.s&&this.data.s.status==='ready')wx.showToast({title:'已加入家庭',icon:'none'})
  },
  alias(e){this.setData({alias:e.detail.value})},
  code(e){this.setData({code:e.detail.value.trim().toUpperCase()})},
  create(){this.action('create',{name:this.data.alias})},
  join(){this.action('join',{name:this.data.alias,code:this.data.code})},
  cancel(){
    wx.showModal({title:'撤销加入申请？',content:'撤销后需要管理员重新邀请才能再次申请。',confirmText:'撤销',success:r=>{
      if(!r.confirm)return
      this.action('cancel').then(ok=>{if(ok)wx.showToast({title:'已撤销申请',icon:'none'})})
    }})
  },
  async invite(){
    if(await this.action('invite'))this.setData({invite:this.data.s.code})
  },
  copy(){if(this.data.invite)wx.setClipboardData({data:this.data.invite})},
  openGroup(e){const g=String(e.currentTarget.dataset.group||'records');if(typeof wx.navigateTo==='function')wx.navigateTo({url:'/pages/growth/index?group='+g})},
  openMembers(){if(typeof wx.navigateTo==='function')wx.navigateTo({url:'/pages/members/index'})},
  async switchChild(e){const id=e.currentTarget.dataset.id;if(!id)return;if(await this.action('selectChild',{target:id}))wx.showToast({title:'已切换宝宝',icon:'none'})},
  onShareAppMessage(){
    const code=this.data.invite
    return code?{title:'邀请你加入早安呀家庭',path:'/pages/family/index?code='+code}:{title:'早安呀~ 家庭照护',path:'/pages/home/index'}
  },
  async change(e){
    const target=e.currentTarget.dataset.id
    if(this.data.demo){
      require('../../utils/wechat').closePlayer()
      if(await this.action('switch',{target}))wx.switchTab({url:'/pages/home/index'})
      return
    }
    const pending=e.currentTarget.dataset.pending
    wx.showActionSheet({itemList:['设为照护成员','设为只读成员',pending?'拒绝申请':'移出家庭'],
      success:({tapIndex})=>{
        const role=['carer','viewer','remove'][tapIndex]
        const apply=()=>this.action('manage',{target,role})
        if(role==='remove')wx.showModal({title:pending?'拒绝这条申请？':'将该成员移出家庭？',success:r=>{if(r.confirm)apply()}})
        else apply()
      }})
  },
  toggle(e){this.action('toggle',{kind:e.currentTarget.dataset.id,on:e.detail.value})}
})
