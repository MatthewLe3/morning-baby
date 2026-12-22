const test=require('node:test')
const assert=require('node:assert/strict')
const fs=require('node:fs')
const path=require('node:path')
const root=path.join(__dirname,'..')
const read=file=>fs.readFileSync(path.join(root,file),'utf8')
const tabbar=require('../miniprogram/utils/tabbar')

test('app.json 保留首页首项，五栏顺序与名称符合底栏规划',()=>{
  const app=JSON.parse(read('miniprogram/app.json'))
  assert.equal(app.pages[0],'pages/home/index')
  assert.equal(app.tabBar.custom,true)
  assert.deepEqual(app.tabBar.list.map(x=>[x.text,x.pagePath]),[
    ['吃饭','pages/eat/index'],['陪伴','pages/play/index'],['今天','pages/home/index'],['听听','pages/music/index'],['我家','pages/family/index']
  ])
  assert.deepEqual(tabbar.TABS.map(x=>[x.label,x.page]),app.tabBar.list.map(x=>[x.text,x.pagePath]))
  for(const out of app.tabBar.list){
    assert.ok(fs.existsSync(path.join(root,'miniprogram',out.pagePath+'.js')),out.pagePath+' 页面存在')
    assert.ok(fs.existsSync(path.join(root,'miniprogram',out.pagePath+'.wxml')),out.pagePath+' 模板存在')
  }
})

