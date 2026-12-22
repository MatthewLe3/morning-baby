const test=require('node:test')
const assert=require('node:assert/strict')
require('../prepare-cloud')
const {makeStoreForMain}=require('./helpers/cloud-client')
const fullbackup=require('../miniprogram/utils/fullbackup')
const outbox=require('../miniprogram/utils/outbox')
const ui=require('../miniprogram/utils/ui')
const sync=require('../miniprogram/utils/sync')
const DAY=86400000

function makeStorage(){
  const data=new Map()
  return {
    data,
    attach(wx){
      wx.getStorageSync=k=>data.has(k)?structuredClone(data.get(k)):undefined
      wx.setStorageSync=(k,v)=>data.set(k,structuredClone(v))
      wx.removeStorageSync=k=>data.delete(k)
      wx.showToast=()=>{}
      wx.showModal=o=>o&&o.success&&o.success({confirm:true})
      wx.showActionSheet=o=>o&&o.fail&&o.fail({})
    }
  }
}
async function familyWithKids(){
  const fam=await makeStoreForMain(['openid-A','openid-B'])
  const A=fam.clients['openid-A'],B=fam.clients['openid-B']
  const storage=makeStorage()
  storage.attach(A.wx);storage.attach(B.wx)
  await A.send('create',{name:'妈妈'})
  const inv=await A.send('invite')
  await B.send('join',{name:'爸爸',code:inv.code})
  let av=await A.send('read')
  await A.send('manage',{target:av.pending[0].id,role:'carer',version:av.version})
  // 大宝一条已同步云端记录
  const now=Date.now()
  await A.send('add',{kind:'meal',value:'大宝云端记录',id:'req-t4-a-cloud-01',at:now})
  // 新增二宝并写入一条云端记录（newChild 会切换到 kid1）
  await A.send('newChild',{baby:{name:'二宝',birthday:'2025-06-01',earlyDays:0}})
  await A.send('add',{kind:'meal',value:'二宝云端记录',id:'req-t4-b-cloud-02',at:now})
  // 切回大宝
  await A.send('selectChild',{target:'first'})
  return {fam,A,B,storage,now}
}

