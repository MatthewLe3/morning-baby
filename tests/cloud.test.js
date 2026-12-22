const test=require('node:test')
const assert=require('node:assert/strict')
require('../prepare-cloud')
const {run}=require('../cloudfunctions/family/domain')
const {toClientError}=require('../cloudfunctions/family/errors')
const start=Date.parse('2026-12-21T02:00:00Z')
const add=(id='request-100',extra={})=>({op:'add',kind:'milk',value:'90',id,...extra})

function memoryDb(){
  const docs=new Map()
  const io={
    get(collection,id){
      const key=collection+id
      return docs.has(key)?structuredClone(docs.get(key)):undefined
    },
    put(collection,id,value){docs.set(collection+id,structuredClone(value))}
  }
  let tail=Promise.resolve()
  const request=(uid,cmd,at=start)=>{
    const next=tail.then(()=>run(io,uid,cmd,at))
    tail=next.catch(()=>{})
    return next
  }
  return {docs,io,request}
}
function strictDb(){
  const docs=new Map()
  let wrote=false
  const io={
    get(collection,id){
      assert.equal(wrote,false,`事务中出现先写后读: ${collection}${id}`)
      const key=collection+id
      return docs.has(key)?structuredClone(docs.get(key)):undefined
    },
    put(collection,id,value){
      wrote=true
      docs.set(collection+id,structuredClone(value))
    }
  }
  const request=(uid,cmd,at=start)=>{
    wrote=false
    return run(io,uid,cmd,at)
  }
  return {docs,io,request}
}

test('跨家庭隔离、角色越权与参数校验',async()=>{
  const d=memoryDb()
  await d.request('a',{op:'create',name:'甲'})
  const {code}=await d.request('a',{op:'invite'})
  await d.request('b',{op:'join',code,name:'乙'})
  await d.request('c',{op:'create',name:'丙'})
  const fa=await d.request('a',{op:'read'})
  const target=fa.pending[0].id
  assert.deepEqual(await d.request('b',{op:'read'}),{status:'pending'})
  assert.ok(!JSON.stringify(await d.request('b',{op:'read'})).includes('甲'))
  await assert.rejects(d.request('b',add('req-00000001')),/等待管理员批准/)
  await assert.rejects(d.request('c',{op:'mediaUrl',ref:'cloud://x/morning/x/y.png'}),/媒体未加入家庭/)
  await assert.rejects(d.request('outsider',{...add('req-00000002')}),/请先创建或加入家庭/)

  let f=await d.request('a',{op:'read'})
  await d.request('a',{op:'manage',target,role:'viewer',version:f.version})
  const viewer=await d.request('b',{op:'read'})
  assert.equal(viewer.role,'viewer')
  await assert.rejects(d.request('b',add('req-00000003')),/只读/)
  await assert.rejects(d.request('b',{op:'saveSpace',version:viewer.version,child:'first',key:'tasks',value:[]}),/仅供查看/)
  await assert.rejects(d.request('b',{op:'reserve',type:'image',ext:'png',child:'first'}),/需要照护权限/)
  await assert.rejects(d.request('b',{op:'invite'}),/仅管理员/)

  f=await d.request('a',{op:'read'})
  await d.request('a',{op:'manage',target,role:'carer',version:f.version})
  const carer=await d.request('b',{op:'read'})
  assert.equal(carer.role,'carer')
  const added=await d.request('b',add('req-00000004'))
  assert.equal(added.records.length,1)
  await assert.rejects(d.request('b',{op:'baby',version:added.version,baby:{name:'甲',birthday:'2025-01-01',earlyDays:0,note:''}}),/仅管理员/)
  await assert.rejects(d.request('b',{op:'manage',target,role:'viewer',version:added.version}),/需要管理员/)
  await assert.rejects(d.request('b',{op:'saveSpace',version:added.version,child:'first',key:'prefs',value:{}}),/仅管理员/)
  await assert.rejects(d.request('b',{op:'toggle',kind:'milk',on:false,version:added.version}),/仅管理员/)

  const admin=await d.request('a',{op:'read'})
  // 同一时段两位成员记录相同奶量：返回结构化相似结果（不抛未标记异常），由家人判定为另一次后再写入。
  const near=await d.request('a',add('req-00000005'))
  assert.equal(near.similar.code,'RECORD_SIMILAR')
  assert.ok(near.similar.matchId)
  assert.equal(near.records.length,1,'提醒时不新增记录')
  const own=await d.request('a',{...add('req-00000005'),duplicate:'separate'})
  await assert.rejects(d.request('b',{op:'undo',id:'req-00000005',author:own.me}),/只能撤回自己/)

  await assert.rejects(d.request('a',null),/请求无效/)
  await assert.rejects(d.request('a',{op:'drop'}),/未知操作/)
  await assert.rejects(d.request('a',{op:'add',kind:'milk',value:'90',id:'bad id'}),/请重试/)
  await assert.rejects(d.request('a',{...add('req-00000006'),kind:'unknown'}),/这类记录已关闭/)
  await assert.rejects(d.request('a',{...add('req-00000007'),kind:'milk',value:'0'}),/正整数奶量/)
  await assert.rejects(d.request('a',{...add('req-00000008'),kind:'meal',value:'x'.repeat(141)}),/填写内容/)
  await assert.rejects(d.request('a',{op:'toggle',kind:'milk',on:'false',version:admin.version}),/参数无效/)
  await assert.rejects(d.request('a',{op:'baby',version:admin.version,baby:{name:'甲',birthday:'2025-01-01',earlyDays:181,note:''}}),/提前天数/)
  await assert.rejects(d.request('a',{op:'baby',version:admin.version,baby:null}),/填写内容/)
  await assert.rejects(d.request('a',{op:'saveSpace',version:admin.version,child:'first',key:'unknown',value:{}}),/未知资料/)
  await assert.rejects(d.request('a',{op:'saveSpace',version:admin.version,child:'first',key:'tasks',value:null}),/无效资料/)
  await assert.rejects(d.request('a',{op:'saveSpace',version:admin.version,child:'first',key:'tasks',value:JSON.parse('[{"title":"x","__proto__":{"polluted":true}}]')}),/数据字段无效/)
  await assert.rejects(d.request('a',{op:'saveSpace',version:admin.version,child:'first',key:'music',value:{items:'bad'}}),/无效资料/)
  await assert.rejects(d.request('a',{op:'saveSpace',version:admin.version,child:'first',key:'care',value:{}}),/无效资料/)
  await assert.rejects(d.request('a',{op:'saveSpace',version:admin.version,child:'first',key:'media',value:[null]}),/单个文件上限/)
  await assert.rejects(d.request('a',{op:'reserve',type:'exe',ext:'png',child:'first'}),/文件类型无效/)
  await assert.rejects(d.request('a',{op:'reserve',type:'image',ext:'p/ng',child:'first'}),/文件类型无效/)
  await assert.rejects(d.request('a',{op:'reserve',type:'image',ext:'png',child:'kid9'}),/刷新当前宝宝/)
  await assert.rejects(d.request('a',{op:'verify',ref:'cloud://x/morning/x/y.png'}),/文件不属于当前家庭/)

  f=await d.request('a',{op:'read'})
  await d.request('a',{op:'manage',target,role:'remove',version:f.version})
  assert.deepEqual(await d.request('b',{op:'read'}),{status:'new',notice:'removed'})
  await assert.rejects(d.request('b',add('req-00000009')),/请先创建或加入家庭/)
  assert.deepEqual(await d.request('b',{op:'cancel'}),{status:'new'})
})

