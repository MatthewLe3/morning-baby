const test=require('node:test')
const assert=require('node:assert/strict')
const fs=require('node:fs')
const path=require('node:path')
require('../prepare-cloud')
const {run}=require('../cloudfunctions/family/domain')
const memories=require('../miniprogram/utils/memories')
const wishes=require('../miniprogram/utils/wishes')
const trends=require('../miniprogram/utils/trends')
const sleep=require('../miniprogram/utils/sleep')
const ui=require('../miniprogram/utils/ui')
const start=Date.parse('2026-12-21T02:00:00Z')
const DAY=86400000

function memoryDb(){
  const docs=new Map();let now=start;let tail=Promise.resolve()
  return {
    docs,now:()=>now,setNow:v=>{now=v},
    request(uid,cmd,at=now){const io={get:(c,id)=>{const k=c+id;return docs.has(k)?structuredClone(docs.get(k)):undefined},put:(c,id,v)=>docs.set(c+id,structuredClone(v))};const next=tail.then(()=>run(io,uid,cmd,at));tail=next.catch(()=>{});return next},
    verified(uid,cmd,size){const io={verifiedSize:size,get:(c,id)=>{const k=c+id;return docs.has(k)?structuredClone(docs.get(k)):undefined},put:(c,id,v)=>docs.set(c+id,structuredClone(v))};return run(io,uid,cmd,now)}
  }
}
async function family(){
  const db=memoryDb()
  await db.request('openid-A',{op:'create',name:'妈妈'})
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
  const famKey=[...db.docs.keys()].find(k=>k.startsWith('morning_families'))
  return {db,aId:cur.me,bId,cId,family:famKey.slice('morning_families'.length)}
}

test('第10期 一年前的今天：只在真实往年记录存在时显示，闰日不映射，隐藏单条后不再浮现',async()=>{
  assert.equal(memories.pastDate('2026-12-21'),'2025-12-21')
  assert.equal(memories.pastDate('2028-02-29'),null,'去年不是闰年时 2 月 29 日不映射到 2 月 28 日')
  assert.equal(memories.pastDate('2029-02-28'),'2028-02-28')
  assert.equal(memories.pastDate('2025-02-28'),'2024-02-28')
  assert.equal(memories.pastDate('not-a-date'),null)
  const recs=[{id:'old-000001',kind:'meal',value:'去年的南瓜泥',by:'妈妈',stamp:'10:00'},{id:'old-000002',kind:'message',value:'去年今天会走路了',by:'爸爸',stamp:'18:00'}]
  assert.equal(memories.visible([],'2025-12-21',[]).length,0,'没有真实往年记录时不显示')
  assert.equal(memories.visible(recs,'2025-12-21',[]).length,2)
  const afterHide=memories.visible(recs,'2025-12-21',[memories.key('2025-12-21','old-000001')])
  assert.deepEqual(afterHide.map(r=>r.id),['old-000002'],'隐藏的单条不再出现')
  assert.deepEqual(memories.visible(recs,'2025-12-21',[memories.key('2025-12-21','old-000001'),memories.key('2025-12-21','old-000002')]),[])
  // 云函数按精确日期读取往年记录，普通今日读取不包含它
  const {db,family:fam,aId}=await family()
  const oldTime=Date.parse('2025-12-21T10:00:00+08:00')
  const today=await db.request('openid-A',{op:'read'})
  db.docs.set('morning_days'+fam+'-2025-12-21',{records:[{id:'old-000001',author:aId,by:'妈妈',kind:'meal',value:'去年的南瓜泥',time:oldTime}]})
  db.docs.set('morning_days'+fam+'-first-index',{days:{'2025-12-21':1}})
  db.docs.set('morning_days'+fam+'-first-summary',{'2025-12-21':[{id:'old-000001',author:aId,time:oldTime,kind:'meal',by:'妈妈',value:'去年的南瓜泥'}]})
  const again=await db.request('openid-A',{op:'read'},start)
  assert.equal(again.records.length,0,'普通今日快照不含一年前记录')
  assert.ok(!JSON.stringify(again).includes('去年的南瓜泥'))
  const memo=await db.request('openid-A',{op:'history',date:'2025-12-21'})
  assert.equal(memo.archive.exact,'2025-12-21')
  assert.equal(memo.archive.days.length,1)
  assert.equal(memo.archive.days[0].records[0].value,'去年的南瓜泥')
  const blank=await db.request('openid-A',{op:'history',date:'2025-12-20'})
  assert.deepEqual(blank.archive.days,[])
  assert.equal(today.status,'ready')
  // 隐藏单条/关闭模块只保存在成员本机偏好，不删除历史；按成员隔离
  const cache=new Map()
  global.wx={getStorageSync:k=>cache.get(k),setStorageSync:(k,v)=>cache.set(k,structuredClone(v))}
  try{
    ui.setMemories('A',{off:true})
    assert.equal(ui.memoryPrefs('A').off,true)
    assert.equal(ui.memoryPrefs('B').off,false)
    ui.hideMemory('A',memories.key('2025-12-21','old-000001'))
    assert.deepEqual(ui.memoryPrefs('A').hidden,[memories.key('2025-12-21','old-000001')])
    assert.deepEqual(ui.memoryPrefs('B').hidden,[],'B 的回忆不因 A 隐藏而消失')
    ui.setMemories('A',{off:false})
    assert.equal(ui.memoryPrefs('A').hidden.length,1,'重新打开模块后已隐藏单条仍不出现')
  }finally{delete global.wx}
  const home=fs.readFileSync(path.join(__dirname,'../miniprogram/pages/home/index.wxml'),'utf8')
  assert.match(home,/一年前的今天/)
  assert.match(home,/一年前的今天<\/text><view class="muted">只在自己有真实往年记录的当天出现/)
})

