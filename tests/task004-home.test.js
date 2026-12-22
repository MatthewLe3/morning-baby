const test=require('node:test')
const assert=require('node:assert/strict')
require('../prepare-cloud')
const {makeStoreForMain}=require('./helpers/cloud-client')
const sleepLib=require('../miniprogram/utils/sleep')
const memories=require('../miniprogram/utils/memories')
const {day}=require('../miniprogram/utils/model')
const DAY=86400000

function attachWx(wx,storageMap){
  wx.getStorageSync=k=>storageMap.has(k)?structuredClone(storageMap.get(k)):undefined
  wx.setStorageSync=(k,v)=>storageMap.set(k,structuredClone(v))
  wx.removeStorageSync=k=>storageMap.delete(k)
  wx.showToast=()=>{}
  wx.showModal=o=>o&&o.success&&o.success({confirm:true})
  wx.showActionSheet=o=>o&&o.fail&&o.fail({})
  wx.stopPullDownRefresh=()=>{}
  wx.getFileSystemManager=()=>({})
  wx.env=wx.env||{USER_DATA_PATH:'/tmp'}
}
function loadHomePage(client,storageMap){
  attachWx(client.wx,storageMap)
  const storePath=require.resolve('../miniprogram/utils/store')
  const saved=require.cache[storePath]
  require.cache[storePath]=Object.assign({},saved,{exports:client.store})
  let config
  global.Page=c=>{config=c}
  try{
    for(const f of ['utils/wechat.js','utils/hub.js','utils/page.js','pages/home/index.js']){
      try{delete require.cache[require.resolve('../miniprogram/'+f)]}catch(e){}
    }
    require('../miniprogram/pages/home/index.js')
  }finally{
    if(saved)require.cache[storePath]=saved
    else delete require.cache[storePath]
    delete global.Page
  }
  const page=Object.assign({},config,{
    route:'pages/home/index',
    data:JSON.parse(JSON.stringify(config.data)),
    setData(patch){Object.assign(this.data,patch)}
  })
  return page
}
function installTimers(){
  const realSet=global.setInterval,realClear=global.clearInterval
  let seq=1
  const timers=new Map()
  global.setInterval=(fn,ms)=>{const id={id:seq++};timers.set(id,{fn,ms});return id}
  global.clearInterval=id=>{timers.delete(id)}
  return {
    timers,
    ticks(){return [...timers.values()].filter(t=>t.ms===1000)},
    runTicks(){for(const t of [...timers.values()])if(t.ms===1000)t.fn()},
    restore(){global.setInterval=realSet;global.clearInterval=realClear}
  }
}
async function setupFamily(){
  const fam=await makeStoreForMain(['openid-A','openid-B'])
  const storageA=new Map(),storageB=new Map()
  const A=fam.clients['openid-A'],B=fam.clients['openid-B']
  attachWx(A.wx,storageA);attachWx(B.wx,storageB)
  await A.send('create',{name:'妈妈'})
  const inv=await A.send('invite')
  await B.send('join',{name:'爸爸',code:inv.code})
  let av=await A.send('read')
  await A.send('manage',{target:av.pending[0].id,role:'carer',version:av.version})
  return {fam,A,B,storageA,storageB}
}