test('重复请求幂等、邀请码一次性与并发写入不丢数据',async()=>{
  const d=memoryDb()
  const first=await d.request('a',{op:'create',name:'甲'})
  const again=await d.request('a',{op:'create',name:'甲'})
  assert.equal(again.status,'ready')
  assert.equal(again.name,first.name)
  assert.equal([...d.docs.keys()].filter(k=>k.startsWith('morning_families')).length,1)
  assert.equal([...d.docs.keys()].filter(k=>k.startsWith('morning_users')).length,1)

  const {code}=await d.request('a',{op:'invite'})
  const results=await Promise.allSettled([
    d.request('b',{op:'join',code,name:'乙'}),
    d.request('c',{op:'join',code,name:'丙'})
  ])
  assert.equal(results.filter(r=>r.status==='fulfilled').length,1)
  assert.equal(results.filter(r=>r.status==='rejected').length,1)
  const f=await d.request('a',{op:'read'})
  assert.equal(f.pending.length,1)
  const pendingUser=results[0].status==='fulfilled'?'b':'c'
  assert.deepEqual(await d.request(pendingUser,{op:'join',code,name:'重复'}),{status:'pending'})
  const target=f.pending[0].id
  const approved=await d.request('a',{op:'manage',target,role:'carer',version:f.version})
  assert.equal(approved.members.length,2)

  await d.request('a',add('req-10000001'))
  await d.request('a',add('req-10000001'))
  assert.equal((await d.request('a',{op:'read'})).records.length,1)
  const parallel=await Promise.all([
    d.request('a',{...add('req-10000002'),duplicate:'separate'}),
    d.request('a',{...add('req-10000003'),duplicate:'separate'})
  ])
  assert.equal(parallel[1].records.length,3)

  const before=await d.request('a',{op:'read'})
  const race=await Promise.allSettled([
    d.request('a',{op:'saveSpace',version:before.version,child:'first',key:'tasks',value:[{title:'A'}]}),
    d.request('a',{op:'saveSpace',version:before.version,child:'first',key:'tasks',value:[{title:'B'}]})
  ])
  assert.equal(race.filter(r=>r.status==='fulfilled').length,1)
  assert.equal(race.filter(r=>r.status==='rejected').length,1)
  assert.match(race.find(r=>r.status==='rejected').reason.message,/刷新/)

  const stale=await d.request('a',{op:'read'})
  const baby={name:'小宝',birthday:'2025-12-01',earlyDays:7,note:''}
  const edits=await Promise.allSettled([
    d.request('a',{op:'baby',version:stale.version,baby:{...baby,name:'甲一'}}),
    d.request('a',{op:'baby',version:stale.version,baby:{...baby,name:'甲二'}})
  ])
  assert.equal(edits.filter(r=>r.status==='fulfilled').length,1)
  assert.equal(edits.filter(r=>r.status==='rejected').length,1)
})

