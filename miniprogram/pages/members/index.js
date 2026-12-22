const base=require('../../utils/page')()
Page({
  ...base,
  data:{...base.data,invite:''},
  async onShow(){
    if(this.syncTab)this.syncTab()
    await this.reload()
  },
  goFamily(){if(wx.switchTab)wx.switchTab({url:'/pages/family/index'})},
  async invite(){
    if(await this.action('invite'))this.setData({invite:this.data.s.code||''})
  },
  copy(){if(this.data.invite)wx.setClipboardData({data:this.data.invite})},
  onShareAppMessage(){
    const code=this.data.invite
    return code?{title:'邀请你加入早安呀家庭',path:'/pages/family/index?code='+code}:{title:'早安呀~ 家庭照护',path:'/pages/family/index'}
  },
  change(e){
    const target=e.currentTarget.dataset.id
    if(this.data.demo){
      require('../../utils/wechat').closePlayer()
      if(this.action('switch',{target}))wx.switchTab({url:'/pages/home/index'})
      return
    }
    const pending=e.currentTarget.dataset.pending
    wx.showActionSheet({itemList:['设为照护成员','设为只读成员',pending?'拒绝申请':'移出家庭'],success:({tapIndex})=>{
      const role=['carer','viewer','remove'][tapIndex]
      const apply=()=>this.action('manage',{target,role})
      if(role==='remove')wx.showModal({title:pending?'拒绝这条申请？':'将该成员移出家庭？',success:r=>{if(r.confirm)apply()}})
      else apply()
    }})
  }
})
