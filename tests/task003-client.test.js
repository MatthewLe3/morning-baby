const test=require('node:test')
const assert=require('node:assert/strict')
require('../prepare-cloud')
const {run}=require('../cloudfunctions/family/domain')
const F=require('../miniprogram/utils/food')
const stats=require('../miniprogram/utils/stats')
const growth=require('../miniprogram/utils/growth')
const trends=require('../miniprogram/utils/trends')
const outbox=require('../miniprogram/utils/outbox')
const ui=require('../miniprogram/utils/ui')
const fullbackup=require('../miniprogram/utils/fullbackup')
const start=Date.parse('2026-12-21T02:00:00Z')
const DAY=86400000

function memoryDb(){
  const docs=new Map();let now=start;let tail=Promise.resolve()
  const request=(uid,cmd,at=now)=>{const io={get:(c,id)=>{const k=c+id;return docs.has(k)?structuredClone(docs.get(k)):undefined},put:(c,id,v)=>docs.set(c+id,structuredClone(v))};const next=tail.then(()=>run(io,uid,cmd,at));tail=next.catch(()=>{});return next}
  const verified=(uid,cmd,size)=>{const io={verifiedSize:size,get:(c,id)=>{const k=c+id;return docs.has(k)?structuredClone(docs.get(k)):undefined},put:(c,id,v)=>docs.set(c+id,structuredClone(v))};return run(io,uid,cmd,now)}
  return {docs,now:()=>now,setNow:v=>{now=v},request,verified}
}
async function family(){
  const db=memoryDb()
  await db.request('A',{op:'create',name:'妈妈'})
  const {code}=await db.request('A',{op:'invite'})
  await db.request('B',{op:'join',code,name:'小姨'})
  let cur=await db.request('A',{op:'read'})
  const bId=cur.pending[0].id
  cur=await db.request('A',{op:'manage',target:bId,role:'carer',version:cur.version})
  const {code:c2}=await db.request('A',{op:'invite'})
  await db.request('C',{op:'join',code:c2,name:'小姨'}) // 与小姨同名
  cur=await db.request('A',{op:'read'})
  const cId=cur.pending[0].id
  cur=await db.request('A',{op:'manage',target:cId,role:'carer',version:cur.version})
  const {code:c3}=await db.request('A',{op:'invite'})
  await db.request('D',{op:'join',code:c3,name:'奶奶'})
  cur=await db.request('A',{op:'read'})
  const dId=cur.pending[0].id
  cur=await db.request('A',{op:'manage',target:dId,role:'viewer',version:cur.version})
  return {db,aId:cur.me,bId,cId,dId}
}