test('任务004-2a：只读备份不切换宝宝/不改版本/不清待同步队列，待同步不入备份，失败重试仍保留',async()=>{
  outbox.clear()
  const {fam,A,B,storage,now}=await familyWithKids()
  try{
    A.activate()
    // 大宝：离线记一笔进入内存待同步（默认关闭本机暂存）
    const st=A.state()
    assert.equal(st.status,'ready')
    assert.equal(st.child,'first')
    assert.equal(ui.pendingPref(st.me),false)
    const orig=A.wx.cloud.callFunction
    A.wx.cloud.callFunction=async()=>{const e=new Error('request:fail timeout');e.errCode=-1;throw e}
    const q=await sync.record({judge:async()=>''},A.send,{uid:st.me,child:st.child,label:'辅食记录'},'add',
      {kind:'meal',value:'离线待同步-不入云备份',id:'req-t4-pending-01',at:now})
    assert.equal(q.queued,true)
    A.wx.cloud.callFunction=orig
    assert.equal(outbox.list().length,1)
    assert.equal(outbox.list()[0].status,'pending')
    assert.equal(outbox.unsynced(st.me).length,1)
    // 手动切换到大宝的另一位宝宝：本机待同步仍在内存作用域中，不被清空
    await A.send('selectChild',{target:'kid1'})
    assert.equal(A.state().child,'kid1')
    assert.equal(outbox.list().length,0,'当前宝宝视图不显示另一宝宝的待同步')
    assert.equal(outbox.unsynced(st.me).length,1,'同一成员全部作用域仍统计到待同步')
    const cur0=await A.send('read')
    const vBefore=cur0.version
    // B 的版本（其他成员编辑状态基线）
    const bBefore=(await B.send('read')).version
    // 备份期间当前选中宝宝为 kid1
    const backup=await fullbackup.buildFullBackup(A.send)
    // 不改变选中宝宝、家庭版本、其他成员看到的版本与本机队列
    assert.equal(A.state().child,'kid1','备份不得切换选中宝宝')
    assert.equal(A.state().version,vBefore,'备份不得改动家庭版本')
    assert.equal(A.state().records.length,cur0.records.length)
    assert.equal(outbox.list().length,0,'备份不得清空/切换当前作用域队列')
    assert.equal(outbox.unsynced(st.me).length,1,'待同步项仍在同一成员队列')
    assert.equal(outbox.unsynced(st.me)[0].id,'req-t4-pending-01')
    const bAfter=await B.send('read')
    assert.equal(bAfter.version,bBefore,'其他成员读取版本未变')
    // 备份覆盖两个宝宝已同步数据，但不含本机待同步内容
    assert.equal(backup.totals.children,2)
    const big=backup.children.find(c=>c.name==='小宝')
    const two=backup.children.find(c=>c.name==='二宝')
    assert.ok(big&&two)
    assert.equal(big.dayTotal,1)
    assert.equal(two.dayTotal,1)
    assert.ok(JSON.stringify(big.days).includes('大宝云端记录'))
    assert.ok(JSON.stringify(two.days).includes('二宝云端记录'))
    assert.ok(!JSON.stringify(backup).includes('离线待同步'),'本机待同步记录不得被当作云端已备份数据')
    assert.equal(backup.localPending.included,false)
    const v=fullbackup.validateBackup(backup)
    assert.equal(v.ok,true,v.issues.join('；'))
    assert.equal(v.complete,true)
    assert.equal(backup.complete,true)
    // 手动切回大宝：同一运行期切回后未同步内容仍在且可读
    A.activate()
    await A.send('selectChild',{target:'first'})
    assert.equal(A.state().child,'first')
    assert.equal(outbox.list().length,1,'切回原宝宝后内存待同步内容仍在')
    assert.match(outbox.list()[0].data.value,/离线待同步/)
    // 中途失败与重试：第一次分页失败后重试成功，仍保留待同步、不切换宝宝
    const vBack=A.state().version
    let fails=0
    const flaky=async(op,data)=>{
      if(op==='backup'&&data.action==='days'&&fails<2){fails++;const e=new Error('网络中断');e.retryable=true;throw e}
      return A.send(op,data)
    }
    const retried=await fullbackup.buildFullBackup(flaky,{retries:2})
    assert.equal(fails,2)
    assert.equal(fullbackup.validateBackup(retried).ok,true)
    assert.equal(A.state().child,'first')
    assert.equal(A.state().version,vBack)
    assert.equal(outbox.list().length,1,'重试成功不丢待同步')
    // 重试用尽：明确失败，不作成功结果，不切宝宝/不改版本/不清队列
    let hits=0
    const broken=async(op,data)=>{
      if(op==='backup'&&data.action==='days'){hits++;const e=new Error('网络中断');e.retryable=true;throw e}
      return A.send(op,data)
    }
    await assert.rejects(fullbackup.buildFullBackup(broken,{retries:1}),/网络中断/)
    assert.equal(hits,2)
    assert.equal(A.state().child,'first')
    assert.equal(A.state().version,vBack)
    assert.equal(outbox.list().length,1,'导出失败后待同步保留')
    // 再次导出成功
    const again=await fullbackup.buildFullBackup(A.send)
    assert.equal(fullbackup.validateBackup(again).ok,true)
    assert.equal(outbox.list().length,1)
    // 开启本机暂存后再导出：待同步副本加密保留、备份仍不含、当前作用域不变
    ui.setPending(st.me,true)
    await A.send('read')
    assert.equal(outbox.list().length,1)
    const key='morning.pending.'+st.me+'.first'
    assert.ok(storage.data.has(key),'开启本机暂存后写入按成员+宝宝隔离的存储')
    assert.ok(!String(storage.data.get(key)).includes('离线待同步')&&!String(storage.data.get(key)).includes('母乳'),'本机暂存非明文')
    const vPersist=A.state().version
    const backup3=await fullbackup.buildFullBackup(A.send)
    assert.equal(fullbackup.validateBackup(backup3).ok,true)
    assert.equal(A.state().child,'first')
    assert.equal(A.state().version,vPersist)
    assert.equal(outbox.list().length,1)
    assert.ok(!JSON.stringify(backup3).includes('离线待同步'))
    assert.ok(storage.data.has(key),'导出不清理本机暂存副本')
    // 关闭本机暂存：清理该作用域存储副本，但当前内存待同步仍在
    ui.setPending(st.me,false)
    await A.send('read')
    assert.equal(storage.data.has(key),false,'关闭本机暂存清理当前作用域存储')
    assert.equal(outbox.list().length,1)
    outbox.clear()
  }finally{
    fam.cleanup()
  }
})

