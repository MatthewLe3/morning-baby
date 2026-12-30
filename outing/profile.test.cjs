const test=require('node:test')
const assert=require('node:assert/strict')
const {run,empty,collections}=require('./cloudfunctions/outingProfile/domain')
function fixture(){
 let db=new Map()
 return {count:()=>db.size,async send(id,event,fail=''){
   const next=structuredClone(db)
   const tx={collection:name=>({doc:owner=>{
     assert.equal(owner,id)
     const k=name+'/'+id
     return {get:async()=>({data:next.get(k)}),set:async({data})=>{if(name===fail)throw Error('offline');next.set(k,data)},remove:async()=>next.delete(k)}
   }})}
   const r=await run(tx,id,event)
   db=next
   return structuredClone(r)
 }}
}
const sample={...empty(),favorites:[3],liked:[1],trips:[{dest:2,area:0,start:1}],bookmarks:[{name:'公园',address:'湖滨路',lat:30,lng:120,city:'甲市'}]}
test('未认证拒绝，伪造账号不能读取和修改他人数据，四集合均要求禁止直连',async()=>{
 const f=fixture(),read={op:'read',owner:'a',OPENID:'a'}
 assert.ok((await f.send('',read)).error)
 const a=await f.send('a',{op:'save',version:'',data:sample})
 assert.equal(f.count(),4)
 assert.deepEqual((await f.send('b',read)).data,empty())
 assert.ok((await f.send('b',{op:'delete',version:a.version,owner:'a'})).error)
 assert.deepEqual((await f.send('a',read)).data,sample)
 const rules=require('./cloudfunctions/outingProfile/collections.json')
 for(const k of collections)assert.deepEqual(rules[k],{read:false,write:false})
})
test('同账号换设备读取、并发冲突、事务失败不产生半份数据、删除后拒绝陈旧写入',async()=>{
 const f=fixture(),save={op:'save',version:'',data:sample}
 const r=await f.send('a',save)
 assert.deepEqual(await f.send('a',{op:'read'}),r)
 assert.ok((await f.send('a',save)).error)
 await assert.rejects(f.send('a',{...save,version:r.version,data:empty()},'outing_trips'),/offline/)
 assert.deepEqual(await f.send('a',{op:'read'}),r)
 await f.send('a',{op:'delete',version:r.version})
 assert.equal(f.count(),0)
 assert.ok((await f.send('a',{...save,version:r.version})).error)
 assert.deepEqual((await f.send('a',{op:'read'})).data,empty())
})
test('拒绝重复、越界、破损数据；移除未声明字段',async()=>{
 const f=fixture()
 for(const patch of [{favorites:[1,1]},{liked:[5]},{prefs:{...sample.prefs,months:100}},{trips:[{area:1,dest:10,start:0}]},{bookmarks:[{...sample.bookmarks[0],lat:99}]}]){
   assert.ok((await f.send('a',{op:'save',version:'',data:{...sample,...patch}})).error)
 }
 assert.equal(f.count(),0)
 const r=await f.send('a',{op:'save',version:'',data:{...sample,openid:'b',rawGPS:'xx'}})
 assert.deepEqual(r.data,sample)
})
test('客户端首次取消、拒绝写入、旧数据去重迁移、地图收藏、行程、设置和清除',async()=>{
 const f=fixture(),store=new Map([['morning.outing.saved.v1',{favorites:[2,2],bookmarks:sample.bookmarks}]])
 let allow=false,offline=false,calls=0
 global.wx={showToast(){},showModal:o=>o.success({confirm:allow}),getStorageSync:k=>store.get(k),setStorageSync:(k,v)=>store.set(k,v),removeStorageSync:k=>store.delete(k),
 cloud:{init(){},callFunction:async({data})=>{calls++;if(offline)throw Error('offline');return {result:await f.send('a',data)}}}}
 const p=require('./app/profile'),s={...p.defaults(),pick:2,game:1,area:0,dest:2,start:1,results:sample.bookmarks}
 const act=(a,n=0,v=0)=>p.perform(s,a,n,v,()=>{})
 await act('save');assert.equal(calls,0);assert.equal(s.syncing,false)
 allow=true;offline=true;await act('import')
 assert.equal(p.hasLegacy(),true);assert.match(s.profileError,/无法连接/)
 offline=false;await act('import')
 assert.deepEqual(s.favorites,[2]);assert.equal(p.hasLegacy(),false)
 await act('bookmark');assert.equal(s.bookmarks.length,0);await act('bookmark')
 await act('saveTrip');await act('like');await act('pref',0,2)
 const d=(await f.send('a',{op:'read'})).data
 assert.equal(d.prefs.stage,2);assert.deepEqual(d.trips,sample.trips);assert.deepEqual(d.liked,[1]);assert.deepEqual(d.bookmarks,sample.bookmarks)
 offline=true;await act('save');assert.deepEqual(s.favorites,[2]);assert.ok(s.profileError)
 offline=false;await act('dropTrip');await act('remove')
 assert.equal(s.trips.length+s.bookmarks.length,0)
 allow=false;await act('erase');assert.equal(f.count(),4)
 allow=true;await act('erase');assert.equal(f.count(),0);assert.equal(store.size,0)
})
test('真实入口仅接受当前小程序微信上下文，错误响应不泄露内部错误',async()=>{
 const fs=require('node:fs')
 const appid=require('./project.config.json').appid
 const file=require.resolve('./cloudfunctions/outingProfile/index.js')
 const context={}
 let transactions=0
 const cloud={init(){},getWXContext:()=>context,database:()=>({runTransaction:async fn=>{
   transactions++
   return fn({collection:()=>({doc:id=>({get:async()=>{
     if(id!=='caller')throw Error('spoofed')
     if(transactions===2)throw Error('private info')
     return {data:null}
   }})})})
 }})}
 const api={}
 const bind=new Function('require','exports',fs.readFileSync(file,'utf8'))
 bind(name=>name==='wx-server-sdk'?cloud:require('./cloudfunctions/outingProfile/domain'),api)
 const event={op:'read',OPENID:'fake',APPID:appid}
 assert.ok((await api.main(event)).error)
 Object.assign(context,{OPENID:'caller',APPID:'different'})
 assert.ok((await api.main(event)).error)
 assert.equal(transactions,0)
 context.APPID=appid
 assert.deepEqual((await api.main(event)).data,empty())
 assert.deepEqual(await api.main(event),{error:'同步未完成，请刷新后重试'})
})
test('删除一个账号后其他账号的收藏与计划保持不变',async()=>{
 const f=fixture()
 const a=await f.send('a',{op:'save',version:'',data:sample})
 const b=await f.send('b',{op:'save',version:'',data:{...empty(),favorites:[1,3]}})
 await f.send('a',{op:'delete',owner:'b',version:a.version})
 assert.equal(f.count(),4)
 assert.deepEqual(await f.send('b',{op:'read'}),b)
})