test('验收4：信件按家庭/宝宝/可见成员校验；同名成员用稳定ID；101封后第1封仍可读；切换宝宝列表隔离',async()=>{
  const {db,bId,cId}=await family()
  const openAt=start+2*DAY
  const ids=[]
  for(let i=0;i<101;i++){
    const r=await db.request('A',{op:'letterSave',title:'信封'+i,text:'只给指定成员的第'+i+'封正文',to:[bId],openAt},start)
    ids.push(r.letterSaved)
  }
  // 列表分页：默认 20，可按游标取完 101 封，不因 >100 截断
  const first=await db.request('B',{op:'letters'},start)
  assert.equal(first.letters.length,20)
  assert.equal(first.lettersTotal,101)
  assert.equal(first.lettersHasMore,true)
  const all=[]
  let before='',guard=0
  while(true){
    const page=before?await db.request('B',{op:'letters',before,limit:50},start):await db.request('B',{op:'letters',limit:50},start)
    all.push(...page.letters)
    if(!page.lettersHasMore)break
    before=page.lettersNext
    if(++guard>10)throw Error('分页未结束')
  }
  assert.equal(all.length,101)
  assert.equal(new Set(all.map(e=>e.id)).size,101)
  assert.ok(all.some(e=>e.id===ids[0]),'第101封写入后第1封仍可列出')
  assert.equal(all.find(e=>e.id===ids[0]).toIds[0],bId,'收件人返回稳定成员 ID')
  assert.ok(!JSON.stringify(all).includes('正文'))
  // 到期后：原收信人仍可打开第 1 封与第 101 封
  const opened1=await db.request('B',{op:'letterOpen',id:ids[0]},openAt)
  assert.equal(opened1.letter.text,'只给指定成员的第0封正文')
  assert.equal((await db.request('B',{op:'letterOpen',id:ids[100]},openAt)).letter.text,'只给指定成员的第100封正文')
  // 同名但 ID 不同的 C 不在可见成员里：列表看不到，且不能打开
  const cList=await db.request('C',{op:'letters'},openAt)
  assert.equal(cList.letters.length,0,'同名其他成员不是收信人')
  await assert.rejects(db.request('C',{op:'letterOpen',id:ids[0]},openAt),/不在你的可见成员/)
  // 写到第二个宝宝：信件按宝宝隔离，第二个宝宝列表不含第一个宝宝的信；打开旧宝宝信需切回
  const a=await db.request('A',{op:'read'},openAt)
  await db.request('A',{op:'newChild',baby:{name:'二宝',birthday:'2026-06-01',earlyDays:0},child:a.child,version:a.version},openAt)
  const bz=await db.request('B',{op:'read'},openAt)
  const bSwitch=await db.request('B',{op:'selectChild',target:'kid1',child:bz.child,version:bz.version},openAt)
  assert.equal(bSwitch.child,'kid1')
  const kid1List=await db.request('B',{op:'letters'},openAt)
  assert.equal(kid1List.letters.length,0,'第二个宝宝不列出第一个宝宝的信封')
  await assert.rejects(db.request('B',{op:'letterOpen',id:ids[0]},openAt),/切换到写信时的宝宝/)
  const bz2=await db.request('B',{op:'read'},openAt)
  await db.request('B',{op:'selectChild',target:'first',child:bz2.child,version:bz2.version},openAt)
  assert.equal((await db.request('B',{op:'letters'},openAt)).lettersTotal,101)
  // 撤权：移出 C 之后不列出、不能打开；收信人 B 不受影响
  const a2=await db.request('A',{op:'read'},openAt)
  await db.request('A',{op:'manage',target:cId,role:'remove',version:a2.version},openAt)
  await assert.rejects(db.request('C',{op:'letters'},openAt),/请先创建或加入家庭/)
  await assert.rejects(db.request('C',{op:'letterOpen',id:ids[0]},openAt),/请先创建或加入家庭/)
  assert.equal((await db.request('B',{op:'letterOpen',id:ids[1]},openAt)).letter.text,'只给指定成员的第1封正文')
})

