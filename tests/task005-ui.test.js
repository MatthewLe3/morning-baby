const test=require('node:test')
const assert=require('node:assert/strict')

function featureHarness(playerState){
  const storage=new Map()
  const navs=[]
  const playerLog={mode:[],timer:[],plays:0,toggles:0}
  const state=playerState||{active:null,playing:false,mode:0,until:0,progress:0,duration:0,context:''}
  global.wx={
    getStorageSync:k=>storage.has(k)?structuredClone(storage.get(k)):null,
    setStorageSync:(k,v)=>storage.set(k,structuredClone(v)),
    removeStorageSync:k=>storage.delete(k),
    showToast(){},showModal(o){o.success&&o.success({confirm:true})},showActionSheet(o){o.fail&&o.fail({})},
    navigateTo(o){navs.push(o.url)},switchTab(o){navs.push(o.url)},pageScrollTo(){}
  }
  for(const f of ['store','hub','sync','outbox','growth','kitchen','play','music','ui','wechat','page']){
    try{delete require.cache[require.resolve('../miniprogram/utils/'+f)]}catch(e){}
  }
  const store=require('../miniprogram/utils/store')
  const hub=require('../miniprogram/utils/hub')
  const log={toasts:[],asks:[],confirm:true,exported:[],lines:[],reports:[],large:false}
  let answers=[]
  const p={
    status(){return state},
    queue(){return state.queue||[]},
    async play(items,index){state.active=items[index];state.queue=items;state.duration=210;state.progress=72;state.playing=true;playerLog.plays++;},
    toggle(){state.playing=!state.playing;playerLog.toggles++},
    next(step=1){const q=state.queue||[];const i=q.findIndex(x=>x.id===state.active?.id);state.active=q[(i+step+q.length)%q.length]||null},
    mode(n){state.mode=n;playerLog.mode.push(n)},
    timer(n){state.until=n;playerLog.timer.push(n)},
    seek(n){state.progress=n},reset(){state.active=null;state.queue=[]},attach(){}
  }
  const io={
    toast:t=>log.toasts.push(String(t)),
    confirm:async c=>{log.confirmText=c;return !!log.confirm},
    ask:async(title,fields)=>{log.asks.push({title,fields});const a=answers.shift();if(typeof a==='function')return a({title,fields});return a===undefined?null:a},
    display(lines,large){log.lines=lines;log.large=!!large},
    pick:async()=>null,persist:async f=>f,url:async a=>a&&a.ref||'',show:async()=>{},report:async()=>{},exportFile:async(n,t)=>{log.exported.push({name:n,data:t});return {ok:true,local:true,saved:true}},
    backup:async()=>({ok:true,local:true,saved:true}),restore:async()=>{},
    player:()=>p,audio:()=>({load(){},play:async()=>{}}),remember(){},recall(){},readText:async()=>'',
    judge:async()=>log.judgeChoice||'',chooseValue:async()=>'new'
  }
  const h=hub(io)
  const find=label=>log.lines.find(r=>Array.isArray(r.actions)&&r.actions.some(a=>a&&a.label===label))
  async function click(label,{optional=false}={}){
    const row=find(label)
    if(!row){if(optional)return false;throw Error('未找到按钮：'+label+'；'+log.lines.map(r=>r.title).filter(Boolean).slice(0,12).join('|'))}
    await h.hit(row.actions.find(a=>a&&a.label===label).id);return true
  }
  async function open(section,options){await h.open(section,true,options)}
  return {storage,store,hub,io,log,h,open,click,find,answers,playerLog,state,navs,answer(v){answers.push(v)},hasText:t=>log.lines.some(r=>(r.title&&r.title.includes(t))||(r.body&&r.body.includes(t))),block:type=>log.lines.find(r=>r.style===type)}
}
function cleanup(){delete global.wx}