test('媒体多文件许可、归属校验、过期与撤权',async()=>{
  const d=memoryDb()
  await d.request('a',{op:'create',name:'甲'})
  await d.request('b',{op:'create',name:'乙'})
  const {code}=await d.request('a',{op:'invite'})
  await d.request('m',{op:'join',code,name:'家人'})
  let fa=await d.request('a',{op:'read'})
  const target=fa.pending[0].id
  let f=await d.request('a',{op:'manage',target,role:'carer',version:fa.version})

  const audio=await d.request('a',{op:'reserve',type:'audio',ext:'mp3',child:'first'})
  const cover=await d.request('a',{op:'reserve',type:'image',ext:'png',child:'first'})
  assert.equal(audio.cloudPath,'morning-media/'+audio.path)
  assert.equal(cover.cloudPath,'morning-media/'+cover.path)
  assert.equal(audio.path.split('/').length,3)
  const refAudio='cloud://env.morning-media/'+audio.path
  const refCover='cloud://env.morning-media/'+cover.path
  d.io.verifiedSize=120
  await d.request('a',{op:'verify',ref:refAudio})
  d.io.verifiedSize=60
  await d.request('a',{op:'verify',ref:refCover})
  const music={items:[{id:'t1',title:'儿歌',lang:'zh',tags:['儿歌'],type:'audio',size:120,ref:refAudio,cover:{type:'image',size:60,ref:refCover}}],lists:[],fav:[]}
  const saved=await d.request('a',{op:'saveSpace',version:f.version,child:'first',key:'music',value:music})
  assert.equal((await d.request('a',{op:'mediaUrl',ref:refCover})).ref,refCover)

  await assert.rejects(d.request('b',{op:'mediaUrl',ref:refAudio}),/媒体未加入家庭/)
  await assert.rejects(d.request('b',{op:'verify',ref:refAudio}),/文件不属于当前家庭/)
  const fb=await d.request('b',{op:'read'})
  await assert.rejects(d.request('b',{op:'saveSpace',version:fb.version,child:'first',key:'media',value:[{type:'image',size:60,ref:refAudio}]}),/不属于当前家庭/)

  const wrong='cloud://env.morning-media/morning/'+audio.path.split('/')[1]+'/bbbbbbbbbbbbbbbbbbbbbbbb.png'
  await assert.rejects(d.request('a',{op:'verify',ref:wrong}),/上传许可失效/)
  const late=await d.request('a',{op:'reserve',type:'image',ext:'png',child:'first'})
  await assert.rejects(d.request('a',{op:'verify',ref:'cloud://env.morning-media/'+late.path},start+900001),/上传许可失效/)

  await assert.rejects(d.request('a',{op:'saveSpace',version:saved.version,child:'first',key:'music',value:{...music,items:[{...music.items[0],cover:{type:'image',size:61,ref:refCover}}]}}),/媒体无有效上传许可/)
  const carer=await d.request('m',{op:'read'})
  await assert.rejects(d.request('m',{op:'saveSpace',version:carer.version,child:'first',key:'music',value:{items:[],lists:[],fav:[]}}),/仅管理员可移出媒体/)
  await assert.rejects(d.request('m',{op:'saveSpace',version:carer.version,child:'first',key:'music',value:{...music,items:[{...music.items[0],cover:{type:'image',size:99,ref:refCover}}]}}),/媒体无有效上传许可/)

  const removed=await d.request('a',{op:'saveSpace',version:saved.version,child:'first',key:'music',value:{items:[],lists:[],fav:[]}})
  await assert.rejects(d.request('a',{op:'mediaUrl',ref:refAudio}),/媒体未加入家庭/)
  const current=await d.request('a',{op:'read'})
  await d.request('a',{op:'manage',target,role:'remove',version:removed.version})
  await assert.rejects(d.request('m',{op:'mediaUrl',ref:refAudio}),/请先创建或加入家庭/)
  assert.equal(current.role,'admin')
})