test('任务004-4：跨设备补入/修正/醒来睡眠同步计时，切换宝宝与前后台/下拉刷新不残留定时器，不覆盖编辑表单',async()=>{
  const {fam,A,B,storageB}=await setupFamily()
  const realNow=Date.now
  const realSleepStart=Date.now()
  let now=realSleepStart
  Date.now=()=>now
  const T=installTimers()
  try{
    // 建立第二个宝宝（A 默认选中 kid1，再切回 first 以便在 first 记录睡眠）
    await A.send('newChild',{baby:{name:'二宝',birthday:'2025-06-01',earlyDays:0}})
    await A.send('selectChild',{target:'first'})
    const page=loadHomePage(B,storageB)
    page.onLoad()
    B.activate()
    await page.reload()
    assert.equal(page.data.s.status,'ready')
    assert.equal(page.data.sleepActive,null)
    assert.equal(T.ticks().length,0)
    const whoA=()=>{const st=A.state();return {id:st.me,name:st.name,role:st.role}}
    // 甲补入一段已开始 42 分钟的进行中睡眠
    let aView=await A.send('read')
    let sl=sleepLib.ensure(JSON.parse(JSON.stringify(aView.space.sleep||sleepLib.fresh())))
    sleepLib.start(sl,whoA(),now-42*60000)
    await A.send('saveSpace',{key:'sleep',value:sl})
    // 乙正在编辑表单：核对不得覆盖输入，也不启动计时
    page.data.editor={label:'辅食'}
    const beforeEdit=JSON.stringify(page.data)
    assert.equal(await page.reconcile(),false)
    assert.equal(JSON.stringify(page.data),beforeEdit,'编辑中不覆盖页面数据')
    assert.equal(page.data.sleepActive,null)
    assert.equal(T.ticks().length,0)
    page.data.editor=null
    // 乙第一次核对：sleepActive 更新且计时立即启动，显示 42 分钟（不是“刚刚入睡”）
    assert.equal(await page.reconcile(),true)
    assert.ok(page.data.sleepActive)
    assert.equal(page.data.sleepActive.id,sl.active.id)
    assert.equal(page.data.sleepTickText,sleepLib.fmt(42))
    assert.equal(T.ticks().length,1,'第一次刷新即启动计时，且只有一个定时器')
    // 下一分钟递增
    now+=60000
    T.runTicks()
    assert.equal(page.data.sleepTickText,sleepLib.fmt(43))
    // 反复核对不叠加定时器，文字保持正确
    await page.reconcile()
    await page.reconcile()
    assert.equal(T.ticks().length,1,'反复核对不得叠加定时器')
    assert.equal(page.data.sleepTickText,sleepLib.fmt(43))
    // 甲修改开始时间（同一段 active 改入睡时刻为 100 分钟前）
    aView=await A.send('read')
    sl=sleepLib.ensure(JSON.parse(JSON.stringify(aView.space.sleep)))
    sleepLib.correct(sl,whoA(),{id:sl.active.id,start:now-100*60000},now)
    await A.send('saveSpace',{key:'sleep',value:sl})
    B.activate()
    await page.reconcile()
    assert.equal(page.data.sleepActive.start,now-100*60000)
    assert.equal(page.data.sleepTickText,sleepLib.fmt(100),'修正开始时间后按新的入睡时刻刷新')
    assert.equal(T.ticks().length,1)
    // 乙切换宝宝到没有进行中睡眠的二宝：停止计时并清除旧文字；切回后恢复
    await B.send('selectChild',{target:'kid1'})
    B.activate()
    await page.reload()
    assert.equal(page.data.sleepActive,null)
    assert.equal(page.data.sleepTickText,'','切换宝宝后清除旧计时文字')
    assert.equal(T.ticks().length,0,'无进行中睡眠时不保留定时器')
    await B.send('selectChild',{target:'first'})
    B.activate()
    await page.reload()
    assert.ok(page.data.sleepActive)
    assert.equal(page.data.sleepTickText,sleepLib.fmt(100))
    assert.equal(T.ticks().length,1,'切回有睡眠的宝宝重新计时')
    // 甲结束睡眠：乙核对后停止计时并清除文字
    aView=await A.send('read')
    sl=sleepLib.ensure(JSON.parse(JSON.stringify(aView.space.sleep)))
    sleepLib.wake(sl,whoA(),now)
    await A.send('saveSpace',{key:'sleep',value:sl})
    B.activate()
    await page.reconcile()
    assert.equal(page.data.sleepActive,null)
    assert.equal(page.data.sleepTickText,'')
    assert.equal(T.ticks().length,0,'醒来后无残留计时器')
    // 甲再次开始睡眠已过 5 分钟：乙下拉刷新即同步计时
    aView=await A.send('read')
    sl=sleepLib.ensure(JSON.parse(JSON.stringify(aView.space.sleep)))
    sleepLib.start(sl,whoA(),now-5*60000)
    await A.send('saveSpace',{key:'sleep',value:sl})
    B.activate()
    await page.onPullDownRefresh()
    assert.ok(page.data.sleepActive)
    assert.equal(page.data.sleepTickText,sleepLib.fmt(5),'下拉刷新同步远端睡眠并启动计时')
    assert.equal(T.ticks().length,1)
    // 后台停止所有定时器；期间甲结束睡眠，回前台立即同步并清除
    page.onHide()
    assert.equal(T.ticks().length,0,'后台不得残留计时器')
    assert.equal(page.timer,null)
    assert.equal(T.timers.size,0,'后台同时清理核对定时器')
    now+=2*60000
    aView=await A.send('read')
    sl=sleepLib.ensure(JSON.parse(JSON.stringify(aView.space.sleep)))
    sleepLib.wake(sl,whoA(),now)
    await A.send('saveSpace',{key:'sleep',value:sl})
    B.activate()
    await page.onShow()
    assert.equal(page.data.sleepActive,null)
    assert.equal(page.data.sleepTickText,'')
    assert.equal(T.ticks().length,0)
    page.onHide()
  }finally{
    Date.now=realNow
    T.restore()
    fam.cleanup()
  }
})

