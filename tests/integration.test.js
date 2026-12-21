const test=require('node:test')
const assert=require('node:assert/strict')
require('../prepare-cloud')
const {run}=require('../cloudfunctions/family/domain')
const {toClientError}=require('../cloudfunctions/family/errors')
const start=Date.parse('2026-12-21T02:00:00Z')
const DAY=86400000

function makeDb(){
  const docs=new Map()
  let now=start
  let size
  let tail=Promise.resolve()
  return {
    docs,
    now:()=>now,
    setNow:v=>{now=v},
    setVerifiedSize:v=>{size=v},
    verifiedSize:()=>size,
    request(uid,cmd,at=now,verifiedSize=size){
      const io={
        verifiedSize,
        get(collection,id){
          const key=collection+id
          return docs.has(key)?structuredClone(docs.get(key)):undefined
        },
        put(collection,id,value){docs.set(collection+id,structuredClone(value))}
      }
      const next=tail.then(()=>run(io,uid,cmd,at))
      tail=next.catch(()=>{})
      return next
    }
  }
}
function loadStore(wx){
  delete require.cache[require.resolve('../miniprogram/utils/store')]
  global.wx=wx
  return require('../miniprogram/utils/store')
}
function makeClient(uid,db){
  const wx={
    getAccountInfoSync:()=>({miniProgram:{appId:'wx-real-appid'}}),
    getStorageSync(){throw Error('云端模式不应读取演示存储')},
    setStorageSync(){throw Error('云端模式不应写入演示存储')},
    cloud:{
      init(){},
      async callFunction({name,data}){
        assert.equal(name,'family')
        try{
          const at=db.now()
          const verifiedSize=data.op==='verify'?db.verifiedSize():undefined
          return {result:{ok:true,data:await db.request(uid,data,at,verifiedSize)}}
        }catch(e){return {result:{ok:false,message:toClientError(e)}}}
      }
    }
  }
  const store=loadStore(wx)
  const call=(fn,op,data)=>{global.wx=wx;return fn(op,data)}
  return {
    uid,wx,store,
    send:(op='read',data={})=>call(store.send,op,data),
    callCloud:(op,data={})=>call(store.callCloud,op,data),
    state:()=>store.getState()
  }
}

