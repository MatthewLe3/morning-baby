const test=require('node:test')
const assert=require('node:assert/strict')

function freshHarness(){
  const storage=new Map()
  global.wx={
    getStorageSync:k=>storage.has(k)?structuredClone(storage.get(k)):null,
    setStorageSync:(k,v)=>storage.set(k,structuredClone(v)),
    removeStorageSync:k=>storage.delete(k),
    showToast(){},showModal(o){o.success&&o.success({confirm:true})},showActionSheet(o){o.fail&&o.fail({})}
  }
  for(const f of ['store','hub','sync','outbox','growth','kitchen','play','music','ui','wechat','page']){
    try{delete require.cache[require.resolve('../miniprogram/utils/'+f)]}catch(e){}
  }
  const store=require('../miniprogram/utils/store')
  const hub=require('../miniprogram/utils/hub')
  const log={toasts:[],asks:[],confirm:true,exported:[],lines:[],reports:[]}
  let answers=[]
  const io={
    toast:t=>log.toasts.push(String(t)),
    confirm:async c=>{log.confirmText=c;return !!log.confirm},
    ask:async(title,fields)=>{
      log.asks.push({title,fields})
      const a=answers.shift()
      if(typeof a==='function')return a({title,fields})
      return a===undefined?null:a
    },
    display(lines){log.lines=lines},
    pick:async()=>log.pickFile,
    persist:async f=>f,
    url:async a=>a&&a.ref||'',
    show:async()=>{},
    report:async(t)=>{log.reports.push(t)},
    exportFile:async(n,t)=>{log.exported.push({name:n,data:t});return {ok:true,local:true,saved:true,path:'/tmp/'+n,name:n}},
    backup:async()=>({ok:true,local:true,saved:true}),restore:async()=>{},
    player:()=>({reset(){},seek(){},next(){},play(){},status(){return {}},mode(){},timer(){},toggle(){},attach(){}}),
    audio:()=>({load(){},play:async()=>{},pause(){}}),
    remember(){},recall(){},
    judge:async()=>log.judgeChoice||'',
    chooseValue:async()=>log.chooseChoice||'new',
    readText:async()=>log.fileText||''
  }
  const h=hub(io)
  const find=(label)=>log.lines.find(r=>Array.isArray(r.actions)&&r.actions.some(a=>a&&a.label===label))
  async function click(label,{optional=false}={}){
    const row=find(label)
    if(!row){if(optional)return false;throw Error('未找到按钮：'+label+'；当前行：'+log.lines.map(r=>r.title).filter(Boolean).slice(0,15).join('|'))}
    const a=row.actions.find(a=>a&&a.label===label)
    await h.hit(a.id)
    return true
  }
  async function open(section,options){await h.open(section,true,options)}
  return {storage,store,hub,io,log,answers,h,open,click,find,
    answer(v){answers.push(v)},resetAnswers(){answers=[]},
    hasText(t){return log.lines.some(r=>(r.title&&r.title.includes(t))||(r.body&&r.body.includes(t)))},
    rowOf(t){return log.lines.find(r=>(r.title&&r.title.includes(t))||(r.body&&r.body.includes(t)))}}
}
function cleanup(){delete global.wx}

