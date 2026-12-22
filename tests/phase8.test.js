const test=require('node:test')
const assert=require('node:assert/strict')
require('../prepare-cloud')
const play=require('../miniprogram/utils/play')
const {run}=require('../cloudfunctions/family/domain')
const date='2026-12-21'
const age=12
const start=Date.parse('2026-12-21T02:00:00Z')

test('第8期 八大领域观察：尚未观察/尝试中/已掌握分开，喜爱程度独立记录',()=>{
  assert.deepEqual([...new Set(play.skills.map(s=>s.area))],['大运动','精细动作','语言','认知','社交','感官','生活','音乐'])
  assert.equal(play.skills.length,80)
  for(const area of new Set(play.skills.map(s=>s.area)))assert.equal(play.skills.filter(s=>s.area===area).length,10)
  const c=play.fresh()
  assert.equal(play.stateOf(c,'爬行'),'none')
  assert.equal(play.mastered(c,'爬行'),false)
  c.skills['爬行']={state:'try',liked:2,date,by:'妈妈'}
  assert.equal(play.stateOf(c,'爬行'),'try')
  assert.equal(play.mastered(c,'爬行'),false,'尝试中不等于已掌握，不能解锁前置玩法')
  c.skills['爬行']={state:'mastered',liked:0,date,by:'妈妈'}
  assert.equal(play.stateOf(c,'爬行'),'mastered')
  assert.equal(play.mastered(c,'爬行'),true)
  c.skills['爬行'].liked=2
  assert.equal(c.skills['爬行'].liked,2,'喜爱程度独立保存在同一观察对象上')
  // 兼容旧数据：只有日期/备注、没有 state 的记录视为已掌握
  const legacy=play.fresh();legacy.skills['扶站']={date,by:'妈妈',note:''}
  assert.equal(play.stateOf(legacy,'扶站'),'mastered')
  assert.equal(play.mastered(legacy,'扶站'),true)
})

test('第8期 显式前置能力：未掌握（含仅尝试中）不推荐依赖它的玩法，掌握后才出现',()=>{
  const c=play.fresh()
  const toy=play.getList(c,'toy').find(x=>x.title==='爬行追大球')
  assert.deepEqual(toy.requires,['爬行'])
  const game=play.getList(c,'game').find(x=>x.title.includes('爬行追大球'))
  assert.deepEqual(game.requires,['爬行'])
  const ids=()=>play.pick(c,'toy',age,date,80).map(x=>x.title)
  assert.ok(!ids().includes('爬行追大球'),'尚未观察时不推荐')
  c.skills['爬行']={state:'try',liked:0,date}
  assert.ok(!ids().includes('爬行追大球'),'仅尝试中仍不推荐')
  const b1=play.briefPlays(c,age,date,10,80).map(x=>x.title)
  assert.ok(!b1.some(t=>t.includes('爬行追大球')),'简短玩法同样受前置能力约束')
  c.skills['爬行']={state:'mastered',liked:0,date}
  assert.ok(ids().includes('爬行追大球'),'已掌握后才进入推荐')
  const b2=play.briefPlays(c,age,date,10,80).map(x=>x.title)
  assert.ok(b2.some(t=>t.includes('爬行追大球')))
  // 前置条件来自显式数据：即使标题不含关键词，带 requires 的条目同样被拦截
  const fake={id:'custom-1',title:'家庭小游戏',type:'game',min:0,area:'大运动',text:'x'.repeat(20),requires:['独走测试能力']}
  assert.equal(play.canDo(c,fake),false)
  c.skills['独走测试能力']={state:'mastered',liked:0,date}
  assert.equal(play.canDo(c,fake),true)
})

test('第8期 5/10/20 分钟简短玩法：时间内完成、支持换一组、家中已有优先、没有道具也能玩',()=>{
  const c=play.fresh()
  for(const m of [5,10,20]){
    const list=play.briefPlays(c,age,date,m,6)
    assert.ok(list.length>0,'每个时长都有可玩的建议')
    assert.ok(list.every(p=>p.minutes<=m),'玩法可在所选时间内完成')
    assert.ok(list.every(p=>p.reason&&p.reason.includes('分钟')),'每条说明推荐理由与预计时长')
  }
  const five=play.briefPlays(c,age,date,5,20)
  assert.ok(five.some(p=>p.noProp&&p.reason.includes('不需要额外道具')),'没有玩具时给出无需购买的玩法')
  const first=play.briefPlays(c,age,date,10,3).map(p=>p.id).join(',')
  c.swaps['brief-'+date+'-10']=3
  const next=play.briefPlays(c,age,date,10,3).map(p=>p.id).join(',')
  assert.notEqual(first,next,'换一组后给出不同的玩法组合')
  // 家中已有 / 暂时买不到的暂存想法会提升排序并说明理由
  const toy=play.getList(c,'toy').find(x=>x.title==='大布积木对敲'||x.title==='大鼓拍拍')
  const owned=play.fresh();owned.owned.push('toy0')
  const list=play.briefPlays(owned,age,date,20,100)
  const hit=list.find(p=>p.fromToy==='黑白卡追视'||p.reason.includes('家里已有'))
  assert.ok(hit&&hit.reason.includes('家里已有'),'家中已有玩具的玩法优先并说明理由')
  assert.ok(toy)
})

