const test=require('node:test')
const assert=require('node:assert/strict')
const {makeStoreForMain}=require('./helpers/cloud-client')

function loadFamilyPage(fam,uid,log){
  const client=fam.clients[uid]
  client.wx.showToast=o=>log.toasts.push(o.title||'')
  client.wx.showModal=o=>{log.modals.push(o);if(o.success)o.success({confirm:true})}
  client.wx.showActionSheet=o=>{if(o.fail)o.fail({})}
  client.wx.setClipboardData=o=>{log.clipboard=o.data}
  client.wx.stopPullDownRefresh=()=>{}
  const storePath=require.resolve('../miniprogram/utils/store')
  const saved=require.cache[storePath]
  require.cache[storePath]=Object.assign({},saved,{exports:client.store})
  let config
  global.Page=c=>{config=c}
  try{
    delete require.cache[require.resolve('../miniprogram/utils/page.js')]
    delete require.cache[require.resolve('../miniprogram/pages/family/index.js')]
    require('../miniprogram/pages/family/index.js')
  }finally{
    if(saved)require.cache[storePath]=saved
    else delete require.cache[storePath]
    delete global.Page
  }
  const page=Object.assign({},config,{
    data:JSON.parse(JSON.stringify({...config.data,alias:'',code:'',invite:''})),
    setData(patch){Object.assign(this.data,patch)}
  })
  const run=(method,...args)=>{client.activate();return page[method](...args)}
  return {page,client,log,run}
}

function waitTick(){return new Promise(r=>setTimeout(r,5))}

