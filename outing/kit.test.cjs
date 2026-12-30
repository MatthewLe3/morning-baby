const test=require('node:test'),assert=require('node:assert/strict')
const K=require('./app/kit'),T=require('./app/travel'),C=require('./app/calendar')
const places=['公园','动物园','绘本馆','餐厅','乐园'].map((name,i)=>({name,kind:[0,2,3,6,5][i],city:'上海',lat:31.2+i*.001,lng:121.4,address:'测试地址',km:i+1}))
const storage={}
let page
global.wx={getStorageSync:k=>structuredClone(storage[k]),setStorageSync:(k,v)=>storage[k]=structuredClone(v),showModal:o=>o.success({confirm:true}),showToast(){},pageScrollTo(){},cloud:{init(){},async callFunction({name,data}){
 if(name==='outingWeather')return {result:{at:'2026-12-29T08:10',temp:19,code:1,hours:[],days:[]}}
 return {result:{results:places.filter(p=>p.kind===data.kind)}}
}}}
global.Page=p=>{page=p;p.setData=d=>Object.assign(p.data,d)}
const root=require('./app/controller')
require('./app/pages/tools')
const tap=(a,n,value,v)=>page.act({currentTarget:{dataset:{a,n,v}},detail:{value}})
function start(view){
 delete storage[K.storage]
 page.data={}
 page.onLoad({view})
}
test('作息取同行最早安排、预留缓冲、夜间不推荐出门',()=>{
 const a=T.defaults(),b=T.defaults();b.times[1]='09:00'
 assert.equal(T.windowAt([a,b],480).travel,7)
 assert.equal(T.windowAt([a,b],540).travel,30)
 assert.equal(T.windowAt([a,b],1290).travel,0)
})
test('出游指数避开雷雨和已过去时段',()=>{
 const hours=[8,9,10].map((h,i)=>({at:'2026-12-01T'+String(h).padStart(2,'0')+':00',temp:22,feel:22,uv:2,rain:0,wind:3,code:i===1?95:0}))
 const fc=T.forecast({at:'2026-12-01T08:40',hours})
 assert.match(fc.best,/10:00/)
 assert.ok(fc.hours[1].score<55)
})
test('候选去重、单程限制、雨天选室内、两日分站、小睡、费用精度',()=>{
 const p=T.draft(),r=[T.defaults()]
 Object.assign(p,{span:2,nap:true,time:'12:20',rain:true,cost:['10.01','5','3','2','2','1','30']})
 p.stops=T.rank([...places,places[2]],p,r)
 assert.deepEqual(p.stops.map(a=>a.kind),[3,6,5])
 const result=T.itinerary(p,r)
 assert.ok(result.rows.some(a=>a.day===2))
 assert.ok(result.rows.some(a=>a.name.includes('小睡')))
 assert.equal(T.money(p).total,'33.02')
 assert.equal(T.money(p).balance,'超出 3.02 元')
 assert.ok(T.packing(p,r).some(a=>a.label==='雨具'))
})
test('120 种玩法及分龄、省力筛选、收藏、完成和撤销',async()=>{
 start('library')
 assert.equal(new Set(K.games.map(g=>g.title)).size,120)
 await tap('gameFilter',0,3)
 assert.equal(page.data.games.length,24)
 await tap('game',page.data.games[0].id)
 await tap('like');await tap('done')
 assert.equal(page.data.done,true)
 await tap('done');assert.equal(page.data.done,false)
 page.back();await tap('only')
 assert.equal(page.data.games.length,1)
 page.open('easy')
 assert.ok(page.data.games.length&&page.data.games.every(g=>g.tags.includes('无道具')))
})
test('多宝孕周换算、独立进度、作息、足迹可撤销且主宝宝不写入本机工具副本',async()=>{
 start('kids')
 await tap('newKid');await tap('birth',0,'2025-01-01');await tap('premature');assert.equal(page.data.c.baby.due,'');await tap('weeks',0,[7,4])
 assert.equal(page.data.c.baby.due,'2025-03-29')
 page.open('routine');await tap('time',1,'09:50')
 await tap('time',1,'18:00')
 assert.equal(page.data.c.routine.times[1],'09:50')
 page.open('detail',{p:places[0]});await tap('visit')
 page.open('passport');assert.equal(page.data.book.month,1)
 await tap('kid',0)
 assert.equal(page.data.book.month,0)
 assert.equal(storage[K.storage].children[0].baby.birth,'')
 await tap('kid',1);page.back();await tap('visit')
 assert.equal(page.data.seen,false)
})
test('地图筛选、详情心愿、行程替换、清单和预算保存恢复、返回保留筛选',async()=>{
 start('map');await tap('city',0,1);await tap('radius',undefined,5)
 assert.equal(page.data.markers.length,1)
 await tap('detail',0);await tap('wish',undefined,2)
 assert.equal(page.data.wished.label,2)
 await tap('add');assert.equal(page.data.v,'trip')
 await tap('backup',0);await tap('query');await tap('detail',0);await tap('add')
 assert.equal(page.data.plan.stops[0].kind,3)
 page.open('money');await tap('cost',0,'19.90');page.back()
 page.open('pack');await tap('packed',0);await tap('extra',5);await tap('template');page.back()
 await tap('save');await tap('new');assert.deepEqual(page.data.plan.extra,[5])
 await tap('resume',0);assert.equal(page.data.summary.total,'39.80')
 assert.deepEqual(page.data.plan.packed,[0])
 page.back();page.back();assert.equal(page.data.radius,5)
 assert.ok(!JSON.stringify(storage[K.storage]).includes('121.474'))
})
test('旧查询后返回不会覆盖新的类别或新页面',async()=>{
 start('map')
 const old=wx.cloud.callFunction
 let finish
 wx.cloud.callFunction=()=>new Promise(resolve=>{finish=resolve})
 const first=tap('city',0,1)
 wx.cloud.callFunction=old
 await tap('kind',3)
 finish({result:{results:places}})
 await first
 assert.equal(page.data.rows[0].name,'绘本馆')
 assert.equal(page.data.rows.length,1)
})

