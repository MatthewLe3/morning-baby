const test=require('node:test')
const assert=require('node:assert/strict')
const path=require('node:path')

function setup(){
  const storage=new Map()
  const toasts=[]
  global.wx={
    getStorageSync:k=>storage.has(k)?structuredClone(storage.get(k)):null,
    setStorageSync:(k,v)=>storage.set(k,structuredClone(v)),
    removeStorageSync:k=>storage.delete(k),
    showToast:o=>toasts.push(o.title||''),
    showModal:o=>o.success&&o.success({confirm:true}),
    showActionSheet:o=>o.fail&&o.fail({})
  }
  for(const f of ['store','outbox','ui','page','sync','memories','tabbar','config','wechat','hub']){
    try{delete require.cache[require.resolve('../miniprogram/utils/'+f)]}catch(e){}
  }
  try{delete require.cache[require.resolve('../miniprogram/pages/home/index.js')]}catch(e){}
  let config=null
  global.Page=c=>{config=c}
  const store=require('../miniprogram/utils/store')
  const ui=require('../miniprogram/utils/ui')
  const outbox=require('../miniprogram/utils/outbox')
  const common=require('../miniprogram/utils/page')
  require('../miniprogram/pages/home/index.js')
  delete global.Page
  return {storage,toasts,config,store,ui,outbox,common}
}
function instance(config,desc){
  const inst=Object.assign({},config)
  inst.data=Object.assign({},JSON.parse(JSON.stringify(config.data)),desc)
  inst.calls=0
  inst.setData=function(p){this.calls++;Object.assign(this.data,p)}
  inst.syncTab=()=>{}
  inst.refreshPlayer=()=>{}
  inst.loadMemory=async()=>{}
  return inst
}

test('第二批：首页前台定时核对不覆盖编辑中表单、后台停止、回前台立即刷新、冲突与同步时间提示',async()=>{
  const H=setup()
  try{
    const base=await H.store.send('read',{slip:true})
    assert.equal(base.status,'ready')
    const desc=H.common.describe(base)
    const inst=instance(H.config,desc)
    const realSend=H.store.send
    let sent=0
    const makeState=ver=>({...structuredClone(base),version:ver,care:{...base.care,caregiver:{id:'b',name:'爸爸',role:'carer'},sinceText:'刚刚接手'}})
    // 1) 编辑中不核对、不覆盖
    H.store.send=async()=>{sent++;return makeState(base.version+1)}
    inst.data.editor={label:'辅食'}
    let before=JSON.stringify(inst.data)
    assert.equal(await inst.reconcile(),false)
    assert.equal(sent,0,'编辑表单打开时不发云请求')
    assert.equal(JSON.stringify(inst.data),before,'不覆盖正在编辑的数据')
    inst.data.editor=null
    inst.data.sheet='handoff'
    assert.equal(await inst.reconcile(),false)
    assert.equal(sent,0,'弹层打开时不发云请求')
    inst.data.sheet=''
    // 2) 正常前台核对：更新照护人并提示同步时间
    const ok=await inst.reconcile()
    assert.equal(ok,true)
    assert.equal(sent,1)
    assert.equal(inst.data.s.version,base.version+1)
    assert.equal(inst.data.care.caregiver.name,'爸爸')
    assert.ok(H.toasts.some(t=>/已更新家人的最新内容/.test(t)))
    assert.ok(inst.data.lastSync,'刷新同步时间')
    // 3) 请求期间打开编辑：丢弃返回结果
    let release
    const gate=new Promise(r=>{release=r})
    H.store.send=async()=>{sent++;await gate;return makeState(base.version+2)}
    inst.data.editor=null
    inst.calls=0
    const pending=inst.reconcile()
    inst.data.editor={label:'喝奶'}
    release()
    assert.equal(await pending,false)
    assert.equal(inst.calls,0,'请求返回时已打开表单则丢弃结果')
    assert.equal(inst.data.s.version,base.version+1)
    inst.data.editor=null
    // 4) 可重试错误：保留上次内容并显示同步错误/冲突提示
    H.store.send=async()=>{const e=new Error('暂时无法连接家庭服务，请检查网络后重试');e.retryable=true;throw e}
    const keep=inst.data.s
    assert.equal(await inst.reconcile(),false)
    assert.equal(inst.data.s,keep,'网络失败保留上次同步内容')
    assert.match(inst.data.syncError,/暂时无法连接/)
    // 5) 恢复后清除错误
    H.store.send=async()=>makeState(base.version+3)
    assert.equal(await inst.reconcile(),true)
    assert.equal(inst.data.syncError,'')
    // 6) 冲突项提示
    H.outbox.enqueue({id:'req-home-conf',op:'add',data:{kind:'meal',value:'x'},label:'辅食记录',uid:base.me,child:base.child})
    H.outbox.mark(H.outbox.list()[0].key,'conflict','需核对')
    inst.refreshSync()
    assert.equal(inst.data.hasConflict,true)
    H.outbox.clear()
    // 7) 定时器：20 秒一次，后台不执行，onHide/停止清理
    const realSet=global.setInterval,realClear=global.clearInterval
    let cb=null,ms=0,cleared=0
    const fakeId={}
    global.setInterval=(fn,t)=>{cb=fn;ms=t;return fakeId}
    global.clearInterval=id=>{if(id===fakeId)cleared++}
    try{
      let reconciled=0
      inst.reconcile=async()=>{reconciled++;return true}
      inst.isVisible=true
      inst.startReconcile()
      assert.equal(ms,20000,'避免高频云调用')
      inst.isVisible=false
      cb()
      assert.equal(reconciled,0,'后台不核对')
      inst.isVisible=true
      cb()
      assert.equal(reconciled,1,'前台按间隔核对')
      inst.stopReconcile()
      assert.equal(cleared,1)
    }finally{global.setInterval=realSet;global.clearInterval=realClear}
    H.store.send=realSend
  }finally{delete global.wx}
})

test('第二批：首页开关本机暂存按成员保存，并明确提示关闭后可能丢失',async()=>{
  const H=setup()
  try{
    const base=await H.store.send('read',{slip:true})
    const inst=instance(H.config,H.common.describe(base))
    inst.refreshSync()
    assert.equal(inst.data.pendingSave,false)
    await inst.togglePending({detail:{value:true}})
    assert.equal(H.ui.pendingPref(base.me),true)
    assert.equal(inst.data.pendingSave,true)
    assert.ok(H.toasts.some(t=>/已开启本机暂存/.test(t)))
    // 开启后再发送会配置 outbox 并保存加密待同步项
    H.outbox.enqueue({id:'req-home-persist',op:'add',data:{kind:'milk',value:'敏感奶量120',id:'req-home-persist'},label:'喝奶记录',uid:base.me,child:base.child})
    await H.store.send('read')
    const prefix='morning.pending.'+base.me+'.'+base.child
    const keys=[...H.storage.keys()].filter(k=>k.startsWith(prefix))
    assert.equal(keys.length,1,'按成员与宝宝隔离的本机暂存键')
    const raw=H.storage.get(keys[0])
    assert.ok(!String(raw).includes('敏感奶量'),'暂存不是记录明文')
    H.outbox.clear()
    await inst.togglePending({detail:{value:false}})
    assert.equal(H.ui.pendingPref(base.me),false)
    assert.ok(H.toasts.some(t=>/已关闭本机暂存.*退出小程序可能丢失/.test(t)),H.toasts.join('；'))
    assert.equal([...H.storage.keys()].some(k=>k.startsWith(prefix)),false,'关闭后清理暂存副本')
  }finally{delete global.wx}
})
