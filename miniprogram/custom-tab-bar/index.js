const {TABS,indexOfRoute,hasOverlay}=require('../utils/tabbar')
Component({
  properties:{
    linked:{type:String,value:'',observer(value){if(value)this.setData({selected:TABS.findIndex(t=>t.key===value)})}},
    enlarged:{type:Boolean,value:false,observer(value){this.setData({large:value})}}
  },
  data:{covered:false,selected:-1,large:false,tabs:TABS},
  lifetimes:{
    attached(){this.sync()}
  },
  pageLifetimes:{
    show(){this.sync()}
  },
  methods:{
    // 以当前实际路由为准同步唯一选中项，供冷启动、后台恢复与分享直达校正。
    sync(){
      const stack=typeof getCurrentPages==='function'?getCurrentPages():[]
      const current=stack&&stack[stack.length-1]
      const index=current?indexOfRoute(current.route):-1
      const covered=hasOverlay(current&&current.data)
      if(index>=0&&(index!==this.data.selected||!!this.data.covered!==covered))this.setData({selected:index,covered})
    },
    tap(e){
      const index=Number(e&&e.currentTarget&&e.currentTarget.dataset&&e.currentTarget.dataset.index)
      const tab=TABS[index]
      if(!tab||this.data.covered)return
      if(index===this.data.selected&&!this.data.linked){
        // 重复点击首页只回到顶部，不重置输入、播放或计时。
        if(tab.key==='home'&&typeof wx.pageScrollTo==='function')wx.pageScrollTo({scrollTop:0,duration:0})
        return
      }
      this.setData({selected:index})
      wx.switchTab({
        url:'/'+tab.page,
        fail:()=>{this.sync()}
      })
    }
  }
})
