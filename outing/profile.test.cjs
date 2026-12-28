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
