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
    assert.equal(page.onShareAppMessage().path,'/pages/home/index')
    assert.equal(page.onShareAppMessage({from:'menu'}).path,'/pages/home/index')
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
test('010 九个页面普通分享固定指向首页，只有管理员主动发家庭邀请才带码',()=>{
  const pages=require('../miniprogram/app.json').pages
  const invite='ABCDEF0123456789'
  const old=global.Page
  try{
    for(const path of pages){
      let config
      global.Page=p=>{config=p}
      const file=require.resolve('../miniprogram/'+path)
      delete require.cache[file]
      require(file)
      delete require.cache[file]
      const page={...config,data:{...config.data,invite,s:{role:'admin',status:'ready'}}}
      for(const e of [{from:'menu'},{from:'button',target:{dataset:{share:'app'}}}]){
        const card=page.onShareAppMessage(e)
        assert.equal(card.path,'/pages/home/index',path)
        assert.equal(card.imageUrl,'/assets/nap005.jpg')
        assert.ok(!JSON.stringify(card).includes(invite))
      }
      if(path==='pages/members/index'){
        const e={from:'button',target:{dataset:{share:'invite'}}}
        assert.equal(page.onShareAppMessage(e).path,'/pages/family/index?code='+invite)
        page.data.s.role='viewer'
        assert.equal(page.onShareAppMessage(e).path,'/pages/home/index')
      }
    }
  }finally{global.Page=old}
})