test('010 两个独立家庭都能播放公共曲目，互相看不到家庭音频，公共播放不写家庭库',async()=>{
  for(const id of ['alpha','beta']){
    const H=featureHarness()
    try{
      const s=await H.store.send()
      const value={items:[{type:'audio',size:1200,id,title:id,lang:'zh',tags:['晚安'],ref:'local-'+id}],lists:[],fav:[]}
      await H.store.send('saveSpace',{key:'music',value,child:s.child,version:s.version})
      if(id==='beta')await H.store.send('switch',{target:'c'})
      await H.open('music')
      await H.click('音频库')
      await H.click('家庭库')
      const tracks=()=>H.log.lines.filter(x=>x.style==='track').map(x=>x.title)
      assert.deepEqual(tracks(),[id])
      await H.click('公共库')
      assert.deepEqual(tracks(),['新生儿哄睡白噪音 · 嘘声与羊水声'])
      for(const label of ['编辑','移出','录音','导入音频'])assert.ok(!H.find(label))
      await H.click('播放')
      assert.equal(H.state.active.ref,'public:sleep-water-v1')
      assert.deepEqual(H.store.getState().space.music,value)
    }finally{cleanup()}
  }
})

test('009 选菜保留原餐次，逐项核对后才可确认，不跳去整个食材库',async()=>{
  const H=featureHarness(),F=require('../miniprogram/utils/food')
  try{
    const s=await H.store.send(),f=F.blank(false)
    await H.store.send('saveSpace',{key:'food',value:f})
    await H.open('eat')
    await H.click('选菜')
    const r=F.list.find(x=>x.title===H.block('recipe').title)
    await H.click('选这道')
    assert.ok(H.hasText(s.date+' · 早餐'))
    assert.ok(!H.find('确认选菜'))
    H.answer({ready:'已确认可开始',texture:F.textures[0],mode:'完全自定',count:'3',limit:'40',prefer:'',avoid:''})
    await H.click('核对辅食设置')
    for(const part of r.parts){
      const row=H.log.lines.find(x=>x.title===part+' · 未尝试')
      H.answer({status:'已尝试',accept:'未记录',reaction:'无明显反应',follow:''})
      await H.h.hit(row.actions[0].id)
      assert.deepEqual(H.store.getState().space.food.plan,{})
    }
    await H.click('确认选菜')
    assert.equal(H.store.getState().space.food.plan[s.date+'_0'],r.id)
  }finally{cleanup()}
})

test('008 新家庭全部 240 道内置菜谱均可浏览、搜索和收藏，未确认食材不允许排餐',async()=>{
  const H=featureHarness(),F=require('../miniprogram/utils/food')
  try{
    await H.store.send()
    await H.store.send('saveSpace',{key:'food',value:F.blank(false)})
    await H.open('eat')
    await H.click('选菜')
    assert.ok(H.hasText('内置 240 道'))
    const titles=[]
    for(let page=0;page<24;page++){
      const rows=H.log.lines.filter(x=>x.style==='recipe')
      assert.equal(rows.length,10)
      assert.ok(rows.every(x=>!x.add))
      titles.push(...rows.map(x=>x.title))
      if(page<23)await H.click('下一页')
    }
    assert.deepEqual(titles.sort(),F.list.map(r=>r.title).sort())
    await H.click('菜谱库')
    H.answer({word:'南瓜 鸡肉',staple:'小米'})
    await H.click('搜索')
    assert.equal(H.block('recipe').title,'南瓜鸡肉小米粥')
    await H.click('收藏')
    await H.click('已收藏')
    await H.click('查看做法')
    assert.ok(H.hasText('备料参考')&&H.hasText('出餐前核对'))
    assert.ok(!H.find('加入餐单')&&!H.find('确认选菜'))
    await H.click('返回菜谱')
    await H.click('可安排')
    assert.ok(!H.block('recipe'))
    await H.click('重置筛选')
    await H.click('已收藏')
    assert.equal(H.block('recipe').title,'南瓜鸡肉小米粥')
    assert.deepEqual(H.store.getState().space.food.plan,{})
  }finally{cleanup()}
})

