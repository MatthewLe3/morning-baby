const test=require('node:test')
const assert=require('node:assert/strict')
require('../prepare-cloud')
const F=require('../miniprogram/utils/food')
const {run}=require('../cloudfunctions/family/domain')
const start=Date.parse('2026-12-21T02:00:00Z')
const s={date:'2026-12-21',baby:{birthday:'2025-11-01',earlyDays:0,note:''}}
const whoA={id:'A',name:'妈妈',role:'admin'}
const whoB={id:'B',name:'爸爸',role:'carer'}
const whoC={id:'C',name:'奶奶',role:'viewer'}
function plan(){const f=F.blank(true);F.generate(f,s,s.date);return f}
const recipeOf=(f,key)=>F.catalog(f).find(x=>x.id===f.plan[key])

test('第7期 冰箱与采购：周三到期的库存在周五不能抵扣本周采购量，也不会进入「现在能做」',()=>{
  const f=plan()
  const [name,qty]=F.shopping(f,s,s.date)[0]
  // 周三到期：覆盖不到周日，不抵扣采购
  f.stock[name]={grams:qty,expires:'2026-12-23'}
  assert.ok(F.shopping(f,s,s.date).some(([n])=>n===name),'周三到期的库存不能抵扣整周采购')
  // 周日到期：可以覆盖到本周结束，抵扣采购
  f.stock[name]={grams:qty,expires:'2026-12-27'}
  assert.ok(!F.shopping(f,s,s.date).some(([n])=>n===name),'足量且覆盖到周日的库存才抵扣')
  // 周五（12-25）看这份周三到期的库存：已过期，不计为可用量
  const friday={...s,date:'2026-12-25'}
  f.stock[name]={grams:qty,expires:'2026-12-23'}
  const now=F.stockNow(f,friday)
  assert.equal(now.usable[name],undefined)
  assert.ok(now.expired.includes(name))
  assert.ok(F.shopping(f,friday,s.date).some(([n])=>n===name),'已过期库存不抵扣采购')
  const pick=friday.date
  const cooked=F.cookable(f,friday,[name])
  assert.ok(!cooked.can.some(x=>x.recipe.parts.includes(name)&&x.recipe.parts.every(p=>p===name||f.stock[p])),'过期食材不参与现在能做')
  assert.ok(cooked.expired.includes(name))
  assert.ok(pick)
})

test('第7期 从现有库存勾选食材：优先列出能做的菜，另列缺少的食材，缺料与禁用项不出现为可做',()=>{
  const f=plan()
  const key=s.date+'_1',r=recipeOf(f,key)
  assert.ok(r)
  r.parts.forEach((p,i)=>{f.stock[p]={grams:r.grams[i]+10,expires:'2026-12-24'}})
  const all=F.cookable(f,s)
  const hit=all.can.find(x=>x.recipe.id===r.id)
  assert.ok(hit,'库存覆盖配方克数时列入现在能做')
  assert.equal(hit.expires,'2026-12-24')
  // 勾选其中一种食材时仍能识别这道菜
  assert.ok(F.cookable(f,s,[r.parts[1]]).can.some(x=>x.recipe.id===r.id))
  // 一个都不勾选：不推荐任何菜
  assert.equal(F.cookable(f,s,['__none__']).can.length,0)
  // 少一样食材：从「能做」移到「还缺」，写明差多少
  f.stock[r.parts[2]].grams=3
  const after=F.cookable(f,s)
  assert.ok(!after.can.some(x=>x.recipe.id===r.id))
  const lack=after.lack.find(x=>x.recipe.id===r.id)
  assert.ok(lack)
  assert.deepEqual(lack.missing,[{name:r.parts[2],need:r.grams[2],have:3}])
  // 库存过期：同样不当作可用量
  f.stock[r.parts[2]].grams=r.grams[2]+10
  f.stock[r.parts[0]].expires='2026-12-20'
  assert.ok(!F.cookable(f,s).can.some(x=>x.recipe.id===r.id))
  // 疑似过敏或禁用：优先阻止推荐
  f.stock[r.parts[0]].expires='2026-12-24'
  f.tried[r.parts[1]]='疑似过敏'
  assert.ok(!F.cookable(f,s).can.some(x=>x.recipe.id===r.id))
  assert.ok(F.reason(r,f,s).includes('暂停'))
})

