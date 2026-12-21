const test=require('node:test')
const assert=require('node:assert/strict')

test('家庭页与 App 分享邀请码预填、复制与授权提示',async()=>{
  try{
    let config
    let appConfig
    const calls={clipboard:null,toasts:[],modals:[]}
    global.wx={
      getAccountInfoSync:()=>({miniProgram:{appId:'wx-real-appid'}}),
      getStorageSync(){return undefined},
      setStorageSync(){},
      setClipboardData:o=>{calls.clipboard=o.data},
      showToast:o=>calls.toasts.push(o.title),
      showModal:o=>{calls.modals.push(o);o.success&&o.success({confirm:true})},
      cloud:{init(){}}
    }
    global.Page=c=>{config=c}
    global.App=c=>{appConfig=c}
    global.getApp=()=>({globalData:{invite:''}})
    delete require.cache[require.resolve('../miniprogram/pages/family/index.js')]
    delete require.cache[require.resolve('../miniprogram/app.js')]
    require('../miniprogram/app.js')
    require('../miniprogram/pages/family/index.js')
    assert.equal(typeof appConfig.capture,'function')
    appConfig.capture({query:{code:'abcdef0123456789'}})
    assert.equal(appConfig.globalData.invite,'ABCDEF0123456789')
    appConfig.capture({query:{code:'bad'}})
    assert.equal(appConfig.globalData.invite,'ABCDEF0123456789')

    const page={...config,data:{...config.data},setData(patch){Object.assign(this.data,patch)}}
    page.onLoad({code:'abcdef0123456789'})
    assert.equal(page.data.code,'ABCDEF0123456789')
    page.setData({invite:'ABCDEF0123456789'})
    assert.equal(page.onShareAppMessage().path,'/pages/family/index?code=ABCDEF0123456789')
    page.copy()
    assert.equal(calls.clipboard,'ABCDEF0123456789')

    const app={globalData:{invite:'1111222233334444'}}
    global.getApp=()=>app
    page.reload=async()=>{page.data.s={status:'new'}}
    await page.onShow()
    assert.equal(page.data.code,'1111222233334444')
    assert.equal(app.globalData.invite,'')
    assert.ok(calls.toasts.some(t=>/邀请码/.test(t)))
  }finally{
    delete global.Page
    delete global.App
    delete global.getApp
    delete global.wx
  }
})
