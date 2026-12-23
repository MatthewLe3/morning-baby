const test=require('node:test')
const assert=require('node:assert/strict')
const fs=require('node:fs')
const path=require('node:path')
const bar=require('../miniprogram/utils/tabbar')
const event=(dataset={},detail={})=>({currentTarget:{dataset},detail})
const input=value=>event({},{value})
const setData=function(patch,done){
  for(const [key,v] of Object.entries(patch)){
    const match=key.match(/^fields\[(\d+)\]$/)
    if(match)this.data.fields[Number(match[1])]=v
    else this.data[key]=v
  }
  if(done)done()
}

test('007 首页保存、键盘完成、快速双击、失败重试与离线反馈',async t=>{
  const storage=new Map(),toasts=[]
  global.wx={
    getStorageSync:k=>structuredClone(storage.get(k)),setStorageSync:(k,v)=>storage.set(k,structuredClone(v)),
    removeStorageSync:k=>storage.delete(k),showToast:o=>toasts.push(o.title),hideKeyboard(){}
  }
  t.after(()=>{delete global.wx;delete global.Page})
  const store=require('../miniprogram/utils/store')
  const state=await store.send()
  const outbox=require('../miniprogram/utils/outbox')
  outbox.configure({uid:state.me,child:state.child})
  let p
  global.Page=spec=>{p={...spec,data:{...spec.data,s:state},setData}}
  require('../miniprogram/pages/home/index')
  const start=kind=>p.start(event({kind}))
  start('meal')
  await p.save()
  assert.match(p.data.recordError,/请先填写/)
  p.panelKeyboard(event({},{height:320}))
  assert.equal(p.data.keyboardHeight,320)
  p.input(input('南瓜面两勺'))
  assert.equal(p.data.recordError,'')
  await Promise.all([p.save(),p.save()])
  assert.equal(p.data.editor,null)
  assert.equal(p.data.keyboardHeight,0)
  assert.equal(p.data.records.filter(r=>r.value==='南瓜面两勺').length,1)
  start('play')
  p.input(input('一起看'))
  await p.confirmRecord(input('一起看小鸟'))
  assert.equal(p.data.records.filter(r=>r.value==='一起看小鸟').length,1)
  assert.equal(toasts.at(-1),'已保存记录')
  const send=store.send
  t.after(()=>{store.send=send})
  start('message')
  p.input(input('出门带水杯'))
  store.send=async()=>{throw Error('暂时无法写入')}
  await p.save()
  assert.equal(p.data.value,'出门带水杯')
  assert.equal(p.data.recordError,'暂时无法写入')
  assert.equal(p.data.busy,false)
  store.send=async()=>{throw Object.assign(Error('离线'),{retryable:true})}
  await p.save()
  assert.equal(p.data.editor,null)
  assert.match(toasts.at(-1),/待同步/)
  assert.equal(outbox.list().filter(x=>x.data?.value==='出门带水杯').length,1)
})

test('007 共用表单按剩余空间滚动，迟到的测量结果、重复确定和录音遮罩不干扰当前状态',async t=>{
  const queries=[]
  global.wx={
    getFileSystemManager:()=>({}),
    getMenuButtonBoundingClientRect:()=>({bottom:78}),
    createSelectorQuery:()=>({select(){return this},boundingClientRect(){},exec(fn){queries.push(fn)}})
  }
  t.after(()=>{delete global.wx})
  const {makePage,ioFor}=require('../miniprogram/utils/wechat')
  const p={...makePage('play'),setData}
  const done=ioFor(p).ask('添加活动',[['title','名称',''],['note','描述','','textarea']])
  p.panelKeyboard(event({target:'entry-1'},{height:430}))
  queries.pop()([{height:182.5},{height:370}])
  assert.equal(p.data.panelHeight,182)
  assert.equal(p.data.panelTarget,'entry-1')
  p.field(event({index:1},{value:'捉迷藏'}))
  p.confirmField(event({index:0},{value:'客厅游戏'}))
  assert.equal(p.data.fields.length,2)
  p.submit()
  p.submit()
  assert.deepEqual(await done,{title:'客厅游戏',note:'捉迷藏'})
  queries.shift()([{height:200},{height:600}])
  assert.equal(p.data.panelHeight,0)
  assert.equal(p.data.keyboardHeight,0)
  const single=ioFor(p).ask('改名',[['name','称呼','']])
  p.confirmField(event({index:0},{value:'家人'}))
  assert.deepEqual(await single,{name:'家人'})
  bar.setOverlay(p,{recording:true})
  p.cancel()
  assert.equal(p.data.recording,true)
})

test('007 所有自定义弹层锁住背景，主操作独立于正文滚动区',()=>{
  for(const [file,count] of [['pages/home/index.wxml',9],['utils/feature.wxml',1]]){
    const s=fs.readFileSync(path.join(__dirname,'../miniprogram',file),'utf8')
    assert.match(s,/page-meta .*overflow:hidden/)
    assert.equal((s.match(/catchtouchmove="noop"/g)||[]).length,count)
    const bodies=s.match(/<scroll-view [^>]*panel-scroll[^>]*>[\s\S]*?<\/scroll-view>/g)
    assert.equal(bodies.length,count)
    for(const body of bodies)assert.doesNotMatch(body,/class="primary"|class="dialog-actions"|class="record-save"/)
    for(const tag of s.match(/<(?:input|textarea) [^>]+>/g)){
      assert.match(tag,/bindkeyboardheightchange="panelKeyboard"/)
      assert.match(tag,/hold-keyboard="{{true}}"/)
    }
  }
})