test('验收4：信内录音核对所属宝宝，未到期/非可见/其他宝宝不能取得；篡改引用不会泄露其他宝宝录音',async()=>{
  const {db,bId}=await family()
  const r=await db.request('A',{op:'reserve',type:'audio',ext:'mp3',child:'first'},start)
  const ref='cloud://env.morning-media/'+r.path
  await db.verified('A',{op:'verify',ref},222)
  const openAt=start+DAY
  const saved=await db.request('A',{op:'letterSave',title:'带录音的信',text:'到日子再听',to:['*'],openAt,audio:{type:'audio',size:222,ref}},start)
  const id=saved.letterSaved
  assert.equal([...db.docs.keys()].filter(k=>k.startsWith('morning_assets')).length,1,'音频只有一份上传记录/原件引用')
  // 未到期不返回路径/链接；到期后返回所属宝宝对象路径
  await assert.rejects(db.request('B',{op:'letterOpen',id},openAt-1),/还没到开信日/)
  const opened=await db.request('B',{op:'letterOpen',id},openAt)
  assert.equal(opened.letter.audio.ref,ref)
  assert.equal(opened.letter.audio.path,r.path)
  // 换到第二个宝宝：用第一个宝宝的录音在第二个宝宝写信被拒绝
  const a=await db.request('A',{op:'read'},openAt)
  await db.request('A',{op:'newChild',baby:{name:'二宝',birthday:'2026-06-01',earlyDays:0},child:a.child,version:a.version},openAt)
  const az=await db.request('A',{op:'read'},openAt)
  await db.request('A',{op:'selectChild',target:'kid1',child:az.child,version:az.version},openAt)
  const kidAudio=await db.request('A',{op:'reserve',type:'audio',ext:'mp3',child:'kid1'},openAt)
  const kidRef='cloud://env.morning-media/'+kidAudio.path
  await db.verified('A',{op:'verify',ref:kidRef},333)
  const az2=await db.request('A',{op:'read'},openAt)
  await db.request('A',{op:'selectChild',target:'first',child:az2.child,version:az2.version},openAt)
  await assert.rejects(db.request('A',{op:'letterSave',title:'跨宝宝录音',text:'x',to:['*'],openAt:start+1000,audio:{type:'audio',size:333,ref:kidRef}},start),/录音不属于当前宝宝/)
  // 篡改已存信件的录音引用为另一宝宝的资产：打开时正文可读但不返回路径/链接
  const letterKey=[...db.docs.keys()].find(k=>k.includes('-letter-'+id))
  const doc=structuredClone(db.docs.get(letterKey))
  doc.audio={type:'audio',size:333,ref:kidRef}
  db.docs.set(letterKey,doc)
  const tampered=await db.request('B',{op:'letterOpen',id},openAt+1)
  assert.equal(tampered.letter.audio,null)
  assert.equal(tampered.letter.audioUnavailable,true)
})

test('验收5：进食准备/质地/额外禁用与解除疑似过敏或禁用仅管理员；照护成员可排餐、登记新限制与扣库存',async()=>{
  const {db,bId}=await family()
  const base=F.blank(true)
  const a0=await db.request('A',{op:'read'})
  await db.request('A',{op:'saveSpace',key:'food',value:{...base,avoid:'花生'},version:a0.version,child:'first'})
  let b=await db.request('B',{op:'read'})
  const carerNext={...structuredClone(b.space.food),plan:{'2026-12-21_0':'r000'},tried:{...b.space.food.tried,'南瓜':'喜欢'}}
  const ok=await db.request('B',{op:'saveSpace',key:'food',value:carerNext,version:b.version,child:'first'})
  assert.equal(ok.space.food.plan['2026-12-21_0'],'r000')
  b=await db.request('B',{op:'read'})
  await assert.rejects(db.request('B',{op:'saveSpace',key:'food',value:{...carerNext,ready:false},version:b.version,child:'first'}),/仅管理员可修改进食准备/)
  await assert.rejects(db.request('B',{op:'saveSpace',key:'food',value:{...carerNext,texture:1},version:b.version,child:'first'}),/仅管理员可修改可接受质地/)
  await assert.rejects(db.request('B',{op:'saveSpace',key:'food',value:{...carerNext,avoid:''},version:b.version,child:'first'}),/仅管理员可修改额外禁用/)
  // 照护成员可以标记新的疑似过敏/禁用，但不能解除
  const marked=await db.request('B',{op:'saveSpace',key:'food',value:{...carerNext,tried:{...carerNext.tried,'鸡肉':'疑似过敏'}},version:b.version,child:'first'})
  assert.equal(marked.space.food.tried['鸡肉'],'疑似过敏')
  const b2=await db.request('B',{op:'read'})
  await assert.rejects(db.request('B',{op:'saveSpace',key:'food',value:{...structuredClone(b2.space.food),tried:{...b2.space.food.tried,'鸡肉':'已尝试'}},version:b2.version,child:'first'}),/仅管理员可解除疑似过敏或禁用/)
  const b3=await db.request('B',{op:'read'})
  await assert.rejects(db.request('B',{op:'saveSpace',key:'food',value:{...structuredClone(b3.space.food),tried:{...b3.space.food.tried,'南瓜':'禁用'}},version:b3.version,child:'first'}).then(()=>db.request('B',{op:'read'})).then(async v=>db.request('B',{op:'saveSpace',key:'food',value:{...structuredClone(v.space.food),tried:{...v.space.food.tried,'南瓜':'已尝试'}},version:v.version,child:'first'})),/仅管理员/)
  // 管理员可以解除并改回设置
  const a1=await db.request('A',{op:'read'})
  const lifted=await db.request('A',{op:'saveSpace',key:'food',value:{...structuredClone(a1.space.food),tried:{...a1.space.food.tried,'鸡肉':'已尝试'}},version:a1.version,child:'first'})
  assert.equal(lifted.space.food.tried['鸡肉'],'已尝试')
  // 照护成员可登记库存并按配方扣减（走统一操作）
  const f=structuredClone(lifted.space.food)
  const r=F.list.find(x=>x.id===f.plan['2026-12-21_0'])
  if(r)r.parts.forEach((p,i)=>{f.stock[p]={grams:r.grams[i]+20,expires:'2026-12-30'}})
  const inv=await db.request('B',{op:'saveSpace',key:'food',value:f,version:lifted.version,child:'first'})
  assert.ok(inv.space.food.stock)
})

