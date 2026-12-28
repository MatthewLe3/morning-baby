const test=require('node:test')
const assert=require('node:assert/strict')
const {calculate}=require('./app/calendar')
const {centers,plan}=require('./app/explore')
const {search}=require('./cloudfunctions/outingSearch/search')
const {requestURL}=require('./cloudfunctions/outingSearch/request')
const {normalize,empty}=require('./cloudfunctions/outingProfile/domain')

test('今天是启动页和中间按钮',()=>{
 const app=require('./app/app.json')
 assert.equal(require('./app/navigation')[2].id,0)
 assert.equal(app.pages[0],'pages/index')
 assert.equal(app.tabBar.list[2].pagePath,app.pages[0])
})
test('实际月龄从出生算，纠正月龄从预产期算',()=>{
 const b={birth:'2025-01-01',premature:true,due:'2025-02-02'}
 const r=calculate(b,'2025-03-02')
 assert.equal(r.actual,'2个月1天')
 assert.equal(r.minDue,'2025-01-02')
 assert.equal(calculate({birth:'2024-02-28'},'2024-02-29').minDue,'2024-02-29')
 assert.equal(r.corrected,'1个月0天')
 assert.equal(calculate(b,'2025-02-01').corrected,'还差1天')
 assert.equal(calculate({birth:'2024-01-31'},'2024-02-29').actual,'1个月0天')
 assert.equal(calculate({...b,premature:false},'2025-03-02').corrected,'')
})
test('腾讯签名按原始中文排序，传输时编码',()=>{
 const url=requestURL('place/v1/search',{keyword:'公园',boundary:'region(苏州市,0)'},'fake','test')
 const raw='/ws/place/v1/search?boundary=region(苏州市,0)&key=fake&keyword=公园test'
 assert.equal(url.searchParams.get('sig'),require('crypto').createHash('md5').update(raw).digest('hex'))
 assert.equal(url.searchParams.get('keyword'),'公园')
})
test('手选城市跳过逆地址解析，忽略伪造坐标，复用同一查询',async()=>{
 assert.deepEqual(centers,require('./cloudfunctions/outingSearch/centers.json'))
 const params={center:1,scope:0,kind:0,lat:0,lng:0}
 let calls=0
 const api=async(path,q)=>{
   calls++
   assert.equal(path,'place/v1/search')
   assert.ok(q.boundary.startsWith('nearby('+centers[1].slice(1).join(',')+','))
   return {data:[]}
 }
 assert.equal((await search(params,api)).city,'上海市')
 await search(params,api)
 assert.equal(calls,1)
})
test('邻市额度耗尽立即停查并保留已查到的地点，可生成和保存行程',async()=>{
 let calls=0
 const cities=['甲市','乙市','丙市'].map((fullname,i)=>({id:320100+i*100,fullname,location:{lat:31.2,lng:121-i/10}}))
 const r=await search({center:1,scope:1,kind:3},async path=>{
   if(path==='district/v1/list')return {result:[[],cities]}
   if(++calls>1)throw Object.assign(Error('quota'),{mapCode:121})
   return {data:[{title:'儿童图书馆',location:cities[0].location}]}
 })
 assert.equal(calls,2)
 assert.equal(r.quota,true)
 assert.equal(r.missed.length,2)
 const venue=r.results[0]
 const trip=plan(venue,3,venue.km,0)
 const data=normalize({...empty(),trips:[{venue,kind:3,start:0,travel:trip.travel}]})
 assert.equal(data.trips[0].venue.name,'儿童图书馆')
 assert.equal(data.trips[0].venue.km,undefined)
})
test('首个城市额度耗尽保留错误码',async()=>{
 await assert.rejects(search({center:0,scope:0,kind:0},async()=>{throw Object.assign(Error('quota'),{mapCode:121})}),{mapCode:121})
})