global.wx={}
const {blank,merge,progress}=require('./app/companion')
test('旧版个人中心更新后仍保留宝宝档案，按账号隔离并防止删除后复活',async()=>{
 const f=fixture()
 const user=await f.send('a',{op:'save',version:'',data:sample})
 const read=async owner=>(await f.send(owner,{op:'childRead'})).data
 const init=await read('a')
 const record=blank()
 record.baby={birth:'2025-01-01',premature:true,due:'2025-02-02'}
 record.guide.name='小云'
 record.guide.days=['2025-03-01','2025-03-02','2025-03-03','2025-03-01']
 const cmd={...init,record,op:'childSave'}
 assert.ok((await f.send('b',cmd)).error)
 const res=await f.send('a',cmd)
 assert.deepEqual(res.data.record.stats.badges,[1,3])
 assert.equal((await read('b')).record,null)
 const other=await f.send('a',{op:'save',version:user.version,data:empty()})
 assert.equal((await read('a')).record.guide.name,'小云')
 assert.ok((await f.send('a',cmd)).error)
 await f.send('a',{op:'delete',version:other.version})
 assert.equal(f.count(),0)
 assert.ok((await f.send('a',{...cmd,rev:res.data.rev})).error)
})
test('拒绝无效日期、未来打卡及枚举越界，服务端忽略外部成就',async()=>{
 const f=fixture(),init=(await f.send('a',{op:'childRead'})).data
 const save=record=>f.send('a',{...init,record,op:'childSave'})
 for(const patch of [{nap:12},{face:99},{days:['2099-01-01']},{days:['2025-02-30']},{name:'名字超出长度的测试数据'}]){
   const v=blank();Object.assign(v.guide,patch)
   assert.ok((await save(v)).error)
 }
 assert.ok((await save({...blank(),baby:{birth:'2025-01-01',due:'2025-01-01',premature:true}})).error)
 assert.equal(f.count(),0)
 const ok=await save({...blank(),stats:{best:999},gps:'x'})
 assert.equal(ok.data.record.stats.best,0)
 assert.equal(ok.data.record.gps,undefined)
 assert.equal(f.count(),4)
})
test('跨设备合并打卡与撤销、冲突项按选择解决，跨月记录连续天数',()=>{
 const base=blank();base.guide.days=['2025-01-30']
 const local=structuredClone(base),cloud=structuredClone(base)
 local.guide.days=[];cloud.guide.days.push('2025-01-31')
 local.guide.name='小满';cloud.guide.name='小星';cloud.guide.face=3
 const r=merge(base,local,cloud,'local')
 assert.deepEqual(r.conflicts,['name'])
 assert.equal(r.data.guide.name,'小满')
 assert.equal(r.data.guide.face,3)
 assert.deepEqual(r.data.guide.days,['2025-01-31'])
 assert.equal(merge(base,local,cloud,'cloud').data.guide.name,'小星')
 const days=['2025-01-31','2025-02-01','2025-02-02']
 assert.equal(progress(days,'2025-02-03').streak,3)
 assert.equal(progress(days,'2025-02-04').streak,0)
})

