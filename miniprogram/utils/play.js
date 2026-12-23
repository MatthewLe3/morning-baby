const books=require('./books')
const toys=require('./toys')
const {check}=require('./model')
const {offset}=require('./food')
const areas='大运动 精细动作 语言 认知 社交 感官 生活 音乐'.split(' ')
// 观察领域按：大运动/精细动作/语言/认知/社交/感官/生活/音乐；每项 10 个观察点，共 80 项。
const skillLines={
  '大运动':'抬头 转头 翻身 支撑坐 独坐 爬行 扶站 独站 走路 跑步',
  '精细动作':'伸手 抓握 换手 对敲 放下 取物 翻页 叠杯 涂画 拼合',
  '语言':'听声音 咿呀回应 听名字 模仿声音 理解再见 指认物品 有意呼唤 说单词 两词组合 简短表达',
  '认知':'追视 寻声 找人 找玩具 理解因果 认识五官 物品配对 颜色分类 比较大小 简单排序',
  '社交':'注视人脸 微笑回应 认出亲人 回应名字 主动互动 挥手 模仿动作 轮流 分享 表达感受',
  '感官':'看对比图 追光影 听人声 感受布料 触摸图案 听节奏 区分软硬 辨别声音 看远近 辨认形状',
  '生活':'配合穿衣 伸手要物 尝试抓勺 配合洗手 尝试喝水 拿杯子 收拾玩具 擦手 穿脱鞋 表达需要',
  '音乐':'听哼唱 关注旋律 寻找声源 听停顿 跟随律动 拍手 敲击节奏 模仿高低 跟唱 自编动作'
}
const skills=areas.flatMap(area=>skillLines[area].split(' ').map(title=>({title,area})))
// 显式前置能力：只有对应能力已「已掌握」时才推荐依赖它的玩法；不再用标题关键词临时推断。
const REQUIRES={
  '爬行追大球':['爬行'],
  '扶站够大布偶':['扶站'],
  '推大纸箱学步':['扶站'],
  '钻爬大纸箱隧道':['爬行'],
  '大车推拉运货':['扶站'],
  '小推车运大积木':['扶站'],
  '软垫小路走走':['独站'],
  '音乐停停走走':['独站']
}
const prompts=[
 ['一起找一找','只摆出今天的道具，先示范，再停下来等宝宝用目光、声音或动作回应。'],
 ['轮到谁啦','家长先玩一轮，边做边说动作名称，再等宝宝选择模仿或交还，轮流两次。'],
 ['再来一次吗','重复宝宝最喜欢的环节，然后暂停询问是否继续。宝宝移开目光就结束。']
]
const games=toys.flatMap(([title,age,tag,body],i)=>prompts.slice(0,i<10?1:2).map(([p,instruction],j)=>
  [p+' · '+title,age,tag,body+'\n'+instruction,title]))