test('008 从库排到下周、取消覆盖、指定空餐选菜、锁定与只读权限',async()=>{
  const H=featureHarness(),F=require('../miniprogram/utils/food')
  try{
    const s=await H.store.send(),date=F.offset(s.date,9)
    const f=F.blank(true)
    f.mode=1
    f.tried['牛肉']='疑似过敏'
    await H.store.send('saveSpace',{key:'food',value:f})
    await H.open('eat')
    await H.click('菜谱库')
    H.answer({word:'牛肉',staple:'不限'})
    await H.click('搜索')
    assert.ok(H.block('recipe').review&&!H.block('recipe').add)
    await H.click('加入餐单')
    assert.ok(H.hasText('牛肉 · 疑似过敏')&&!H.find('加入餐单'))
    await H.click('返回菜谱')
    await H.click('重置筛选')
    const recipe=F.list.find(x=>x.title===H.block('recipe').title)
    H.answer({date,slot:'午餐'})
    await H.click('加入餐单')
    const plan=()=>H.store.getState().space.food.plan
    assert.equal(plan()[date+'_1'],recipe.id)
    assert.equal(H.block('weekbar').days.find(x=>x.active).date,date)
    await H.click('从菜谱库选')
    H.log.confirm=false
    await H.h.hit(H.log.lines.filter(x=>x.style==='recipe'&&x.add)[1].add.id)
    assert.match(H.log.confirmText,/替换/)
    assert.equal(plan()[date+'_1'],recipe.id)
    await H.click('取消选菜')
    await H.click('锁定')
    await H.click('菜谱库')
    H.answer({date,slot:'午餐'})
    await H.click('加入餐单')
    assert.match(H.log.toasts.at(-1),/锁定/)
    await H.click('一周食谱')
    await H.click('选菜')
    await H.click('查看做法')
    await H.click('确认选菜')
    assert.ok(!plan()[date+'_0'],'取消确认不能排餐')
    H.log.confirm=true
    await H.click('确认选菜')
    assert.equal(plan()[date+'_0'],recipe.id)
    await H.store.send('switch',{target:'c'})
    await H.open('eat')
    await H.click('菜谱库')
    assert.ok(H.find('查看做法')&&H.find('收藏')&&H.find('加入餐单')&&H.find('自建菜谱'))
  }finally{cleanup()}
})

test('任务005-UI：吃饭四页签与更多分组、周日期条选日只显示当天、下一餐做法/记用餐与冲突警告',async()=>{
  const H=featureHarness()
  try{
    await H.store.send()
    await H.open('eat')
    assert.deepEqual(H.block('tabs').actions.map(a=>a.label),['一周食谱','菜谱库','冰箱','更多'])
    await H.click('更多')
    assert.ok(H.find('食材')&&H.find('采购')&&H.find('偏好')&&H.find('尝试日历'),'更多内含食材/采购/偏好/尝试日历')
    await H.click('一周食谱')
    const weekbar=H.block('weekbar')
    assert.ok(weekbar&&weekbar.days.length===7,'一周日期条7天')
    assert.ok(H.block('nextmeal'),'有下一餐暖杏卡片')
    // 非今天选日：只显示该日安排，不用今天下一餐覆盖
    const state=H.store.getState()
    const F=require('../miniprogram/utils/food')
    const food=JSON.parse(JSON.stringify(state.space.food))
    const start=F.monday(state.date)
    const other=F.offset(start,1)===state.date?F.offset(start,2):F.offset(start,1)
    // 给另一天安排一道菜，今天下一餐可能是别的菜
    const r0=F.catalog(food)[0]
    food.plan[other+'_0']=r0.id
    food.ready=true
    const ver=(await H.store.send('read')).version
    await H.store.send('saveSpace',{key:'food',value:food,version:ver,child:state.child})
    await H.open('eat')
    const wb=H.block('weekbar')
    const idx=wb.days.findIndex(d=>d.date===other)
    assert.ok(idx>=0)
    await H.h.hit(wb.days[idx].act.id)
    const nm=H.block('nextmeal')
    assert.ok(nm)
    assert.equal(nm.title,r0.title,'非今天显示对应日期安排的下一餐')
    assert.ok(nm.body.includes(other.slice(5)),'标注对应日期：'+nm.body)
    // 冲突餐次显式警告，不在更多里隐藏
    food.tried[r0.parts[0]]='疑似过敏'
    food.plan[other+'_0']=r0.id
    await H.store.send('saveSpace',{key:'food',value:food,version:(await H.store.send('read')).version,child:state.child})
    await H.open('eat')
    const wb2=H.block('weekbar')
    await H.h.hit(wb2.days[idx].act.id)
    const warn=H.block('notice')
    assert.ok(warn&&warn.tone==='warn'&&/冲突餐次/.test(warn.title),'冲突餐次在周页显式提示')
    assert.ok(H.hasText(r0.title),'冲突菜仍在当日餐单中暂停显示')
    assert.ok(H.log.lines.some(r=>r.style==='meal'&&r.warn),'暂停餐次有警示标记')
    // 查看做法 → 菜谱详情 → 返回菜谱
    if(H.find('查看做法'))await H.click('查看做法')
    else{await H.click('菜谱库');await H.click('查看做法')}
    assert.ok(H.find('返回菜谱'),'可进入菜谱详情')
    await H.click('返回菜谱')
    assert.ok(H.find('查看做法'),'可从菜谱详情返回菜谱列表')
  }finally{cleanup()}
})