test('事务内所有读取先于写入，错误信息按标记脱敏',async()=>{
  const d=strictDb()
  const created=await d.request('a',{op:'create',name:'甲'})
  const {code}=await d.request('a',{op:'invite'})
  await d.request('b',{op:'join',code,name:'乙'})
  let f=await d.request('a',{op:'read'})
  const target=f.pending[0].id
  f=await d.request('a',{op:'manage',target,role:'carer',version:f.version})
  const added=await d.request('a',add('req-20000001'))
  const history=await d.request('a',{op:'read',history:true})
  assert.deepEqual(history.history,[])
  const toggled=await d.request('a',{op:'toggle',kind:'milk',on:false,version:added.version})
  const tasks=await d.request('a',{op:'saveSpace',version:toggled.version,child:'first',key:'tasks',value:[{title:'阅读'}]})
  const baby=await d.request('a',{op:'baby',version:tasks.version,baby:{name:'小宝',birthday:'2025-12-01',earlyDays:0,note:''}})
  const reserved=await d.request('a',{op:'reserve',type:'image',ext:'png',child:'first'})
  const ref='cloud://env.morning-media/'+reserved.path
  d.io.verifiedSize=10
  await d.request('a',{op:'verify',ref})
  const media=await d.request('a',{op:'saveSpace',version:baby.version,child:'first',key:'media',value:[{type:'image',size:10,ref}]})
  await d.request('a',{op:'mediaUrl',ref})
  const undone=await d.request('a',{op:'undo',id:'req-20000001',author:added.me})
  const child=await d.request('a',{op:'newChild',child:'first',version:media.version,baby:{name:'二宝',birthday:'2025-12-01',earlyDays:0}})
  const selected=await d.request('a',{op:'selectChild',version:child.version,child:child.child,target:'first',history:true})
  assert.equal(selected.child,'first')
  const next=await d.request('a',{op:'read'})
  await d.request('a',{op:'manage',target,role:'remove',version:next.version})
  await d.request('b',{op:'read'})
  assert.equal(toClientError(new Error('boom-secret-detail')),'操作未完成，请下拉刷新后重试')
  assert.match(toClientError({errCode:-502005,message:'collection not exists'}),/尚未初始化/)
  assert.match(toClientError({code:'42P01',message:'relation "pgdoc_data.morning_users" does not exist'}),/尚未初始化/)
  assert.match(toClientError({code:'WRITE_CONFLICT',message:'transaction conflict'}),/操作冲突/)
  assert.match(toClientError({code:'DATABASE_TRANSACTION_CONFLICT',message:'database transaction conflict'}),/操作冲突/)
  const fresh=await d.request('a',{op:'read'})
  assert.ok(!fresh.records.some(r=>r.id==='req-20000001'))
  const bad=await d.request('a',{op:'baby',version:fresh.version,baby:{name:'小宝',birthday:'2025-12-01',earlyDays:181,note:''}}).catch(e=>e)
  assert.equal(bad.expose,true)
  assert.match(toClientError(bad),/提前天数/)
})

function makeCloudWx(uid,db,options={}){
  const local=new Map()
  return {
    getAccountInfoSync:()=>({miniProgram:{appId:'wx-real-appid'}}),
    getStorageSync(key){
      if(options.forbidStorage)throw Error('云端模式不应读取演示存储')
      return local.get(key)
    },
    setStorageSync(key,value){
      if(options.forbidStorage)throw Error('云端模式不应写入演示存储')
      local.set(key,value)
    },
    cloud:{
      init(){if(options.initThrows)throw Error('init failed')},
      async callFunction({name,data}){
        assert.equal(name,'family')
        if(options.fail)return options.fail(data)
        try{return {result:{ok:true,data:await db.request(uid,data)}}}
        catch(e){return {result:{ok:false,message:toClientError(e)}}}
      }
    }
  }
}
function loadStore(wx){
  delete require.cache[require.resolve('../miniprogram/utils/store')]
  global.wx=wx
  return require('../miniprogram/utils/store')
}

test('真实云模式通过云函数读写数据库，重启可读回且不触碰演示存储',async()=>{
  try{
    const d=memoryDb()
    let store=loadStore(makeCloudWx('openid-A',d,{forbidStorage:true}))
    assert.equal(store.demo,false)
    store.init()
    assert.deepEqual(await store.send(),{status:'new'})
    const created=await store.send('create',{name:'妈妈'})
    assert.equal(created.role,'admin')
    const saved=await store.saveBaby({...created.baby,name:'圆圆',birthday:'2025-12-01',earlyDays:7,note:'备忘'})
    assert.equal(saved.baby.name,'圆圆')
    const added=await store.send('add',{kind:'milk',value:'120',id:'req-30000001'})
    assert.equal(added.records.length,1)

    store=loadStore(makeCloudWx('openid-A',d,{forbidStorage:true}))
    const restored=await store.send()
    assert.equal(restored.status,'ready')
    assert.equal(restored.baby.name,'圆圆')
    assert.equal(restored.records[0].value,'120 ml')
    assert.equal(restored.role,'admin')
    assert.ok([...d.docs.keys()].some(k=>k.startsWith('morning_families')))

    const other=loadStore(makeCloudWx('openid-B',d,{forbidStorage:true}))
    assert.equal((await other.send()).status,'new')
    const createdB=await other.send('create',{name:'乙'})
    assert.equal(createdB.role,'admin')
    assert.equal((await other.send('read')).records.length,0)
  }finally{delete global.wx}
})