test('双账号邀请申请审批、同家庭读写、跨天与重启持久化',async()=>{
  try{
    const db=makeDb()
    const A=makeClient('openid-A',db)
    const B=makeClient('openid-B',db)
    assert.deepEqual(await A.send(),{status:'new'})
    assert.equal(db.docs.size,0,'新用户只读不应写入')
    const created=await A.send('create',{name:'妈妈'})
    assert.equal(created.status,'ready')
    assert.equal(created.role,'admin')
    assert.equal(created.baby.name,'小宝')
    const saved=await A.send('baby',{baby:{name:'圆圆',birthday:'2025-12-01',earlyDays:7,note:'共同照护'}})
    assert.equal(saved.baby.name,'圆圆')

    const invited=await A.send('invite')
    assert.match(invited.code,/^[A-F0-9]{16}$/)
    const inviteEntry=[...db.docs.entries()].find(([k])=>k==='morning_invites'+invited.code)
    assert.ok(inviteEntry)
    assert.equal(inviteEntry[1].expires,start+900000)
    assert.equal(inviteEntry[1].used,undefined)

    assert.deepEqual(await B.send(),{status:'new'})
    await assert.rejects(B.send('join',{name:'爸爸',code:'123'}),/请检查邀请码/)
    await assert.rejects(B.send('join',{name:'爸爸',code:'FFFFFFFFFFFFFFFF'}),/邀请码无效/)
    const joined=await B.send('join',{name:'爸爸',code:invited.code.toLowerCase()})
    assert.deepEqual(joined,{status:'pending'})
    const pendingView=await B.send()
    assert.deepEqual(pendingView,{status:'pending'})
    assert.ok(!JSON.stringify(pendingView).includes('圆圆'))
    await assert.rejects(B.send('add',{kind:'milk',value:'90',id:'req-b-00000001'}),/请等待管理员批准/)
    await assert.rejects(B.send('invite'),/请等待管理员批准/)
    await assert.rejects(B.callCloud('reserve',{type:'image',ext:'png',child:'first'}),/请等待管理员批准/)

    const adminView=await A.send()
    assert.equal(adminView.pending.length,1)
    const target=adminView.pending[0].id
    assert.equal(adminView.pending[0].name,'爸爸')
    await assert.rejects(B.send('manage',{target,role:'carer'}),/请等待管理员批准/)
    await assert.rejects(A.send('manage',{target,role:'admin'}),/无效角色/)
    await A.send()
    await assert.rejects(A.send('manage',{target:'not-exist',role:'carer'}),/还没有家庭访问权限/)
    await A.send()
    await assert.rejects(A.send('manage',{target,role:'carer',version:adminView.version-1}),/刷新/)
    await A.send()
    const approved=await A.send('manage',{target,role:'carer'})
    assert.equal(approved.members.length,2)

    const bView=await B.send()
    assert.equal(bView.status,'ready')
    assert.equal(bView.role,'carer')
    assert.equal(bView.name,'爸爸')
    assert.equal(bView.me,target)
    assert.notEqual(bView.me,approved.me)
    assert.deepEqual(bView.baby,approved.baby)
    assert.equal(bView.child,approved.child)
    assert.deepEqual(bView.members,approved.members)

    const a1=await A.send('add',{kind:'milk',value:'120',id:'req-a-00000001'})
    assert.equal(a1.records.length,1)
    const b1=await B.send()
    assert.equal(b1.records.length,1)
    assert.equal(b1.records[0].value,'120 ml')
    assert.equal(b1.records[0].by,'妈妈')
    const b2=await B.send('add',{kind:'meal',value:'吃了南瓜泥',id:'req-b-00000002',by:'妈妈',author:'fake',uid:'openid-A'})
    assert.equal(b2.records.length,2)
    const spoof=b2.records.find(r=>r.id==='req-b-00000002')
    assert.equal(spoof.by,'爸爸')
    assert.equal(spoof.author,target)
    const dup=await B.send('add',{kind:'meal',value:'吃了南瓜泥',id:'req-b-00000002'})
    assert.equal(dup.records.length,2)
    const a2=await A.send()
    assert.equal(a2.records.length,2)
    assert.ok(a2.records.some(r=>r.value==='吃了南瓜泥'&&r.by==='爸爸'))
    await assert.rejects(B.send('undo',{id:'req-a-00000001',author:approved.me}),/只能撤回自己/)
    await B.send()
    await assert.rejects(B.send('baby',{baby:{...bView.baby,name:'改名'}}),/仅管理员/)
    await B.send()
    await A.send('baby',{baby:{...a2.baby,name:'圆圆二号'}})
    assert.equal((await B.send()).baby.name,'圆圆二号')

    db.setNow(start+DAY)
    const bNext=await B.send()
    assert.equal(bNext.records.length,0)
    const bHistory=await B.send('read',{history:true})
    assert.ok(bHistory.history.some(r=>r.value==='120 ml'))
    const aNext=await A.send()
    assert.equal(aNext.records.length,0)
    await A.send('add',{kind:'sleep',value:'午睡一小时',id:'req-a-day2-001'})

    const A2=makeClient('openid-A',db)
    const B2=makeClient('openid-B',db)
    const aRestart=await A2.send()
    assert.equal(aRestart.status,'ready')
    assert.equal(aRestart.baby.name,'圆圆二号')
    const bRestart=await B2.send()
    assert.equal(bRestart.status,'ready')
    assert.equal(bRestart.role,'carer')
    assert.equal(bRestart.records.length,1)
    assert.equal(bRestart.records[0].value,'午睡一小时')
    const bRestartHistory=await B2.send('read',{history:true})
    assert.ok(bRestartHistory.history.some(r=>r.value==='120 ml'))

    const C=makeClient('openid-C',db)
    await assert.rejects(C.send('join',{name:'丙',code:invited.code}),/邀请码已使用/)
  }finally{delete global.wx}
})