test('007 陪伴今天和更多不展示资料库，活动、绘本、玩具各自显示正确库名与添加入口',async()=>{
  const H=featureHarness()
  try{
    await H.store.send()
    await H.open('play')
    for(const label of ['今天','活动','绘本','玩具','更多','今天']){
      await H.click(label)
      const titles=H.log.lines.map(r=>r.title||'')
      const actions=H.log.lines.flatMap(r=>(r.actions||[]).map(a=>a.label))
      assert.doesNotMatch([...titles,...actions].join('|'),/undefined/)
      const library=['活动','绘本','玩具'].includes(label)
      assert.deepEqual(titles.filter(t=>t.includes('库 · ')).map(t=>t.split(' · ')[0]),library?[label+'库']:[])
      if(library)assert.ok(actions.includes('添加'+label))
    }
  }finally{delete global.wx}
})

test('任务005-UI：陪伴主题卡展开/换一组/时长切换，更多含成长树与本周；空库与只读状态',async()=>{
  const H=featureHarness()
  try{
    await H.store.send()
    await H.open('play')
    assert.deepEqual(H.block('tabs').actions.map(a=>a.label),['今天','活动','绘本','玩具','更多'])
    assert.ok(H.hasText('回家陪我玩'))
    const theme=H.block('theme')
    assert.ok(theme&&theme.art==='/assets/za005-bird.svg','主题卡使用小鸟插画：'+JSON.stringify(H.log.lines.map(r=>[r.style,r.title,r.art]).slice(0,8)))
    assert.ok(theme.actions.some(a=>a.label==='看看玩法')&&theme.actions.some(a=>a.label==='换一组'))
    assert.equal(theme.steps,'','步骤默认收起')
    await H.click('看看玩法')
    assert.ok(H.block('theme').steps.length>0,'点看看玩法展开步骤')
    const before=H.block('theme').title
    await H.click('换一组')
    assert.notEqual(H.block('theme').title,before,'换一组后立即更新玩法')
    await H.click('10 分钟')
    assert.ok(H.block('duration').actions.find(a=>a.label==='10 分钟').active)
    assert.ok(H.block('theme-item'),'下方按主题展示书/声音/玩具/户外')
    await H.click('更多')
    await H.click('成长树')
    assert.ok(H.hasText('小宝的第一次'))
    await H.click('本周')
    assert.ok(H.hasText('未来七天计划'))
    // 只读成员不显示写操作
    await H.store.send('switch',{target:'c'})
    await H.open('play')
    const t2=H.block('theme');const acts=t2.actions.map(a=>a.label)
    assert.ok(!acts.includes('完成打卡'),'只读不显示完成打卡写操作')
  }finally{cleanup()}
})