test('云端失败明确提示且不回退演示数据，媒体操作不改写页面状态',async()=>{
  try{
    let store=loadStore(makeCloudWx('openid-C',memoryDb(),{forbidStorage:true,fail:()=>({result:{ok:false,message:'请等待管理员批准'}})}))
    await assert.rejects(store.send(),/请等待管理员批准/)
    assert.deepEqual(store.getState(),{status:'error'})

    store=loadStore(makeCloudWx('openid-C',memoryDb(),{forbidStorage:true,fail:()=>({result:{ok:true,data:null}})}))
    await assert.rejects(store.send(),/返回异常/)
    assert.equal(store.getState().status,'error')

    store=loadStore(makeCloudWx('openid-C',memoryDb(),{forbidStorage:true,initThrows:true}))
    await assert.rejects(store.send(),/初始化失败/)
    assert.equal(store.getState().status,'error')

    const d=memoryDb()
    store=loadStore(makeCloudWx('openid-D',d,{forbidStorage:true}))
    await store.send('create',{name:'丁'})
    const before=store.getState()
    await assert.rejects(store.callCloud('mediaUrl',{ref:'cloud://x/morning/x/y.png'}),/媒体未加入家庭/)
    assert.deepEqual(store.getState(),before)
  }finally{delete global.wx}
})

test('媒体上传使用单路径短期签名地址并走统一云端错误映射',async()=>{
  try{
    const calls=[]
    const requests=[]
    let flags={reserve:false,upload:false,verify:false,url:false}
    const state={status:'ready',child:'first',role:'admin',me:'a',name:'妈妈',version:1,baby:{},members:[],enabled:[],date:'2026-12-21',records:[],space:{},children:[{id:'first',name:'小宝'}]}
    const path='morning/aaaaaaaaaaaaaaaaaaaaaaaa/bbbbbbbbbbbbbbbbbbbbbbbb.png'
    const cloudPath='morning-media/'+path
    const ref='cloud://env.morning-media/'+path
    const uploadUrl='https://env.api.tcloudbasegateway.com/v1/storages/object/upload/sign/morning-media/'+path+'?token=short-lived'
    global.wx={
      getAccountInfoSync:()=>({miniProgram:{appId:'wx-real-appid'}}),
      getStorageSync(){return undefined},
      setStorageSync(){},
      getFileSystemManager(){
        return {readFile({filePath,success,fail}){
          if(flags.read)return fail&&fail({errMsg:'read fail'})
          assert.equal(filePath,'/tmp/a.png')
          success({data:new Uint8Array([1,2,3]).buffer})
        }}
      },
      showToast(){},
      request(options){
        requests.push(options)
        if(flags.upload)return options.fail&&options.fail({errMsg:'request:fail'})
        options.success&&options.success({statusCode:200,data:{Key:path}})
      },
      cloud:{
        init(){},
        async callFunction({name,data}){
          assert.equal(name,'family');calls.push(data.op)
          if(data.op==='reserve'){
            if(flags.reserve)return {result:{ok:false,message:'需要照护权限'}}
            return {result:{ok:true,data:{path,cloudPath,ref,uploadUrl,mime:'image/png'}}}
          }
          if(data.op==='verify'){
            if(flags.verify)return {result:{ok:true,data:{size:999}}}
            assert.equal(data.ref,ref)
            return {result:{ok:true,data:{size:123}}}
          }
          if(data.op==='mediaUrl'){
            if(flags.url)return {result:{ok:false,message:'文件暂不可读'}}
            return {result:{ok:true,data:{url:'https://temp.example/file'}}}
          }
          return {result:{ok:true,data:state}}
        }
      }
    }
    delete require.cache[require.resolve('../miniprogram/utils/store')]
    delete require.cache[require.resolve('../miniprogram/utils/wechat')]
    const store=require('../miniprogram/utils/store')
    await store.send()
    const wechat=require('../miniprogram/utils/wechat')
    const page=wechat.makePage('music')
    page.onLoad()
    const asset=await page.io.persist({type:'image',size:123,path:'/tmp/a.png'})
    assert.deepEqual(asset,{type:'image',size:123,ref})
    assert.deepEqual(calls,['read','reserve','verify'])
    assert.equal(requests.length,1)
    assert.equal(requests[0].url,uploadUrl)
    assert.equal(requests[0].method,'PUT')
    assert.equal(requests[0].header['content-type'],'image/png')
    assert.equal(requests[0].data.byteLength,3)
    assert.equal(await page.io.url({ref:asset.ref}),'https://temp.example/file')

    flags={...flags,reserve:true}
    await assert.rejects(page.io.persist({type:'image',size:123,path:'/tmp/a.png'}),/需要照护权限/)
    flags={reserve:false,upload:true}
    await assert.rejects(page.io.persist({type:'image',size:123,path:'/tmp/a.png'}),/文件上传失败/)
    flags={reserve:false,upload:false,read:true}
    await assert.rejects(page.io.persist({type:'image',size:123,path:'/tmp/a.png'}),/文件上传失败/)
    flags={reserve:false,upload:false,read:false,verify:true}
    await assert.rejects(page.io.persist({type:'image',size:123,path:'/tmp/a.png'}),/上传文件校验失败/)
    flags={...flags,verify:false,url:true}
    await assert.rejects(page.io.url({ref:asset.ref}),/文件暂不可读/)
  }finally{delete global.wx}
})