test('验收5：扣减绑定实际用餐事件（组号）——重复点击/换人合并同一餐只扣一次；真正第二顿仍可扣；撤回只恢复一次',()=>{
  const s={date:'2026-12-21',baby:{birthday:'2025-11-01',earlyDays:0}}
  const f=F.blank(true)
  const r=F.list[0]
  r.parts.forEach((p,i)=>{f.stock[p]={grams:100,expires:'2026-12-30'}})
  const group='req-meal-00000001'
  const key1=F.deductKey(group)
  assert.equal(key1,F.deductKey('req-meal-00000001'),'同一餐组号稳定推导同一扣减号')
  assert.notEqual(key1,F.deductKey('req-meal-00000002'),'真正另一顿扣减号不同')
  const d1=F.deduct(f,s,{id:key1,recipeId:r.id,date:'2026-12-21'},{id:'A',name:'妈妈',role:'admin'})
  assert.equal(d1.duplicate,false)
  r.parts.forEach(p=>assert.equal(f.stock[p].grams,100-r.grams[r.parts.indexOf(p)]))
  // 同一餐换人确认：同组号 → 不再扣
  const d2=F.deduct(f,s,{id:key1,recipeId:r.id,date:'2026-12-21'},{id:'B',name:'爸爸',role:'carer'})
  assert.equal(d2.duplicate,true)
  r.parts.forEach(p=>assert.equal(f.stock[p].grams,100-r.grams[r.parts.indexOf(p)]))
  // 真正第二顿：新组号 → 再扣一次
  const key2=F.deductKey('req-meal-00000002')
  const d3=F.deduct(f,s,{id:key2,recipeId:r.id,date:'2026-12-21'},{id:'B',name:'爸爸',role:'carer'})
  assert.equal(d3.duplicate,false)
  r.parts.forEach(p=>assert.equal(f.stock[p].grams,100-2*r.grams[r.parts.indexOf(p)]))
  // 撤回只恢复一次；重复撤回被拒绝
  F.undoDeduct(f,key1,{id:'A',name:'妈妈',role:'admin'},Date.now())
  r.parts.forEach(p=>assert.equal(f.stock[p].grams,100-r.grams[r.parts.indexOf(p)]))
  assert.throws(()=>F.undoDeduct(f,key1,{id:'A',name:'妈妈',role:'admin'},Date.now()),/已撤回/)
  r.parts.forEach(p=>assert.equal(f.stock[p].grams,100-r.grams[r.parts.indexOf(p)]))
})