test('底栏图标全部为本地文件，无网络依赖',()=>{
  for(const name of ['eat','eat-on','play','play-on','music','music-on','family','family-on','sun-on','sun-off']){
    const svg=read('miniprogram/assets/tab/'+name+'.svg')
    assert.match(svg,/^<svg /)
    assert.match(svg,/viewBox="0 0 (?:24 24|48 48)"/)
    assert.ok(!/https?:\/\/(?!www\.w3\.org\/2000\/svg)/.test(svg),'图标不得引用网络资源')
  }
  for(const file of ['custom-tab-bar/index.wxml','custom-tab-bar/index.wxss','custom-tab-bar/index.json','custom-tab-bar/index.js']){
    assert.ok(fs.existsSync(path.join(root,'miniprogram',file)),file)
  }
  assert.equal(JSON.parse(read('miniprogram/custom-tab-bar/index.json')).component,true)
  const wxml=read('miniprogram/custom-tab-bar/index.wxml')
  assert.ok(!/https?:\/\//.test(wxml))
  const wxss=read('miniprogram/custom-tab-bar/index.wxss')
  assert.match(wxss,/\.bar\s*\{[^}]*background:#FFFFFF/i)
  assert.match(wxss,/#FFB565/)
  assert.match(wxss,/\.sun\.dim\s*\{[^}]*background:#FFECD6/i)
  assert.match(wxss,/#A55028/)
  assert.match(wxss,/#76695D/)
  assert.match(wxss,/#EAE4D9/)
  assert.match(wxss,/\.indicator/,'其他四项选中使用短线替代底块')
  assert.ok(!/#FFE7CB/.test(wxss),'去掉旧选中胶囊底块')
  assert.match(wxss,/env\(safe-area-inset-bottom\)/)
  const barWxml=read('miniprogram/custom-tab-bar/index.wxml')
  assert.match(barWxml,/class="indicator"/)
  assert.match(barWxml,/class="sun /,'中间小太阳保留')
  assert.ok(!/class="pill"/.test(barWxml),'非首页图标不再包胶囊底块')
})

test('路由决定唯一选中项，非底栏页面不变更',()=>{
  assert.equal(tabbar.indexOfRoute('pages/home/index'),2)
  assert.equal(tabbar.indexOfRoute('/pages/eat/index?from=share'),0)
  assert.equal(tabbar.indexOfRoute('pages/play/index'),1)
  assert.equal(tabbar.indexOfRoute('pages/music/index'),3)
  assert.equal(tabbar.indexOfRoute('pages/family/index?code=ABCDEF0123456789'),4)
  assert.equal(tabbar.indexOfRoute('pages/profile/index'),-1)
  assert.equal(tabbar.indexOfRoute('pages/growth/index'),-1)
  const sets=[]
  const page={getTabBar:()=>({data:{selected:2},setData:p=>sets.push(p)})}
  assert.equal(tabbar.sync(page,'pages/home/index'),2)
  assert.equal(sets.length,0,'同一路由不重复设置')
  assert.equal(tabbar.sync(page,'pages/eat/index'),0)
  assert.deepEqual(sets.pop(),{selected:0})
  assert.equal(tabbar.sync(page,'pages/family/index',true),4)
  assert.deepEqual(sets.pop(),{selected:4,large:true})
  assert.equal(tabbar.sync(page,'pages/profile/index'),-1)
  assert.equal(sets.length,0)
  assert.equal(tabbar.sync({},'pages/home/index'),-1)
  global.getCurrentPages=()=>[{route:'pages/music/index'}]
  try{assert.equal(tabbar.sync(page),3);assert.deepEqual(sets.pop(),{selected:3})}finally{delete global.getCurrentPages}
})

test('自定义底栏点击：路由切换、失败回滚、首页重复点击只回顶部',()=>{
  let config
  global.Component=c=>{config=c}
  delete require.cache[require.resolve('../miniprogram/custom-tab-bar/index.js')]
  require('../miniprogram/custom-tab-bar/index.js')
  delete global.Component
  assert.equal(config.data.selected,-1)
  assert.deepEqual(config.data.tabs.map(t=>t.label),['吃饭','陪伴','今天','听听','我家'])

  const calls={switches:[],scrolls:0,toasts:[]}
  let route='pages/home/index'
  global.getCurrentPages=()=>[{route}]
  const wx={
    switchTab(o){calls.switches.push(o.url);if(o.fail)o.fail()},
    pageScrollTo(){calls.scrolls++}
  }
  global.wx=wx
  try{
    const make=()=>({
      data:{selected:2,large:false,tabs:tabbar.TABS},
      setData(p){Object.assign(this.data,p)}
    })
    let self=make()
    Object.assign(self,config.methods)
    self.sync()
    assert.equal(self.data.selected,2,'实际路由为首页时选中正中')
    self.tap({currentTarget:{dataset:{index:2}}})
    assert.equal(calls.scrolls,1,'首页重复点击只回顶部')
    assert.equal(calls.switches.length,0)
    self.tap({currentTarget:{dataset:{index:1}}})
    assert.equal(calls.switches.pop(),'/pages/play/index')
    // switchTab 失败：回到实际路由对应选中项，不留下旧下标
    route='pages/home/index'
    self.sync()
    assert.equal(self.data.selected,2)
    assert.equal(calls.scrolls,1,'同步不额外滚动')
    self.tap({currentTarget:{dataset:{index:99}}})
    assert.equal(calls.switches.length,0,'无效下标忽略')

    // 非首页选中首页：切到首页后唯一选中
    route='pages/family/index'
    self.sync()
    assert.equal(self.data.selected,4)
    self.tap({currentTarget:{dataset:{index:2}}})
    assert.equal(calls.switches.pop(),'/pages/home/index')

    // 冷启动/直达家庭页：首次 attached 即按路由校正，不被默认值覆盖
    route='pages/family/index'
    self=make()
    Object.assign(self,config.methods)
    self.sync()
    assert.equal(self.data.selected,4)
  }finally{delete global.wx;delete global.getCurrentPages}
})

test('底栏同步接入各 tab 页、非 tab 页不渲染、弹窗层级高于底栏',()=>{
  const page=read('miniprogram/utils/page.js')
  assert.match(page,/tabbar\.sync\(this,this\.route/)
  assert.match(read('miniprogram/pages/family/index.js'),/syncTab\(\)/)
  const wechat=read('miniprogram/utils/wechat.js')
  assert.match(wechat,/tabbar\.sync\(this,'pages\/'\+section\+'\/index'/)
  assert.match(wechat,/section!=='growth'/)
  assert.match(read('miniprogram/pages/home/index.wxss'),/\.shade\{[^}]*z-index:99/)
  const feature=read('miniprogram/utils/feature.wxss')
  assert.match(feature,/\.mask\{[^}]*z-index:99/)
  const bar=read('miniprogram/custom-tab-bar/index.wxss')
  const z=Number((bar.match(/z-index:(\d+)/)||[])[1])
  assert.ok(z<99,'底栏层级需低于弹窗遮罩')
  assert.match(read('miniprogram/app.wxss'),/calc\(190rpx \+ env\(safe-area-inset-bottom\)\)/)
  assert.ok(fs.existsSync(path.join(root,'早安呀-底栏预览.html')),'底栏本地预览已生成')
  assert.match(read('早安呀-底栏预览.html'),/首页选中/)
  assert.match(read('早安呀-底栏预览.html'),/非首页选中/)
})
