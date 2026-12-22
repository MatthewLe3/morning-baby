const test=require('node:test')
const assert=require('node:assert/strict')
require('../prepare-cloud')
const {run}=require('../cloudfunctions/family/domain')
const sleep=require('../miniprogram/utils/sleep')
const ui=require('../miniprogram/utils/ui')
const F=require('../miniprogram/utils/food')
const growth=require('../miniprogram/utils/growth')
const pageFactory=require('../miniprogram/utils/page')
const {day}=require('../miniprogram/utils/model')
const DAY=86400000
const TZ=8*3600000
const start=Date.parse('2026-12-21T02:00:00Z')
function memoryDb(){
  const docs=new Map();let now=start;let tail=Promise.resolve()
  return {
    docs,now:()=>now,setNow:v=>{now=v},
    request(uid,cmd,at=now){
      const io={get:(c,id)=>{const k=c+id;return docs.has(k)?structuredClone(docs.get(k)):undefined},put:(c,id,v)=>docs.set(c+id,structuredClone(v))}
      const next=tail.then(()=>run(io,uid,cmd,at));tail=next.catch(()=>{})
      return next
    }
  }
}
async function family(){
  const db=memoryDb()
  const a=await db.request('openid-A',{op:'create',name:'妈妈'})
  const {code}=await db.request('openid-A',{op:'invite'})
  await db.request('openid-B',{op:'join',code,name:'爸爸'})
  let cur=await db.request('openid-A',{op:'read'})
  const bId=cur.pending[0].id
  cur=await db.request('openid-A',{op:'manage',target:bId,role:'carer',version:cur.version})
  const {code:c2}=await db.request('openid-A',{op:'invite'})
  await db.request('openid-C',{op:'join',code:c2,name:'奶奶'})
  cur=await db.request('openid-A',{op:'read'})
  const cId=cur.pending[0].id
  cur=await db.request('openid-A',{op:'manage',target:cId,role:'viewer',version:cur.version})
  return {db,aId:cur.me,bId,cId}
}

test('第6期 睡眠：A 23:40 入睡、B 次日 00:20 醒来，两天各计 20 分钟，整段 40 分钟且重开一致',()=>{
  const d1=dayOf(Date.now()-2*DAY),d2=dayOf(Date.now()-DAY)
  const t1=Date.parse(d1+'T23:40:00+08:00'),t2=Date.parse(d2+'T00:20:00+08:00')
  const v=sleep.fresh()
  const mom={id:'A',name:'妈妈',role:'admin'},dad={id:'B',name:'爸爸',role:'carer'},granny={id:'C',name:'奶奶',role:'viewer'}
  sleep.start(v,mom,t1)
  assert.equal(v.active.byName,'妈妈')
  assert.throws(()=>sleep.start(v,dad,t1+60000),/进行中的睡眠/,'同一宝宝同一时间只能有一段进行中的睡眠')
  // 进行中的计时按起止时刻恢复：重开（序列化/反序列化）后仍一致
  const reopened=JSON.parse(JSON.stringify(v))
  assert.equal(sleep.elapsed(reopened.active,t1+42*60000),42)
  assert.equal(sleep.minutesOn(reopened,d1,t1+42*60000).total,20,'跨天后前一天只计到午夜')
  // 另一位照护人接力结束
  const done=sleep.wake(reopened,dad,t2)
  assert.equal(done.byName,'妈妈')
  assert.equal(done.endedByName,'爸爸')
  assert.equal(reopened.active,null)
  assert.equal(sleep.minutesOn(reopened,d1,t2+DAY).total,20)
  assert.equal(sleep.minutesOn(reopened,d2,t2+DAY).total,20)
  const both=sleep.minutesBetween(reopened,d1,d2,t2+DAY)
  assert.equal(both.total,40)
  assert.equal(both.night,40,'23:40–00:20 全部在夜间时段')
  assert.equal(both.day,0)
  // 只读成员不能一键入睡、醒来或修正
  assert.throws(()=>sleep.start(sleep.fresh(),granny,t1),/只读/)
  assert.throws(()=>sleep.wake(JSON.parse(JSON.stringify(v)),granny,t2),/只读/)
  assert.throws(()=>sleep.correct(reopened,granny,{id:done.id,start:t1,end:t2},Date.now()),/只读/)
})