test('回归1：家庭成员/分组数据管理与纪念册按角色可达',async()=>{
  const H=freshHarness()
  try{
    // 管理员：直接进入数据管理分组（原「更多」的数据能力）
    await H.open('growth',{group:'data'})
    assert.ok(!H.log.toasts.some(t=>/actions\.filter|无法刷新/.test(t)),'不应出现渲染崩溃或无法刷新：'+H.log.toasts.join('；'))
    assert.ok(H.find('导出局部数据')&&H.find('导出完整备份'),'管理员可见局部导出与完整备份按钮')
    assert.ok(H.find('导出原件引用清单'),'管理员可见原件清单按钮')
    assert.ok(H.find('只读校验')&&H.find('迁移索引'),'管理员可见归档校验与迁移按钮')
    assert.ok(H.hasText('原件备份（与数据导出分开）'),'原件备份说明合并为正文且可渲染')
    // 家庭纪念册分组：未来信件
    await H.open('growth',{group:'album'})
    await H.click('未来信件')
    assert.ok(H.find('写一封信')&&(H.find('查看我的信封')||H.find('刷新信封')),'管理员可见未来信件入口')
    // 照护成员
    await H.store.send('switch',{target:'b'})
    await H.open('growth',{group:'data'})
    assert.ok(!H.log.toasts.some(t=>/actions\.filter|无法刷新/.test(t)))
    assert.ok(H.find('导出原件引用清单'),'照护成员可用原件清单')
    assert.ok(H.find('只读校验'),'照护成员可做只读归档校验')
    assert.ok(H.find('导出完整备份'),'照护成员可导出完整备份')
    assert.ok(!H.find('迁移索引'),'照护成员不能迁移索引')
    await H.open('growth',{group:'album'})
    await H.click('未来信件')
    assert.ok(H.find('写一封信'),'照护成员可写信')
    // 只读成员
    await H.store.send('switch',{target:'c'})
    await H.open('growth',{group:'data'})
    assert.ok(!H.log.toasts.some(t=>/actions\.filter|无法刷新/.test(t)))
    assert.ok(H.find('导出原件引用清单'),'只读成员可导出原件清单')
    assert.ok(H.find('导出完整备份'),'只读成员可导出完整备份（只读）')
    await H.open('growth',{group:'album'})
    await H.click('未来信件')
    assert.ok(!H.find('写一封信'),'只读成员不能写信')
  }finally{cleanup()}
})

test('回归1b：成长各分组与页签在真实 hub 点击路径下均可渲染',async()=>{
  const H=freshHarness()
  try{
    // 成长记录分组：时间轴 / 第一次 / 成长日历 / 报告与随访
    await H.open('growth',{group:'records'})
    for(const label of ['时间轴','第一次','成长日历','报告与随访','时间轴']){
      await H.click(label)
      assert.ok(!H.log.toasts.some(t=>/actions\.filter|无法刷新|is not a function/.test(t)),label+' 渲染失败：'+H.log.toasts.join('；'))
    }
    await H.click('加载更早记录',{optional:true})
    await H.click('报告与随访')
    await H.click('近 30 天')
    assert.ok(H.hasText('睡眠趋势 · 30 天'))
    await H.click('保存周报图片')
    await H.click('导出所选（JSON）')
    assert.ok(H.log.exported.some(x=>/morning-followup-/.test(x.name)))
    await H.click('近 7 天')
    assert.ok(H.hasText('睡眠趋势 · 7 天'))
    await H.click('第一次')
    assert.ok(H.hasText('今天学会了 · 第一次'))
    await H.click('成长日历')
    assert.ok(H.hasText('成长日历'))
    // 家庭交接分组
    await H.open('growth',{group:'care'})
    assert.ok(H.hasText('家庭待办'))
    // 家庭纪念册分组：照片与视频 / 未来信件 / 100 件小事
    await H.open('growth',{group:'album'})
    assert.ok(H.hasText('成长纪念册'))
    await H.click('未来信件')
    assert.ok(H.hasText('写给未来的早安'))
    await H.click('100 件小事')
    assert.ok(H.find('添加小事'))
    H.answer({title:'一起看一次日出',note:''})
    await H.click('添加小事')
    assert.ok(H.hasText('一起看一次日出'))
    await H.click('认领')
    await H.click('一起完成')
    assert.ok(H.hasText('一起完成：妈妈'))
    await H.click('撤销完成')
    await H.click('跳过')
    await H.click('恢复')
    // 显示与记录分组
    await H.open('growth',{group:'display'})
    assert.ok(H.find('我的大字：关闭'))
    assert.ok(H.hasText('首页模块排序'))
    assert.ok(H.hasText('记录开关'))
    // 数据管理分组
    await H.open('growth',{group:'data'})
    assert.ok(H.find('导出完整备份'))
    assert.ok(H.hasText('本机暂存与待同步'))
    assert.ok(!H.log.toasts.some(t=>/undefined|not a function|is not/.test(t)))
  }finally{cleanup()}
})

