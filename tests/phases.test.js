const test=require('node:test')
const assert=require('node:assert/strict')
const F=require('../miniprogram/utils/food')
const play=require('../miniprogram/utils/play')
const model=require('../miniprogram/utils/model')
const space=require('../miniprogram/utils/space')
const createPlayer=require('../miniprogram/utils/player')
require('../prepare-cloud')
const {run}=require('../cloudfunctions/family/domain')
const s={date:'2026-12-21',baby:{birthday:'2025-11-01',earlyDays:42}}
test('七天锁餐、食材限制、冲突餐次不会加入采购清单',()=>{
  const f=F.blank(true)
  F.generate(f,s,s.date)
  assert.equal(Object.keys(f.plan).length,21)
  const parts=Object.values(f.plan).map(id=>F.list.find(x=>x.id===id).parts)
  assert.equal(new Set(Object.values(f.plan)).size,21)
  assert.equal(new Set(parts.map(p=>p[0])).size,3)
  for(let i=1;i<parts.length;i++)assert.ok(parts[i].every(x=>!parts[i-1].includes(x)))
  const key=s.date+'_0',first=f.plan[key]
  f.locked.push(key)
  F.generate(f,s,s.date,4)
  assert.equal(f.plan[key],first)
  const item=F.catalog(f).find(x=>x.id===first)
  f.tried[item.parts[2]]='疑似过敏'
  F.generate(f,s,s.date,6)
  assert.match(F.reason(item,f,s),/暂停/)
  assert.ok(!F.shopping(f,s,s.date).some(([k])=>k===item.parts[2]))
  const [name,qty]=F.shopping(f,s,s.date)[0]
  f.stock[name]={grams:qty,expires:F.offset(s.date,7)}
  assert.ok(!F.shopping(f,s,s.date).some(([x])=>x===name))
  f.stock[name].expires=F.offset(s.date,-1)
  assert.ok(F.shopping(f,s,s.date).some(([x])=>x===name))
})
test('未就绪、低月龄、疑似过敏的相关配料均不排入食谱',()=>{
  assert.throws(()=>F.generate(F.blank(false),s,s.date))
  const f=F.blank(true)
  assert.throws(()=>F.generate(f,{...s,baby:{birthday:'2026-12-01',earlyDays:0}},s.date))
  f.tried['三文鱼']='已尝试'
  f.avoid='鱼'
  assert.match(F.reason(F.list.find(r=>r.parts.includes('三文鱼')),f,s),/暂停/)
  assert.equal(F.list.length,240)
  assert.equal(new Set(F.list.map(r=>r.title)).size,240)
})
test('中英文书架分开，推荐满足年龄条件，完成后当日仍能撤销',()=>{
  const c=play.fresh()
  const library=play.getList(c,'book')
  assert.equal(library.length,100)
  assert.equal(play.getList(c,'toy').length,80)
  assert.equal(play.skills.length,80)
  assert.equal(play.games.length,150)
  for(const lang of ['zh','en']){
    c.lang=lang
    const [x]=play.pick(c,'book',11,s.date,1)
    assert.equal(x.lang,lang)
    assert.ok(x.min<=11)
    c.done.push({id:x.id,date:s.date})
    assert.equal(play.pick(c,'book',11,s.date,1)[0].id,x.id)
  }
})
test('多宝宝、只读越权、容量上限和修改冲突',()=>{
  const f=model.create('admin','家长')
  f.members.push({id:'view',role:'viewer'})
  const change=(op,extra,id='admin')=>space.change(f,id,{op,version:f.version,child:space.child(f,id).id,...extra},s.date)
  change('saveSpace',{key:'tasks',value:[{title:'亲子阅读'}]})
  assert.throws(()=>change('saveSpace',{key:'tasks',value:[]},'view'))
  change('newChild',{baby:{...s.baby,name:'二宝'}})
  assert.deepEqual(space.child(f,'admin').space,{})
  assert.equal(space.child(f,'view').space.tasks.length,1)
  assert.throws(()=>change('saveSpace',{key:'media',value:[{type:'video',size:20*1048576+1}]}))
  assert.throws(()=>change('saveSpace',{key:'media',value:Array(26).fill({type:'video',size:20*1048576})}))
  assert.throws(()=>change('saveSpace',{key:'tasks',value:[],version:0}))
})
test('顺序、单曲、列表、随机和播完停止',async()=>{
  let hooks
  const p=createPlayer({audio:()=>({load(){},pause(){},play(){},listen(h){hooks=h}}),url:a=>a.id,remember(){},recall(){},toast(){}})
  const items=[{id:'a'},{id:'b'}]
  await p.play(items,0,'demo')
  const end=async()=>{hooks.end();await new Promise(r=>setImmediate(r))}
  await end();assert.equal(p.status().active.id,'b')
  await end();assert.equal(p.status().playing,false)
  await p.play(items,0,'demo');p.mode(1);await end();assert.equal(p.status().active.id,'a')
  p.mode(2);await end();await end();assert.equal(p.status().active.id,'a')
  p.mode(3);await end();assert.equal(p.status().active.id,'b')
  p.timer(-1);await end();assert.equal(p.status().playing,false)
})
test('云端只对本家庭已校验的媒体发放访问许可，移除成员后拒绝',async()=>{
  const db=new Map()
  const io={get:(t,k)=>structuredClone(db.get(t+k)),put:(t,k,v)=>db.set(t+k,structuredClone(v))}
  const req=(u,op,data={})=>run(io,u,{op,...data})
  await req('a','create',{name:'甲'})
  const {code}=await req('a','invite')
  await req('b','join',{code,name:'乙'})
  const a=await req('a','read')
  const target=a.pending[0].id
  const f=await req('a','manage',{target,version:a.version,role:'viewer'})
  assert.ok((await req('b','reserve',{type:'image',ext:'png',child:'first'})).path)
  const {path}=await req('a','reserve',{type:'image',ext:'png',child:'first'})
  const ref='cloud://demo.morning-media/'+path
  const cmd={version:f.version,child:'first',key:'media',value:[{type:'image',size:55,ref}]}
  await assert.rejects(req('a','saveSpace',cmd))
  await req('a','verify',{ref})
  io.verifiedSize=55
  await req('a','verify',{ref})
  const changed=await req('a','saveSpace',cmd)
  assert.equal((await req('b','mediaUrl',{ref})).ref,ref)
  await req('a','manage',{target,version:changed.version,role:'remove'})
  await assert.rejects(req('b','mediaUrl',{ref}))
})
