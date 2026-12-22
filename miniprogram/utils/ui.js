// 每个家庭成员各自的界面偏好：首页模块顺序与长辈大字。只保存界面设置，不保存家庭资料。
const HOME_MODULES=[
  {key:'activities',label:'活动'},
  {key:'nextMeal',label:'下一餐'},
  {key:'messages',label:'置顶留言'},
  {key:'timeline',label:'时间轴'}
]
const ORDER=HOME_MODULES.map(x=>x.key)
function storage(){
  try{return typeof wx!=='undefined'&&wx.getStorageSync?wx:null}catch(e){return null}
}
function sanitize(v){
  const out={order:ORDER.slice(),large:null}
  if(v&&typeof v==='object'){
    if(Array.isArray(v.order)){
      const seen=new Set()
      const order=v.order.filter(k=>ORDER.includes(k)&&!seen.has(k)&&seen.add(k))
      for(const k of ORDER)if(!order.includes(k))order.push(k)
      out.order=order
    }
    if(typeof v.large==='boolean')out.large=v.large
  }
  return out
}
function key(me){return 'morning.ui.'+String(me||'guest')}
function get(me){
  const w=storage()
  if(!w)return sanitize(null)
  try{return sanitize(w.getStorageSync(key(me)))}
  catch(e){return sanitize(null)}
}
function save(me,patch){
  const next=sanitize({...get(me),...patch})
  const w=storage()
  if(w)try{w.setStorageSync(key(me),next)}catch(e){}
  return next
}
// 成员自己设置过就用成员设置，否则沿用家庭默认（管理员在成长页设置的长辈模式）。
function largeFor(me,familyPrefs){
  const p=get(me)
  return typeof p.large==='boolean'?p.large:!!(familyPrefs&&familyPrefs.large)
}
function move(order,key,dir){
  const list=sanitize({order}).order
  const i=list.indexOf(key),j=i+dir
  if(i<0||j<0||j>=list.length)return list
  list[i]=list[j];list[j]=key
  return list
}
module.exports={HOME_MODULES,ORDER,get,save,largeFor,move,sanitize}