test('任务005-UI：听听三页签、播放器控件/模式/定时菜单、队列两首与空库入口',async()=>{
  const active={id:'t1',title:'月亮睡着了',lang:'zh',tags:['晚安'],bedtime:true,book:'月亮书',type:'audio'}
  const next={id:'t2',title:'晚安，小星星',lang:'zh',tags:['晚安'],type:'audio'}
  const third={id:'t3',title:'爸爸讲故事',lang:'zh',tags:['故事'],type:'audio'}
  const H=featureHarness({active,playing:true,mode:0,until:0,progress:72,duration:210,context:'',queue:[active,next,third]})
  try{
    await H.store.send()
    await H.open('music')
    assert.deepEqual(H.block('tabs').actions.map(a=>a.label),['播放中','我的歌单','音频库'])
    const pl=H.block('player')
    assert.ok(pl&&pl.active&&pl.title==='月亮睡着了')
    assert.equal(pl.elapsed,'1:12');assert.equal(pl.total,'3:30')
    assert.ok(pl.modeAct.label==='顺序播放')
    assert.equal(H.log.lines.filter(r=>r.style==='queue').length,2,'队列先展示两首')
    // 模式菜单：顺序 / 单曲循环 / 列表循环 / 随机
    H.answer({mode:'随机播放'})
    await H.h.hit(pl.modeAct.id)
    assert.deepEqual(H.playerLog.mode,[3])
    H.answer({end:'播完列表',n:30})
    await H.h.hit(H.block('player').timerAct.id)
    assert.deepEqual(H.playerLog.timer,[-1])
    H.answer()
    await H.h.hit(H.block('player').playAct.id)
    assert.equal(H.playerLog.toggles,1)
    await H.click('下一首')
    assert.equal(H.state.active.id,'t2')
    await H.click('我的歌单')
    assert.ok(H.find('新建歌单'))
    await H.click('音频库')
    assert.ok(H.find('所有语言')||H.hasText('家庭音频库'))
    assert.ok(H.find('导入音频')&&H.find('录音'))
  }finally{cleanup()}
  // 空库：显示上传/录音入口
  const empty=featureHarness()
  try{
    await empty.store.send()
    await empty.store.send('saveSpace',{key:'music',value:{items:[],lists:[],fav:[]},version:(await empty.store.send('read')).version,child:empty.store.getState().child})
    await empty.open('music')
    assert.ok(empty.find('导入音频')&&empty.find('录音'),'空库提供导入/录音入口')
    await empty.store.send('switch',{target:'c'})
    await empty.open('music')
    assert.ok(empty.find('导入音频')&&empty.find('录音'),'成员可见上传/录音')
  }finally{cleanup()}
})