test('验收2补：旧用餐日志只有被统一记录覆盖时才忽略，同天存在其它新餐次不整日忽略',()=>{
  const logs=[{kind:'用餐',text:'南瓜鸡肉粥 · 半碗',day:'2026-12-21',by:'妈妈',time:1},{kind:'用餐',text:'旧菜名 · 一小碗',day:'2026-12-21',by:'妈妈',time:2}]
  const recMeal={id:'m1',author:'A',kind:'meal',value:'半碗',time:Date.parse('2026-12-21T12:00:00+08:00'),by:'爸爸',plan:{title:'南瓜鸡肉粥',key:'2026-12-21_1'}}
  const recOther={id:'m2',author:'A',kind:'meal',value:'香蕉泥',time:Date.parse('2026-12-21T15:00:00+08:00'),by:'爸爸'}
  assert.equal(stats.mealCount([recMeal],[logs[0]],'2026-12-21','2026-12-21'),1,'对应统一记录存在时不重复计旧日志')
  assert.equal(stats.mealCount([recMeal,recOther],[logs[0],logs[1]],'2026-12-21','2026-12-21'),3,'旧日志未被统一记录覆盖时仍计数')
  const s={date:'2026-12-21',baby:{name:'小宝',birthday:'2025-11-01',earlyDays:0},records:[recMeal,recOther],history:[],space:{logs:[logs[0],logs[1]],care:{done:[]},firsts:[],wishes:[],media:[],sleep:{active:null,sessions:[]},prefs:{}}}
  assert.match(growth.summary(s,'2026-12-21','2026-12-21'),/辅食 3 次/)
  assert.equal(trends.mealRows(s,'2026-12-21',1)[0].value,3)
  // 没有统一记录时旧日志仍计入
  assert.equal(stats.mealCount([],[logs[1]],'2026-12-21','2026-12-21'),1)
})