test('缺少微信身份时拒绝且不访问数据库',async()=>{
  let touched=false
  const io={get(){touched=true;throw Error('不应读取数据库')},put(){touched=true;throw Error('不应写入数据库')}}
  await assert.rejects(run(io,'',{op:'read'}),/请用微信打开/)
  await assert.rejects(run(io,undefined,{op:'read'}),/请用微信打开/)
  assert.equal(touched,false)

  const Module=require('node:module')
  const original=Module._load
  let transactions=0
  const fake={
    DYNAMIC_CURRENT_ENV:Symbol('env'),
    init(){},
    getWXContext(){return {}},
    database(){return {runTransaction(){transactions++;throw Error('不应开启事务')}}}
  }
  let handler
  try{
    Module._load=function(request){
      if(request==='wx-server-sdk')return fake
      return original.apply(this,arguments)
    }
    const file=require.resolve('../cloudfunctions/family/index.js')
    delete require.cache[file]
    handler=require(file).main
  }finally{Module._load=original}
  assert.deepEqual(await handler({op:'read'}),{ok:false,message:'请用微信打开'})
  assert.equal(transactions,0)
})

function loadIndex(cloudImpl){
  const Module=require('node:module')
  const original=Module._load
  const fake={DYNAMIC_CURRENT_ENV:Symbol('env'),init(){},getWXContext:cloudImpl.getWXContext,database:cloudImpl.database}
  try{
    Module._load=function(request){
      if(request==='wx-server-sdk')return fake
      return original.apply(this,arguments)
    }
    const file=require.resolve('../cloudfunctions/family/index.js')
    delete require.cache[file]
    return require(file)
  }finally{Module._load=original}
}
function fakeTxDb(docs,options={}){
  const state={docGets:0,fallbackQueries:0,writes:0}
  const db={
    runTransaction:async cb=>{
      const tx={
        collection(name){
          return {
            doc(id){
              return {
                async get(){
                  state.docGets++
                  if(options.docGet)return options.docGet(name,id)
                  const key=name+id
                  return {data:docs.has(key)?{payload:structuredClone(docs.get(key))}:null}
                },
                async set({data}){
                  state.writes++
                  docs.set(name+id,structuredClone(data.payload))
                  return {updated:1}
                }
              }
            },
            where(query){
              return {
                limit(){
                  return {
                    async get(){
                      state.fallbackQueries++
                      if(options.queryGet)return options.queryGet(name,query)
                      const key=name+query._id
                      return {data:docs.has(key)?[{payload:structuredClone(docs.get(key))}]:[]}
                    }
                  }
                }
              }
            }
          }
        }
      }
      return cb(tx)
    }
  }
  return {db,state}
}
const missingDocError=()=>Object.assign(new Error('document.get:fail -501001 resource system error. Document not found'),{errCode:-501001})

test('PG Document 单文档缺失按 null 处理：首次 read 返回 new 且零写入',async()=>{
  const docs=new Map()
  const {db,state}=fakeTxDb(docs,{docGet:()=>Promise.reject(missingDocError())})
  const mod=loadIndex({getWXContext:()=>({OPENID:'openid-new'}),database:()=>db})
  assert.equal(mod.isMissingDocument({errCode:-501001,message:'document.get:fail -501001 resource system error. Document not found'}),true)
  assert.equal(mod.isMissingDocument({errCode:-501001,message:'collection.get:fail -501001 resource system error. Document not found'}),true)
  assert.equal(mod.isMissingDocument({errCode:-501001,message:'document.get:fail -501001 resource system error. Permission denied'}),false)
  assert.equal(mod.isMissingDocument({errCode:-501001,message:'collection.get:fail -501001 resource system error. Permission denied'}),false)
  assert.equal(mod.isMissingDocument({errCode:-501001,message:'collection.get:fail -501001 resource system error. Collection not exists'}),false)
  assert.equal(mod.isMissingDocument({errCode:-502005,message:'document.get:fail -501001 resource system error. Document not found'}),false)
  assert.equal(mod.isMissingDocument(null),false)
  const res=await mod.main({op:'read'})
  assert.deepEqual(res,{ok:true,data:{status:'new'}})
  assert.equal(state.writes,0)
  assert.equal(state.fallbackQueries,1)
})

test('PG Document 等值查询同样报缺文档时仍按 null 处理且零写入',async()=>{
  const docs=new Map()
  const collectionMissing=()=>Object.assign(new Error('collection.get:fail -501001 resource system error. Document not found'),{errCode:-501001})
  const {db,state}=fakeTxDb(docs,{docGet:()=>Promise.reject(missingDocError()),queryGet:()=>Promise.reject(collectionMissing())})
  const mod=loadIndex({getWXContext:()=>({OPENID:'openid-new'}),database:()=>db})
  const res=await mod.main({op:'read'})
  assert.deepEqual(res,{ok:true,data:{status:'new'}})
  assert.equal(state.writes,0)
  assert.equal(state.fallbackQueries,1)
})

