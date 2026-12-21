const test=require('node:test')
const assert=require('node:assert/strict')
require('../prepare-cloud')
const {run}=require('../cloudfunctions/family/domain')
const {day}=require('../miniprogram/utils/model')
const start=Date.parse('2026-11-29T15:30Z')
const add={op:'add',kind:'milk',value:'90',id:'request-100'}
function setup(){
  const docs=new Map()
  return (user,cmd,at=start)=>run({
    get:(collection,id)=>structuredClone(docs.get(collection+id)),
    put:(collection,id,value)=>docs.set(collection+id,structuredClone(value))
  },user,cmd,at)
}
async function family(){
  const request=setup()
  await request('one',{op:'create',name:'家长'})
  const {code}=await request('one',{op:'invite'})
  await request('two',{op:'join',code,name:'家人'})
  const f=await request('one',{op:'read'})
  const target=f.pending[0].id
  const manage=async role=>{
    const {version}=await request('one',{op:'read'})
    return request('one',{op:'manage',role,target,version})
  }
  return {request,code,manage}
}
test('申请与审批分离，邀请码一次有效，不能伪造角色',async()=>{
  const {request,code,manage}=await family()
  assert.deepEqual(await request('two',{op:'read'}),{status:'pending'})
  await assert.rejects(request('two',{...add,role:'admin'}))
  await assert.rejects(request('other',{op:'join',name:'其他',code}))
  await manage('viewer')
  const v=await request('two',{op:'read'})
  assert.equal(v.role,'viewer')
  assert.ok(!JSON.stringify(v).includes('"one"'))
  await assert.rejects(request('two',{op:'invite'}))
  await assert.rejects(request('two',{...add,role:'admin'}))
  await manage('carer')
  await request('two',add)
  const a=await request('one',{op:'read'})
  assert.equal(a.records[0].value,'90 ml')
  await manage('remove')
  assert.deepEqual(await request('two',{op:'read'}),{status:'new',notice:'removed'})
  await assert.rejects(request('two',add))
})
test('过期邀请不能加入，不同家庭数据隔离',async()=>{
  const r=setup()
  await r('a',{op:'create',name:'甲'})
  const {code}=await r('a',{op:'invite'})
  await assert.rejects(r('b',{op:'join',name:'乙',code},start+900000))
  await r('b',{op:'create',name:'乙'})
  await r('a',add)
  assert.deepEqual((await r('b',{op:'read'})).records,[])
})
test('请求去重，关入口保留历史，撤回不允许越权，零点换日',async()=>{
  const {request:r,manage}=await family()
  const f=await manage('carer')
  const first=await r('one',add)
  assert.equal((await r('one',add)).records.length,1)
  const undo={op:'undo',id:add.id,author:first.me}
  await assert.rejects(r('two',undo))
  const s=await r('one',{op:'toggle',kind:'milk',on:false,version:f.version})
  assert.equal(s.records.length,1)
  await assert.rejects(r('two',{...add,id:'request-101'}))
  assert.equal(day(start+1800000),'2026-11-30')
  assert.equal((await r('one',{op:'read'},start+1800000)).records.length,0)
  assert.equal((await r('one',undo)).records.length,0)
})
test('过期版本不能覆盖新档案，照护者无法更新档案',async()=>{
  const {request:r,manage}=await family()
  const f=await manage('carer')
  const change={op:'baby',version:f.version,baby:{name:'小熊',birthday:'2025-12-01',earlyDays:7,note:''}}
  await assert.rejects(r('two',change))
  await r('one',change)
  await assert.rejects(r('one',change),/刷新/)
  assert.equal((await r('two',{op:'read'})).baby.name,'小熊')
})
test('本机演示可切换身份并在重启后恢复，不访问网络',async()=>{
  const cache=new Map()
  global.wx={getStorageSync:k=>structuredClone(cache.get(k)),setStorageSync:(k,v)=>cache.set(k,structuredClone(v))}
  const store=require('../miniprogram/utils/store')
  store.init()
  const f=await store.send()
  assert.equal(f.role,'admin')
  await store.saveBaby({...f.baby,name:'圆圆'})
  await store.send('switch',{target:'c'})
  await assert.rejects(store.add('milk','10','demo-1000'))
  delete require.cache[require.resolve('../miniprogram/utils/store')]
  const restored=await require('../miniprogram/utils/store').send()
  assert.equal(restored.baby.name,'圆圆')
  assert.equal(restored.role,'viewer')
})