test('第7期 吃完扣库存：重复提交不多扣、撤回可恢复、过期不扣、只读不可操作',()=>{
  const f=plan()
  const r=recipeOf(f,s.date+'_0')
  r.parts.forEach((p,i)=>{f.stock[p]={grams:r.grams[i]+30,expires:'2026-12-24'}})
  const before=r.parts.map(p=>f.stock[p].grams)
  const res=F.deduct(f,s,{id:'dd-00000001',recipeId:r.id},whoB)
  assert.equal(res.duplicate,false)
  assert.equal(res.deduction.items.length,3)
  r.parts.forEach((p,i)=>assert.equal(f.stock[p].grams,before[i]-r.grams[i]))
  // 同一请求号重复提交：不重复扣
  const again=F.deduct(f,s,{id:'dd-00000001',recipeId:r.id},whoB)
  assert.equal(again.duplicate,true)
  r.parts.forEach((p,i)=>assert.equal(f.stock[p].grams,before[i]-r.grams[i]))
  // 撤回恢复克数；重复撤回被拒绝；非本人且非管理员不能撤回
  assert.throws(()=>F.undoDeduct(f,'dd-00000001',{id:'X',name:'其他照护',role:'carer'},Date.now()),/只能撤回自己的扣减/)
  F.undoDeduct(f,'dd-00000001',whoB,Date.now())
  r.parts.forEach((p,i)=>assert.equal(f.stock[p].grams,before[i]))
  assert.throws(()=>F.undoDeduct(f,'dd-00000001',whoB,Date.now()),/已撤回/)
  // 库存不足不会扣成负数；已过期库存不扣
  f.stock[r.parts[1]]={grams:5,expires:'2026-12-24'}
  f.stock[r.parts[2]]={grams:100,expires:'2026-12-19'}
  const res2=F.deduct(f,s,{id:'dd-00000002',recipeId:r.id},whoA)
  const items=res2.deduction.items
  assert.equal(items.length,2,'过期食材不参与扣减')
  assert.equal(f.stock[r.parts[1]].grams,0)
  assert.deepEqual(items.find(x=>x.name===r.parts[1]),{name:r.parts[1],need:r.grams[1],used:5,before:5,after:0,expires:'2026-12-24'})
  assert.equal(f.stock[r.parts[2]].grams,100,'过期库存保持原样')
  assert.throws(()=>F.deduct(f,s,{id:'dd-00000003',recipeId:r.id},whoC),/只读/)
  assert.throws(()=>F.undoDeduct(f,'dd-00000002',whoC,Date.now()),/只读/)
  // 被禁用/疑似过敏的菜暂停扣减
  f.tried[r.parts[0]]='禁用'
  assert.throws(()=>F.deduct(f,s,{id:'dd-00000004',recipeId:r.id},whoA),/暂停/)
})

test('第7期 冲突餐次醒目标记并暂停：锁定与复制不擅自换菜，禁用项不随月龄自动解除',()=>{
  const f=plan()
  const key=s.date+'_0',r=recipeOf(f,key),firstId=f.plan[key]
  f.locked.push(key)
  f.tried[r.parts[2]]='疑似过敏'
  const bad=F.conflicts(f,s,s.date)
  assert.ok(bad.some(x=>x.key===key&&x.locked===true&&/暂停/.test(x.reason)))
  // 重新生成：已锁餐次保留原菜，且仍处于暂停
  F.generate(f,s,s.date,7)
  assert.equal(f.plan[key],firstId)
  assert.match(F.reason(r,f,s),/暂停/)
  // 即使宝宝长大到 3 岁，也不会自动解除疑似过敏/禁用
  const older={date:'2028-12-21',baby:{birthday:'2025-11-01',earlyDays:0,note:''}}
  assert.match(F.reason(r,f,older),/暂停/)
  assert.ok(F.conflicts(f,older,s.date).length>0)
  // 复制到下周：跳过冲突餐次与下周已锁餐次，其余照常复制
  const f2=plan()
  const srcKeys=Array.from({length:7},(_,d)=>Array.from({length:f2.count},(_,j)=>F.offset(s.date,d)+'_'+j)).flat()
  const dKey=k=>F.offset(k.slice(0,10),7)+k.slice(k.lastIndexOf('_'))
  const lockedNext=dKey(srcKeys[5])
  f2.locked.push(lockedNext)
  const conflictKey=srcKeys[2]
  const cr=recipeOf(f2,conflictKey)
  f2.tried[cr.parts[0]]='疑似过敏'
  const beforeLocked=f2.plan[lockedNext]
  const res=F.copyNext(f2,s,s.date)
  let expect=0
  for(const k of srcKeys){
    const r=recipeOf(f2,k),to=dKey(k)
    if(f2.locked.includes(to)||!r||F.reason(r,f2,s))continue
    expect++
    assert.equal(f2.plan[to],f2.plan[k])
  }
  assert.equal(res.count,expect)
  assert.match(F.reason(recipeOf(f2,conflictKey),f2,s),/暂停/)
  assert.equal(f2.plan[dKey(conflictKey)],undefined,'冲突餐次不会复制到下周')
  assert.equal(f2.plan[lockedNext],beforeLocked,'下周已锁餐次不被覆盖')
})

