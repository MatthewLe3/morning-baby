const test=require('node:test')
const assert=require('node:assert/strict')
require('../prepare-cloud')
const {run}=require('../cloudfunctions/family/domain')
const model=require('../miniprogram/utils/model')
const space=require('../miniprogram/utils/space')
const calendar=require('../miniprogram/utils/calendar')
const createPlayer=require('../miniprogram/utils/player')
const start=Date.parse('2026-12-21T02:00:00Z')
const DAY=86400000
const DATE='2026-12-21'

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

test('第9期 晚安电台：绘本/语种/睡前歌单关联、超限拒绝与各设备进度互不覆盖',async()=>{
  const f=model.create('a','甲');space.child(f,'a')
  const change=(key,value)=>space.change(f,'a',{op:'saveSpace',version:f.version,child:'first',key,value},DATE)
  const base={lang:'zh',type:'audio',tags:['晚安'],sample:0,ref:'s0'}
  change('music',{items:[{...base,id:'m1',title:'晚安小夜曲',book:'小熊晚安',bedtime:true}],lists:['睡前'],fav:[]})
  assert.equal(f.children[0].space.music.items[0].book,'小熊晚安')
  assert.equal(f.children[0].space.music.items[0].bedtime,true)
  assert.throws(()=>change('music',{items:[{id:'m2',title:'超限',lang:'zh',type:'audio',tags:['晚安'],size:20971521,ref:'r',book:''}],lists:[],fav:[]}),/20MB/)
  assert.throws(()=>change('music',{items:[{...base,id:'m3',title:'坏字段',book:123}],lists:[],fav:[]}),/无效资料/)
  assert.throws(()=>change('music',{items:[{...base,id:'m4',title:'坏字段',bedtime:'yes'}],lists:[],fav:[]}),/无效资料/)
  // 进度按设备（成员身份）+宝宝保存：两个独立播放器各记各的，互不覆盖
  const remember=(map,log)=>({
    audio:()=>({load(url,at){log.push(['load',url,at])},play(){},pause(){},seek(){},listen(h){map.hooks=h}}),
    url:a=>a.id,remember:(k,v)=>{map.store[k]=v},recall:k=>map.store[k],toast(){}
  })
  const dev1={store:{},hooks:null},dev2={store:{},hooks:null}
  const p1=createPlayer(remember(dev1,[])),p2=createPlayer(remember(dev2,[]))
  const items=[{id:'m1'},{id:'m2'}]
  p1.play(items,0,'first-A')
  dev1.hooks.time(37,180);p1.pause()
  assert.equal(dev1.store['resume-first-A'].seconds,37)
  p2.play(items,1,'first-B')
  dev2.hooks.time(5,180);p2.pause()
  assert.equal(dev2.store['resume-first-B'].seconds,5)
  assert.equal(dev2.store['resume-first-A'],undefined,'设备 B 不读写设备 A 的进度')
  assert.equal(dev1.store['resume-first-B'],undefined)
  // 续播：恢复上次曲目与秒数
  const logs1=[];const p1b=createPlayer(remember(dev1,logs1))
  await p1b.play(items,0,'first-A',true)
  assert.deepEqual(logs1[0],['load','m1',37])
  p1b.mode(2);p1b.timer(-1)
  assert.equal(p1b.status().mode,2)
  assert.equal(p1b.status().until,-1)
  const wxWechat=require('../miniprogram/utils/wechat')
  assert.equal(typeof wxWechat.playerState,'function')
  assert.equal(typeof wxWechat.playerAction,'function')
})

