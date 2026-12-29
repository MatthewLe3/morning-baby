const test=require('node:test')
const assert=require('node:assert/strict')
const guide=require('./app/guide')
const age={today:'2026-03-03',actual:'14个月',corrected:'12个月'}
const data=[
 {name:'花园',address:'上海市黄浦区东路',city:'上海市',km:1,kind:0,index:0},
 {name:'儿童公园',address:'上海市静安区西路',city:'上海市',km:2,kind:0,index:1,marked:true}
]
const sample=()=>({guide:guide.defaults(),word:'',turnTask:0,prefs:{mode:0},scope:0,town:0,travelMode:-1,radius:0})
test('区县、距离、收藏、关键词联动，排序保留原索引',()=>{
 const s=sample(),view=()=>guide.present(s,age,data,['公园'])
 assert.deepEqual(view().towns,['全部区域','黄浦区','静安区'])
 s.sort=1
 assert.equal(view().visible[0].index,1)
 Object.assign(s,{word:'西路',onlySaved:true,town:2,radius:1})
 assert.equal(view().visible.length,0)
 s.radius=2
 assert.equal(view().visible[0].index,1)
})
test('邻市按城市过滤，不混入本地行政区',()=>{
 const s={...sample(),scope:1,town:1}
 const view=guide.present(s,age,data,['公园'])
 assert.equal(view.town,'上海市')
 assert.equal(view.visible.length,2)
})
test('本机档案、挑战和按时回家建议不进入分享及个人云数据',()=>{
 let page
 const saved=new Map()
 global.wx={setStorageSync:(k,v)=>saved.set(k,v),getStorageSync:k=>saved.get(k),pageScrollTo(){},hideShareMenu(){}}
 global.Page=p=>{page=p;p.setData=d=>p.data=d}
 require('./app/controller')(0)
 page.onLoad()
 const tap=(a,n=0,value=n)=>page.act({currentTarget:{dataset:{a,n}},detail:{value}})
 tap('nickname',0,'团团')
 tap('stamp')
 assert.equal(page.data.weekly,1)
 assert.equal(guide.load().name,'团团')
 assert.ok(!JSON.stringify(page.onShareAppMessage()).includes('团团'))
 tap('stamp')
 assert.equal(page.data.weekly,0)
 tap('field',4,1)
 tap('field',5,1)
 tap('start',4)
 assert.ok(page.data.slack<0)
 assert.ok(page.data.latest>=0)
 tap('latest')
 assert.ok(page.data.slack>=0)
 assert.equal(page.data.dest.mins,20)
 assert.equal(saved.size,1)
})
test('跨月七日统计自动过期，预产期前不推荐勺子挑战',()=>{
 const s=sample()
 s.guide.days=['2026-02-23','2026-02-28','2026-03-03']
 s.guide.love=5
 for(let i=0;i<10;i++){
   s.turnTask=i
   const v=guide.present(s,{...age,corrected:'还差2天'},[],[])
   assert.equal(v.weekly,2)
   assert.notEqual(v.task[3],4)
 }
})

test('时长包含往返、休息和档案游玩时长，周边游使用独立时长',()=>{
 const s={...sample(),slot:1,travelMode:1}
 const view=()=>guide.present(s,age,data,['公园'])
 assert.equal(view().visible.length,0)
 s.guide.stay=1
 assert.deepEqual(view().visible.map(r=>r.total),[75])
 s.scope=1
 assert.equal(view().visible.length,2)
 assert.equal(view().slots[1].label,'4 小时')
})