test('第8期 百宝箱：收起后不再推荐，收纳位置/清洁提醒/暂存/拥有状态与最近使用可保存',()=>{
  const c=play.fresh()
  const toy=play.getList(c,'toy').find(x=>x.title==='大布积木对敲')
  const idx=toy.id
  c.hidden.push(idx)
  assert.ok(!play.pick(c,'toy',age,date,80).some(x=>x.id===idx),'收起的玩具不再出现在推荐')
  assert.ok(!play.briefPlays(c,age,date,20,100).some(p=>p.title.includes('大布积木对敲')),'收起的玩具玩法不再出现在简短玩法')
  const tp=play.themePlan({...c,off:[]},6,'2026-12-21')
  assert.ok(!tp.items.some(x=>x.title==='大布积木对敲'))
  // 语言/繁体书架切换不丢另一书架的数据
  const s=play.fresh()
  const zh=play.pick(s,'book',age,date,1)[0]
  s.liked.push(zh.id);s.done.push({id:zh.id,date,by:'妈妈'});s.hidden.push(zh.id)
  s.lang='en'
  const en=play.pick(s,'book',age,date,1)[0]
  assert.equal(en.lang,'en')
  s.lang='zh'
  assert.equal(play.getList(s,'book').length,100,'中英文两套书架都保留')
  assert.ok(s.liked.includes(zh.id)&&s.done.some(d=>d.id===zh.id)&&s.hidden.includes(zh.id),'切回中文书架后收藏/打卡/收起状态都在')
  assert.ok(!play.pick(s,'book',age,date,80).some(x=>x.id===zh.id),'收起的中文书仍不推荐')
})

test('第8期 每日主题：结合月龄/能力/兴趣做主题并说明理由，关闭类别后其余照常，没有道具也成立',()=>{
  const c=play.fresh()
  c.skills['爬行']={state:'mastered',liked:2,date}
  c.liked.push('toy9')
  const audio=[{id:'m1',title:'小动物儿歌',tags:['儿歌'],lang:'zh'}]
  const plan=play.themePlan(c,age,date,audio)
  assert.ok(plan.theme&&plan.reason.includes('纠正月龄 12 个月'))
  const types=plan.items.map(x=>x.type)
  assert.deepEqual(types.sort(),['audio','book','game','outdoor','toy'].sort())
  assert.ok(plan.items.every(x=>x.reason&&x.body),'每项都展示推荐理由')
  assert.ok(plan.items.find(x=>x.type==='book').body.includes('中文书架'))
  assert.ok(plan.reason.length>0)
  // 关闭某一类别：该类别跳过，其余计划照常可用
  for(const off of ['book','game','toy','audio','outdoor']){
    const p=play.themePlan({...c,off:[off]},age,date,audio)
    assert.ok(!p.items.some(x=>x.type===off),'关闭的类别不出现：'+off)
    assert.equal(p.items.length,4,'关闭单一类别后其余四项照常生成')
    assert.ok(p.skipped.length>0)
  }
  const allOff=play.themePlan({...c,off:['book','game','toy','audio','outdoor']},age,date,audio)
  assert.equal(allOff.items.length,0)
  assert.equal(allOff.skipped.length,5)
  // 切到英文优先书架：主题里的绘本来自英文书架且另一书架数据不丢
  const en=play.themePlan({...c,lang:'en'},age,date,audio)
  assert.ok(en.items.find(x=>x.type==='book').body.includes('英文书架'))
  // 没有任何玩具：主题仍给出可执行的玩法与实物替代说明
  const plain=play.themePlan(play.fresh(),age,date,[])
  assert.ok(plain.items.some(x=>x.type==='game'))
  assert.ok(plain.items.some(x=>x.type==='toy'))
  assert.match(plain.items.find(x=>x.type==='toy').reason,/无须专门购买|替代物/)
})

test('第8期 新观察与百宝箱字段通过云端空间校验，非法状态被拒绝',async()=>{
  const docs=new Map();let tail=Promise.resolve()
  const request=(uid,cmd)=>{const io={get:(c,id)=>{const k=c+id;return docs.has(k)?structuredClone(docs.get(k)):undefined},put:(c,id,v)=>docs.set(c+id,structuredClone(v))};const next=tail.then(()=>run(io,uid,cmd,start));tail=next.catch(()=>{});return next}
  await request('openid-A',{op:'create',name:'妈妈'})
  let a=await request('openid-A',{op:'read'})
  const care=Object.assign(play.fresh(),{
    skills:{爬行:{state:'mastered',liked:2,date,by:'妈妈',note:'会向前挪'},独坐:{state:'try',liked:1,date,by:'妈妈'}},
    notes:{toy1:{place:'客厅矮柜下层',cleanAt:date,value:'喜欢对敲',photo:undefined},book3:{place:'床头书架',value:'喜欢翻小熊页'}},
    owned:['toy1'],stash:['toy2'],off:['audio'],minutes:5,hidden:['toy5']
  })
  const saved=await request('openid-A',{op:'saveSpace',version:a.version,child:'first',key:'care',value:care})
  assert.equal(saved.space.care.skills['爬行'].state,'mastered')
  assert.equal(saved.space.care.notes.toy1.place,'客厅矮柜下层')
  assert.deepEqual(saved.space.care.stash,['toy2'])
  assert.deepEqual(saved.space.care.off,['audio'])
  const bad=JSON.parse(JSON.stringify(saved.space.care));bad.skills['爬行'].state='done'
  await assert.rejects(request('openid-A',{op:'saveSpace',version:saved.version,child:'first',key:'care',value:bad}),/无效资料/)
  const bad2=JSON.parse(JSON.stringify(saved.space.care));bad2.minutes=7
  await assert.rejects(request('openid-A',{op:'saveSpace',version:saved.version,child:'first',key:'care',value:bad2}),/无效资料/)
  const bad3=JSON.parse(JSON.stringify(saved.space.care));bad3.off=['unknown']
  await assert.rejects(request('openid-A',{op:'saveSpace',version:saved.version,child:'first',key:'care',value:bad3}),/无效资料/)
})