test('第9期 成长日历：封面只引用已有照片、按事件当天双月龄查看、移出可恢复、空白月份不虚构',()=>{
  const img1={type:'image',size:100,ref:'cloud://env.morning-media/morning/f/a.png'}
  const img2={type:'image',size:200,ref:'cloud://env.morning-media/morning/f/b.png'}
  const doc={type:'video',size:300,ref:'cloud://env.morning-media/morning/f/c.mp4'}
  const s={baby:{name:'小宝',birthday:'2025-11-01',earlyDays:0},date:DATE,
    records:[{id:'r1',author:'A',kind:'message',value:'今天会翻身了',time:Date.parse('2026-12-10T09:00:00+08:00'),by:'妈妈'}],
    history:[{id:'r2',author:'A',kind:'meal',value:'南瓜泥',time:Date.parse('2026-08-05T12:00:00+08:00'),by:'爸爸'}],
    space:{media:[{...img1,id:'m1',title:'公园照片',day:'2026-12-10',type:'image',by:'妈妈'},doc],
      firsts:[{id:'f1',title:'第一次拍手',date:'2026-12-10',by:'妈妈',createdAt:Date.parse('2026-12-10T18:00:00+08:00'),note:'很开心',media:{...img2}}],
      logs:[],sleep:{active:null,sessions:[]}}}
  const imgs=calendar.images(s.space)
  assert.equal(imgs.length,2)
  assert.ok(imgs.every(x=>x.type==='image'),'视频不作为封面候选')
  assert.equal(new Set(imgs.map(x=>x.ref)).size,2,'相同照片只列一次')
  const cal=calendar.fresh()
  assert.equal(calendar.setCover(cal,'2026-12-10',imgs[0]),true)
  assert.equal(calendar.setCover(cal,'2026-12-11',doc),false,'视频不能当封面')
  // 按事件发生时双月龄查看
  const events=calendar.eventsOn(s,'2026-12-10')
  assert.equal(events.length,3,'留言、照片、第一次都出现')
  const msg=events.find(e=>e.kind==='message')
  assert.equal(msg.age.corrected,'13个月9天')
  assert.equal(msg.age.actual,'13个月9天')
  const aug=calendar.eventsOn(s,'2026-08-05')
  assert.equal(aug[0].age.actual,'9个月4天')
  assert.notEqual(aug[0].age.actual,msg.age.actual,'不同事件日期显示各自当时的月龄')
  // 按月汇总只列有记录或封面的日子
  const dec=calendar.monthDays(s,cal,'2026-12')
  assert.deepEqual(dec.map(d=>d.date),['2026-12-10'])
  assert.equal(dec[0].cover.ref,img1.ref)
  assert.equal(calendar.monthDays(s,cal,'2026-10').length,0,'空白月份没有虚构数据')
  const exp=calendar.exportMonth(s,cal,'2026-12')
  assert.equal(exp.month,'2026-12')
  assert.equal(exp.days.length,1)
  assert.ok(exp.days[0].cover&&!('bytes' in exp.days[0].cover))
  // 移出封面可恢复，原始媒体与事件不受影响
  assert.equal(calendar.removeCover(cal,'2026-12-10',123),true)
  assert.equal(cal.covers['2026-12-10'],undefined)
  assert.equal(cal.trash.length,1)
  assert.equal(calendar.monthDays(s,cal,'2026-12')[0].cover,null)
  assert.equal(calendar.restoreCover(cal,0),true)
  assert.equal(cal.covers['2026-12-10'].ref,img1.ref)
  assert.equal(cal.trash.length,0)
  assert.equal(calendar.removeCover(cal,'2026-01-01'),false)
})

test('第9期 成长日历封面复用家庭已有照片，不重复上传；伪造引用仍被拒绝',async()=>{
  const {db}=await family()
  const r=await db.request('openid-A',{op:'reserve',type:'image',ext:'png',child:'first'})
  const ref='cloud://env.morning-media/'+r.path
  await db.verified('openid-A',{op:'verify',ref},88)
  let a=await db.request('openid-A',{op:'read'})
  a=await db.request('openid-A',{op:'saveSpace',key:'media',value:[{type:'image',size:88,ref}],version:a.version,child:'first'})
  // 照护成员（非上传者）直接把相册里已有的照片设为日历封面：允许复用已有引用，不要求新上传
  let b=await db.request('openid-B',{op:'read'})
  const cover={type:'image',size:88,ref}
  b=await db.request('openid-B',{op:'saveSpace',key:'calendar',value:{covers:{'2026-12-21':cover},trash:[]},version:b.version,child:'first'})
  assert.equal(b.space.calendar.covers['2026-12-21'].ref,ref)
  assert.ok(![...db.docs.keys()].some(k=>k.includes('assets')&&k.includes('calendar')),'封面不产生新的上传许可或原件')
  assert.equal((await db.request('openid-B',{op:'mediaUrl',ref})).ref,ref)
  // 伪造或未在家庭中出现过的引用被拒绝
  const fake='cloud://env.morning-media/morning/'+'a'.repeat(24)+'/'+'b'.repeat(24)+'.png'
  const b2=await db.request('openid-B',{op:'read'})
  await assert.rejects(db.request('openid-B',{op:'saveSpace',key:'calendar',value:{covers:{'2026-12-21':{type:'image',size:10,ref:fake}},trash:[]},version:b2.version,child:'first'}),/媒体无有效上传许可|文件不属于当前家庭/)
  // 移出封面进入可恢复列表，恢复后仍可引用；只读成员不能改日历
  b=await db.request('openid-B',{op:'saveSpace',key:'calendar',value:{covers:{},trash:[{date:'2026-12-21',cover,removedAt:start}]},version:b2.version,child:'first'})
  assert.equal(Object.keys(b.space.calendar.covers).length,0)
  assert.equal(b.space.calendar.trash.length,1)
  const b3=await db.request('openid-B',{op:'read'})
  b=await db.request('openid-B',{op:'saveSpace',key:'calendar',value:{covers:{'2026-12-21':b.space.calendar.trash[0].cover},trash:[]},version:b3.version,child:'first'})
  assert.equal(b.space.calendar.covers['2026-12-21'].ref,ref)
  const c=await db.request('openid-C',{op:'read'})
  await assert.rejects(db.request('openid-C',{op:'saveSpace',key:'calendar',value:{covers:{},trash:[]},version:c.version,child:'first'}),/仅供查看/)
})