test('验收1/4：成长「更多」写信按成员ID区分同名家人、确认信息、信封日期完整且未到期不显示正文',async()=>{
  const H=freshHarness()
  try{
    await H.store.send() // 触发演示种子
    const raw=H.storage.get('morning.demo.v1')
    raw.family.members.push({id:'m-same-0001',name:'奶奶',role:'carer'},{id:'m-same-0002',name:'奶奶',role:'carer'})
    H.storage.set('morning.demo.v1',raw)
    await H.open('growth',{group:'album'})
    await H.click('未来信件')
    assert.ok(!H.log.toasts.some(t=>/actions\.filter|无法刷新/.test(t)))
    await H.click('写一封信')
    const lastAsk=H.log.asks[H.log.asks.length-1]
    const toField=lastAsk.fields.find(f=>f[0]==='to')
    const labels=toField[3]
    const same=labels.filter(l=>l.startsWith('奶奶（'))
    assert.ok(same.length>=2,'同名家人都列出')
    assert.equal(new Set(same).size,same.length,'同名选项带不同成员尾号可区分：'+same.join(' / '))
    assert.ok(same.some(l=>l.includes('m-same-0001'))&&same.some(l=>l.includes('m-same-0002')))
    const chosen=same.find(l=>l.includes('m-same-0002'))
    H.answer({title:'写给未来的测试信',to:chosen,date:'2026-12-31',clock:'09:30',text:'到期前不应显示的正文内容',rec:'否'})
    await H.click('写一封信')
    assert.match(H.log.confirmText||'',/成员 m-same-0002/,'确认信息显示所选成员的稳定 ID')
    assert.match(H.log.confirmText||'',/开信时间：2026-12-31 09:30/)
    assert.match(H.log.confirmText||'',/标题：写给未来的测试信/)
    await H.click('查看我的信封')
    const env=H.rowOf('信封 · 写给未来的测试信')
    assert.ok(env,'信封列表出现新信')
    assert.match(env.body,/写于 \d{4}-\d{2}-\d{2} \d{2}:\d{2} · 开信 2026-12-31 09:30 · 可见：/)
    assert.ok(!env.body.includes('undefined'),'作者与写信日期不再因日期表达式缺失：'+env.body)
    assert.ok(!env.body.includes('到期前不应显示的正文内容'),'未到期信封不显示正文')
    assert.ok(env.actions.some(a=>a&&a.label==='查看信封'))
  }finally{cleanup()}
})