const TOY_ID=Object.fromEntries(toys.map(([title],i)=>[title,'toy'+i]))
const CATS={game:'亲子活动',book:'绘本',toy:'玩具',audio:'音频',outdoor:'户外'}
// 不需要额外购买道具的互动玩法：没有玩具或不想买道具时也能玩。
const NO_PROP=[
  {id:'np-peek',title:'躲猫猫·用手掌遮脸',tag:'社交',minutes:5,area:'社交',text:'用手掌遮住自己的脸，停两秒再打开说「找到啦」；等宝宝用笑、挥手或声音回应，重复 3–5 次。观察宝宝是否期待你再次遮脸。'},
  {id:'np-face',title:'面对面表情模仿',tag:'社交',minutes:5,area:'社交',text:'让宝宝看清你的脸，慢慢做张嘴、伸舌、微笑；停下等宝宝模仿或发声回应。宝宝移开视线就休息。'},
  {id:'np-song',title:'手指谣和拍手',tag:'音乐',minutes:5,area:'音乐',text:'抱着宝宝唱一首熟悉的短儿歌，在句尾停顿等宝宝看你或发声，再示范拍手两下。不追求唱完整。'},
  {id:'np-talk',title:'说一说正在做的事',tag:'语言',minutes:5,area:'语言',text:'换尿布、穿衣服时慢慢说出动作和物品名称，每说一句停一下，等宝宝发出声音或指认再继续。'},
  {id:'np-mirror',title:'一起照镜子',tag:'认知',minutes:5,area:'认知',text:'抱着宝宝在镜子前指认「这是宝宝的眼睛、鼻子」，再摸摸自己的五官；每次只认 1–2 个，宝宝转头就结束。'},
  {id:'np-walk',title:'屋里慢慢走一圈',tag:'大运动',minutes:10,area:'大运动',text:'天气不合适时牵手或扶着家具在屋里走一圈，边走边指认家具名称；只在宝宝已能扶站或独站时尝试，全程近身防摔。',requires:['扶站']}
]
// 已掌握才满足前置条件；旧数据没有 state 视为已掌握，保持兼容。
function mastered(c,skill){
  const v=c&&c.skills&&c.skills[skill]
  return !!(v&&(v.state==='mastered'||!v.state))
}
function stateOf(c,title){
  const v=c&&c.skills&&c.skills[title]
  if(!v)return 'none'
  return v.state==='try'?'try':'mastered'
}
function canDo(c,item){return (item.requires||[]).every(k=>mastered(c,k))}
function fresh(){return {done:[],liked:[],owned:[],custom:[],notes:{},skills:{},hidden:[],stash:[],off:[],count:3,rotate:0,lang:'zh',swaps:{},minutes:10}}
function getList(c,type){
  const library=(type==='book'?books.map(([title,min,lang,area,text])=>({title,min,lang,area,text,requires:[]})):
    (type==='toy'?toys.map(([title,min,area,text])=>({title,min,area,text,requires:REQUIRES[title]||[]})):
      games.map(([title,min,area,text,toy])=>({title,min,area,text,requires:REQUIRES[toy]||[],toy}))))
  return (c.custom||[]).filter(x=>x.type===type).concat(library.map((v,i)=>({...v,id:type+i,type})))
}
function pick(c,type,age,date,n){
  const seed=Math.floor(Date.parse(date)/86400000)
  const list=getList(c,type).filter(x=>x.min<=age&&!c.hidden.includes(x.id)&&
    x.requires.every(k=>mastered(c,k))&&(type!=='book'||x.lang===c.lang))
  const pool=list.map((x,i)=>({x,score:((i*37+seed*19)%Math.max(1,list.length))/Math.max(1,list.length)+
    (c.owned.includes(x.id)?1:0)+(c.liked.includes(x.id)?0.3:0)-(c.done.some(d=>d.id===x.id&&d.date<date&&d.date>=offset(date,-2))?0.5:0)}))
  pool.sort((a,b)=>b.score-a.score)
  const start=(c.swaps[date+type]||0)%Math.max(1,pool.length)
  return pool.slice(start).concat(pool.slice(0,start)).slice(0,n).map(z=>z.x)
}
function minutesOf(text,title){
  const len=String(text||'').length
  const active=/爬|走|跑|球|站|户外|扔|跳|追|推/.test(String(title||''))
  return 5+(len>70?2:0)+(active?3:0)
}
// 5 / 10 / 20 分钟简短玩法：结合时长、已掌握前置能力、家中已有玩具、兴趣与近期重复；支持一键换一组。
function briefPlays(c,age,date,minutes,count=3){
  minutes=[5,10,20].includes(minutes)?minutes:10
  const off=c.off||[]
  const hiddenToy=title=>{const tid=TOY_ID[title];return tid?c.hidden.includes(tid):false}
  const recent=[...new Set((c.done||[]).filter(d=>d.date>=offset(date,-3)).map(d=>d.type))]
  const interest=new Map()
  for(const id of c.liked||[]){
    for(const type of ['toy','book','game']){
      const item=getList(c,type).find(x=>x.id===id)
      if(item)interest.set(item.area,(interest.get(item.area)||0)+1)
    }
  }
  for(const [title,v] of Object.entries(c.skills||{}))if(v&&v.liked>0)interest.set(title,(interest.get(title)||0)+v.liked)
  const pool=[]
  if(!off.includes('game')){
    games.forEach((g,i)=>{
      const [title,min,tag,body,toy]=g
      const item={id:'game'+i,type:'game',title:title.replace(/^[^·]+· /,''),full:title,tag,min,text:body,fromToy:toy,requires:REQUIRES[toy]||[],minutes:minutesOf(body,title)}
      if(min<=age&&!hiddenToy(toy)&&canDo(c,item)&&item.minutes<=minutes&&!c.hidden.includes(item.id))pool.push(item)
    })
    for(const p of NO_PROP){
      const okReq=(p.requires||[]).every(k=>k==='扶站'?(mastered(c,'扶站')||mastered(c,'独站')||mastered(c,'走路')):mastered(c,k))
      if(p.minutes<=minutes&&okReq&&!c.hidden.includes(p.id))pool.push({...p,type:'game',fromToy:'',requires:p.requires||[],noProp:true})
    }
  }
  const scored=pool.map((p,i)=>{
    let score=0;const why=[]
    if(p.noProp){score+=1;why.push('不需要额外道具，在家就能玩')}
    if(p.fromToy){
      const tid=TOY_ID[p.fromToy]
      if(tid&&c.owned.includes(tid)){score+=4;why.push('家里已有「'+p.fromToy+'」')}
      else if(tid&&(c.stash||[]).includes(tid)){score+=1;why.push('已暂存想买「'+p.fromToy+'」')}
      else why.push('借用家里常见物品：'+p.fromToy)
    }
    if((interest.get(p.tag)||0)>0){score+=2;why.push('最近对「'+p.tag+'」类玩法有兴趣')}
    if(recent.includes('game'))score+=1
    if(c.done.some(d=>d.id===p.id&&d.date===date))score-=8
    if(p.requires&&p.requires.length)why.push('已掌握：'+p.requires.join('、'))
    why.push('约 '+p.minutes+' 分钟可完成')
    return {p,score,why,order:(i*37+Math.floor(Date.parse(date)/86400000)*13)%Math.max(1,pool.length)}
  })
  scored.sort((a,b)=>b.score-a.score||a.order-b.order)
  const start=((c.swaps&&c.swaps['brief-'+date+'-'+minutes])||0)%Math.max(1,scored.length)
  return scored.slice(start).concat(scored.slice(0,start)).slice(0,count).map(z=>({...z.p,reason:z.why.join(' · ')}))
}
const THEMES=[
  {key:'animals',name:'小动物',words:['动物','小狗','小猫','兔子','小鸟','叫声'],outdoor:'带宝宝到窗边或楼下看看小鸟、小狗，说一说它们的叫声和动作；远离陌生动物，注意防晒与看护。',audio:'唱一首有关小动物的儿歌，或学三种动物叫声等宝宝模仿。'},
  {key:'sounds',name:'声音和音乐',words:['声音','音乐','儿歌','摇铃','鼓','听'],outdoor:'在阳台或楼下安静听一听风声、车声和鸟叫，回来学给宝宝听。',audio:'播放一首家庭音乐库里的儿歌，边听边轻轻拍手打节拍。'},
  {key:'colors',name:'颜色和形状',words:['颜色','形状','积木','套圈','图卡','配对'],outdoor:'散步时找一找红色、黄色的东西，指给宝宝看并说出颜色。',audio:'唱颜色或形状的手指谣，唱到颜色时指一指身边的物品。'},
  {key:'nature',name:'户外与自然',words:['户外','自然','公园','树叶','散步','水'],outdoor:'天气合适时推车或牵手散步 10–15 分钟，摸一摸安全的树叶，不入口，回家洗手。',audio:'听一段轻柔的自然声音或纯音乐，和宝宝一起慢慢呼吸。'},
  {key:'daily',name:'家庭和日常',words:['日常','自理','吃饭','洗澡','收拾','家人','杯子'],outdoor:'一起做一件小家务：把玩具放回筐里，或帮忙拿小毛巾，边做边说出物品名称。',audio:'录一段家人的声音或唱吃饭、洗澡歌，让宝宝在「听听」里反复听。'}
]
// 每日主题：按纠正月龄、近期能力/兴趣和家中已有内容轮换，联动中英文书架、亲子游戏、家庭音频与户外活动。
function themePlan(c,age,date,audio=[]){
  const day=Math.floor(Date.parse(date)/86400000)
  const off=c.off||[]
  const known=Object.entries(c.skills||{}).filter(([,v])=>v&&(v.liked>0||v.state==='mastered'||!v.state)).map(([k])=>k)
  const likedTitles=[...(c.liked||[]),...(c.done||[]).map(d=>d.title||'')]
  let best=null
  THEMES.forEach((theme,i)=>{
    let score=((day+age)%THEMES.length)===i?2:1
    for(const w of theme.words){
      if(known.some(k=>k.includes(w)||w.includes(k)))score+=2
      if(likedTitles.some(t=>String(t).includes(w)))score+=2
      if((c.owned||[]).some(id=>{const it=getList(c,'toy').find(x=>x.id===id);return it&&it.title.includes(w)}))score+=1
    }
    if(!best||score>best.score)best={theme,i,score}
  })
  const theme=best.theme
  const reasons=['纠正月龄 '+age+' 个月参考','按日期轮换主题','结合近期能力与兴趣']
  const items=[],skipped=[]
  if(off.includes('book'))skipped.push('绘本')
  else{
    const book=pick(c,'book',age,date,1)[0]
    if(book){
      const words=theme.words.filter(w=>book.title.includes(w)||String(book.text).includes(w)||String(book.area).includes(w)||String(book.title).includes('动物')&&w==='动物')
      items.push({type:'book',title:book.title,body:(book.lang==='en'?'英文':'中文')+'书架'+(book.owned?' · 家中已有':'')+' · 共读：'+book.text.slice(0,70),reason:'按'+(c.lang==='en'?'英文':'中文')+'书架优先与月龄筛选'+(words.length?'，主题词「'+words[0]+'」有交集':'')})
    }else skipped.push('绘本（当前书架没有合适内容）')
  }
  if(off.includes('game'))skipped.push('亲子活动')
  else{
    const plays=briefPlays({...c,off:[...new Set([...off,'book','toy'])]},age,date,10,2)
    const play=plays.find(p=>!p.noProp)||plays[0]
    if(play)items.push({type:'game',title:play.title,body:play.reason,reason:'能在 10 分钟内完成的简短玩法'})
    else skipped.push('亲子活动（没有符合能力与时长的玩法）')
  }
  if(off.includes('toy'))skipped.push('玩具')
  else{
    const all=getList(c,'toy').filter(x=>x.min<=age&&!c.hidden.includes(x.id)&&x.requires.every(k=>mastered(c,k)))
    const owned=all.filter(x=>c.owned.includes(x.id))
    const pickToy=owned.length?owned[(day+age)%owned.length]:all[(day+age)%Math.max(1,all.length)]
    if(pickToy)items.push({type:'toy',title:pickToy.title,body:(owned.length?'家中已有 · ':'可用家里常见物品替代 · ')+String(pickToy.text).slice(0,80),reason:owned.length?'从家中已有玩具中轮换，不重复催买':'按能力筛选的玩法（可先用替代物，无须专门购买）'})
    else skipped.push('玩具（已收起的玩具不再推荐）')
  }
  if(off.includes('audio'))skipped.push('音频')
  else{
    const hits=audio.filter(a=>a&&(theme.words.some(w=>String(a.title||'').includes(w)||(a.tags||[]).some(t=>String(t).includes(w)))))
    if(hits.length)items.push({type:'audio',title:hits[0].title,body:(hits[0].tags||[]).join(' / '),reason:'与主题词匹配的家庭音频'})
    else items.push({type:'audio',title:theme.name+' · 家庭儿歌或录音',body:theme.audio,reason:'家庭音频库暂无直接匹配内容，可到「听听」播放或录一段'})
  }
  if(off.includes('outdoor'))skipped.push('户外')
  else items.push({type:'outdoor',title:'户外活动 · '+theme.name,body:theme.outdoor,reason:'天气与安全允许时进行，成人全程看护'})
  let extra=''
  if(!off.includes('toy')){
    const owned=toys.find(([title,min,area,text])=>c.owned.includes(TOY_ID[title])&&min<=age&&theme.words.some(w=>title.includes(w)||text.includes(w)))
    extra=owned?'主题实物可从百宝箱里找「'+owned[0]+'」':'主题实物可在「玩具」页按收纳位置查找'
  }
  return {theme:theme.name,key:theme.key,reason:reasons.join('、'),items,skipped,extra}
}
// 打卡记录使用确定性请求号（日期+条目编码），重试或重复点击不会生成第二条活动记录。
function playRecordId(date,id){
  const code=String(id).toLowerCase().replace(/[^a-z0-9]/g,'').slice(0,14)||'item'
  return ('pl-'+date.replace(/-/g,'')+'-'+code).slice(0,60)
}
function play(h){
 const {q,s,io,row,button:b,tabs,read,save,toggle,uid,write,block}=h
 const c=Object.assign(fresh(),read('care',fresh()))
 c.off=Array.isArray(c.off)?c.off:[]
 c.stash=Array.isArray(c.stash)?c.stash:[]
 c.hidden=Array.isArray(c.hidden)?c.hidden:[]
 if(!c.liked)c.liked=[]
 if(!c.done)c.done=[]
 const edit=(label,fn,on)=>write&&b(label,fn,on)
 const commit=async()=>save('care',c)
 // 顶部五个入口：今天 / 活动 / 绘本 / 玩具 / 更多（更多内含成长树、本周）
 function dailySettings(){
   block('sectionhead',{title:h.s.name+'回家陪我玩',body:'按当前能力与所选时长，每天一个先能玩起来的小活动。',actions:[edit('每日设置',async()=>{
     const d=await io.ask('陪伴偏好',[['n','每天计划数',String(c.count),['1','2','3','4','5']],['lang','优先书架',c.lang==='zh'?'中文':'英文',['中文','英文']]])
     if(d){c.count=+d.n;c.lang=d.lang==='中文'?'zh':'en';await commit()}
   })]})
 }
 const topNow=()=>[4,5].includes(q.tab)?4:(q.tab||0)
 const top=topNow()
 if(q.tab===undefined)q.tab=0
 row('','',['今天','活动','绘本','玩具','更多'].map((label,i)=>b(label,()=>{
   q.detail='';q.page=0;q.search='';q.rotation=false
   if(i===4){if(![4,5].includes(q.tab))q.tab=4}
   else q.tab=i
 },top===i)),'tabs')
 if(top===4){
   if(write)dailySettings()
   row('','',['成长树','本周'].map((label,i)=>b(label,()=>{q.tab=4+i;q.page=0;q.search=''},Math.min(1,Math.max(0,(q.tab||4)-4))===i)),'tabs sub')
 }
 const tab=q.tab||0
 const labels={game:'活动',book:'绘本',toy:'玩具'}
 const flip=(key,id)=>async()=>{c[key]=toggle(c[key],id);await commit()}
 function requirementsHint(list){return list.map(k=>k+'：'+(stateOf(c,k)==='try'?'尝试中':'尚未观察')).join('、')}
 function card(x,brief=false,future=false){
   const {title,id,type,min,area,text,requires}=x
   const days=c.done.filter(d=>d.id===id)
   const completed=days.some(d=>d.date===s.date)
   const note=c.notes[id]||{}
   const own=c.owned.includes(id)
   const open=q.detail===id
   const can=canDo(c,x)
   const need=requires&&requires.length?' · 前置能力：'+requires.join('、')+(can?'（已掌握）':'（'+requirementsHint(requires)+'）'):''
   const wash=type==='toy'&&own&&(!note.cleanAt||offset(note.cleanAt,14)<s.date)?' · 清洗提醒':''
   const last=days.length?days.map(d=>d.date).sort().slice(-1)[0]:''
   row(title,area+' · '+min+' 月起参考'+(type==='game'?' · 约 3–5 分钟':'')+' · '+days.length+' 次'+(own?' · 家中已有':'')+(c.stash.includes(id)?' · 暂存中':'')+(completed?' · 今日已完成':'')+need+
     (note.place?' · 收纳：'+note.place:'')+(note.cleanAt?' · 最近清洁 '+note.cleanAt:'')+(last?' · 最近使用 '+last:'')+wash+
     (open||brief?'\n'+text:'')+(open&&note.value?'\n'+note.value:''),
     [b(open?'收起':'详情',()=>q.detail=open?'':id),
      !future&&edit(completed?'撤销今日':'完成打卡',async()=>{
        if(completed){
          c.done=c.done.filter(d=>d.id!==id||d.date!==s.date)
          await commit()
          await h.undoRecord(playRecordId(s.date,id),s.date)
        }else{
          c.done.unshift({id,type,title,date:s.date,by:s.name})
          await commit()
          await h.addRecord('play','一起玩了「'+title+'」',{id:playRecordId(s.date,id),at:Date.now(),label:'活动记录'})
        }
      },completed),
      edit(c.liked.includes(id)?'已喜欢':'喜欢',flip('liked',id),c.liked.includes(id)),
      open&&type!=='game'&&edit(own?'移出家中':'标记家中已有',flip('owned',id)),
      open&&edit(c.stash.includes(id)?'取消暂存':'暂存想法',flip('stash',id),c.stash.includes(id)),
      open&&edit(c.hidden.includes(id)?'恢复推荐':'收起不再推荐',flip('hidden',id),c.hidden.includes(id)),
      open&&type!=='game'&&edit(type==='book'?'上传封面':'上传照片',async()=>{
        const file=await io.pick('image')
        if(file){c.notes[id]={...note,photo:await io.persist(file)};await commit()}
      }),
      open&&edit('收纳与清洁',async()=>{
        const fields=type==='toy'
          ?[['place','收纳位置',''],['cleanAt','最近清洁日期',note.cleanAt||s.date,'date'],['value','玩法与观察',note.value||'','textarea']]
          :[['place','收纳位置或借阅出处',''],['value','想买、喜欢的页面和词语',note.value||'','textarea']]
        const d=await io.ask('记录'+labels[type],fields)
        if(d){const next={...note,place:String(d.place||'').trim().slice(0,30),value:d.value||''};if(type==='toy'&&d.cleanAt)next.cleanAt=d.cleanAt;c.notes[id]=next;await commit()}
      })
     ].filter(Boolean),'card',note.photo)
 }
 if(tab===0){
   const minutes=[5,10,20].includes(q.minutes)?q.minutes:(c.minutes||10)
   if(q.minutes===undefined)q.minutes=minutes
   const off=Array.isArray(q.off)?q.off:(c.off||[])
   let shown=briefPlays({...c,off},h.age,s.date,minutes,3+(q.briefRotate||0))
   if(q.briefRotate)shown=shown.slice(q.briefRotate)
   const tp=themePlan({...c,off},h.age,s.date,(h.s.space&&h.s.space.music&&h.s.space.music.items)||[])
   const featured=shown[0]||null
   const openPlay=featured&&q.playOpen===featured.id
   if(featured){
     block('theme',{badge:'今日主题 / '+tp.theme,title:featured.title,body:featured.reason,art:'/assets/za005-bird.svg',
       steps:openPlay?featured.text+'\n约 '+featured.minutes+' 分钟可完成；宝宝移开目光或转头就休息。':'',
       open:openPlay,
       actions:[
         b(openPlay?'收起玩法':'看看玩法',()=>{q.playOpen=openPlay?'':featured.id},openPlay),
         b('换一组',async()=>{
           q.playOpen=''
           if(!write){q.briefRotate=(q.briefRotate||0)+3;return}
           const k='brief-'+s.date+'-'+minutes;c.swaps[k]=(c.swaps[k]||0)+3;await commit()
         }),
         openPlay&&write?b('完成打卡',async()=>{
           if(c.done.some(d=>d.id===featured.id&&d.date===s.date))return
           c.done.unshift({id:featured.id,type:featured.type||'game',title:featured.title,date:s.date,by:s.name})
           await commit()
           await h.addRecord('play','一起玩了「'+featured.title+'」',{id:playRecordId(s.date,featured.id),at:Date.now(),label:'活动记录'})
         }):null
       ].filter(Boolean)})
   }else{
     block('empty',{title:'这个时长暂时没有合适的玩法',body:'可以换到 10 或 20 分钟，或先记录宝宝已掌握的能力。已收起的玩具不会推荐，未确认前置能力的玩法也不会出现。'})
   }
   block('duration',{title:'今天有多久？',actions:[5,10,20].map(m=>b(m+' 分钟',async()=>{
     q.minutes=m;q.briefRotate=0;q.playOpen=''
     if(write){c.minutes=m;await commit()}
   },minutes===m))})
   block('sectionhead',{title:'顺着主题玩',body:'',actions:[b('本周安排',()=>{q.tab=5;q.page=0})]})
   const icons={book:'book',audio:'music',toy:'toy',outdoor:'nature',game:'game'}
   const kinds=['book','audio','game','toy','outdoor']
   const related=tp.items.slice().sort((a,b)=>kinds.indexOf(a.type)-kinds.indexOf(b.type))
   for(const item of related.slice(0,q.allTopics?related.length:2)){
     const act=item.type==='book'?()=>{q.tab=2}:item.type==='game'?()=>{q.tab=1}:item.type==='toy'?()=>{q.tab=3}:item.type==='audio'?()=>{if(typeof wx!=='undefined'&&wx.switchTab)wx.switchTab({url:'/pages/music/index'})}:null
     block('theme-item',{kind:item.type,
       caption:item.type==='book'?item.body.slice(0,2)+'绘本':item.type==='audio'?'家庭音频':CATS[item.type],
       prefix:item.type==='book'?'读一本 · ':item.type==='audio'?'听一听 · ':'',icon:icons[item.type]||'play',title:item.title,body:item.body,reason:item.reason,
       actions:act?[b(item.type==='audio'?'去听听':'去看看',act)]:[]})
   }
   row(h.s.name+'回家陪我玩','',[related.length>2&&b(q.allTopics?'收起主题':'更多主题内容',()=>{q.allTopics=!q.allTopics})],'toolbar')
   if(shown.length>1)row('','',[b(q.moreIdeas?'收起其他玩法':'更多玩法',()=>{q.moreIdeas=!q.moreIdeas})],'toolbar')
   if(q.moreIdeas&&shown.length>1){
     block('sectionhead',{title:'还可以这样玩',body:'点一下看看步骤，或直接完成打卡。'})
     for(const p of shown.slice(1)){
       const done=c.done.some(d=>d.id===p.id&&d.date===s.date)
       const open=q.detail===p.id
       row(p.title+' · 约 '+p.minutes+' 分钟',p.reason+(open?'\n'+p.text:''),[
         b(open?'收起':'看看步骤',()=>{q.detail=open?'':p.id}),
         !write?null:edit(done?'撤销今日':'完成打卡',async()=>{
           if(done){
             c.done=c.done.filter(d=>d.id!==p.id||d.date!==s.date);await commit()
             await h.undoRecord(playRecordId(s.date,p.id),s.date)
           }else{
             if(c.done.some(d=>d.id===p.id&&d.date===s.date))return
             c.done.unshift({id:p.id,type:p.type||'game',title:p.title,date:s.date,by:s.name})
             await commit()
             await h.addRecord('play','一起玩了「'+p.title+'」',{id:playRecordId(s.date,p.id),at:Date.now(),label:'活动记录'})
           }
         },done)
       ].filter(Boolean))
     }
   }
   if(tp.skipped.length)row('已关闭或跳过的类别','已关闭：'+tp.skipped.join('、')+'。其余类别照常生成计划，不影响其他模块。',[],'note')
   row('主题类别','点一下打开或关闭对应类别；关闭只跳过该类，其余照常生成。',['game','book','toy','audio','outdoor'].map(k=>b((CATS[k]||k)+(off.includes(k)?'（已关）':''),async()=>{
     if(write){c.off=toggle(c.off,k);q.off=null;await commit()}
     else{q.off=toggle(off,k)}
   },!off.includes(k))),'toolbar')
   return
 }
 if(tab===4){
   const firsts=h.read('firsts',[])
   if(firsts.length)row('今天学会了 · 第一次',firsts.slice(0,6).map(f=>f.title+' · '+f.date+' · '+f.by+(f.media?' · 附媒体':'')).join('\n')+'\n与纪念册、周报共用同一份记录。')
   const masteredCount=skills.filter(x=>stateOf(c,x.title)==='mastered').length
   const trying=skills.filter(x=>stateOf(c,x.title)==='try').length
   row('小宝的第一次','按八大领域整理观察：尚未观察 / 尝试中 / 已掌握；喜爱程度独立记录。已掌握 '+masteredCount+' 项 · 尝试中 '+trying+' 项 · 未观察 '+(80-masteredCount-trying)+' 项。年龄仅供参考，不打分、不诊断。')
   const i=tabs('area',areas)
   for(const x of skills.filter(x=>x.area===areas[i])){
     const a=c.skills[x.title]||{}
     const st=stateOf(c,x.title)
     const like=a.liked||0
     row(x.title+' · '+(st==='mastered'?'已掌握':st==='try'?'尝试中':'尚未观察')+(like?' · '+(like>=2?'很喜欢':'喜欢'):''),
       a.date||a.note?(a.date||'')+' '+(a.by||'')+' '+(a.note||''):'尚无观察记录',
       [edit(st==='try'?'尝试中':'标记尝试中',async()=>{
           const d=await io.ask(x.title+' · 尝试中',[['date','观察日期',a.date||s.date,'date'],['note','观察到的表现',a.note||'']]);if(!d)return
           check(d.date&&d.date<=s.date&&d.date>=s.baby.birthday,'请核对日期')
           c.skills[x.title]={...a,state:'try',date:d.date,note:d.note||'',by:s.name,liked:like};await commit()
         },st==='try'),
        edit('已掌握',async()=>{
          if(st==='mastered')return
          const d=await io.ask(x.title+' · 已掌握',[['date','首次掌握的日期',a.date||s.date,'date'],['note','当时的表现',a.note||'']]);if(!d)return
          check(d.date&&d.date<=s.date&&d.date>=s.baby.birthday,'请核对日期')
          c.skills[x.title]={...a,state:'mastered',date:d.date,note:d.note||'',by:s.name,liked:like};await commit()
        },st==='mastered'),
        edit('喜欢程度',async()=>{c.skills[x.title]={...a,state:st==='none'?'try':st,liked:(like+1)%3,date:a.date||s.date,by:a.by||s.name};await commit()},like>=2),
        (a&&Object.keys(a).length>0)&&edit('撤销',async()=>{if(await io.confirm('清除「'+x.title+'」的观察记录与喜爱程度？')){delete c.skills[x.title];await commit()}})])
   }
   return
 }
 if(tab===5){
   const day=offset(s.date,tabs('ahead',['今天','明天','后天','第4天','第5天','第6天','第7天']))
   row(day+' · 未来七天计划','按纠正月龄、实际能力（只推荐已掌握前置能力的玩法）、家中已有和兴趣筛选。先核对宝宝实际能力及产品年龄标识，全程近身看护，不用可吞咽小件。')
   for(const type of ['game','book','toy']){
     row(labels[type]+(type==='book'?(c.lang==='zh'?' · 中文书架':' · 英文书架'):''),'',[edit('换一组',async()=>{const k=day+type;c.swaps[k]=(c.swaps[k]||0)+(type==='game'?c.count:1);await commit()})],'heading')
     const options=pick(c,type,h.age,day,type==='game'?c.count:1)
     if(!options.length)row('暂无合适内容','请核对档案、已掌握的前置能力或添加家庭自定义内容；收起或未掌握前置能力的玩法不会出现。')
     for(const x of options)card(x,true,day!==s.date)
   }
   if(c.owned.length){
     const needClean=c.owned.map(id=>{const x=getList(c,'toy').find(t=>t.id===id);return x&&(!c.notes[id]||!c.notes[id].cleanAt||offset(c.notes[id].cleanAt,14)<s.date)?x:null}).filter(Boolean)
     row('百宝箱清洁提醒',needClean.length?needClean.map(x=>x.title).join('、')+' 超过 14 天没有清洁记录，请核对并记录清洁日期；未记录不代表一定脏。':'已登记清洁日期的玩具均在 14 天内。')
     const ownedItems=getList(c,'toy').filter(t=>c.owned.includes(t.id)&&t.min<=h.age&&t.requires.every(k=>mastered(c,k)))
     const index=(Math.floor(Date.parse(s.date)/604800000)*3)%Math.max(1,ownedItems.length)
     const rotated=ownedItems.slice(index).concat(ownedItems.slice(0,index))
     row('本周轮换',rotated.length?rotated.slice(0,3).map(x=>x.title+(c.notes[x.id]&&c.notes[x.id].place?'（收纳：'+c.notes[x.id].place+'）':'')).join('、')+' —— 从家中已有玩具中按周轮换，其余已收进百宝箱暂不推荐。':'先标记家中已有的玩具，再按周轮换。')
   }
   return
 }
 const type=['','game','book','toy'][tab]
 if(!type)return
 const lang=type==='book'?['zh','en'][tabs('lang',['中文书架','英文书架'],c.lang==='zh'?0:1)]:''
 const filter=tabs('filter',['全部','适合当前','喜欢','家里有','自建'])
 const term=h.search()
 let arr=getList(c,type).filter(x=>(!lang||x.lang===lang)&&[true,x.min<=h.age&&x.requires.every(k=>mastered(c,k)),c.liked.includes(x.id),c.owned.includes(x.id),c.custom.some(v=>v.id===x.id)][filter]&&(x.title+x.area+x.text).toLowerCase().includes(term))
 row(labels[type]+'库 · '+arr.length+' 项','月龄为家庭筛选参考，需结合已掌握能力与兴趣；带前置能力的玩法仅在对应能力已掌握后进入推荐。',[
   edit('添加'+labels[type],async()=>{
     const a=await io.ask('自建'+labels[type],[['title','名称',''],['min','参考起始月龄',String(Math.max(h.age,0)),'number'],['area','主题或能力','家庭'],['text','共读建议或玩法','','textarea']])
     if(!a)return
     check(a.title&&Number.isInteger(+a.min)&&+a.min>=0&&+a.min<=120,'请填写名称和月龄')
     c.custom.unshift({...a,id:uid(),min:+a.min,type,lang:type==='book'?c.lang:undefined,requires:[]});q.filter=0;q.page=0;q.search='';await commit()
   }),
   type==='toy'&&b('本周轮换',()=>{q.rotation=!q.rotation},q.rotation)])
 if(type==='toy'&&q.rotation){
   const owned=arr.filter(t=>c.owned.includes(t.id))
   const index=(Math.floor(Date.parse(s.date)/604800000)*3)%Math.max(1,owned.length)
   arr=owned.slice(index).concat(owned.slice(0,index)).filter(x=>x.min<=h.age&&x.requires.every(k=>mastered(c,k))).slice(0,3)
   if(!arr.length)row('先标记家中已有的玩具','打开玩具详情，选择「标记家中已有」，并记录收纳位置，之后按周轮换。')
 }
 for(const x of h.pages(arr,6))card(x)
}
module.exports=Object.assign(play,{games,skills,getList,pick,fresh,playRecordId,briefPlays,themePlan,mastered,stateOf,canDo,REQUIRES,NO_PROP,THEMES,CATS,minutesOf})