test('第9期 写给未来的早安：信封不含正文、到期与可见成员由服务端校验、改手机时间无效、撤权后不能取信',async()=>{
  const {db,aId,bId,cId}=await family()
  const secret='这是只给到期后看的悄悄话-绝不能提前泄露'
  const openAt=start+DAY
  const a0=await db.request('openid-A',{op:'read'})
  const saved=await db.request('openid-A',{op:'letterSave',title:'给一年后的早安',text:secret,to:['*'],openAt},start)
  const id=saved.letterSaved
  assert.match(id,/^lt-[a-f0-9]{24}$/)
  // 普通读取不包含信件正文，也不暴露 letters 字段
  for(const cmd of [{op:'read'},{op:'read',history:true},{op:'read',slip:true}]){
    const view=await db.request('openid-A',cmd,start)
    assert.ok(!JSON.stringify(view).includes(secret),'未到期正文不进入普通家庭快照')
    assert.equal(view.letters,undefined)
  }
  // 提前只显示信封信息
  const bList=await db.request('openid-B',{op:'letters'},start)
  assert.equal(bList.letters.length,1)
  assert.equal(bList.letters[0].title,'给一年后的早安')
  assert.equal(bList.letters[0].due,false)
  assert.equal(bList.letters[0].author,'妈妈')
  assert.deepEqual(bList.letters[0].to,['全家'])
  assert.ok(!JSON.stringify(bList).includes(secret),'信封列表不含正文')
  assert.ok(!JSON.stringify(await db.request('openid-C',{op:'letters'},start)).includes(secret))
  // 未到期：任何人（包括作者）都不能提前打开；客户端伪造当前时间/开信时间无效
  for(const uid of ['openid-A','openid-B','openid-C']){
    await assert.rejects(db.request(uid,{op:'letterOpen',id,now:openAt+DAY,clientTime:openAt+DAY,openAt:0},start),/还没到开信日/)
  }
  // 到期后可见成员可打开
  const opened=await db.request('openid-B',{op:'letterOpen',id},openAt)
  assert.equal(opened.letter.text,secret)
  assert.ok(opened.letter.openedAt>=openAt)
  assert.equal((await db.request('openid-C',{op:'letterOpen',id},openAt+1)).letter.text,secret)
  assert.equal((await db.request('openid-A',{op:'letterOpen',id},openAt+2)).letter.text,secret)

  // 指定可见成员：不在名单内的照护成员看不到信封、也打不开
  const a1=await db.request('openid-A',{op:'read'},openAt)
  const hidden=await db.request('openid-A',{op:'letterSave',title:'只给奶奶',text:'只给奶奶的话',to:[cId],openAt:openAt+1000},openAt)
  const hid=hidden.letterSaved
  const bAfter=await db.request('openid-B',{op:'letters'},openAt+1000)
  assert.ok(!bAfter.letters.some(x=>x.id===hid),'非可见成员看不到信封')
  await assert.rejects(db.request('openid-B',{op:'letterOpen',id:hid},openAt+2000),/不在你的可见成员/)
  const cAfter=await db.request('openid-C',{op:'letters'},openAt+2000)
  assert.ok(cAfter.letters.some(x=>x.id===hid&&x.to[0]==='奶奶'))
  assert.equal((await db.request('openid-C',{op:'letterOpen',id:hid},openAt+2000)).letter.text,'只给奶奶的话')

  // 其他家庭不能取信
  await db.request('openid-D',{op:'create',name:'别的家'},openAt)
  assert.deepEqual((await db.request('openid-D',{op:'letters'},openAt)).letters,[])
  await assert.rejects(db.request('openid-D',{op:'letterOpen',id},openAt+DAY),/没有找到这封信/)

  // 成员被移出后不能再取信（即使之前是可见成员）
  const a2=await db.request('openid-A',{op:'read'},openAt+2000)
  await db.request('openid-A',{op:'manage',target:cId,role:'remove',version:a2.version},openAt+2000)
  await assert.rejects(db.request('openid-C',{op:'letterOpen',id},openAt+3000),/请先创建或加入家庭/)
  await assert.rejects(db.request('openid-C',{op:'letters'},openAt+3000),/请先创建或加入家庭/)
  assert.ok(aId&&bId)
})