test('第6期 睡眠修正时间、夜醒、趋势数据不足不预测、未录入不显示为零',()=>{
  const d1=dayOf(Date.now()-3*DAY),d2=dayOf(Date.now()-2*DAY),d3=dayOf(Date.now()-DAY)
  const v=sleep.fresh()
  const mom={id:'A',name:'妈妈',role:'admin'}
  const t1=Date.parse(d1+'T13:00:00+08:00')
  sleep.start(v,mom,t1)
  sleep.addWake(v,mom,t1+30*60000,'翻了个身')
  assert.equal(v.active.wakes.length,1)
  const s1=sleep.wake(v,mom,t1+90*60000)
  assert.equal(sleep.minutesOn(v,d1).total,90)
  // 修正已结束睡眠的起止时间并保留修改历史
  sleep.correct(v,mom,{id:s1.id,start:t1,end:t1+120*60000},Date.now())
  assert.equal(sleep.minutesOn(v,d1).total,120)
  assert.equal(s1.edits.length,1)
  assert.equal(s1.edits[0].from.end,t1+90*60000)
  assert.throws(()=>sleep.correct(v,mom,{id:s1.id,start:t1+60*60000,end:t1+30*60000},Date.now()),/必须晚于/)
  // 只有 1 天有记录：趋势明确标记数据不足，不预测
  const one=sleep.trend(v,[d2,d3],Date.now())
  assert.equal(one.insufficient,true)
  assert.equal(one.avg,0)
  // 再记录 2 天：达到 3 天后给出日均
  for(const [d,h] of [[d2,10],[d3,8]]){
    const t=Date.parse(d+'T12:00:00+08:00');sleep.start(v,mom,t);sleep.wake(v,mom,t+h*3600000)
  }
  const tr=sleep.trend(v,[d1,d2,d3],Date.now())
  assert.equal(tr.insufficient,false)
  assert.equal(tr.recordedDays,3)
  assert.equal(tr.avg,Math.round((120+600+480)/3))
  // 空数据：汇总显示「未记录」而不是 0
  const summary=growth.summary({baby:{name:'小宝'},space:{logs:[],care:{},tasks:[],media:[],sleep:sleep.fresh(),firsts:[]},records:[],history:[],date:d3},d1,d3)
  assert.match(summary,/睡眠 未记录/)
  assert.match(summary,/辅食 未记录/)
  assert.doesNotMatch(summary,/0 次|0 分钟/)
})

test('第6期 第一次：家庭空间保存与修改日期、撤销唯一来源，媒体引用受家庭许可保护',async()=>{
  const {db}=await family()
  // 叔季：先上传一张图片并通过核验，再添加到第一次
  const reserved=await db.request('openid-A',{op:'reserve',type:'image',ext:'png',child:'first'})
  const ref='cloud://env.morning-media/'+reserved.path
  const ioVerified=async(uid,cmd)=>{const docs=db.docs;const io={verifiedSize:88,get:(c,id)=>{const k=c+id;return docs.has(k)?structuredClone(docs.get(k)):undefined},put:(c,id,v)=>docs.set(c+id,structuredClone(v))};return run(io,uid,cmd,db.now())}
  await ioVerified('openid-A',{op:'verify',ref})
  let a=await db.request('openid-A',{op:'read'})
  const firsts=[{id:'ft-0000001',title:'第一次叫妈妈',date:day(start),note:'在地垫上',media:{type:'image',size:88,ref},by:'妈妈',createdAt:start}]
  const saved=await db.request('openid-A',{op:'saveSpace',key:'firsts',value:firsts,version:a.version,child:'first'})
  assert.equal(saved.space.firsts.length,1)
  assert.equal((await db.request('openid-B',{op:'read'})).space.firsts[0].title,'第一次叫妈妈')
  // 只读成员不能写
  const cView=await db.request('openid-C',{op:'read'})
  await assert.rejects(db.request('openid-C',{op:'saveSpace',key:'firsts',value:[],version:cView.version,child:'first'}),/仅供查看/)
  // 照护成员不能移出带媒体的第一次（仅管理员可移出媒体引用）
  const bView=await db.request('openid-B',{op:'read'})
  await assert.rejects(db.request('openid-B',{op:'saveSpace',key:'firsts',value:[],version:bView.version,child:'first'}),/仅管理员可移出媒体/)
  // 管理员改日期与撤销后从空间消失；之后不能再按旧引用取媒体链接
  const moved=await db.request('openid-A',{op:'saveSpace',key:'firsts',value:[{...firsts[0],date:day(start-2*DAY)}],version:saved.version,child:'first'})
  assert.equal(moved.space.firsts[0].date,day(start-2*DAY))
  const cleared=await db.request('openid-A',{op:'saveSpace',key:'firsts',value:[],version:moved.version,child:'first'})
  assert.equal(cleared.space.firsts.length,0)
  await assert.rejects(db.request('openid-A',{op:'mediaUrl',ref}),/媒体未加入家庭/)
  // 非法结构拒绝
  await assert.rejects(db.request('openid-A',{op:'saveSpace',key:'firsts',value:[{id:'x',title:'',date:'2026-12-21'}],version:cleared.version,child:'first'}),/无效资料/)
  await assert.rejects(db.request('openid-A',{op:'saveSpace',key:'firsts',value:Array(101).fill({id:'a',title:'t',date:day(start)}),version:cleared.version,child:'first'}),/无效资料/)
  // 周报/汇总共用同一份记录：在范围内计 1 次第一次
  const report=growth.summary({baby:{name:'小宝'},space:{...cleared.space,firsts:[{title:'第一次叫妈妈',date:day(start)}]},records:[],history:[],date:day(start)},day(start-1*DAY),day(start))
  assert.match(report,/第一次 1 次 · 第一次叫妈妈/)
})