test('第二批：本机暂存安全策略——新写入停用仅本次有效，旧副本兼容读取、不自动清理，同步确认后清理',async()=>{
  const cache=new Map()
  const w={getStorageSync:k=>cache.has(k)?cache.get(k):'',setStorageSync:(k,v)=>cache.set(k,v),removeStorageSync:k=>cache.delete(k)}
  global.wx=w
  try{
    const load=()=>{delete require.cache[require.resolve('../miniprogram/utils/outbox')];return require('../miniprogram/utils/outbox')}
    let ob=load()
    assert.equal(ob.capability().supported,false)
    assert.match(ob.capability().message,/当前仅本次打开期间保留，退出可能丢失/)
    ob.configure({uid:'member-1',child:'first',persist:true})
    const sensitive='宝宝今天喝了150毫升母乳，village地址测试'
    ob.enqueue({id:'req-persist-01',op:'add',data:{kind:'milk',value:sensitive,id:'req-persist-01',at:start},label:'喝奶记录',uid:'member-1',child:'first'})
    // 即使请求 persist=true 也不写入新的本机暂存正文，不把不可用能力显示为已保存
    assert.equal([...cache.keys()].filter(k=>k.startsWith('morning.pending.member-1')).length,0,'已停用新的本机暂存写入')
    assert.equal(ob.list().length,1,'本次打开期间内存待同步仍可用')
    // 切换宝宝/成员：内存作用域隔离，切回仍在
    ob.configure({uid:'member-1',child:'kid1',persist:true})
    assert.equal(ob.list().length,0)
    ob.configure({uid:'member-2',child:'first',persist:true})
    assert.equal(ob.list().length,0)
    ob.configure({uid:'member-1',child:'first',persist:true})
    assert.equal(ob.list().length,1)
    // 旧版本已经写入的本机副本：通过原有兼容读取流程进入内存，不静默清空或覆盖旧副本
    const legacyKey='morning.pending.member-1.first'
    const secret='legacy-device-key-0123456789'
    cache.set('morning.pending.k',secret)
    const oldItems=[{id:'req-legacy-01',op:'add',data:{kind:'meal',value:'旧版暂存辅食',id:'req-legacy-01'},label:'辅食记录',uid:'member-1',child:'first',key:'req-legacy-01-1',status:'pending',tries:1,error:''}]
    const legacyRaw=ob.scramble(JSON.stringify(oldItems),secret)
    cache.set(legacyKey,legacyRaw)
    ob=load()
    ob.configure({uid:'member-1',child:'first',persist:false})
    assert.equal(ob.list().length,1,'旧版本机暂存兼容读取')
    assert.equal(ob.list()[0].legacy,true)
    assert.match(ob.list()[0].statusText,/旧版/)
    assert.equal(ob.list()[0].data.value,'旧版暂存辅食')
    assert.equal(cache.get(legacyKey),legacyRaw,'读取旧副本不覆盖原存储')
    // 其他成员/宝宝看不到旧副本
    ob.configure({uid:'member-1',child:'kid1',persist:false})
    assert.equal(ob.list().length,0)
    ob.configure({uid:'member-2',child:'first',persist:false})
    assert.equal(ob.list().length,0)
    // 切回并模拟重启仍可读旧副本，直到同步确认或本人明确移除才清理
    ob=load()
    ob.configure({uid:'member-1',child:'first',persist:false})
    assert.equal(ob.list().length,1)
    ob.settle('req-legacy-01','synced')
    assert.equal(cache.has(legacyKey),false,'同步确认后清理对应旧副本')
    // 无法解密或格式损坏的旧副本：原样保留并给出提示
    cache.set(legacyKey,'not-a-valid-hex-format')
    ob=load();ob.configure({uid:'member-1',child:'first',persist:false})
    assert.equal(ob.list().length,0)
    assert.match(ob.legacyInfo().error,/读取失败|无法识别|保留/)
    assert.equal(cache.get(legacyKey),'not-a-valid-hex-format','无法读取时不删除旧副本')
    // 本人明确清理：只清当前作用域旧副本，内存未同步记录保留
    cache.set(legacyKey,legacyRaw)
    ob=load();ob.configure({uid:'member-1',child:'first',persist:false})
    assert.equal(ob.list().length,1)
    assert.equal(ob.clearLegacyScope(),1)
    assert.equal(cache.has(legacyKey),false)
    assert.equal(ob.list().length,1,'清理旧副本后内存记录仍在')
    // UI 偏好仍按成员保存，但不再作为可持久化开关的依据
    ui.save('member-1',{pendingSave:true})
    assert.equal(ui.pendingPref('member-1'),true)
    assert.equal(ui.pendingPref('member-2'),false)
    ob.clear()
  }finally{delete global.wx}
})

