const test = require('node:test')
const assert = require('node:assert/strict')
const {readFileSync} = require('node:fs')
const {join} = require('node:path')
const bar = require('../miniprogram/utils/tabbar')
const {headerStyle} = require('../miniprogram/utils/layout')
const read = path => readFileSync(join(__dirname, '../miniprogram', path), 'utf8')

function mockPage() {
  const tab = {data:{selected:2,covered:false},setData(d){Object.assign(this.data,d)}}
  return {data:{s:{role:'admin'},fields:[]},getTabBar:()=>tab,setData(d){Object.assign(this.data,d)}}
}

test('006 底栏随面板、表单和录音隐藏，叠加状态全部清空后才恢复',()=>{
  const page=mockPage()
  const tab=page.getTabBar()
  for(const sheet of ['more','tasks','sleepMenu','sleepAdd','handoff','sleep','first','sort']){
    bar.setOverlay(page,{sheet})
    assert.equal(tab.data.covered,true)
    tab.data.covered=false // 模拟回到前台时组件重建
    bar.sync(page,'pages/home/index',false)
    assert.equal(tab.data.covered,true)
    bar.setOverlay(page,{sheet:'',editor:{id:'milk'}})
    assert.equal(tab.data.covered,true)
    bar.setOverlay(page,{editor:null})
    assert.equal(tab.data.covered,false)
  }
  bar.setOverlay(page,{fields:[{name:'mode'}]})
  assert.equal(tab.data.covered,true)
  bar.setOverlay(page,{recording:true,fields:[]})
  assert.equal(tab.data.covered,true)
  bar.setOverlay(page,{recording:false})
  assert.equal(tab.data.covered,false)
  assert.equal(tab.data.selected,2)
  assert.match(read('custom-tab-bar/index.wxml'),/wx:if="{{!covered}}"/)
})

test('006 记一笔到睡眠补记、喝奶和第一次，走真实页面方法并验证关闭',()=>{
  const context=mockPage()
  let page
  global.Page=spec=>{page={...spec,...context,data:{...spec.data,...context.data,s:{role:'admin',date:'2026-12-22'}}}}
  try {
    require('../miniprogram/pages/home/index')
    for(const [key,expected] of [['type:sleep','sleepAdd'],['first','first'],['type:milk','milk']]){
      page.openMore()
      assert.equal(page.getTabBar().data.covered,true)
      page.moreTap({currentTarget:{dataset:{key}}})
      assert.equal(page.data.editor?.id||page.data.sheet,expected)
      assert.equal(page.getTabBar().data.covered,true)
      if(page.data.editor)page.close()
      else page.closeSheet()
      assert.equal(page.getTabBar().data.covered,false)
    }
  } finally { delete global.Page }
})

test('006 微信共用表单取消和确认都恢复底栏，二级页无需底栏',async()=>{
  global.wx={getFileSystemManager:()=>({})}
  try{
    const wechat=require('../miniprogram/utils/wechat')
    for(const section of ['eat','music','play','growth']){
      const p={...wechat.makePage(section),...mockPage()}
      if(section==='growth')delete p.getTabBar
      const io=wechat.ioFor(p)
      for (const op of ['cancel','submit']){
        const done=io.ask('示例',[['name','称呼','爸爸']])
        if(p.getTabBar)assert.equal(p.getTabBar().data.covered,true)
        p[op]()
        assert.deepEqual(await done,op==='submit'?{name:'爸爸'}:null)
        if(p.getTabBar)assert.equal(p.getTabBar().data.covered,false)
      }
    }
  }finally{delete global.wx}
})

test('006 胶囊和系统安全区决定标题位置，早产月龄文案统一',()=>{
  global.wx={getWindowInfo:()=>({windowWidth:375,statusBarHeight:35}),getMenuButtonBoundingClientRect:()=>({top:41,left:278,height:32})}
  try{
    assert.equal(headerStyle(),'padding-top:39px;--capsule:105px')
    global.wx.getMenuButtonBoundingClientRect=()=>null
    assert.match(headerStyle(),/padding-top:39px/)
    for(const section of ['home','eat','play','music','family']){
      assert.equal(JSON.parse(read('pages/'+section+'/index.json')).navigationStyle,'custom')
    }
    for(const file of ['pages/home/index.wxml','pages/profile/index.wxml','pages/family/index.wxml','utils/growth.js','utils/play.js','utils/food.js']){
      assert.match(read(file),/纠正/)
      assert.doesNotMatch(read(file),/\u77eb正/)
    }
  }finally{delete global.wx}
})
