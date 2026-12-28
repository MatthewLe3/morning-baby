const test=require('node:test')
const assert=require('node:assert/strict')
const {search}=require('./cloudfunctions/outingSearch/search')
const point={lat:30,lng:120,kind:0}
const city=(name,id,lng)=>({fullname:name,id,location:{lat:30,lng}})
const get=async(path,params)=>{
 if(path.startsWith('geocoder'))return {result:{address_component:{city:'甲市'},ad_info:{adcode:'330101'}}}
 if(path.startsWith('district'))return {result:[[],[city('甲市',330100,120),city('乙市',330200,120.7),city('远市',330300,125)]]}
 const nearby=params.boundary.startsWith('nearby')
 const name=nearby?'甲市':'乙市'
 return {data:[{title:name+'公园',ad_info:{city:name},location:{lat:30,lng:nearby?120.1:120.8}},{title:'太远',location:{lat:30,lng:128}}]}
}
test('附近只返回15公里内地点',async()=>{
 const r=await search({...point,scope:0},get)
 assert.deepEqual(r.results.map(x=>x.name),['甲市公园'])
})
test('按定位排除本市和过远城市',async()=>{
 const r=await search({...point,scope:1},get)
 assert.deepEqual(r.targets,['乙市'])
 assert.equal(r.results[0].city,'乙市')
})
test('非法坐标和关键词不发请求',async()=>{
 for(const input of [{lat:200},{kind:8}])await assert.rejects(search({...point,scope:1,...input},get),/invalid/)
})
test('定位拒绝后不显示模拟结果，定位同意后切换到邻市自动搜索',async()=>{
 let page,allow=false
 global.Page=p=>{page=p}
 global.wx={pageScrollTo(){},getFuzzyLocation(o){if(allow)o.success({latitude:30,longitude:120});else o.fail()},
 cloud:{init(){},async callFunction({data}){return {result:await search(data,get)}}}}
 require('./app/pages/index.js')
 page.onLoad();page.setData=d=>{page.data=d}
 const tap=async(a,n=0)=>{page.act({currentTarget:{dataset:{a,n}}});await new Promise(r=>setImmediate(r))}
 await tap('tab',1);await tap('locate')
 assert.equal(page.data.live,true)
 assert.match(page.data.status,/未能获得/)
 assert.equal(page.data.results.length,0)
 allow=true;await tap('locate')
 assert.equal(page.data.results[0].name,'甲市公园')
 await tap('scope',1)
 assert.equal(page.data.results[0].name,'乙市公园')
 await tap('sample')
 assert.equal(page.data.results.length,0)
})