test('邀请撤销/拒绝/过期、已有家庭、自邀、非法审批与撤权',async()=>{
  try{
    const db=makeDb()
    const A=makeClient('openid-A',db)
    const B=makeClient('openid-B',db)
    await A.send('create',{name:'甲'})
    const inv1=(await A.send('invite')).code
    await B.send('join',{name:'乙',code:inv1})
    assert.deepEqual(await B.send('cancel'),{status:'new'})
    assert.deepEqual(await B.send(),{status:'new'})
    assert.equal((await A.send()).pending.length,0)
    await assert.rejects(B.send('join',{name:'乙',code:inv1}),/邀请码已使用/)

    const inv2=(await A.send('invite')).code
    const C=makeClient('openid-C',db)
    await C.send('join',{name:'丙',code:inv2})
    let view=await A.send()
    assert.equal(view.pending.length,1)
    const targetC=view.pending[0].id
    await A.send('manage',{target:targetC,role:'remove'})
    assert.deepEqual(await C.send(),{status:'new',notice:'rejected'})
    await assert.rejects(C.send('add',{kind:'milk',value:'90',id:'req-c-00000001'}),/请先创建或加入家庭/)
    assert.equal((await A.send()).pending.length,0)

    const inv3=(await A.send('invite')).code
    const D=makeClient('openid-D',db)
    await D.send('create',{name:'丁'})
    await assert.rejects(D.send('join',{name:'丁',code:inv3}),/已在家庭中/)
    await assert.rejects(A.send('join',{name:'甲',code:inv3}),/已在家庭中/)

    const inv4=(await A.send('invite')).code
    const E=makeClient('openid-E',db)
    db.setNow(start+900000)
    await assert.rejects(E.send('join',{name:'戊',code:inv4}),/已过期/)
    db.setNow(start)

    const current=await A.send()
    await assert.rejects(A.send('manage',{target:current.me,role:'remove'}),/角色无效/)
    await A.send()
    await assert.rejects(A.send('manage',{target:'missing',role:'viewer'}),/还没有家庭访问权限/)
    await A.send()

    await B.send('join',{name:'乙',code:inv3})
    let a=await A.send()
    const targetB=a.pending[0].id
    await assert.rejects(A.send('manage',{target:targetB,role:'viewer',version:a.version-1}),/刷新/)
    await A.send()
    await A.send('manage',{target:targetB,role:'carer'})
    await assert.rejects(B.send('manage',{target:targetB,role:'viewer'}),/需要管理员权限/)
    await B.send()
    const added=await B.send('add',{kind:'milk',value:'100',id:'req-b-00000010'})
    assert.equal(added.records.length,1)
    await A.send('manage',{target:targetB,role:'viewer'})
    const bViewer=await B.send()
    assert.equal(bViewer.role,'viewer')
    await assert.rejects(B.send('add',{kind:'milk',value:'101',id:'req-b-00000011'}),/只读/)
    await assert.rejects(B.send('reserve',{type:'image',ext:'png',child:'first'}),/需要照护权限/)
    await B.send()
    await A.send('manage',{target:targetB,role:'carer'})
    await B.send()
    const b2=await B.send('add',{kind:'meal',value:'面条',id:'req-b-00000012'})
    assert.ok(b2.records.some(r=>r.id==='req-b-00000012'))
    await A.send()
    await A.send('manage',{target:targetB,role:'remove'})
    assert.deepEqual(await B.send(),{status:'new',notice:'removed'})
    await assert.rejects(B.send('add',{kind:'milk',value:'102',id:'req-b-00000013'}),/请先创建或加入家庭/)
    await assert.rejects(B.callCloud('mediaUrl',{ref:'cloud://env.morning-media/morning/aaaaaaaaaaaaaaaaaaaaaaaa/bbbbbbbbbbbbbbbbbbbbbbbb.png'}),/请先创建或加入家庭/)
    const aAfter=await A.send()
    assert.equal(aAfter.members.length,1)
    assert.equal((await B.send('create',{name:'新家'})).status,'ready')
    assert.equal((await B.send()).notice,undefined)
  }finally{delete global.wx}
})

