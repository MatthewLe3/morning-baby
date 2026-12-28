const test=require('node:test')
const assert=require('node:assert/strict')
const fs=require('node:fs')
const routes=require('./app/app.json').pages
for(const route of routes){
 test(route+' 分享菜单、好友落地页、朋友圈与隐私隔离',()=>{
   let page,menu
   global.wx={getStorageSync(){},showShareMenu(o){menu=o.menus}}
   global.Page=p=>{page=p;p.setData=d=>p.data=d}
   require('./app/'+route)
   page.onLoad()
   page.onShow()
   assert.deepEqual(menu,['shareAppMessage','shareTimeline'])
   const cards=()=>[page.onShareAppMessage({from:'menu'}),page.onShareTimeline(),page.onShareAppMessage({from:'button'})]
   const original=cards()
   Object.assign(page.data,{bookmarks:[{name:'隐私测试'}],baby:{birth:'2025-01-01'},cityLabel:'私人地址',realPlan:{name:'私密行程'}})
   assert.deepEqual(cards(),original)
   const [friend,timeline,app]=original
   assert.equal(friend.path,'/'+route)
   assert.deepEqual(Object.keys(friend).sort(),['imageUrl','path','title'])
   assert.equal(app.path,'/pages/index')
   assert.equal(timeline.query,'')
   assert.deepEqual(Object.keys(timeline).sort(),['imageUrl','query','title'])
   for(const card of original){
     assert.ok(card.title)
     assert.match(card.imageUrl,/^\/share\/[a-z]+\.png$/)
     assert.ok(fs.existsSync(__dirname+'/app'+card.imageUrl))
   }
 })
}
