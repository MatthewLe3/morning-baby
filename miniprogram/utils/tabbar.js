// 五栏自定义底栏的唯一配置来源：路由决定选中态，不依赖首次默认值或旧下标。
const TABS=[
  {key:'eat',page:'pages/eat/index',label:'吃饭'},
  {key:'play',page:'pages/play/index',label:'陪伴'},
  {key:'home',page:'pages/home/index',label:'今天'},
  {key:'music',page:'pages/music/index',label:'听听'},
  {key:'family',page:'pages/family/index',label:'我家'}
]
function indexOfRoute(route){
  const clean=String(route||'').split('?')[0].replace(/^\//,'')
  return TABS.findIndex(t=>t.page===clean)
}
function indexOfPage(page){
  const clean=String(page||'').split('?')[0].replace(/^\//,'')
  return TABS.findIndex(t=>t.key===clean||t.page===clean)
}
// 页面在 onShow / 数据刷新后调用；非底栏页面返回 -1 且不修改选中态。
function hasOverlay(d){
  return !!(d&&(d.editor||d.sheet||d.recording||(d.fields&&d.fields.length)))
}
// 让自定义底栏自己卸载视图。原生容器的层叠顺序不依赖页面的 z-index。
function setOverlay(page,patch){
  const hidden=hasOverlay({...page.data,...patch})
  const bar=typeof page.getTabBar==='function'&&page.getTabBar()
  if(bar&&bar.setData&&!!(bar.data&&bar.data.covered)!==hidden)bar.setData({covered:hidden})
  let panelTop=0
  if(hidden&&page.data.isRoot!==false){
    try{panelTop=wx.getMenuButtonBoundingClientRect().bottom+6}catch(_){}
    if(!panelTop)panelTop=78
  }
  layoutPanel(page,{...panelState,panelTop,...patch})
}
// 弹层切换时重置键盘占位和滚动锚点，避免上一个表单的高度影响下一张面板。
const panelState={keyboardHeight:0,panelTarget:'',panelHeight:0}
// scroll-view 的百分比高度在自动收缩的 flex 面板内不可靠。只在内容超高时
// 指定正文实际可用的像素高度，短表单仍随内容自然增高。
function layoutPanel(page,patch,target=''){
  const revision=page.panelRevision=(page.panelRevision||0)+1
  page.setData({...patch,panelHeight:0,panelTarget:''},()=>{
    if(revision!==page.panelRevision||!hasOverlay(page.data)||page.data.recording)return
    if(typeof wx==='undefined'||!wx.createSelectorQuery)return
    // 表单直接挂在页面下。使用页面作用域，避免把 Page 当作自定义组件查询。
    const query=wx.createSelectorQuery()
    query.select('.scroll-clip').boundingClientRect()
    query.select('.panel-scroll').boundingClientRect()
    query.exec(([clip,body])=>{
      if(revision!==page.panelRevision||!clip||!body)return
      const focus=()=>{
        if(target&&revision===page.panelRevision)page.setData({panelTarget:target})
      }
      if(body.height>clip.height&&clip.height>0)page.setData({panelHeight:Math.floor(clip.height)},focus)
      else focus()
    })
  })
}
const panelEvents={
  resizePanel(){
    if(hasOverlay(this.data))layoutPanel(this,{},this.data.panelTarget)
  },
  panelKeyboard(e){
    if(!hasOverlay(this.data))return
    const height=Number(e.detail.height)
    const target=e.currentTarget.dataset.target||''
    if(Number.isFinite(height)&&height>=0&&height!==this.data.keyboardHeight){
      // 先等键盘占位完成布局，再定位输入框，否则滚动距离仍按原高度计算。
      layoutPanel(this,{keyboardHeight:height},height>0?target:'')
    }else if(target&&target!==this.data.panelTarget)this.setData({panelTarget:target})
  },
  panelBlur(){
    if(this.data.keyboardHeight||this.data.panelTarget)layoutPanel(this,panelState)
  }
}
function sync(page,route,large){
  if(!page||typeof page.getTabBar!=='function')return -1
  const bar=page.getTabBar()
  if(!bar||typeof bar.setData!=='function')return -1
  let path=route
  if(!path&&typeof getCurrentPages==='function'){
    const stack=getCurrentPages()
    const current=stack&&stack[stack.length-1]
    path=current&&current.route
  }
  const index=indexOfRoute(path)
  if(index<0)return -1
  const patch={}
  if(!!(bar.data&&bar.data.covered)!==hasOverlay(page.data))patch.covered=hasOverlay(page.data)
  if(!bar.data||bar.data.selected!==index)patch.selected=index
  if(large!==undefined&&(!bar.data||!!bar.data.large!==!!large))patch.large=!!large
  if(Object.keys(patch).length)bar.setData(patch)
  return index
}
function largeFor(state){
  return !!(state&&state.space&&state.space.prefs&&state.space.prefs.large)
}
module.exports={hasOverlay,setOverlay,panelState,panelEvents,TABS,indexOfRoute,indexOfPage,sync,largeFor}