test('验收1/5：吃饭各页签可用；照护成员看不到管理员设置；吃完扣库存按用餐事件去重、另一次可再扣、撤回只恢复一次',async t=>{
  // 测试餐次在 12:00 至 12:30，上午执行时也应是已发生的用餐。
  const afternoon=Date.parse(require('../miniprogram/utils/model').day()+'T14:00:00+08:00')
  t.mock.method(Date,'now',()=>afternoon)
  const H=freshHarness()
  try{
    await H.open('eat')
    for(const t of ['菜谱库','冰箱','更多','食材','采购','偏好','尝试日历','一周食谱']){
      await H.click(t)
      assert.ok(!H.log.toasts.some(x=>/is not a function|无法刷新|actions\.filter/.test(x)),t+' 渲染失败：'+H.log.toasts.join('；'))
    }
    await H.click('更多')
    await H.click('偏好')
    assert.ok(H.find('修改设置'),'管理员可见进食设置')
    // 照护成员看不到关键设置入口
    await H.store.send('switch',{target:'b'})
    await H.open('eat')
    await H.click('更多')
    await H.click('偏好')
    assert.ok(!H.find('修改设置'),'照护成员不显示「修改设置」')
    await H.click('一周食谱')
    // 写入库存（模拟管理员已备货），再按照护成员页面路径扣减
    const key='morning.demo.v1'
    const data=H.storage.get(key)
    const F=require('../miniprogram/utils/food')
    const sp=data.family.children[0].space
    sp.food=sp.food||F.blank(true)
    if(!Object.keys(sp.food.plan).some(k=>k.startsWith(data.days&&Object.keys(data.days)[0].slice(0,10))))F.generate(sp.food,{date:Object.keys(data.days)[0].slice(0,10),baby:data.family.children[0].baby},Object.keys(data.days)[0].slice(0,10))
    const today=Object.keys(data.days).pop().slice(-10)
    const planKey=Object.keys(sp.food.plan).filter(k=>k.startsWith(today)).sort()[0]
    for(const k of Object.keys(sp.food.plan).filter(k=>k.startsWith(today)).slice(0,0))delete sp.food.plan[k]
    const rid=sp.food.plan[planKey]||F.generate(sp.food,{date:today,baby:data.family.children[0].baby},today,0)&&sp.food.plan[today+'_0']
    if(!sp.food.plan[today+'_0'])sp.food.plan[today+'_0']=rid
    const recipe=F.catalog(sp.food).find(x=>x.id===sp.food.plan[today+'_0'])
    recipe.parts.forEach((p,i)=>sp.food.stock[p]={grams:200,expires:F.offset(today,10)})
    H.storage.set(key,data)
    await H.open('eat')
    const stockOf=()=>{const d=H.storage.get(key);return recipe.parts.map(p=>d.family.children[0].space.food.stock[p].grams)}
    const before=stockOf()
    // 第一次：打开首餐的三级管理菜单后，吃完扣库存 → 记一餐并扣减
    await H.click('调整')
    H.answer({value:'吃完了',date:today,clock:'12:00'})
    await H.click('吃完扣库存')
    const after1=stockOf()
    recipe.parts.forEach((p,i)=>assert.equal(after1[i],before[i]-recipe.grams[i],p+' 应扣减配方克数'))
    // 第二次：取消相似判定 → 不新增餐次、不再扣减
    H.log.judgeChoice=''
    H.answer({value:'吃完了',date:today,clock:'12:00'})
    await H.click('吃完扣库存')
    assert.deepEqual(stockOf(),after1,'取消相似判定不新增、不扣减')
    // 第三次：选同一次 → 合并到同一餐组，同扣减号不重复扣
    H.log.judgeChoice='same'
    H.answer({value:'又吃了一点',date:today,clock:'12:05'})
    await H.click('吃完扣库存')
    assert.deepEqual(stockOf(),after1,'同一次/换人确认只扣一次')
    assert.ok(H.log.toasts.some(t=>/这一餐已扣过库存/.test(t)),'toasts='+JSON.stringify(H.log.toasts))
    // 第四次：选另一次 → 真正第二顿，再扣一次
    H.log.judgeChoice='separate'
    H.answer({value:'第二顿',date:today,clock:'12:30'})
    await H.click('吃完扣库存')
    const after2=stockOf()
    recipe.parts.forEach((p,i)=>assert.equal(after2[i],after1[i]-recipe.grams[i],'另一次应再扣 '+p+' after1='+JSON.stringify(after1)+' after2='+JSON.stringify(after2)+' toasts='+JSON.stringify(H.log.toasts)))
    // 冰箱页撤回扣减：每点一次只恢复一次
    await H.click('冰箱')
    H.log.judgeChoice=''
    await H.click('撤回扣减')
    const undone=stockOf()
    recipe.parts.forEach((p,i)=>assert.equal(undone[i],after1[i],'第一次撤回恢复一餐量'))
    await H.click('撤回扣减')
    const undone2=stockOf()
    recipe.parts.forEach((p,i)=>assert.equal(undone2[i],before[i],'第二次撤回恢复到初始'))
    assert.ok(!H.find('撤回扣减'),'两次扣减撤回后不再有可撤回项')
    assert.ok(!H.log.toasts.some(t=>/undefined|is not a function|无法刷新/.test(t)))
  }finally{cleanup()}
})

test('回归1c：陪伴各页签与关键按钮可用，无渲染异常',async()=>{
  const H=freshHarness()
  try{
    await H.open('play')
    for(const t of ['活动','绘本','玩具','更多','成长树','本周','今天']){
      await H.click(t)
      assert.ok(!H.log.toasts.some(x=>/is not a function|无法刷新|actions\.filter/.test(x)),t+' 渲染失败：'+H.log.toasts.join('；'))
    }
    await H.click('10 分钟')
    await H.click('20 分钟')
    await H.click('5 分钟')
    await H.click('换一组')
    assert.ok(H.hasText('回家陪我玩'))
    assert.ok(!H.log.toasts.some(x=>/undefined|is not a function/.test(x)))
    // 音乐页可打开
    await H.open('music')
    for(const t of ['我的歌单','音频库','播放中']){
      await H.click(t)
      assert.ok(!H.log.toasts.some(x=>/is not a function|无法刷新|actions\.filter/.test(x)),t+' 渲染失败：'+H.log.toasts.join('；'))
    }
    assert.ok(H.hasText('选一首喜欢的声音')||H.hasText('接下来'))
  }finally{cleanup()}
})

