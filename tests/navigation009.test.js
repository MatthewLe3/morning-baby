const test=require('node:test')
const assert=require('node:assert/strict')
const {route,screen}=require('../miniprogram/utils/navigation')

test('009 各功能子页面使用独立层级，搜索翻页留在当前页面',()=>{
  for(const [section,q] of [['eat',{tab:1}],['play',{tab:2}],['music',{mtab:1}],['growth',{sub:2}]]){
    assert.notEqual(screen(section,q),'root')
    assert.equal(screen(section,q),screen(section,{...q,page:2,search:'关键词'}))
  }
  assert.equal(screen('eat',{tab:1,slot:'2026-12-25_1'}),'choose')
  assert.equal(screen('eat',{tab:1,recipe:'r001'}),'recipe')
})

test('009 从餐单进入选菜再进详情，保留父页筛选，确认后一次返回到对应餐单',async t=>{
  const state={me:'a',child:'baby'}
  const root={section:'eat',screenKey:'root',visible:true}
  const pages=[root],calls=[]
  global.getCurrentPages=()=>pages
  global.wx={
    navigateTo:o=>{calls.push(o.url);o.success()},
    navigateBack:o=>{calls.push(o.delta);o.success()}
  }
  t.after(()=>{delete global.getCurrentPages;delete global.wx})
  const choose={tab:1,slot:'2026-12-25_1',search:'南瓜',page:2}
  await route(root,'eat',{tab:0},choose,state)
  const list={section:'eat',screenKey:'choose',visible:true}
  pages.push(list)
  const detail={...choose,recipe:'r000'}
  await route(list,'eat',choose,detail,state)
  assert.deepEqual(list.pendingFeature.query,choose)
  const page={section:'eat',screenKey:'recipe',visible:true}
  pages.push(page)
  await route(page,'eat',detail,{tab:0,openMeal:choose.slot},state)
  assert.deepEqual(calls,['/pages/layer/index','/pages/layer/index',2])
  assert.equal(root.pendingFeature.query.openMeal,choose.slot)
})