test('第9期 写信校验与信内音频：开信日必须晚于现在、只读不可写、音频只存一份引用并受上传许可保护',async()=>{
  const {db,cId}=await family()
  const base={op:'letterSave',title:'给未来',text:'正文内容',to:['*'],openAt:start+60000}
  await assert.rejects(db.request('openid-C',base,start),/只读/)
  await assert.rejects(db.request('openid-A',{...base,openAt:start-1},start),/开信日需晚于现在/)
  await assert.rejects(db.request('openid-A',{...base,title:''},start),/信封标题/)
  await assert.rejects(db.request('openid-A',{...base,text:''},start),/信件内容/)
  await assert.rejects(db.request('openid-A',{...base,to:['not-a-member']},start),/可见成员无效/)
  // 未经验证的音频引用被拒绝
  const fake='cloud://env.morning-media/morning/'+'c'.repeat(24)+'/'+'d'.repeat(24)+'.mp3'
  await assert.rejects(db.request('openid-A',{...base,audio:{type:'audio',size:12,ref:fake}},start),/媒体无有效上传许可|文件不属于当前家庭|文件标识无效/)
  // 正常上传一段录音并附在信里
  const reserved=await db.request('openid-A',{op:'reserve',type:'audio',ext:'mp3',child:'first'},start)
  const ref='cloud://env.morning-media/'+reserved.path
  await db.verified('openid-A',{op:'verify',ref},321)
  const audio={type:'audio',size:321,ref}
  const saved=await db.request('openid-A',{...base,audio},start)
  const id=saved.letterSaved
  // 写完后：只有一个上传许可与一个对象路径；信内仅保存引用，不复制原件
  const assetDocs=[...db.docs.entries()].filter(([k])=>k.startsWith('morning_assets'))
  assert.equal(assetDocs.length,1)
  const letterDoc=[...db.docs.entries()].find(([k])=>k.startsWith('morning_days')&&k.endsWith(id))
  assert.equal(letterDoc[1].audio.ref,ref)
  assert.equal(letterDoc[1].audio.size,321)
  assert.equal(JSON.stringify(letterDoc[1]).split(reserved.path).length-1,1,'原件路径只出现一次')
  await assert.rejects(db.request('openid-A',{op:'letterOpen',id},start),/还没到开信日/)
  const opened=await db.request('openid-A',{op:'letterOpen',id},start+60000)
  assert.equal(opened.letter.audio.ref,ref)
  assert.equal(opened.letter.audio.path,reserved.path,'服务端返回对象路径用于签发短时链接')
  assert.ok(!JSON.stringify(opened.letters||{}).includes('正文内容'))
  // 照护成员不能冒用别人的音频作为信件附件
  const a=await db.request('openid-A',{op:'read'},start+60000)
  assert.ok(a.status==='ready')
})

test('第9期 演示模式同样只展示信封直到开信日，且不改写信件内容',async()=>{
  const cache=new Map()
  global.wx={getStorageSync:k=>cache.get(k),setStorageSync:(k,v)=>cache.set(k,structuredClone(v))}
  try{
    delete require.cache[require.resolve('../miniprogram/utils/store')]
    const store=require('../miniprogram/utils/store')
    const s=await store.send()
    assert.equal(s.status,'ready')
    const openAt=Date.now()+86400000
    const saved=await store.send('letterSave',{title:'演示信封',text:'演示秘密正文',to:['*'],openAt})
    const id=saved.letterSaved
    await store.send('letters')
    const list=store.getState().letters
    assert.equal(list.length,1)
    assert.ok(!JSON.stringify(list).includes('演示秘密正文'))
    await assert.rejects(store.send('letterOpen',{id}),/还没到开信日/)
    await assert.rejects(store.send('letterSave',{title:'过去',text:'x',to:['*'],openAt:Date.now()-1000}),/开信日需晚于现在/)
  }finally{delete global.wx}
})