test('媒体白名单、桶与归属校验、短期许可与移出撤权',async()=>{
  try{
    const db=makeDb()
    const A=makeClient('openid-A',db)
    const B=makeClient('openid-B',db)
    const C=makeClient('openid-C',db)
    await A.send('create',{name:'甲'})
    const code=(await A.send('invite')).code
    await B.send('join',{name:'乙',code})
    const a=await A.send()
    await A.send('manage',{target:a.pending[0].id,role:'carer'})
    await B.send()
    await C.send('create',{name:'丙'})

    await assert.rejects(A.callCloud('reserve',{type:'image',ext:'exe',child:'first'}),/文件类型无效/)
    await assert.rejects(A.callCloud('reserve',{type:'audio',ext:'png',child:'first'}),/文件类型无效/)
    await assert.rejects(A.callCloud('reserve',{type:'video',ext:'png',child:'first'}),/文件类型无效/)
    await assert.rejects(A.callCloud('reserve',{type:'image',ext:'p/ng',child:'first'}),/文件类型无效/)
    await assert.rejects(A.callCloud('reserve',{type:'image',ext:'png',child:'kid9'}),/刷新当前宝宝/)

    const img=await B.callCloud('reserve',{type:'image',ext:'png',child:'first'})
    assert.match(img.path,/^morning\/[a-f0-9]{24}\/[a-f0-9]{24}\.png$/)
    assert.equal(img.cloudPath,'morning-media/'+img.path)
    assert.equal(img.mime,'image/png')
    const ref='cloud://test-env.morning-media/'+img.path
    db.setVerifiedSize(123)
    assert.equal((await B.callCloud('verify',{ref,child:'first'})).size,123)

    const imgA=await A.callCloud('reserve',{type:'image',ext:'png',child:'first'})
    const refA='cloud://env.morning-media/'+imgA.path
    await assert.rejects(A.callCloud('verify',{ref,child:'first'}),/上传许可失效/)
    await assert.rejects(A.callCloud('verify',{ref:'cloud://env.other-bucket/'+img.path,child:'first'}),/文件标识无效/)
    const wrongFamily='cloud://env.morning-media/morning/aaaaaaaaaaaaaaaaaaaaaaaa/'+img.path.split('/').pop()
    await assert.rejects(A.callCloud('verify',{ref:wrongFamily,child:'first'}),/文件不属于当前家庭/)
    await assert.rejects(A.callCloud('verify',{ref:'cloud://env.morning-media/morning/../x.png',child:'first'}),/文件不属于当前家庭/)
    const late=await B.callCloud('reserve',{type:'image',ext:'png',child:'first'})
    db.setNow(start+900001)
    db.setVerifiedSize(10)
    await assert.rejects(B.callCloud('verify',{ref:'cloud://env.morning-media/'+late.path,child:'first'}),/上传许可失效/)
    db.setNow(start)
    db.setVerifiedSize(123)

    const audio=await B.callCloud('reserve',{type:'audio',ext:'mp3',child:'first'})
    const refAudio='cloud://env.morning-media/'+audio.path
    db.setVerifiedSize(20971521)
    await assert.rejects(B.callCloud('verify',{ref:refAudio,child:'first'}),/文件超过上限/)
    db.setVerifiedSize(77)
    assert.equal((await B.callCloud('verify',{ref:refAudio,child:'first'})).size,77)

    await B.send('saveSpace',{key:'media',value:[{type:'image',size:123,ref}]})
    assert.equal((await A.callCloud('mediaUrl',{ref})).ref,ref)
    assert.equal((await B.callCloud('mediaUrl',{ref})).ref,ref)
    await assert.rejects(C.callCloud('mediaUrl',{ref}),/媒体未加入家庭/)

    // 保存音乐时不应受同宝宝已有照片影响；每个 key 独立比较新增/移出。
    await B.send('saveSpace',{key:'music',value:{items:[{id:'t1',title:'儿歌',lang:'zh',tags:['儿歌'],type:'audio',size:77,ref:refAudio}],lists:[],fav:[]}})
    assert.equal((await A.callCloud('mediaUrl',{ref:refAudio})).ref,refAudio)

    await assert.rejects(B.send('saveSpace',{key:'media',value:[{type:'image',size:124,ref}]}),/媒体无有效上传许可/)
    await B.send()
    await assert.rejects(B.send('saveSpace',{key:'media',value:[{type:'video',size:123,ref}]}),/媒体无有效上传许可/)
    await B.send()
    await assert.rejects(B.send('saveSpace',{key:'media',value:[]}),/仅管理员可移出媒体/)
    await B.send()
    await A.send()
    await A.send('saveSpace',{key:'media',value:[]})
    await assert.rejects(A.callCloud('mediaUrl',{ref}),/媒体未加入家庭/)
    await assert.rejects(B.callCloud('mediaUrl',{ref}),/媒体未加入家庭/)
    await B.send()
    await assert.rejects(B.send('saveSpace',{key:'media',value:[{type:'image',size:123,ref}]}),/媒体无有效上传许可/)
    await B.send()
    // 音频许可未受影响，仍可读取
    assert.equal((await A.callCloud('mediaUrl',{ref:refAudio})).ref,refAudio)
    // 移出成员后不能再读取家庭媒体
    const admin=await A.send()
    await A.send('manage',{target:admin.members.find(m=>m.name==='乙').id,role:'remove'})
    await assert.rejects(B.callCloud('mediaUrl',{ref:refAudio}),/请先创建或加入家庭/)
  }finally{delete global.wx}
})