test('七类设施的服务端关键词独立，非白名单与跨城设施请求拒绝',async()=>{
 const {search}=require('./cloudfunctions/outingSearch/search')
 const args={center:1,scope:0,kind:0}
 for(const [facility,label] of T.facilities.entries()){
  let keyword
  await search({...args,facility},async(path,q)=>{keyword=q.keyword;return {data:[]}})
  assert.equal(keyword,label)
 }
 for(const other of [{facility:-1},{facility:7},{facility:'0'},{facility:1,scope:1}]){
  await assert.rejects(search({...args,...other},()=>{}),/invalid/)
 }
})

test('母婴室图标和气泡居中，拖动后重新点击，搜索起点与距离保持不变',async()=>{
 start('help')
 await tap('city',0,1)
 page.x.rows=places.slice(0,2)
 page.paint()
 const origin=page.data.point,distances=page.data.rows.map(p=>p.km)
 page.marker({detail:{markerId:1}})
 const target={lat:places[1].lat,lng:places[1].lng}
 assert.deepEqual(page.data.mapCenter,target)
 assert.equal(page.data.selected.name,places[1].name)
 page.regionChanged({detail:{type:'end',causedBy:'drag',centerLocation:{latitude:31,longitude:121}}})
 assert.deepEqual(page.data.mapCenter,{lat:31,lng:121})
 page.marker({markerId:1})
 assert.deepEqual(page.data.mapCenter,target)
 assert.deepEqual(page.data.point,origin)
 assert.deepEqual(page.data.rows.map(p=>p.km),distances)
 page.marker({markerId:0})
 assert.equal(page.data.mapCenter.lat,places[0].lat)
 await tap('kind',1)
 assert.deepEqual(page.data.mapCenter,origin)
})