test('任务004-1：真实家庭页保留审批/拒绝/移出状态与通知，清空旧家庭资料，邀请码预填可用',async()=>{
  const fam=await makeStoreForMain(['openid-A','openid-B','openid-C'])
  const logs={A:{toasts:[],modals:[]},B:{toasts:[],modals:[]},C:{toasts:[],modals:[]}}
  try{
    const A=loadFamilyPage(fam,'openid-A',logs.A)
    const B=loadFamilyPage(fam,'openid-B',logs.B)
    const C=loadFamilyPage(fam,'openid-C',logs.C)

    // 首次打开：新用户保留 new，不停留在 loading
    await A.run('onShow')
    assert.equal(A.page.data.loading,false)
    assert.equal(A.page.data.s.status,'new')
    assert.ok(!A.page.data.s.notice)
    assert.deepEqual(A.page.data.records,[])
    // 真实 action('create') 创建家庭
    assert.equal(await A.run('action','create',{name:'妈妈'}),true)
    assert.equal(A.page.data.s.status,'ready')
    assert.equal(A.page.data.s.role,'admin')
    // 页面生成邀请码
    await A.run('invite')
    const code1=A.page.data.invite
    assert.match(code1,/^[A-F0-9]{16}$/)
    assert.equal(A.page.data.s.notice,undefined,'就绪态不携带旧通知')

    // 乙首次打开并分享邀请码预填（onLoad + 页面输入）
    await B.run('onShow')
    assert.equal(B.page.data.loading,false)
    assert.equal(B.page.data.s.status,'new')
    B.run('onLoad',{code:code1.toLowerCase()})
    assert.equal(B.page.data.code,code1)
    assert.equal(B.page.data.s.code,undefined,'新用户页面不展示旧家庭资料')
    // 乙用真实 action('join') 提交申请（代码来自预填）
    B.run('alias',{detail:{value:'爸爸'}})
    const joined=await B.run('action','join',{name:B.page.data.alias,code:B.page.data.code})
    assert.equal(joined,true)
    assert.equal(B.page.data.s.status,'pending','申请后页面应保留待审批状态')
    assert.equal(B.page.data.loading,false)
    assert.equal(B.page.data.s.notice,undefined)
    assert.deepEqual(B.page.data.records,[])
    assert.equal(B.page.data.s.baby,undefined,'待审批不显示家庭宝宝')
    // 重新进入（onShow）后仍是 pending，而不是创建/加入表单
    await B.run('onShow')
    assert.equal(B.page.data.s.status,'pending')
    assert.equal(B.page.data.loading,false)
    // 再下拉刷新仍是 pending
    await B.run('reload')
    assert.equal(B.page.data.s.status,'pending')
    // 甲看到待审批申请，并保留 pending 目标
    await A.run('onShow')
    assert.equal(A.page.data.s.pending.length,1)
    // 乙撤销申请：真实页面 cancel 流程（弹窗确认）
    B.client.activate()
    B.page.cancel()
    await waitTick();await waitTick()
    assert.equal(B.page.data.s.status,'new','撤销申请后回到新用户状态')
    assert.equal(B.page.data.loading,false)
    assert.equal(B.page.data.records.length,0)

    // 再次申请：需要管理员重新生成邀请码
    await A.run('onShow')
    await A.run('invite')
    const code2=A.page.data.invite
    assert.match(code2,/^[A-F0-9]{16}$/)
    B.run('onLoad',{code:code2})
    const joined2=await B.run('action','join',{name:'爸爸',code:B.page.data.code})
    assert.equal(joined2,true)
    assert.equal(B.page.data.s.status,'pending')
    // 管理员审批通过（真实页面 action('manage')）
    await A.run('onShow')
    const reqId=A.page.data.s.pending[0].id
    assert.equal(await A.run('action','manage',{target:reqId,role:'carer'}),true)
    assert.equal(A.page.data.s.pending.length,0)
    // 乙从 pending 刷新到 ready：提示加入家庭且可见
    await B.run('onShow')
    assert.equal(B.page.data.s.status,'ready','审批通过后页面就绪')
    assert.equal(B.page.data.s.role,'carer')
    assert.ok(B.page.data.members.some(m=>m.name==='爸爸'))
    assert.equal(B.log.toasts.some(t=>/已加入家庭/.test(t)),true)
    const bMe=B.page.data.s.me
    // 乙记一笔，随后被移出：页面状态必须为 removed 且不再保留旧宝宝/记录
    B.client.activate()
    const wrote=await B.client.store.send('add',{kind:'meal',value:'南瓜泥',id:'req-t4-removed-01'})
    assert.equal(wrote.status,'ready')
    await B.run('onShow')
    assert.equal(B.page.data.s.status,'ready')
    assert.equal(B.page.data.records.length,1)
    await A.run('onShow')
    assert.equal(await A.run('action','manage',{target:bMe,role:'remove'}),true)
    // 被移出后首次重新进入
    await B.run('onShow')
    assert.equal(B.page.data.loading,false)
    assert.equal(B.page.data.s.status,'new')
    assert.equal(B.page.data.s.notice,'removed','移出通知不得丢失')
    assert.deepEqual(B.page.data.records,[])
    assert.equal(B.page.data.s.baby,undefined)
    assert.equal(B.page.data.s.me,undefined)
    // 再次 reload 仍保留 removed 提示
    await B.run('reload')
    assert.equal(B.page.data.s.notice,'removed')
    // 被移出成员不能继续读取/写入家庭
    B.client.activate()
    await assert.rejects(B.client.store.send('add',{kind:'meal',value:'不应写入',id:'req-t4-removed-02'}),/请先创建或加入家庭/)
    const bRead=await B.client.store.send('read')
    assert.deepEqual(bRead,{status:'new',notice:'removed'},'被移出后读取只返回状态与通知，不含家庭资料')

    // 拒绝申请：新成员丙提交申请，管理员拒绝
    await A.run('onShow')
    await A.run('invite')
    const code3=A.page.data.invite
    await C.run('onShow')
    assert.equal(C.page.data.s.status,'new')
    C.run('onLoad',{code:code3})
    assert.equal(C.page.data.code,code3)
    const cJoined=await C.run('action','join',{name:'奶奶',code:C.page.data.code})
    assert.equal(cJoined,true)
    assert.equal(C.page.data.s.status,'pending')
    await A.run('onShow')
    const cReq=A.page.data.s.pending[0].id
    assert.equal(await A.run('action','manage',{target:cReq,role:'remove'}),true)
    await C.run('onShow')
    assert.equal(C.page.data.loading,false)
    assert.equal(C.page.data.s.status,'new')
    assert.equal(C.page.data.s.notice,'rejected','拒绝通知不得丢失')
    assert.equal(C.page.data.s.baby,undefined)
    assert.deepEqual(C.page.data.records,[])
    // 分享邀请码仍可预填到页面（onShow 读取 app 分享缓存）
    const fakeApp={globalData:{invite:'ABCDEF0123456789'}}
    const prevGetApp=global.getApp
    global.getApp=()=>fakeApp
    try{
      await C.run('onShow')
      assert.equal(C.page.data.code,'ABCDEF0123456789','分享邀请码预填仍工作')
      assert.equal(fakeApp.globalData.invite,'')
      assert.ok(C.log.toasts.some(t=>/邀请码/.test(t)))
    }finally{
      if(prevGetApp===undefined)delete global.getApp
      else global.getApp=prevGetApp
    }
  }finally{
    fam.cleanup()
  }
})