test('已有用户 read 正常返回 ready 且零写入',async()=>{
  const d=memoryDb()
  await d.request('openid-A',{op:'create',name:'甲'},start)
  const {db,state}=fakeTxDb(d.docs)
  const mod=loadIndex({getWXContext:()=>({OPENID:'openid-A'}),database:()=>db})
  const res=await mod.main({op:'read'})
  assert.equal(res.ok,true)
  assert.equal(res.data.status,'ready')
  assert.equal(res.data.name,'甲')
  assert.equal(state.writes,0)
  assert.equal(state.fallbackQueries,0)
})

test('其他异常不被误判为缺文档，按原有错误映射返回',async()=>{
  const cases=[
    {err:{errCode:-501001,message:'document.get:fail -501001 resource system error. Permission denied'},expect:/操作未完成/},
    {err:{errCode:-501001,message:'collection.get:fail -501001 resource system error. Collection not exists'},expect:/尚未初始化/},
    {err:{errCode:-501001,message:'document.get:fail -501001 resource system error. Internal error'},expect:/操作未完成/},
    {err:{errCode:-502005,message:'collection not exists'},expect:/尚未初始化/},
    {err:{code:'DATABASE_TRANSACTION_CONFLICT',message:'database transaction conflict'},expect:/操作冲突/}
  ]
  for(const item of cases){
    const docs=new Map()
    const {db,state}=fakeTxDb(docs,{docGet:()=>Promise.reject(item.err)})
    const mod=loadIndex({getWXContext:()=>({OPENID:'openid-x'}),database:()=>db})
    const res=await mod.main({op:'read'})
    assert.equal(res.ok,false)
    assert.match(res.message,item.expect)
    assert.equal(state.fallbackQueries,0)
    assert.equal(state.writes,0)
  }
})

test('缺文档后等价查询仍失败时透传错误且不写入',async()=>{
  const docs=new Map()
  const {db,state}=fakeTxDb(docs,{
    docGet:()=>Promise.reject(missingDocError()),
    queryGet:()=>Promise.reject(Object.assign(new Error('current transaction is aborted'),{code:'DATABASE_TRANSACTION_FAILED'}))
  })
  const mod=loadIndex({getWXContext:()=>({OPENID:'openid-new'}),database:()=>db})
  const res=await mod.main({op:'read'})
  assert.equal(res.ok,false)
  assert.match(res.message,/操作冲突/)
  assert.equal(state.fallbackQueries,1)
  assert.equal(state.writes,0)
})

test('verify 与 mediaUrl 通过 PG 签名下载接口访问私有对象且不泄露 API Key',async()=>{
  const d=memoryDb()
  await d.request('openid-A',{op:'create',name:'甲'},start)
  const {db}=fakeTxDb(d.docs)
  const mod=loadIndex({getWXContext:()=>({OPENID:'openid-A',ENV:'test-env'}),database:()=>db})
  const originalKey=process.env.CLOUDBASE_APIKEY
  const originalFetch=global.fetch
  try{
    process.env.CLOUDBASE_APIKEY='fake-download-key-should-not-leak'
    global.fetch=async()=>({ok:true,status:200,json:async()=>({fullURL:'https://signed.example/upload?token=up'})})
    const reserved=await mod.main({op:'reserve',type:'image',ext:'png',child:'first'})
    assert.equal(reserved.ok,true)
    const ref=reserved.data.ref
    assert.equal(mod.signedDownloadUrl({signedURL:'/object/sign/morning-media/x'},'test-env','x'),'https://test-env.api.tcloudbasegateway.com/v1/storages/object/sign/morning-media/x')
    assert.throws(()=>mod.signedDownloadUrl({},'test-env','x'))
    const calls=[]
    global.fetch=async(url,options)=>{
      calls.push({url,options})
      if(options&&options.method==='POST')return {ok:true,status:200,json:async()=>({fullSignedURL:'https://signed.example/read?token=read'})}
      return {ok:true,status:200,arrayBuffer:async()=>new Uint8Array([1,2,3,4,5]).buffer}
    }
    const verified=await mod.main({op:'verify',ref,child:'first'})
    assert.deepEqual(verified,{ok:true,data:{size:5}})
    assert.equal(calls.length,2)
    assert.equal(calls[0].url,'https://test-env.api.tcloudbasegateway.com/v1/storages/object/sign/morning-media/'+reserved.data.path)
    assert.equal(calls[0].options.method,'POST')
    assert.equal(calls[0].options.headers.authorization,'Bearer fake-download-key-should-not-leak')
    assert.equal(calls[0].options.body,JSON.stringify({expiresIn:120}))
    assert.equal(calls[1].url,'https://signed.example/read?token=read')
    const state=await d.request('openid-A',{op:'read'},start)
    await d.request('openid-A',{op:'saveSpace',version:state.version,child:'first',key:'media',value:[{type:'image',size:5,ref}]},start)
    calls.length=0
    const media=await mod.main({op:'mediaUrl',ref})
    assert.deepEqual(media,{ok:true,data:{url:'https://signed.example/read?token=read'}})
    assert.equal(calls.length,1)
    assert.equal(calls[0].options.body,JSON.stringify({expiresIn:300}))
    assert.ok(!JSON.stringify(media).includes('fake-download-key-should-not-leak'))
    global.fetch=async()=>({ok:false,status:403,json:async()=>({message:'denied-secret-detail'})})
    assert.deepEqual(await mod.main({op:'verify',ref,child:'first'}),{ok:false,message:'文件未上传或已失效'})
    assert.deepEqual(await mod.main({op:'mediaUrl',ref}),{ok:false,message:'文件暂不可读'})
  }finally{
    if(originalKey===undefined)delete process.env.CLOUDBASE_APIKEY
    else process.env.CLOUDBASE_APIKEY=originalKey
    global.fetch=originalFetch
  }
})

