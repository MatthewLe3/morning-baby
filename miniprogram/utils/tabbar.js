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
  if(!bar.data||bar.data.selected!==index)patch.selected=index
  if(large!==undefined&&(!bar.data||!!bar.data.large!==!!large))patch.large=!!large
  if(Object.keys(patch).length)bar.setData(patch)
  return index
}
function largeFor(state){
  return !!(state&&state.space&&state.space.prefs&&state.space.prefs.large)
}
module.exports={TABS,indexOfRoute,indexOfPage,sync,largeFor}