test('第6期 首页描述：汇总未录入不显示零，下一餐按当前时刻计算',()=>{
  const date='2026-12-21'
  const baby={name:'小宝',birthday:'2025-11-01',earlyDays:0,note:''}
  const s={status:'ready',me:'A',role:'carer',name:'妈妈',baby,version:1,members:[{id:'A',name:'妈妈',role:'admin'}],enabled:['milk','meal','sleep','message'],date,records:[],
    space:{tasks:[{id:'t2',title:'晚些去买菜',date,clock:'18:00',owner:'爸爸',done:''},{id:'t1',title:'下午体检',date,clock:'15:00',owner:'妈妈',pin:true},{id:'t0',title:'已完成',date,clock:'09:00',done:date}],care:{done:[{id:'game1',title:'躲猫猫',date,type:'game',by:'妈妈'}]},firsts:[{id:'f1',title:'第一次拍手',date,by:'妈妈',createdAt:1}],prefs:{},sleep:sleep.fresh()},
    care:{caregiver:{id:'A',name:'妈妈',role:'admin'},since:start,sinceText:'今天 10:00',pending:null,canStart:true,canClaim:false,canHandoff:true,slip:null}}
  const page=pageFactory.describe(s)
  assert.equal(page.summary.milk,'未记录')
  assert.equal(page.summary.meals,'未记录')
  assert.equal(page.summary.sleepText,'未记录')
  assert.deepEqual(page.upcoming.map(t=>t.title),['下午体检','晚些去买菜'],'后续安排按时间排序且排除已完成')
  assert.equal(page.activities[0].title,'躲猫猫')
  assert.equal(page.firsts[0].isToday,true)
  assert.equal(page.large,false,'默认不开启大字')
  assert.deepEqual(page.order,['activities','nextMeal','messages','timeline'])
  // 下一餐随当前时间变化：早上是早餐，上午过点是午餐，晚上过了是明天早餐
  const f=F.blank(true);f.count=3
  F.generate(f,{date,baby},date,0)
  const morning=F.nextMeal({date,baby},f,Date.parse(date+'T06:00:00+08:00'))
  assert.equal(morning.slot,0);assert.equal(morning.today,true);assert.equal(morning.time,'07:30')
  const noon=F.nextMeal({date,baby},f,Date.parse(date+'T08:30:00+08:00'))
  assert.equal(noon.slot,1);assert.equal(noon.label,'午餐');assert.equal(noon.time,'12:00');assert.equal(noon.today,true)
  const late=F.nextMeal({date,baby},f,Date.parse(date+'T19:00:00+08:00'))
  assert.equal(late.today,false);assert.equal(late.date,'2026-12-22');assert.equal(late.slot,0)
  assert.equal(F.nextMeal({date,baby},F.blank(false),Date.now()),null,'未确认辅食设置不显示下一餐')
})

test('第6期 每位成员自己的首页顺序与大字互不影响',()=>{
  const cache=new Map()
  global.wx={getStorageSync:k=>cache.get(k),setStorageSync:(k,v)=>cache.set(k,structuredClone(v))}
  try{
    assert.deepEqual(ui.get('A').order,ui.ORDER)
    assert.equal(ui.largeFor('A',{large:false}),false)
    let order=ui.move(ui.ORDER,'activities',1)
    assert.deepEqual(order,['nextMeal','activities','messages','timeline'])
    ui.save('A',{order,large:true})
    assert.deepEqual(ui.get('A').order,['nextMeal','activities','messages','timeline'])
    assert.equal(ui.largeFor('A',{large:false}),true)
    assert.deepEqual(ui.get('B').order,['activities','nextMeal','messages','timeline'],'B 的顺序不受 A 影响')
    assert.equal(ui.largeFor('B',{large:false}),false)
    assert.equal(ui.largeFor('B',{large:true}),true,'成员未设置时沿用家庭默认')
    ui.save('B',{large:false})
    assert.equal(ui.largeFor('B',{large:true}),false,'成员可单独关闭家庭默认大字')
    // 非法/重复/缺失的顺序会被整理为完整四项
    const clean=ui.sanitize({order:['timeline','timeline','unknown'],large:'yes'})
    assert.deepEqual(clean.order,['timeline','activities','nextMeal','messages'])
    assert.equal(clean.large,null)
    assert.equal(ui.move(ui.ORDER,'activities',-1)[0],'activities')
  }finally{delete global.wx}
})
function dayOf(ms){return new Date(ms+TZ).toISOString().slice(0,10)}