test('任务005-UI：成长数据管理显示暂无日记录与受限核实提示；显示与记录支持大字/排序且按权限',async()=>{
  const H=featureHarness()
  const fb=require('../miniprogram/utils/fullbackup')
  const origBuild=fb.buildFullBackup,origValidate=fb.validateBackup
  try{
    await H.store.send()
    fb.buildFullBackup=async()=>({complete:true,coverage:{childDays:[{name:'小宝',days:0,label:'暂无日记录 · 0 天',neverWritten:true}],notes:[]},children:[{childId:'first',name:'小宝',dayTotal:0,complete:true,coverage:{emptyLabel:'暂无日记录 · 0 天',limited:false,notes:[]}}],totals:{children:1,days:0,records:0},note:'完整备份'})
    fb.validateBackup=()=>({ok:true,children:1,days:0,records:0,complete:true,limited:false,issues:[]})
    await H.open('growth',{group:'data'})
    await H.click('导出完整备份')
    assert.ok(H.hasText('最近一次备份核对'))
    assert.ok(H.hasText('暂无日记录 · 0 天'),'可证明空档案显示暂无日记录 · 0 天')
    // 旧登记缺失的受限提示
    fb.buildFullBackup=async()=>({complete:false,coverage:{childDays:[{name:'乙',days:0,label:'0 天',limited:true}],notes:['乙：暂时无法核实历史范围（旧版本缺少日期登记）']},children:[{childId:'kid1',name:'乙',dayTotal:0,complete:false,coverage:{emptyLabel:'',limited:true,notes:['暂时无法核实历史范围（旧版本缺少日期登记）']}}],totals:{children:1,days:0,records:0},note:'覆盖受限'})
    fb.validateBackup=()=>({ok:true,children:1,days:0,records:0,complete:false,limited:true,issues:[]})
    await H.open('growth',{group:'data'})
    await H.click('导出完整备份')
    assert.ok(H.hasText('乙：暂时无法核实历史范围'),'具体宝宝暂时无法核实历史范围')
    assert.ok(H.log.toasts.some(t=>/覆盖范围受限/.test(t)))
    // 显示与记录：个人大字、排序、开关与权限
    await H.open('growth',{group:'display'})
    assert.equal(H.log.large,false)
    await H.click('我的大字：关闭')
    assert.equal(H.log.large,true,'个人大字开启后重新渲染生效')
    await H.click('我的大字：已开启')
    assert.equal(H.log.large,false,'可再次关闭')
    assert.ok(H.find('活动 ↑')&&H.find('活动 ↓'))
    await H.click('活动 ↓')
    const ui=require('../miniprogram/utils/ui');const st=H.store.getState()
    assert.notDeepEqual(ui.get(st.me).order,ui.ORDER,'模块排序保存到成员本机偏好')
    assert.ok(H.hasText('记录开关'))
  // 所有成员可改记录开关
    await H.store.send('switch',{target:'c'})
    await H.open('growth',{group:'display'})
    assert.ok(H.hasText('记录开关'),'只读成员能改记录开关')
    await H.open('growth',{group:'data'})
    assert.ok(!H.find('迁移索引'),'只读成员无迁移入口')
  }finally{fb.buildFullBackup=origBuild;fb.validateBackup=origValidate;cleanup()}
})