test('仅删除档案需要最新版本，不影响原收藏、偏好或行程',async()=>{
 const f=fixture()
 const original=await f.send('a',{op:'save',version:'',data:sample})
 const {account}= (await f.send('a',{op:'childRead'})).data
 const {data}=await f.send('a',{op:'childSave',rev:'',account,record:blank()})
 assert.ok((await f.send('a',{op:'childDelete',account,rev:''})).error)
 await f.send('a',{op:'childDelete',account,rev:data.rev})
 assert.equal((await f.send('a',{op:'childRead'})).data.record,null)
 assert.deepEqual(await f.send('a',{op:'read'}),original)
})

test('本机档案经同意后迁移，离线编辑重连合并，另一台设备恢复并单独删除',async()=>{
 const f=fixture(),cacheA=new Map(),cacheB=new Map()
 const api=require('./app/companion')
 const guide=require('./app/guide')
 const calendar=require('./app/calendar')
 let ok=false,online=true,store=cacheA
 global.wx={showToast(){},showModal:o=>o.success({confirm:ok}),
  getStorageSync:k=>store.get(k),removeStorageSync:k=>store.delete(k),setStorageSync:(k,v)=>store.set(k,structuredClone(v)),
  cloud:{init(){},callFunction:async({data})=>{
   if(!online)throw Error('offline')
   return {result:await f.send('client',data)}
  }}}
 const refresh=()=>{}
 const a=blank()
 a.guide.name='小宝'
 a.guide.days=['2025-01-01','2025-01-02']
 a.baby={birth:'2024-01-01',premature:true,due:'2024-02-02'}
 await api.sync(a,refresh,'enable')
 assert.equal(f.count(),0)
 ok=true
 await api.sync(a,refresh,'enable')
 assert.ok(a.childEnabled)
 assert.equal(guide.load().name,'小宝')
 assert.equal(calendar.load().due,'2024-02-02')
 online=false
 a.guide.face=3
 wx.setStorageSync(guide.key,a.guide)
 await api.sync(a,refresh)
 assert.match(a.childNote,/重试/)
 assert.equal(guide.load().face,3)
 online=true;store=cacheB
 const b=blank()
 await api.sync(b,refresh,'enable')
 assert.equal(b.guide.name,'小宝')
 b.guide.days.push('2025-01-03')
 await api.sync(b,refresh)
 store=cacheA
 await api.sync(a,refresh)
 assert.equal(a.guide.face,3)
 assert.equal(a.guide.days.length,3)
 store=cacheB
 await api.sync(b,refresh)
 assert.equal(b.guide.face,3)
 await api.remove(b,refresh)
 assert.equal(cacheB.size,0)
 store=cacheA
 await api.sync(a,refresh)
 assert.equal(a.guide.name,'')
 assert.equal(a.childEnabled,false)
 assert.equal((await f.send('client',{op:'childRead'})).data.record,null)
})

test('编辑后立刻取消清除档案，待同步的修改仍可保存',async()=>{
 const api=require('./app/companion')
 const f=fixture(),store=new Map()
 let allow=true
 global.wx={showToast(){},showModal:o=>o.success({confirm:allow}),getStorageSync:k=>store.get(k),
   setStorageSync:(k,v)=>store.set(k,structuredClone(v)),removeStorageSync:k=>store.delete(k),
   cloud:{init(){},callFunction:async({data})=>({result:await f.send('cancel',data)})}}
 const s=blank(),refresh=()=>{}
 await api.sync(s,refresh,'enable')
 s.guide.name='小满'
 api.schedule(s,refresh)
 allow=false
 await api.remove(s,refresh)
 await new Promise(resolve=>setTimeout(resolve,650))
 assert.equal((await f.send('cancel',{op:'childRead'})).data.record.guide.name,'小满')
 assert.equal(s.childBusy,false)
})

test('探索云端跨设备读写、隔离、并发冲突、删除与拒绝出发坐标',async()=>{
 const f=fixture(),k=require('./app/kit').load()
 const read=async id=>(await f.send(id,{op:'kitRead'})).data
 const {account,rev}=await read('alice')
 const cmd={op:'kitSave',record:k,rev,account}
 assert.ok((await f.send('alice',{...cmd,record:{...k,origin:{lat:30}}})).error)
 const saved=await f.send('alice',cmd)
 assert.ok(saved.data?.rev)
 assert.ok((await f.send('alice',cmd)).error)
 assert.ok((await f.send('bob',cmd)).error)
 assert.equal((await read('bob')).record,null)
 assert.deepEqual((await read('alice')).record,k)
 await f.send('alice',{op:'kitClearChildren',account,rev:saved.data.rev})
 const next=await read('alice')
 assert.equal(next.record.children,undefined)
 assert.deepEqual(next.record.plan,k.plan)
 await f.send('alice',{op:'kitDelete',account,rev:next.rev})
 assert.equal((await read('alice')).record,null)
})
