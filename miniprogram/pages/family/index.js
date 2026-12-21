const base=require('../../utils/page')()
Page({
  ...base,
  data:{...base.data,alias:'',code:'',invite:''},
  alias(e){this.setData({alias:e.detail.value})},
  code(e){this.setData({code:e.detail.value.trim().toUpperCase()})},
  create(){this.action('create',{name:this.data.alias})},
  join(){this.action('join',{name:this.data.alias,code:this.data.code})},
  cancel(){this.action('cancel')},
  async invite(){
    if(await this.action('invite')) this.setData({invite:this.data.s.code})
  },
  copy(){wx.setClipboardData({data:this.data.invite})},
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