test('任务005-UI：首页快捷三项/更多面板按开关与权限、弹层关闭、睡眠补记不重叠、宝宝名入口',async()=>{
  const storage=new Map()
  const toasts=[],modals=[],navs=[],sheetCalls=[]
  const actionSheets=[]
  global.wx={
    getAccountInfoSync:()=>({miniProgram:{appId:'touristappid'}}),
    getStorageSync:k=>storage.has(k)?structuredClone(storage.get(k)):null,
    setStorageSync:(k,v)=>storage.set(k,structuredClone(v)),
    removeStorageSync:k=>storage.delete(k),
    showToast:o=>toasts.push(o.title),showModal:o=>{modals.push(o);o.success&&o.success({confirm:true})},
    showActionSheet:o=>{actionSheets.push(o);if(global.__sheetTap!==undefined)o.success&&o.success({tapIndex:global.__sheetTap});else o.fail&&o.fail({})},
    navigateTo:o=>navs.push(o.url),switchTab:o=>navs.push(o.url),pageScrollTo(){},stopPullDownRefresh(){},
    getFileSystemManager:()=>({}),createInnerAudioContext:()=>({stop(){},play(){},pause(){}}),env:{USER_DATA_PATH:'/tmp'}
  }
  for(const f of ['store','outbox','ui','page','home','sync','wechat','hub']){}
  for(const f of ['store.js','outbox.js','ui.js','page.js'])try{delete require.cache[require.resolve('../miniprogram/utils/'+f)]}catch(e){}
  try{delete require.cache[require.resolve('../miniprogram/pages/home/index.js')]}catch(e){}
  try{
    const store=require('../miniprogram/utils/store')
    const state=await store.send('read',{slip:true})
    let config
    global.Page=c=>{config=c}
    require('../miniprogram/pages/home/index.js')
    delete global.Page
    const common=require('../miniprogram/utils/page')
    const page=Object.assign({},config,{route:'pages/home/index',data:JSON.parse(JSON.stringify({...config.data,...common.describe(state)})),setData(p){Object.assign(this.data,p)}})
    page.syncTab=()=>{};page.player=()=>({reset(){},attach(){}})
    // 默认快捷三项：记奶/记辅食/记陪伴
    assert.deepEqual(page.data.quickActions.map(x=>x.label),['记奶','记辅食','记陪伴'])
    assert.ok(page.data.moreItems.some(x=>x.label==='喝奶')&&page.data.moreItems.some(x=>x.label==='辅食')&&page.data.moreItems.some(x=>x.label==='第一次'))
    // 打开更多面板 → 关闭回原位置（sheet 清空）
    page.openMore();assert.equal(page.data.sheet,'more');assert.ok(page.data.moreTime)
    page.closeSheet();assert.equal(page.data.sheet,'')
    // 关闭辅食开关后：快捷补位、更多面板不能绕过已关闭项目
    await store.send('toggle',{kind:'meal',on:false})
    await page.reload()
    assert.ok(!page.data.moreItems.some(x=>x.kind==='meal'||x.label==='辅食'),'已关闭项目不出现在更多记录')
    assert.ok(page.data.quickActions.length===3&&!page.data.quickActions.some(x=>x.kind==='meal'))
    // 睡眠补记：正常保存、重叠拒绝
    page.openSleepAdd()
    assert.equal(page.data.sheet,'sleepAdd')
    const now=Date.now()
    const day=require('../miniprogram/utils/model').day,clock=require('../miniprogram/utils/model').clock
    page.setData({sleepAdd:{startDate:day(now-3600000),startTime:clock(now-3600000),endDate:day(now),endTime:clock(now)}})
    await page.saveSleepAdd()
    assert.ok(toasts.some(t=>/已补记睡眠/.test(t)),toasts.join('；'))
    const st=store.getState()
    assert.ok((st.space.sleep.sessions||[]).length>=1,'睡眠补记写入空间')
    // 再补一段重叠时间应被拒绝
    toasts.length=0
    page.openSleepAdd()
    page.setData({sleepAdd:{startDate:day(now-1800000),startTime:clock(now-1800000),endDate:day(now),endTime:clock(now)}})
    await page.saveSleepAdd()
    assert.ok(toasts.some(t=>/重叠/.test(t)),'重叠补记被拒绝')
    // 只读成员：不显示/不执行写操作
    await store.send('switch',{target:'c'})
    await page.reload()
    page.closeSheet()
    page.openMore();assert.equal(page.data.sheet,'','只读成员不打开更多记录')
    page.start({currentTarget:{dataset:{kind:'milk'}}});assert.ok(!page.data.editor,'只读成员不能开始记录')
    page.openFirst();assert.ok(!page.data.first,'只读成员不能记第一次')
    await store.send('switch',{target:'a'})
    await page.reload()
    // 宝宝名单一进档案；多宝宝可切换
    page.openBaby();assert.ok(navs.some(u=>u==='/pages/profile/index'),'单宝宝进入宝宝档案')
    // 排序/大字弹层与关闭
    page.openSort();assert.equal(page.data.sheet,'sort')
    page.toggleLarge();assert.equal(page.data.large,true)
    page.closeSheet();assert.equal(page.data.sheet,'')
    // 记录编辑弹层打开与关闭
    page.start({currentTarget:{dataset:{kind:'milk'}}});assert.ok(page.data.editor)
    page.close();assert.equal(page.data.editor,null)
  }finally{delete global.wx}
})