test('第二批：成长「更多」可导出完整备份并做只读恢复演练，不覆盖现有数据',async()=>{
  const H=freshHarness()
  try{
    await H.open('growth',{group:'data'})
    await H.click('导出完整备份')
    const exp=H.log.exported.find(x=>x.name.startsWith('morning-full-backup-'))
    assert.ok(exp,'生成完整备份文件')
    const data=JSON.parse(exp.data)
    assert.equal(data.kind,'full-backup')
    assert.ok(data.totals.children>=1)
    assert.ok(!H.log.toasts.some(t=>/失败/.test(t)),H.log.toasts.join('；'))
    const before=JSON.stringify(H.storage.get('morning.demo.v1'))
    H.log.pickFile={path:'/tmp/backup.json'}
    H.log.fileText=exp.data
    H.log.confirm=true
    await H.click('恢复演练（只读校验）')
    assert.ok(H.log.toasts.some(t=>/恢复演练通过/.test(t)),H.log.toasts.join('；'))
    assert.equal(JSON.stringify(H.storage.get('morning.demo.v1')),before,'恢复演练只读校验，不覆盖现有数据')
  }finally{cleanup()}
})

test('任务004-3：导出前提示未同步项不混入备份；导出返回值区分本机生成与另存成功/取消/转发失败',async()=>{
  const H=freshHarness()
  try{
    await H.store.send()
    const s=H.store.getState()
    const outbox=require('../miniprogram/utils/outbox')
    outbox.clear()
    outbox.enqueue({id:'req-t4-ui-pending',op:'add',data:{kind:'meal',value:'未同步内容不应进备份',id:'req-t4-ui-pending'},label:'辅食记录',uid:s.me,child:s.child})
    await H.open('growth',{group:'data'})
    const calls=[]
    H.io.exportFile=async(n,t)=>{calls.push({name:n,data:t});return {ok:true,local:true,saved:true,path:'/tmp/'+n,name:n}}
    // 用户取消“仍要导出”确认：不生成文件，并提示先同步
    H.log.confirm=false
    await H.click('导出完整备份')
    assert.equal(calls.length,0,'取消导出不应生成备份文件')
    assert.ok(H.log.toasts.some(t=>/已取消导出：请先同步待同步记录/.test(t)),H.log.toasts.join('；'))
    // 确认导出：备份不包含待同步记录，并标注 localPending 与排除项
    H.log.confirm=true
    await H.click('导出完整备份')
    assert.equal(calls.length,1)
    assert.ok(calls[0].name.startsWith('morning-full-backup-'))
    const data=JSON.parse(calls[0].data)
    assert.equal(data.localPending.included,false)
    assert.equal(data.localPending.count,1)
    assert.ok(!JSON.stringify(data).includes('未同步内容不应进备份'),'待同步内容不计入云端备份')
    assert.match(data.note,/待同步|原件|未来信件/)
    assert.equal(data.originals.included,false)
    assert.equal(data.letters.included,false)
    assert.ok(H.log.toasts.some(t=>/已另存成功/.test(t)&&/待同步/.test(t)),H.log.toasts.join('；'))
    // 用户取消分享：本机已生成但未另存成功
    H.io.exportFile=async()=>({ok:false,local:true,saved:false,cancelled:true,message:'已取消分享'})
    H.log.toasts.length=0
    await H.click('导出完整备份')
    assert.ok(H.log.toasts.some(t=>/已在本机生成，但未另存成功（已取消分享）/.test(t)),H.log.toasts.join('；'))
    assert.ok(!H.log.toasts.some(t=>/已另存成功/.test(t)))
    // 转发失败：本机已生成但未另存成功
    H.io.exportFile=async()=>({ok:false,local:true,saved:false,cancelled:false,message:'转发失败'})
    H.log.toasts.length=0
    await H.click('导出完整备份')
    assert.ok(H.log.toasts.some(t=>/已在本机生成，但未另存成功（转发失败）/.test(t)),H.log.toasts.join('；'))
    // 未生成（写入失败）：不得声称已生成或已另存
    H.io.exportFile=async()=>({ok:false,local:false,saved:false,cancelled:false})
    H.log.toasts.length=0
    await H.click('导出完整备份')
    assert.ok(H.log.toasts.some(t=>/未生成/.test(t)))
    outbox.clear()
  }finally{cleanup()}
})
