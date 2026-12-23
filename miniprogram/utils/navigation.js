// 完整子页进入微信页面栈。搜索、翻页、播放进度等只改变当前页面。
function screen(section,q){
  if(section==='eat'){
    if(q.recipe)return 'recipe'
    if(q.slot&&q.tab===1)return 'choose'
    return ['root','library','ingredients','shopping','stock','prefs','calendar'][q.tab||0]
  }
  if(section==='play')return ['root','games','books','toys','skills','week'][q.tab||0]
  if(section==='music')return ['root','playlists','tracks'][q.mtab||0]
  if(section==='growth')return q.sub?'sub-'+q.sub:'root'
  return 'root'
}
function title(section,q){
  if(section==='growth')return (q.group==='album'?['照片与视频','未来信件','100 件小事']:['时间轴','第一次','成长日历','报告与随访'])[q.sub||0]
  return {recipe:q.review?'核对并选菜':'菜谱详情',choose:'选择菜谱',library:'菜谱库',ingredients:'食材档案',
    shopping:'采购清单',stock:'小冰箱',prefs:'辅食偏好',calendar:'尝试日历',games:'活动',books:'绘本',
    toys:'玩具',skills:'成长树',week:'本周安排',playlists:'我的歌单',tracks:'音频库'}[screen(section,q)]||'早安呀~'
}
function route(page,section,before,next,state){
  const from=screen(section,before),to=screen(section,next)
  if(from===to||!to||typeof getCurrentPages!=='function'||!page.visible)return false
  const pages=getCurrentPages()
  if(!pages.length)return false
  const current=pages[pages.length-1]
  const info={section,query:{...next},me:state.me,child:state.child}
  // 不向 URL、日志或缓存传递搜索词、信件等家庭信息。
  delete info.query.letter
  delete info.query.letterItems
  const index=pages.findIndex(p=>p.section===section&&p.screenKey===to)
  const previous=index>=0&&index<pages.length-1?pages[index]:null
  return new Promise((resolve,reject)=>{
    if(previous)previous.pendingFeature=info
    else{
      current.outgoingFeature=info
      current.pendingFeature={section,query:before,me:state.me,child:state.child}
    }
    const callbacks={
      success:()=>resolve(true),
      fail:()=>{if(previous)previous.pendingFeature=null
        else{current.pendingFeature=null;current.outgoingFeature=null}
        reject(Error('页面未能打开，请重试'))}
    }
    if(previous){
      const delta=pages.length-1-index
      wx.navigateBack({delta,success:callbacks.success,fail:e=>{
        if(!/intercepted/.test(e.errMsg||''))return callbacks.fail()
        // 部分基础库在 afterleave 后仍会拦截一次返回。仅重试导航，不重发保存请求。
        setTimeout(()=>{
          const stack=getCurrentPages()
          if(stack.length===pages.length&&stack[stack.length-1]===current&&page.visible&&!page.data.fields.length)
            wx.navigateBack({delta,...callbacks})
          else resolve(true)
        },300)
      }})
    }
    else if(pages.length<10)wx.navigateTo({url:'/pages/layer/index',...callbacks})
    else callbacks.fail()
  })
}
module.exports={screen,title,route}