test('第10期 我们的 100 件小事：100 条可选愿望、认领/共同完成/跳过/更换/故事，无排名与强制进度',async()=>{
  assert.equal(wishes.WISH_IDEAS.length,100)
  assert.equal(new Set(wishes.WISH_IDEAS).size,100)
  const list=wishes.fresh()
  const mom={id:'A',name:'妈妈',role:'admin'},dad={id:'B',name:'爸爸',role:'carer'},granny={id:'C',name:'奶奶',role:'viewer'}
  const w=wishes.add(list,{id:'wish-0001',title:'一起看一次日出',note:'找一个周末',by:'A',byName:'妈妈',at:start})
  assert.equal(list.length,1)
  assert.equal(list[0].title,'一起看一次日出')
  assert.equal(wishes.remainingIdeas(list).length,99)
  assert.throws(()=>wishes.claim(w,granny),/只读/,'只读成员只能看，不能认领')
  wishes.claim(w,mom)
  wishes.claim(w,dad)
  assert.deepEqual(w.owners,['A','B'])
  wishes.claim(w,mom)
  assert.deepEqual(w.owners,['B'],'再次点击可取消认领')
  wishes.claim(w,mom)
  // 未认领时完成也会把完成人记为共同完成人；认领人优先
  const unnamed=wishes.add(list,{id:'wish-0002',title:'听一场雨',by:'B',byName:'爸爸'})
  wishes.complete(unnamed,dad,'2026-12-20')
  assert.deepEqual(unnamed.doneBy,['B'])
  assert.equal(unnamed.done,'2026-12-20')
  assert.throws(()=>wishes.complete(unnamed,mom,'2026-12-21'),/已经完成/)
  wishes.complete(w,mom,'2026-12-21')
  assert.deepEqual(w.doneBy,['B','A'],'认领的两名家人一起完成')
  // 跳过与恢复；已完成的不能跳过但可撤销完成；撤销保留故事与照片
  const s2=wishes.add(list,{id:'wish-0003',title:'踩一次水坑',by:'A',byName:'妈妈'})
  wishes.skip(s2);assert.equal(s2.skipped,true);wishes.skip(s2);assert.equal(s2.skipped,false)
  assert.throws(()=>wishes.skip(w),/已完成的不能跳过/)
  wishes.story(w,'那天笑得很开心','A',{type:'image',size:10,ref:'cloud://env.morning-media/morning/a/b.png'})
  wishes.reopen(w)
  assert.equal(w.done,'');assert.deepEqual(w.doneBy,[]);assert.equal(w.story,'那天笑得很开心');assert.ok(w.photo)
  // 100 条上限
  const full=Array.from({length:100},(_,i)=>({id:'w'+i,title:'小事'+i}))
  assert.throws(()=>wishes.add(full,{id:'w-over',title:'第 101 件'}),/100 件/)
  // 云端保存：照护成员可把共同完成与故事保存到家庭空间；只读不可写；照片受媒体许可保护
  const {db,bId,cId}=await family()
  const img=await db.request('openid-B',{op:'reserve',type:'image',ext:'png',child:'first'})
  const ref='cloud://env.morning-media/'+img.path
  await db.verified('openid-B',{op:'verify',ref},55)
  let b=await db.request('openid-B',{op:'read'})
  const saved=await db.request('openid-B',{op:'saveSpace',key:'wishes',version:b.version,child:'first',value:[{id:'wish-0001',title:'一起看一次日出',owners:['A',bId],done:'2026-12-21',doneBy:[bId,'A'],story:'一起看到了日出',photo:{type:'image',size:55,ref},skipped:false}]})
  assert.equal(saved.space.wishes.length,1)
  assert.deepEqual(saved.space.wishes[0].doneBy,[bId,'A'])
  const c=await db.request('openid-C',{op:'read'})
  await assert.rejects(db.request('openid-C',{op:'saveSpace',key:'wishes',version:c.version,child:'first',value:[]}),/仅供查看/)
  // 照护成员不能移出已保存的照片（仅管理员可移出媒体引用）
  const b2=await db.request('openid-B',{op:'read'})
  await assert.rejects(db.request('openid-B',{op:'saveSpace',key:'wishes',version:b2.version,child:'first',value:[{...saved.space.wishes[0],photo:undefined,story:''}]}),/仅管理员可移出媒体/)
  // 管理员移出后可恢复，但伪造引用被拒绝
  const a=await db.request('openid-A',{op:'read'})
  const fake='cloud://env.morning-media/morning/'+'a'.repeat(24)+'/'+'c'.repeat(24)+'.png'
  await assert.rejects(db.request('openid-A',{op:'saveSpace',key:'wishes',version:a.version,child:'first',value:[{id:'wish-0001',title:'一起看一次日出',photo:{type:'image',size:55,ref:fake}}]}),/媒体无有效上传许可|文件不属于当前家庭/)
  const cleared=await db.request('openid-A',{op:'saveSpace',key:'wishes',version:a.version,child:'first',value:[{id:'wish-0001',title:'一起看一次日出',done:'2026-12-21',doneBy:[bId,'A'],story:'保留故事',skipped:false}]})
  assert.equal(cleared.space.wishes[0].photo,undefined)
  assert.equal(cleared.space.wishes[0].story,'保留故事')
  await assert.rejects(db.request('openid-A',{op:'saveSpace',key:'wishes',version:cleared.version,child:'first',value:[{id:'wish-0001',title:'',done:''}]}),/无效资料/)
  await assert.rejects(db.request('openid-A',{op:'saveSpace',key:'wishes',version:cleared.version,child:'first',value:[{id:'wish-0001',title:'测试',done:'2026/12/21'}]}),/无效资料/)
})