test('任务005-UI：家庭页分组跳转与家庭成员页邀请/分享/无权限提示（真实页面方法）',async()=>{
  // 家庭页：用演示 store 的 ready 状态验证分组点击 URL
  const storage=new Map()
  const navs=[]
  const toasts=[]
  global.wx={
    getAccountInfoSync:()=>({miniProgram:{appId:'touristappid'}}),
    getStorageSync:k=>storage.has(k)?structuredClone(storage.get(k)):null,
    setStorageSync:(k,v)=>storage.set(k,structuredClone(v)),
    removeStorageSync:k=>storage.delete(k),
    showToast:o=>toasts.push(o.title),showModal:o=>o.success&&o.success({confirm:true}),showActionSheet(o){},
    navigateTo:o=>navs.push(o.url),switchTab:o=>navs.push(o.url),setClipboardData(o){navs.push('clip:'+o.data)},stopPullDownRefresh(){}
  }
  for(const f of ['store.js','outbox.js','ui.js','page.js'])try{delete require.cache[require.resolve('../miniprogram/utils/'+f)]}catch(e){}
  for(const f of ['pages/family/index.js','pages/members/index.js'])try{delete require.cache[require.resolve('../miniprogram/'+f)]}catch(e){}
  try{
    const store=require('../miniprogram/utils/store')
    const configs=[]
    global.Page=c=>configs.push(c)
    require('../miniprogram/pages/family/index.js')
    require('../miniprogram/pages/members/index.js')
    delete global.Page
    const state=await store.send('read',{slip:true})
    const common=require('../miniprogram/utils/page')
    const make=cfg=>Object.assign({},cfg,{data:JSON.parse(JSON.stringify({...cfg.data,...common.describe(state),invite:''})),setData(p){Object.assign(this.data,p)}})
    const fam=make(configs[0])
    fam.syncTab=()=>{}
    for(const g of ['records','care','album','display','data']){
      fam.openGroup({currentTarget:{dataset:{group:g}}})
      assert.equal(navs.pop(),'/pages/growth/index?group='+g)
    }
    fam.openMembers()
    assert.equal(navs.pop(),'/pages/members/index')
    // 成员页：无权限/只读提示与分享参数
    const mem=make(configs[1])
    mem.syncTab=()=>{}
    mem.data.invite='ABCDEF0123456789'
    assert.equal(mem.onShareAppMessage({from:'button',target:{dataset:{share:'invite'}}}).path,'/pages/family/index?code=ABCDEF0123456789')
    mem.copy();assert.equal(navs.pop(),'clip:ABCDEF0123456789')
    // 只读成员：邀请方法在云端会被拒绝，页面不显示邀请；这里校验数据角色与模板条件
    assert.equal(mem.data.s.role,'admin')
    await store.send('switch',{target:'c'})
    const state2=await store.send('read',{slip:true})
    mem.setData({...common.describe(state2)})
    assert.equal(mem.data.s.role,'viewer')
    // 切回演示管理员
    await store.send('switch',{target:'a'})
  }finally{delete global.wx}
})

test('011 记录只读家人可修改食材，已有历史时能再次打开档案及陪伴设置',async()=>{
 const H=featureHarness()
 try{
   await H.store.send();await H.store.send('switch',{target:'c'})
   await H.open('eat');await H.click('更多');await H.click('食材')
   H.answer({status:'已尝试',accept:'很爱吃',reaction:'无明显反应',follow:'复查备注'})
   await H.click('更新状态')
   assert.ok(H.hasText('复查备注'))
   await H.open('eat');await H.click('更多');await H.click('食材')
   assert.ok(H.hasText('很爱吃'))
   await H.open('play');await H.click('更多');assert.ok(H.find('每日设置'))
 }finally{cleanup()}
})
test('011 主动播放先设置音频输出再启动',async()=>{
 const log=[],ctx={play(){log.push('play')}}
 global.wx={createInnerAudioContext:()=>ctx,getFileSystemManager:()=>({}),setInnerAudioOption:o=>{log.push(o.obeyMuteSwitch,o.speakerOn);o.complete()}}
 try{
   const audio=require('../miniprogram/utils/wechat').ioFor({}).audio()
   await audio.play()
   assert.equal(ctx.obeyMuteSwitch,false)
   assert.deepEqual(log,[false,true,'play'])
 }finally{cleanup()}
})