test('任务004-4/回忆边界：出生前日期直接跳过；回忆读取失败不破坏主页面；撤权时清除家庭资料；覆盖一岁/无档案/无历史/闰日',async()=>{
  const {fam,A,B,storageB}=await setupFamily()
  const realNow=Date.now
  const T=installTimers()
  try{
    const page=loadHomePage(B,storageB)
    // 用一个可控的页面状态，围绕真实 store.query/loadMemory 验证
    B.activate()
    await page.reload()
    assert.equal(page.data.s.status,'ready')
    const today=day(Date.now())
    // 1) 小于一岁（出生 100 天）：跳过出生前的往年日期，不发起 history 请求、不破坏状态
    let ops=[]
    const realCall=B.wx.cloud.callFunction
    B.wx.cloud.callFunction=async(req)=>{ops.push(req.data.op);return realCall(req)}
    page.data.s={...page.data.s,baby:{name:'豆豆',birthday:day(Date.now()-100*DAY),earlyDays:0,note:''}}
    await page.loadMemory()
    assert.equal(page.data.memory,null)
    assert.equal(ops.includes('history'),false,'出生前的回忆日期直接跳过，不请求历史')
    assert.equal(page.data.s.status,'ready')
    assert.equal(B.store.getState().status,'ready')
    B.wx.cloud.callFunction=realCall
    // 2) 恰满一岁：往年同日等于出生日，可查询但无历史时内存为 null，页面保持可用
    const oneYear=memories.pastDate(today)
    ops=[]
    B.wx.cloud.callFunction=async(req)=>{ops.push(req.data.op);return realCall(req)}
    page.data.s={...page.data.s,baby:{name:'豆豆',birthday:oneYear,earlyDays:0,note:''}}
    // 页面日期为今天时，pastDate(today) 即恰好一岁生日
    page.data.s={...page.data.s,date:today}
    await page.loadMemory()
    assert.equal(ops.filter(x=>x==='history').length,1,'恰满一岁不跳过查询')
    assert.equal(page.data.memory,null,'无历史不渲染回忆')
    assert.equal(page.data.s.status,'ready')
    assert.equal(B.store.getState().status,'ready')
    B.wx.cloud.callFunction=realCall
    // 3) 无档案（默认空白生日）：不崩溃、页面仍可用、无历史不渲染
    ops=[]
    B.wx.cloud.callFunction=async(req)=>{ops.push(req.data.op);return realCall(req)}
    page.data.s={...page.data.s,baby:{name:'小宝',birthday:'',earlyDays:0,note:''}}
    await page.loadMemory()
    assert.equal(page.data.memory,null)
    assert.equal(page.data.s.status,'ready')
    assert.equal(B.store.getState().status,'ready')
    B.wx.cloud.callFunction=realCall
    // 4) 无历史：两岁宝宝、无记录，返回空数组不渲染
    page.data.s={...page.data.s,baby:{name:'豆豆',birthday:day(Date.now()-2*365*DAY),earlyDays:0,note:''}}
    await page.loadMemory()
    assert.equal(page.data.memory,null)
    assert.equal(page.data.s.status,'ready')
    // 5) 闰日：非闰年 2 月 29 日不映射到 2 月 28 日，loadMemory 直接跳过
    assert.equal(memories.pastDate('2028-02-29'),null)
    ops=[]
    B.wx.cloud.callFunction=async(req)=>{ops.push(req.data.op);return realCall(req)}
    page.data.s={...page.data.s,date:'2028-02-29',baby:{name:'豆豆',birthday:'2026-01-01',earlyDays:0,note:''}}
    await page.loadMemory()
    assert.equal(page.data.memory,null)
    assert.equal(ops.includes('history'),false,'闰日无法对应真实日期时跳过')
    assert.equal(page.data.s.status,'ready')
    B.wx.cloud.callFunction=realCall
    // 6) 非必需回忆读取失败（普通失败）：不破坏 store/page 的主状态
    page.data.s={...page.data.s,date:today,baby:{name:'豆豆',birthday:day(Date.now()-2*365*DAY),earlyDays:0,note:''}}
    B.wx.cloud.callFunction=async(req)=>req.data.op==='history'?{result:{ok:false,message:'回忆读取临时失败'}}:realCall(req)
    await page.loadMemory(true)
    assert.equal(page.data.memory,null)
    assert.equal(page.data.s.status,'ready','普通回忆失败不降级主页面')
    assert.equal(B.store.getState().status,'ready','普通回忆失败不破坏 store 就绪状态')
    B.wx.cloud.callFunction=realCall
    // 7) 身份失效/撤权：回忆请求发现被移出后立即刷新主状态并清除家庭资料
    await page.loadMemory(true)
    assert.equal(page.data.memory,null,'过去无该记录时为空')
    // 撤权：A 移出 B
    const av=await A.send('read')
    const bMe=B.state().me
    await A.send('manage',{target:bMe,role:'remove',version:av.version})
    B.activate()
    // 页面仍保留移出前的就绪数据，此时加载回忆会查询 history 触发身份失效
    assert.equal(page.data.s.status,'ready')
    await page.loadMemory(true)
    assert.equal(page.data.s.status,'new','撤权后清除就绪家庭资料')
    assert.equal(page.data.s.notice,'removed')
    assert.equal(page.data.s.baby,undefined)
    assert.deepEqual(page.data.records,[])
    assert.equal(page.data.memory,null)
    assert.equal(B.store.getState().status,'new')
    assert.equal(B.store.getState().notice,'removed')
  }finally{
    Date.now=realNow
    T.restore()
    fam.cleanup()
  }
})