test('第10期 7 天与 30 天趋势、周报与随访摘要：缺失标注未记录、不虚构零、选择性导出',async()=>{
  const end='2026-12-21'
  const sl=sleep.fresh()
  const t1=Date.parse('2026-12-20T13:00:00+08:00')
  sleep.start(sl,{id:'A',name:'妈妈',role:'admin'},t1);sleep.wake(sl,{id:'A',name:'妈妈',role:'admin'},t1+90*60000)
  const space={sleep:sl,logs:[{kind:'身高 cm',text:'75',day:'2026-12-19'},{kind:'体重 kg',text:'9.1',day:'2026-12-19'}],care:{done:[{id:'b1',type:'book',title:'小熊绘本',date:'2026-12-20',by:'妈妈'},{id:'g1',type:'game',title:'躲猫猫',date:'2026-12-20',by:'妈妈'}]},firsts:[{title:'第一次拍手',date:'2026-12-20'}],wishes:[{id:'w1',title:'一起看日出',done:'2026-12-20'}],prefs:{followNote:'想咨询辅食质地'}}
  const s={baby:{name:'小宝',birthday:'2025-11-01',earlyDays:0},date:end,records:[
    {id:'m1',author:'A',kind:'milk',value:'120 ml',time:Date.parse('2026-12-20T08:00:00+08:00'),by:'妈妈'},
    {id:'m2',author:'A',kind:'meal',value:'南瓜泥',time:Date.parse('2026-12-20T12:00:00+08:00'),by:'妈妈',group:'m2'},
    {id:'m3',author:'B',kind:'meal',value:'南瓜泥 补充',time:Date.parse('2026-12-20T12:10:00+08:00'),by:'爸爸',group:'m2'},
    {id:'p1',author:'A',kind:'play',value:'一起玩了「躲猫猫」',time:Date.parse('2026-12-20T15:00:00+08:00'),by:'妈妈'}
  ],history:[
    {id:'m0',author:'A',kind:'milk',value:'100 ml',time:Date.parse('2026-12-18T08:00:00+08:00'),by:'妈妈'}
  ],space}
  // 7 天 / 30 天：未记录的日子为 null，不补零
  const sleep7=trends.sleepRows(space,end,7),sleep30=trends.sleepRows(space,end,30)
  assert.equal(sleep7.length,7);assert.equal(sleep30.length,30)
  assert.equal(sleep7[5].date,'2026-12-20');assert.equal(sleep7[5].value,90)
  assert.equal(sleep7[4].value,null,'未记录睡眠是 null，不是 0')
  assert.equal(trends.stat(sleep7).days,1)
  const milk=trends.milkRows(s,end,7)
  assert.equal(milk[3].date,'2026-12-18');assert.equal(milk[3].value,100)
  assert.equal(milk[5].date,'2026-12-20');assert.equal(milk[5].value,120)
  assert.equal(milk[6].value,null)
  const meals=trends.mealRows(s,end,7)
  assert.equal(meals[5].value,1,'同一餐的两条记录只计一次')
  assert.equal(meals[6].value,null)
  const h=trends.growthRows(space,end,7,'身高 cm'),w=trends.growthRows(space,end,7,'体重 kg')
  assert.equal(h[4].value,75);assert.equal(w[4].value,9.1);assert.equal(h[6].value,null)
  assert.equal(trends.readingRows(s,space,end,7)[5].value,1,'绘本阅读按当天打卡计数')
  assert.equal(trends.readingRows(s,space,end,7)[6].value,null)
  assert.equal(trends.activityRows(s,space,end,7)[5].value,1,'活动打卡与首页记录合并去重')
  // 周报预览：明确写未记录，含第一次与完成的小事
  const wk=trends.weekly(s,space,end,7)
  assert.equal(wk.from,'2026-12-15');assert.equal(wk.to,end)
  const wt=wk.lines.join('\n')
  assert.match(wt,/12-21 未记录/)
  assert.match(wt,/12-20 90 分钟/)
  assert.match(wt,/第一次：第一次拍手/)
  assert.match(wt,/完成的小事：一起看日出/)
  assert.doesNotMatch(wt,/12-21 0 /,'空白日期不显示为 0')
  // 随访摘要：可选择项目导出，未选项目不出现
  const only=trends.followup(s,space,end,['milk','growth'],7)
  assert.deepEqual(only.selected,['milk','growth'])
  assert.match(only.text,/奶量：.*12-20 120 ml/)
  assert.match(only.text,/身高：75 cm/)
  assert.match(only.text,/体重：9.1 kg/)
  assert.match(only.text,/家长就诊备注：想咨询辅食质地/)
  assert.doesNotMatch(only.text,/睡眠：|辅食：|亲子活动：|第一次：|完成的小事：/)
  assert.deepEqual(Object.keys(only.data).sort(),['growth','milk'])
  const full=trends.followup(s,space,end,trends.ALL_SECTIONS,30)
  assert.match(full.text,/宝宝：小宝/)
  assert.match(full.text,/睡眠：有记录 1 天，日均 90 分钟（未记录不等于 0，不预测）/)
  assert.match(full.text,/说明：仅汇总家人录入的数据，供就诊沟通参考，不做诊断；未记录不代表为零。/)
  // 全空数据：摘要只写未记录，不编造数字
  const empty=trends.followup({baby:{name:'小宝'},date:end,records:[],history:[]},{sleep:sleep.fresh(),logs:[],care:{done:[]},firsts:[],wishes:[],prefs:{}},end,trends.ALL_SECTIONS,7)
  assert.match(empty.text,/睡眠：12-15 未记录/)
  assert.match(empty.text,/身高：未记录/)
  assert.match(empty.text,/第一次：未记录/)
  assert.doesNotMatch(empty.text,/\d+\s*(ml|分钟|cm|kg|次|本)/,'全空数据不出现任何编造数值')
})

