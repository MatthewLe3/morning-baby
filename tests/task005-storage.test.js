const test=require('node:test')
const assert=require('node:assert/strict')

function memoryWx(options={}){
  const cache=new Map()
  return {
    cache,
    wx:{
      getStorageSync:k=>cache.has(k)?cache.get(k):'',
      setStorageSync:(k,v)=>{if(options.failWrite)throw Error('storage full');cache.set(k,v)},
      removeStorageSync:k=>cache.delete(k),
      getStorageInfoSync:()=>({keys:[...cache.keys()]})
    }
  }
}
function loadOutbox(){delete require.cache[require.resolve('../miniprogram/utils/outbox')];return require('../miniprogram/utils/outbox')}
function legacyPayload(ob,secret,items){return ob.scramble(JSON.stringify(items),secret)}

test('任务005-1.2：默认内存与不可用提示；请求持久化或写入失败都不显示为已保存',async()=>{
  const {wx,cache}=memoryWx({failWrite:true})
  global.wx=wx
  try{
    const ob=loadOutbox()
    assert.equal(ob.capability().supported,false)
    assert.match(ob.capability().message,/当前仅本次打开期间保留，退出可能丢失/)
    assert.match(ob.capability().detail,/安全密钥保管与认证加密/)
    ob.configure({uid:'u1',child:'first',persist:true})
    ob.enqueue({id:'req-s1',op:'add',data:{kind:'meal',value:'敏感内容',id:'req-s1'},label:'辅食记录',uid:'u1',child:'first'})
    assert.equal(ob.list().length,1,'断网记录仍在本次内存')
    // 即使 storage 写入会抛错，也不会尝试新的持久化写入，更不会把失败显示为已保存
    assert.equal([...cache.keys()].filter(k=>k.startsWith('morning.pending.')).length,0)
    ob.settle('req-s1','synced')
    assert.equal(ob.list()[0].status,'synced')
    ob.clear()
  }finally{delete global.wx}
})

test('任务005-1.2：旧版队列兼容读取不覆盖原副本；同步确认/明确移除后逐项清理；校验失败与撤权不发送',async()=>{
  const {wx,cache}=memoryWx()
  global.wx=wx
  try{
    let ob=loadOutbox()
    const secret='old-device-secret-0123456789'
    cache.set('morning.pending.k',secret)
    const key='morning.pending.m1.first'
    const items=[
      {id:'req-old-1',op:'add',data:{kind:'meal',value:'旧记录一',id:'req-old-1'},label:'辅食记录',uid:'m1',child:'first',key:'k1',status:'pending',tries:0,error:''},
      {id:'req-old-2',op:'add',data:{kind:'meal',value:'旧记录二',id:'req-old-2'},label:'辅食记录',uid:'m1',child:'first',key:'k2',status:'pending',tries:0,error:''}
    ]
    const raw=legacyPayload(ob,secret,items)
    cache.set(key,raw)
    // 重新加载模拟进程重启
    ob=loadOutbox();ob.configure({uid:'m1',child:'first',persist:false})
    assert.equal(ob.list().length,2)
    assert.ok(ob.list().every(x=>x.legacy&&/旧版/.test(x.statusText)))
    assert.equal(cache.get(key),raw,'仅读取旧副本，不覆盖原格式')
    // 切换身份不串数据
    ob.configure({uid:'m2',child:'first',persist:false})
    assert.equal(ob.list().length,0)
    assert.equal(cache.get(key),raw)
    ob.configure({uid:'m1',child:'kid1',persist:false})
    assert.equal(ob.list().length,0)
    // 共享同步引擎：身份/宝宝不一致或只读时只标记需核对，不发送且不清理旧副本
    const sendMismatch=async(op)=>{if(op==='read')return {status:'ready',me:'m2',child:'first',role:'carer'};throw Error('不应发送')}
    const sync=require('../miniprogram/utils/sync')
    ob.configure({uid:'m1',child:'first',persist:false})
    const bad=await sync.flush(sendMismatch,{})
    assert.equal(bad.state.me,'m2')
    assert.ok(ob.list().every(x=>x.status==='conflict'))
    assert.equal(cache.get(key),raw,'校验失败不清理旧副本')
    ob.configure({uid:'m1',child:'first',persist:false})
    // 重新加载恢复 pending 状态（旧副本还在）
    ob=loadOutbox();ob.configure({uid:'m1',child:'first',persist:false})
    const sent=[]
    const sendViewer=async(op)=>{if(op==='read')return {status:'ready',me:'m1',child:'first',role:'viewer'};sent.push(op);throw Error('不应发送')}
    await sync.flush(sendViewer,{})
    assert.equal(sent.length,0,'只读成员不重发旧记录')
    assert.equal(cache.get(key),raw)
    // 正确成员与照护权限：同步第一条后旧副本只保留未同步项
    ob=loadOutbox();ob.configure({uid:'m1',child:'first',persist:false})
    let adds=0
    const sendOk=async(op,data)=>{
      if(op==='read')return {status:'ready',me:'m1',child:'first',role:'carer'}
      if(op==='add'){adds++;return {status:'ready',me:'m1',child:'first',role:'carer',records:[],saved:{id:data.id,group:data.id,date:'2026-12-22'}}}
      throw Error('unexpected '+op)
    }
    // 逐条确认：第一条同步成功后立即清理旧副本中的该条，仅剩另一条
    ob.settle('req-old-1','synced')
    assert.ok(cache.has(key),'仍有未同步旧项时保留副本')
    const remaining=JSON.parse(ob.unscramble(cache.get(key),secret))
    assert.equal(remaining.length,1)
    assert.equal(remaining[0].id,'req-old-2')
    assert.equal(ob.list().find(x=>x.id==='req-old-1').status,'synced')
    // 明确移除第二条：最后一项清理后删除旧副本
    const item2=ob.list().find(x=>x.id==='req-old-2')
    ob.dismiss(item2.key)
    assert.equal(ob.list().filter(x=>x.status!=='synced').length,0)
    assert.equal(cache.has(key),false,'同步确认或本人移除后才清理旧副本')
    ob.clear()
  }finally{delete global.wx}
})

