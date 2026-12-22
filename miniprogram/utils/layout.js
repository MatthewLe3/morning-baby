// 与微信胶囊中心对齐，页面顶部始终留出系统区域。
function headerStyle() {
  try {
    const info=wx.getWindowInfo ? wx.getWindowInfo() : wx.getSystemInfoSync()
    const status=info.statusBarHeight || 0
    const menu=wx.getMenuButtonBoundingClientRect && wx.getMenuButtonBoundingClientRect()
    const valid=menu && menu.height>0 && menu.top>=status && menu.left>0
    const center=valid ? menu.top+menu.height/2 : status+22
    const inset=valid ? info.windowWidth-menu.left+8 : 112
    return 'padding-top:'+Math.max(status,Math.round(center-18))+'px;--capsule:'+inset+'px'
  } catch (_) { return 'padding-top:44px;--capsule:112px' }
}
module.exports={headerStyle}