test('第10期 撤回与补记后趋势和明细保持一致',async()=>{
  const {db}=await family()
  const day3=start,d3='2026-12-21'
  // 今天记一笔奶量，随后撤回
  let v=await db.request('openid-A',{op:'add',kind:'milk',value:'100',id:'req-p10-milk-01',at:day3},day3)
  assert.equal(trends.milkRows(v,d3,7)[6].value,100)
  v=await db.request('openid-A',{op:'undo',id:'req-p10-milk-01',author:v.me},day3)
  assert.equal(v.records.length,0)
  assert.equal(trends.milkRows(v,d3,7)[6].value,null,'撤回后该日回到未记录，而不是 0')
  // 补记到两天前：只出现在发生日，今天仍为未记录；明细与趋势一致
  v=await db.request('openid-A',{op:'add',kind:'milk',value:'150',id:'req-p10-milk-02',at:day3-2*DAY},day3)
  const hist=await db.request('openid-A',{op:'read',history:true},day3)
  const rows=trends.milkRows(hist,d3,7)
  assert.equal(rows[4].value,150)
  assert.equal(rows[6].value,null)
  assert.equal(hist.history.find(r=>r.id==='req-p10-milk-02').value,'150 ml')
  // 同一日再补记另一顿：趋势为当日合计，辅食分组计数与明细分组一致
  v=await db.request('openid-A',{op:'add',kind:'meal',value:'南瓜泥',id:'req-p10-meal-01',at:day3-2*DAY},day3)
  const ask=await db.request('openid-A',{op:'add',kind:'meal',value:'南瓜泥 半碗',id:'req-p10-meal-02',at:day3-2*DAY+600000},day3)
  assert.equal(ask.similar.code,'RECORD_SIMILAR')
  await db.request('openid-A',{op:'add',kind:'meal',value:'南瓜泥 半碗',id:'req-p10-meal-02',at:day3-2*DAY+600000,duplicate:'same',matchId:ask.similar.matchId},day3)
  const h2=await db.request('openid-A',{op:'read',history:true},day3)
  const mm=trends.mealRows(h2,d3,7)
  assert.equal(mm[4].value,1)
  assert.equal(h2.history.filter(r=>r.kind==='meal').length,2)
  // 摘要与归档明细一致：history 精确读取同一天返回同样两条
  const detail=await db.request('openid-A',{op:'history',date:off(day3,-2)})
  assert.equal(detail.archive.days[0].records.filter(r=>r.kind==='meal').length,2)
})
function off(ms,n){return new Date(ms+28800000+n*DAY).toISOString().slice(0,10)}

test('第10期 订阅消息未配置时核心功能不受影响，站内提醒与导出均有替代路径',()=>{
  const growth=fs.readFileSync(path.join(__dirname,'../miniprogram/utils/growth.js'),'utf8')
  assert.match(growth,/订阅消息需当前主体有可用模板、成员自愿授权并在真机验证/)
  assert.match(growth,/当前未配置模板/)
  const files=['growth.js','hub.js','wechat.js','music.js','play.js','kitchen.js','page.js','store.js']
  for(const f of files){
    const src=fs.readFileSync(path.join(__dirname,'../miniprogram/utils',f),'utf8')
    assert.ok(!/requestSubscribeMessage/.test(src),f+' 不应在未配置模板时调用订阅消息')
  }
  assert.match(growth,/exportFile\('morning-followup-/)
  assert.match(growth,/exportFile\('morning-calendar-/)
  assert.match(growth,/保存周报图片/)
  assert.match(growth,/站内提醒/)
})