test('任务004-2b：待同步跨成员/跨家庭隔离，撤权后不再发送',async()=>{
  outbox.clear()
  const fam=await makeStoreForMain(['openid-A','openid-B','openid-C','openid-D'])
  const storage=makeStorage()
  for(const c of Object.values(fam.clients))storage.attach(c.wx)
  const A=fam.clients['openid-A'],B=fam.clients['openid-B'],C=fam.clients['openid-C'],D=fam.clients['openid-D']
  try{
    // 家庭一：A 管理员，B/D 照护成员
    await A.send('create',{name:'妈妈'})
    let inv=await A.send('invite')
    await B.send('join',{name:'爸爸',code:inv.code})
    let av=await A.send('read')
    await A.send('manage',{target:av.pending[0].id,role:'carer',version:av.version})
    inv=await A.send('invite')
    await D.send('join',{name:'姑姑',code:inv.code})
    av=await A.send('read')
    await A.send('manage',{target:av.pending[0].id,role:'carer',version:av.version})
    // 家庭二：C 独立创建
    await C.send('create',{name:'另一位妈妈'})
    // A 离线记一笔
    A.activate()
    let aState=A.state()
    let orig=A.wx.cloud.callFunction
    A.wx.cloud.callFunction=async()=>{const e=new Error('request:fail timeout');e.errCode=-1;throw e}
    let q=await sync.record({judge:async()=>''},A.send,{uid:aState.me,child:aState.child,label:'辅食记录'},'add',{kind:'meal',value:'A成员待同步',id:'req-t4-iso-a',at:Date.now()})
    assert.equal(q.queued,true)
    A.wx.cloud.callFunction=orig
    // B 视图看不到 A 的待同步，并写自己的离线项
    B.activate();await B.send('read')
    assert.equal(outbox.list().length,0,'跨成员不可见')
    let bState=B.state()
    orig=B.wx.cloud.callFunction
    B.wx.cloud.callFunction=async()=>{const e=new Error('request:fail timeout');e.errCode=-1;throw e}
    q=await sync.record({judge:async()=>''},B.send,{uid:bState.me,child:bState.child,label:'辅食记录'},'add',{kind:'meal',value:'B成员待同步',id:'req-t4-iso-b',at:Date.now()})
    assert.equal(q.queued,true)
    B.wx.cloud.callFunction=orig
    assert.equal(outbox.list().length,1)
    assert.equal(outbox.list()[0].id,'req-t4-iso-b')
    // C（另一家庭）视图看不到 A/B 的待同步
    C.activate();await C.send('read')
    assert.equal(outbox.list().length,0,'跨家庭不可见')
    let cState=C.state()
    orig=C.wx.cloud.callFunction
    C.wx.cloud.callFunction=async()=>{const e=new Error('request:fail timeout');e.errCode=-1;throw e}
    q=await sync.record({judge:async()=>''},C.send,{uid:cState.me,child:cState.child,label:'辅食记录'},'add',{kind:'meal',value:'C家庭待同步',id:'req-t4-iso-c',at:Date.now()})
    assert.equal(q.queued,true)
    C.wx.cloud.callFunction=orig
    assert.equal(outbox.list().length,1)
    assert.equal(outbox.list()[0].id,'req-t4-iso-c')
    // 回到 A 视图：只看到 A 的
    A.activate();await A.send('read')
    assert.equal(outbox.list().length,1)
    assert.equal(outbox.list()[0].id,'req-t4-iso-a')
    assert.equal(outbox.unsynced(aState.me).length,1)
    // 切回 B：只看到 B 的
    B.activate();await B.send('read')
    assert.equal(outbox.list().length,1)
    assert.equal(outbox.list()[0].id,'req-t4-iso-b')

    // D 离线待同步，然后被降为只读：重试前复核权限，不再发送 add
    D.activate();await D.send('read')
    const dState=D.state()
    orig=D.wx.cloud.callFunction
    D.wx.cloud.callFunction=async()=>{const e=new Error('request:fail timeout');e.errCode=-1;throw e}
    q=await sync.record({judge:async()=>''},D.send,{uid:dState.me,child:dState.child,label:'辅食记录'},'add',{kind:'meal',value:'D待同步',id:'req-t4-iso-d',at:Date.now()})
    assert.equal(q.queued,true)
    D.wx.cloud.callFunction=orig
    A.activate();av=await A.send('read')
    await A.send('manage',{target:dState.me,role:'viewer',version:av.version})
    D.activate()
    let sentOps=[]
    const realD=D.wx.cloud.callFunction
    D.wx.cloud.callFunction=async(req)=>{sentOps.push(req.data.op);return realD(req)}
    await sync.flush(D.store.send,{})
    assert.ok(!sentOps.includes('add'),'降为只读后重试不得发送原记录：'+sentOps.join(','))
    assert.equal(outbox.list()[0].status,'conflict')
    assert.match(outbox.list()[0].error,/只读/)
    D.wx.cloud.callFunction=realD
    outbox.clear()

    // B 离线待同步，随后被管理员移出家庭：重试时不再发送 add，也不得写入原家庭
    B.activate();await B.send('read')
    const b2=B.state()
    orig=B.wx.cloud.callFunction
    B.wx.cloud.callFunction=async()=>{const e=new Error('request:fail timeout');e.errCode=-1;throw e}
    q=await sync.record({judge:async()=>''},B.send,{uid:b2.me,child:b2.child,label:'辅食记录'},'add',{kind:'meal',value:'B移出后不应写入',id:'req-t4-iso-b2',at:Date.now()})
    assert.equal(q.queued,true)
    B.wx.cloud.callFunction=orig
    A.activate();av=await A.send('read')
    const aUid=av.me
    // A 移除 B：B 的成员 id 为 b2.me（家庭内成员 id）
    await A.send('manage',{target:b2.me,role:'remove',version:av.version})
    B.activate()
    // 同一进程内共享模块：把队列作用域切回 B 的成员/宝宝（真实设备上天然停留在该作用域）
    outbox.configure({uid:b2.me,child:b2.child,persist:false})
    assert.equal(outbox.list().length,1)
    sentOps=[]
    const realB=B.wx.cloud.callFunction
    B.wx.cloud.callFunction=async(req)=>{sentOps.push(req.data.op);return realB(req)}
    const flush=await sync.flush(B.store.send,{})
    assert.equal(flush.state&&flush.state.notice,'removed')
    assert.deepEqual(sentOps,['read'],'撤权后只允许复核身份读取，不再发送待同步记录')
    assert.equal(outbox.unsynced(b2.me).length,1)
    assert.equal(outbox.list()[0].status,'conflict')
    B.wx.cloud.callFunction=realB
    // 原家庭文档中不存在被拒绝写入的内容
    const check=await A.send('read')
    assert.ok(!check.records.some(r=>String(r.value).includes('B移出后不应写入')))
    assert.ok(aUid)
    outbox.clear()
  }finally{
    fam.cleanup()
  }
})