const A=require('./app/advice')
const verify=require('./cloudfunctions/outingProfile/kit').verify
test('120条独立活动、八档精细筛选、道具和计时',async()=>{
 start('library')
 assert.equal(new Set(K.games.map(g=>g.steps.join(''))).size,120)
 assert.equal(new Set(K.games.map(g=>g.range)).size,8)
 for(let i=1;i<=8;i++){await tap('fine',0,i);assert.ok(page.data.games.every(g=>K.games[g.id].range===i)&&page.data.games.length)}
 await tap('game',3)
 await tap('timer');assert.equal(page.data.running,true)
 await tap('timer');assert.equal(page.data.running,false)
 await tap('done')
 const c=page.data.c
 assert.notEqual(A.nextGame(c).id,3)
 await tap('nextGame');assert.notEqual(page.data.game.id,3)
})
test('作息、节省路程、场馆实际年龄、纠正月龄、身高与雨天联动',()=>{
 const k=K.load(),c=k.children[0]
 c.baby={birth:'2024-01-01',premature:true,due:'2024-02-02'}
 assert.equal(A.months(c.baby,'2025-02-01'),11)
 c.height=80
 assert.equal(A.allowed({minHeight:90},[c]),false)
 assert.equal(A.allowed({stroller:2},[c]),false)
 const out=A.recommend(k,[c],places[0],places,true,0,480)
 assert.ok(out.rows.length)
 assert.ok(out.rows.every(a=>A.indoor(a)&&a.travel*2+a.stay+15<=out.w.usable))
 assert.equal(A.recommend(k,[c],places[0],places,false,0,680).rows.length,0)
})
test('节奏、额外费用、可用时间进入路线选择',()=>{
 const p=T.draft(),r=[T.defaults()]
 p.cost[6]='60';p.limit=65;p.energy=1
 const result=T.rank(places.map((q,i)=>({...q,fee:i===0?70:20})),p,r)
 assert.equal(result.length,1)
 assert.equal(result[0].kind,2)
 assert.equal(result[0].stay,20)
 assert.ok(T.itinerary({...p,stops:result},r).elapsed<=65)
})
test('整套雨天方案切换可恢复，预算仍在',async()=>{
 start('trip')
 page.k.plan.stops=[{...places[0],stay:40}]
 page.k.plan.cost[2]='16'
 await tap('backupAll')
 assert.equal(page.k.plan.backup[0].kind,3)
 await tap('swap');assert.equal(page.k.plan.stops[0].kind,3)
 await tap('swap');assert.equal(page.k.plan.stops[0].kind,0)
 assert.equal(page.data.summary.total,'16.00')
})
test('宝宝独立主题任务、周切换、印章与足迹分类',async()=>{
 start('weekly')
 await tap('challenge')
 assert.ok(page.data.report.done)
 page.open('kids');await tap('newKid');page.open('weekly')
 assert.equal(page.data.report.done,false)
 assert.notEqual(A.week(page.data.c,'2026-12-27').theme,A.week(page.data.c,'2026-12-28').theme)
 page.open('detail',{p:places[0]});await tap('visit')
 assert.ok(page.data.unlocked)
 page.open('passport');assert.ok(page.data.book.awards.length>=30)
 assert.equal(page.data.history.favorite,'公园')
 page.open('tracks');await tap('filter',4);assert.equal(page.data.rows.length,1)
})
test('地点关键词、个人准入条件、模板、遗漏检查和云端格式兼容',async()=>{
 start('map');await tap('city',0,1)
 await tap('search',0,'公园')
 assert.equal(page.data.rows.length,1)
 await tap('detail',0)
 await page.act({currentTarget:{dataset:{a:'rule',key:'stroller'}},detail:{value:1}})
 page.back();await tap('fit',0,2);assert.equal(page.data.rows.length,1)
 page.open('pack');await tap('scene',0,4);await tap('extra',5);await tap('template')
 await tap('scene',0,3);assert.equal(page.data.plan.extra.includes(5),false)
 await tap('scene',0,4);await tap('must',6);await tap('checkPack')
 assert.ok(page.data.packCheck.includes('雨具'))
 assert.deepEqual(page.data.plan.extra,[5])
 const json=JSON.parse(JSON.stringify(page.k))
 assert.deepEqual(verify(json),json)
})

test('微信账号探索同步同意、第二台设备恢复、修改冲突与云端删除',async()=>{
 const sync=require('./app/kitSync'),P=require('./app/profile')
 const original=P.request
 const f={};let version=0
 wx.removeStorageSync=key=>delete storage[key]
 sync.watch(null);sync.stop();delete storage[K.storage]
 P.request=async cmd=>{
  if(cmd.op==='kitRead')return {data:{account:'A',rev:f.rev||'',record:structuredClone(f.record||null)}}
  assert.equal(cmd.account,'A');assert.equal(cmd.rev,f.rev||'')
  f.record=structuredClone(verify(cmd.record));f.rev=String(++version)
  return {data:{rev:f.rev}}
 }
 try{
  const k=K.load();k.children.push(K.kid());k.children[1].height=81
  K.save(k)
  await sync.sync('enable');assert.equal(f.record.children[1].height,81)
  sync.stop();delete storage[K.storage]
  await sync.sync('enable');assert.equal(K.load().children[1].height,81)
  k.children[1].height=82;K.save(k);sync.changed()
  f.record.children[1].height=84;f.rev='external'
  await sync.sync();assert.ok(sync.status().conflict)
  assert.equal(K.load().children[1].height,82)
  await sync.sync('cloud');assert.equal(K.load().children[1].height,84)
  f.rev='';f.record=null;await sync.sync();assert.equal(K.load().children.length,1)
 }finally{P.request=original;sync.stop()}
})
test('工具页共享入口和本机档案不会注入出发位置',async()=>{
 start('game')
 assert.equal(page.data.v,'library')
 assert.equal(A.nextGame(page.data.c).values[0],1)
 page.open('matches');page.open('weekly');page.open('passport')
 assert.ok(page.data.book.awards.every(a=>a.serial&&a.tone))
 assert.equal(new Set(page.data.book.awards.map(a=>a.serial)).size,page.data.book.awards.length)
})