test('reserve 通过云函数生成单路径短期签名上传地址且不泄露 API Key',async()=>{
  const d=memoryDb()
  await d.request('openid-A',{op:'create',name:'甲'},start)
  const originalKey=process.env.CLOUDBASE_APIKEY
  const originalFetch=global.fetch
  try{
    process.env.CLOUDBASE_APIKEY='fake-api-key-should-not-leak'
    const {db,state}=fakeTxDb(d.docs)
    const mod=loadIndex({getWXContext:()=>({OPENID:'openid-A',ENV:'test-env'}),database:()=>db})
    assert.equal(mod.signedUploadUrl({url:'/object/upload/sign/morning-media/morning/a/b.png',token:'t'},'test-env','morning/a/b.png'),'https://test-env.api.tcloudbasegateway.com/v1/storages/object/upload/sign/morning-media/morning/a/b.png?token=t')
    assert.equal(mod.signedUploadUrl({fullURL:'https://signed.example/put?token=abc'},'test-env','x'),'https://signed.example/put?token=abc')
    assert.throws(()=>mod.signedUploadUrl({fullURL:'http://insecure.example/put'},'test-env','x'))
    assert.throws(()=>mod.signedUploadUrl({},'test-env','x'))

    let requested=null
    global.fetch=async(url,options)=>{
      requested={url,options}
      return {ok:true,status:200,json:async()=>({fullURL:'https://signed.example/put?token=short-lived'})}
    }
    const res=await mod.main({op:'reserve',type:'image',ext:'png',child:'first'})
    assert.equal(res.ok,true)
    assert.equal(res.data.mime,'image/png')
    assert.match(res.data.path,/^morning\/[a-f0-9]{24}\/[a-f0-9]{24}\.png$/)
    assert.equal(res.data.ref,'cloud://test-env.morning-media/'+res.data.path)
    assert.equal(res.data.uploadUrl,'https://signed.example/put?token=short-lived')
    assert.ok(!JSON.stringify(res).includes('fake-api-key-should-not-leak'))
    assert.equal(requested.options.method,'POST')
    assert.equal(requested.options.headers.authorization,'Bearer fake-api-key-should-not-leak')
    assert.equal(requested.url,'https://test-env.api.tcloudbasegateway.com/v1/storages/object/upload/sign/morning-media/'+res.data.path)
    assert.equal(state.writes,1)

    // 相对 url + token 形态也能拼成完整 https 上传地址
    global.fetch=async()=>({ok:true,status:200,json:async()=>({url:'/object/upload/sign/morning-media/x',token:'tok'})})
    const res2=await mod.main({op:'reserve',type:'audio',ext:'mp3',child:'first'})
    assert.equal(res2.ok,true)
    assert.equal(res2.data.uploadUrl,'https://test-env.api.tcloudbasegateway.com/v1/storages/object/upload/sign/morning-media/x?token=tok')

    // 存储签名接口失败时不泄露底层报文与密钥
    global.fetch=async()=>({ok:false,status:403,json:async()=>({message:'denied-secret-detail'})})
    const failed=await mod.main({op:'reserve',type:'image',ext:'png',child:'first'})
    assert.deepEqual(failed,{ok:false,message:'上传许可生成失败，请稍后重试'})

    // 未注入 API Key 时直接拒绝，不发起外部请求
    delete process.env.CLOUDBASE_APIKEY
    let called=false
    global.fetch=async()=>{called=true;throw Error('不应请求')}
    const missing=await mod.main({op:'reserve',type:'image',ext:'png',child:'first'})
    assert.deepEqual(missing,{ok:false,message:'上传服务暂不可用，请稍后重试'})
    assert.equal(called,false)
  }finally{
    if(originalKey===undefined)delete process.env.CLOUDBASE_APIKEY
    else process.env.CLOUDBASE_APIKEY=originalKey
    global.fetch=originalFetch
  }
})