test('第二批：完整备份覆盖所有宝宝全部历史、失败重试与恢复校验；未来信件不因导出放宽',async()=>{
  // 模块级校验与媒体清单
  const media=fullbackup.mediaFromSpace({media:[{type:'image',size:1,ref:'r1',title:'相册'}],music:{items:[{type:'audio',size:2,ref:'r2',title:'歌',cover:{type:'image',size:3,ref:'r3'}}]},firsts:[{title:'第一次',media:{type:'image',size:4,ref:'r4'}}],calendar:{covers:{'2026-12-21':{type:'image',size:1,ref:'r1'}},trash:[{date:'2026-12-20',cover:{type:'image',size:5,ref:'r5'}}]},wishes:[{title:'小事',photo:{type:'image',size:6,ref:'r6'}}]},'大宝')
  assert.equal(media.length,7,'含相册、音乐、音乐封面、第一次、日历封面/移出、心愿照片')
  assert.ok(media.every(x=>x.child==='大宝'&&x.ref))
  assert.deepEqual([...new Set(media.map(x=>x.source))].sort(),['100 件小事','第一次','家庭音乐','已移出日历封面','成长日历封面','纪念册','音乐封面'].sort())
  // 领域 + 真实 store/云 main 完整备份
  const {makeStoreForMain}=require('./helpers/cloud-client')
  const fam=await makeStoreForMain(['openid-A','openid-B'])
  const A=fam.clients['openid-A']
  const created=await A.send('create',{name:'妈妈'})
  const inv=await A.send('invite')
  const B=fam.clients['openid-B']
  await B.send('join',{name:'爸爸',code:inv.code})
  let av=await A.send('read')
  await A.send('manage',{target:av.pending[0].id,role:'carer',version:av.version})
  const now=Date.now()
  for(let i=0;i<16;i++)await A.send('add',{kind:'meal',value:'大宝第'+(i+1)+'天',id:'req-full-a-'+String(i).padStart(2,'0'),at:now-(i+1)*DAY})
  const aNow=await A.send('read')
  const newKid=await A.send('newChild',{baby:{name:'二宝',birthday:'2025-06-01',earlyDays:0}})
  for(let i=0;i<12;i++)await A.send('add',{kind:'meal',value:'二宝第'+(i+1)+'天',id:'req-full-b-'+String(i).padStart(2,'0'),at:now-(i+1)*DAY})
  // 未来信：不得进入备份
  const secret='未来信件的秘密正文-不应进入普通备份'
  await A.send('letterSave',{title:'未来信',text:secret,to:['*'],openAt:now+DAY})
  const originalChild=(await A.send('read')).child
  const backup=await fullbackup.buildFullBackup(A.send)
  assert.equal(backup.totals.children,2)
  assert.equal(backup.children.find(c=>c.name==='小宝').dayTotal,16)
  assert.equal(backup.children.find(c=>c.name==='二宝').dayTotal,12)
  assert.equal(backup.children.reduce((n,c)=>n+c.recordTotal,0),28)
  assert.equal(backup.letters.included,false)
  assert.ok(!JSON.stringify(backup).includes(secret),'未来信件正文不进入备份')
  assert.equal(backup.originals.included,false)
  assert.ok(backup.originals.howTo.some(x=>/原件/.test(x)))
  const v=fullbackup.validateBackup(backup)
  assert.equal(v.ok,true)
  assert.equal(v.days,28)
  assert.equal((await A.send('read')).child,originalChild,'备份后恢复原来的选中宝宝')
  // 篡改数量/校验和能被恢复演练发现
  const bad=JSON.parse(JSON.stringify(backup));bad.children[0].recordTotal++
  assert.equal(fullbackup.validateBackup(bad).ok,false)
  const bad2=JSON.parse(JSON.stringify(backup));bad2.children[0].days.pop()
  assert.equal(fullbackup.validateBackup(bad2).ok,false)
  const bad3=JSON.parse(JSON.stringify(backup));bad3.children[0].checksum='deadbeef'
  assert.equal(fullbackup.validateBackup(bad3).ok,false)
  // 失败重试：历史读取第一次失败可自动重试成功
  let fails=0
  const flaky=async(op,data)=>{
    if(op==='backup'&&fails<1){fails++;const e=new Error('暂时无法连接家庭服务');e.retryable=true;throw e}
    return A.send(op,data)
  }
  const retried=await fullbackup.buildFullBackup(flaky,{retries:2})
  assert.equal(fullbackup.validateBackup(retried).ok,true)
  assert.equal(fails,1)
  // 重试次数用尽时失败且不返回“备份完成”
  let always=0
  const broken=async(op,data)=>{
    if(op==='backup'&&always++<5){const e=new Error('网络中断');e.retryable=true;throw e}
    return A.send(op,data)
  }
  await assert.rejects(fullbackup.buildFullBackup(broken,{retries:1}),/网络中断/)
  // 选择宝宝已恢复（即使中途失败）
  assert.equal((await A.send('read')).child,originalChild)
  fam.cleanup&&fam.cleanup()
})