test('第7期 菜谱细节、替换与缺组合说明：同组且已确认才替换，缺组合解释原因不放宽',()=>{
  const f=plan()
  const r=recipeOf(f,s.date+'_0')
  const d=F.detail(r,f)
  assert.ok(d.prep.includes(r.parts[0])&&d.prep.includes(r.grams[0]+' g'))
  assert.ok(d.checks.some(x=>x.includes(r.parts[1])))
  assert.ok(d.swaps[r.parts[0]].length>0)
  assert.ok(d.swaps[r.parts[0]].every(x=>!r.parts.includes(x)&&['已尝试','喜欢'].includes(f.tried[x])))
  f.avoid=d.swaps[r.parts[0]][0]
  assert.ok(!F.detail(r,f).swaps[r.parts[0]].includes(f.avoid),'禁用食材不作为替换建议')
  // 完全禁用所有已尝试食材后生成：明确解释原因，不擅自放宽
  const g=F.blank(true);g.tried={};g.ready=true
  assert.throws(()=>F.generate(g,s,s.date),/没有合适组合：.*没有已确认可食用|尚未确认|没有合适组合/)
  const low=F.blank(true);low.tried={};low.ready=false
  const diag=F.diagnose(low,s)
  assert.ok(diag.why.some(x=>x.includes('尚未')||x.includes('没有已确认')))
  const slow=plan();slow.mode=0;slow.limit=1
  assert.throws(()=>F.generate(slow,s,s.date),e=>/最长制作时间/.test(e.message)&&/不放宽/.test(e.message))
})

test('第7期 食材、偏好、库存与用餐共用同一食材标识，照护成员可排餐与扣减、只读仍被拒绝',async()=>{
  const docs=new Map();let now=start;let tail=Promise.resolve()
  const request=(uid,cmd,at=now)=>{const io={get:(c,id)=>{const k=c+id;return docs.has(k)?structuredClone(docs.get(k)):undefined},put:(c,id,v)=>docs.set(c+id,structuredClone(v))};const next=tail.then(()=>run(io,uid,cmd,at));tail=next.catch(()=>{});return next}
  await request('openid-A',{op:'create',name:'妈妈'})
  const {code}=await request('openid-A',{op:'invite'})
  await request('openid-B',{op:'join',code,name:'爸爸'})
  let cur=await request('openid-A',{op:'read'})
  const bId=cur.pending[0].id
  cur=await request('openid-A',{op:'manage',target:bId,role:'carer',version:cur.version})
  const {code:c2}=await request('openid-A',{op:'invite'})
  await request('openid-C',{op:'join',code:c2,name:'奶奶'})
  cur=await request('openid-A',{op:'read'})
  const cId=cur.pending[0].id
  await request('openid-A',{op:'manage',target:cId,role:'viewer',version:cur.version})
  const f=F.blank(true)
  f.tried['南瓜']='喜欢';f.tried['大米']='已尝试';f.tried['鸡肉']='已尝试'
  f.plan[s.date+'_0']='r000'
  // 管理员先确认进食准备与质地；照护成员随后在不改变关键设置的前提下排餐
  const aSeed=await request('openid-A',{op:'read'})
  await request('openid-A',{op:'saveSpace',key:'food',version:aSeed.version,child:'first',value:F.blank(true)})
  const bView=await request('openid-B',{op:'read'})
  const saved=await request('openid-B',{op:'saveSpace',key:'food',version:bView.version,child:'first',value:f})
  assert.equal(saved.space.food.plan[s.date+'_0'],'r000','照护成员可以保存家庭餐桌')
  const meal=await request('openid-B',{op:'add',kind:'meal',value:'南瓜鸡肉粥',id:'req-p7-meal-01',at:now,plan:{key:s.date+'_0',date:s.date,slot:0,recipeId:'r000',title:'南瓜鸡肉粥'}})
  assert.equal(meal.records[0].plan.recipeId,'r000')
  // 食材名称必须来自同一食材库
  const bad=JSON.parse(JSON.stringify(saved.space.food));bad.custom=[{id:'c1',title:'奇怪菜',parts:['南瓜','鸡肉'],grams:[10],minutes:10,steps:'x'}]
  const v2=await request('openid-A',{op:'read'})
  await assert.rejects(request('openid-A',{op:'saveSpace',key:'food',version:v2.version,child:'first',value:bad}),/无效资料|食材/)
  // 只读成员不能改餐桌；家庭偏好仍仅管理员
  const cView=await request('openid-C',{op:'read'})
  await assert.rejects(request('openid-C',{op:'saveSpace',key:'food',version:cView.version,child:'first',value:f}),/仅供查看/)
  const aView=await request('openid-A',{op:'read'})
  await assert.rejects(request('openid-B',{op:'saveSpace',key:'prefs',version:aView.version,child:'first',value:{}}),/仅管理员/)
  assert.ok(F.foods.includes('南瓜')&&F.slots.length===5&&F.list.every(r=>r.parts.every(p=>F.foods.includes(p))),'菜谱配料与食材库使用同一标识')
})
