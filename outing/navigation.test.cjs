const test=require('node:test')
const assert=require('node:assert/strict')

function setup(){
 delete require.cache[require.resolve('./app/controller')]
 delete require.cache[require.resolve('./app/profile')]
 const calls=[]
 let route
 global.wx={
   hideShareMenu(){},pageScrollTo(){},getStorageSync(){},
   switchTab({url}){route=url},
   showModal(o){o.success({confirm:false})},
   cloud:{init(){},callFunction({name,data}){
     return new Promise(resolve=>calls.push({name,data,finish:result=>resolve({result})}))
   }}
 }
 function page(id){
   let p
   global.Page=x=>{p=x}
   require('./app/controller')(id)
   p.setData=data=>{p.data=data}
   p.onLoad()
   p.tap=(a,n=0)=>p.act({currentTarget:{dataset:{a,n}},detail:{value:n}})
   return p
 }
 return {calls,page,route:()=>route}
}
const weather={temp:16,code:0,at:'2026-01-01T09:00'}
const city={city:'上海市',targets:['苏州市'],missed:[],results:[{city:'苏州市',name:'测试公园',lat:31.3,lng:120.6,km:80}]}
test('首页选城市后直接进入周边游，复用进行中的天气请求，行程可恢复',async()=>{
 const {calls,page,route}=setup()
 const home=page(0)
 home.onShow()
 const pending=home.tap('manual',1)
 home.tap('city')
 assert.equal(route(),'/pages/near')
 const near=page(1)
 const search=near.onShow()
 assert.deepEqual(calls.map(c=>c.name),['outingWeather','outingSearch'])
 assert.equal(calls[1].data.scope,1)
 assert.equal(calls[1].data.center,1)
 calls[1].finish(city)
 await search
 calls[0].finish(weather)
 await pending
 assert.match(near.data.forecast.text,/16°C/)
 near.tap('planResult')
 assert.equal(route(),'/pages/plan')
 const plan=page(3)
 plan.onShow()
 assert.equal(plan.data.dest.name,'测试公园')
 assert.equal(plan.data.route[1].name,'测试公园')
 near.onShow()
 assert.equal(calls.length,2)
})
test('切换城市后忽略旧请求，当前城市失败可重试，取消删除不清空状态',async()=>{
 const {page,calls}=setup()
 const p=page(1)
 p.onShow()
 const old=p.tap('manual',0)
 const current=p.tap('manual',1)
 calls[2].finish(weather)
 calls[3].finish({error:'地点搜索额度受限'})
 await current
 calls[0].finish({...weather,temp:30})
 calls[1].finish({...city,city:'北京市'})
 await old
 assert.match(p.data.status,/额度受限/)
 assert.match(p.data.forecast.text,/16°C/)
 const retry=p.tap('retry')
 await p.tap('erase')
 assert.equal(p.data.busy,true)
 assert.equal(calls.length,5)
 calls[4].finish(city)
 await retry
 assert.equal(p.data.busy,false)
 assert.equal(p.data.results.length,1)
 assert.equal(p.data.cityLabel,'上海市中心')
})
test('同步偏好不改变已显示结果的类别',async()=>{
 const {page,calls}=setup()
 const p=page(1)
 p.onShow()
 const pending=p.tap('manual',1)
 calls[0].finish(weather)
 calls[1].finish(city)
 await pending
 const profile=require('./app/profile')
 const s=p.state
 s.connected=true
 const sync=profile.perform(s,'pref',5,4,()=>{})
 calls[2].finish({version:'v',data:calls[2].data.data})
 await sync
 assert.equal(s.prefs.interest,4)
 assert.equal(s.kind,s.results[0].kind)
})