test('任务005-1.2：首页关闭开关前说明对本机副本影响；取消保留，确认只清旧副本并保留内存记录',async()=>{
  const cache=new Map()
  let modalResult=false
  const modals=[]
  global.wx={
    getAccountInfoSync:()=>({miniProgram:{appId:'touristappid'}}),
    getStorageSync:k=>cache.has(k)?structuredClone(cache.get(k)):null,
    setStorageSync:(k,v)=>cache.set(k,structuredClone(v)),
    removeStorageSync:k=>cache.delete(k),
    getStorageInfoSync:()=>({keys:[...cache.keys()]}),
    showToast(){},showModal(o){modals.push(o);o.success&&o.success({confirm:modalResult})},
    showActionSheet(){},
    navigateTo(){},switchTab(){}
  }
  const toasts=[]
  global.wx.showToast=o=>toasts.push(o.title)
  try{
    for(const f of ['store','outbox','ui','page','home','sync','wechat','hub']){}
    for(const f of ['store.js','outbox.js','ui.js','page.js']){try{delete require.cache[require.resolve('../miniprogram/utils/'+f)]}catch(e){}}
    try{delete require.cache[require.resolve('../miniprogram/pages/home/index.js')]}catch(e){}
    const store=require('../miniprogram/utils/store')
    const outbox=require('../miniprogram/utils/outbox')
    const state=await store.send('read',{slip:true})
    const me=state.me,child=state.child
    // 构造旧版暂存副本
    const secret='legacy-owner-secret-0123456789'
    cache.set('morning.pending.k',secret)
    const key='morning.pending.'+me+'.'+child
    cache.set(key,outbox.scramble(JSON.stringify([{id:'req-old-home',op:'add',data:{kind:'meal',value:'旧暂存',id:'req-old-home'},label:'辅食记录',uid:me,child,key:'k1',status:'pending',tries:0,error:''}]),secret))
    // 加载 home 页面配置
    let config
    global.Page=c=>{config=c}
    require('../miniprogram/pages/home/index.js')
    delete global.Page
    const page=Object.assign({},config,{data:JSON.parse(JSON.stringify({...config.data,...require('../miniprogram/utils/page').describe(state)})),setData(p){Object.assign(this.data,p)}})
    page.syncTab=()=>{}
    page.refreshSync();await store.send('read')
    page.refreshSync()
    assert.equal(page.data.legacyStored,true,'检测到旧副本')
    assert.equal(page.data.pendingSave,true)
    // 尝试开启：禁止新写入并明确提示，不把落盘失败显示为已保存
    await page.togglePending({detail:{value:true}})
    assert.ok(toasts.some(t=>/当前仅本次打开期间保留.*未保存到本机/.test(t)),toasts.join('；'))
    assert.equal(page.data.pendingSave,true,'旧副本仍待处理')
    // 关闭开关但取消：说明影响但没有清理
    modalResult=false;modals.length=0
    await page.togglePending({detail:{value:false}})
    assert.match(modals[0].content,/当前内存里的未同步记录会保留.*退出小程序后仍可能丢失/)
    assert.equal(cache.has(key),true,'取消不清理旧副本')
    assert.equal(page.data.pendingSave,true)
    // 确认关闭：清理旧副本，当前内存记录仍在
    modalResult=true
    await page.togglePending({detail:{value:false}})
    assert.equal(cache.has(key),false,'确认后清理当前作用域旧副本')
    assert.equal(outbox.list().length,1,'内存未同步记录保留')
    assert.equal(page.data.pendingSave,false)
    assert.ok(toasts.some(t=>/已清理本机旧副本.*仍保留/.test(t)),toasts.join('；'))
    outbox.clear()
  }finally{delete global.wx}
})
