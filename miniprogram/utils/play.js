const books=require('./books')
const toys=require('./toys')
const {check}=require('./model')
const {offset}=require('./food')
const areas='大运动 精细动作 语言 认知 感官 社交 音乐 自理'.split(' ')
const skills=[
 '抬头 转头 翻身 支撑坐 独坐 爬行 扶站 独站 走路 跑步',
 '伸手 抓握 换手 对敲 放下 取物 翻页 叠杯 涂画 拼合',
 '听声音 咿呀回应 听名字 模仿声音 理解再见 指认物品 有意呼唤 说单词 两词组合 简短表达',
 '追视 寻声 找人 找玩具 理解因果 认识五官 物品配对 颜色分类 比较大小 简单排序',
 '看对比图 追光影 听人声 感受布料 触摸图案 听节奏 区分软硬 辨别声音 看远近 辨认形状',
 '注视人脸 微笑回应 认出亲人 回应名字 主动互动 挥手 模仿动作 轮流 分享 表达感受',
 '听哼唱 关注旋律 寻找声源 听停顿 跟随律动 拍手 敲击节奏 模仿高低 跟唱 自编动作',
 '配合穿衣 伸手要物 尝试抓勺 配合洗手 尝试喝水 拿杯子 收拾玩具 擦手 穿脱鞋 表达需要'
].flatMap((line,i)=>line.split(' ').map(title=>({title,area:areas[i]})))
const prompts=[
 ['一起找一找','只摆出今天的道具，先示范，再停下来等宝宝用目光、声音或动作回应。'],
 ['轮到谁啦','家长先玩一轮，边做边说动作名称，再等宝宝选择模仿或交还，轮流两次。'],
 ['再来一次吗','重复宝宝最喜欢的环节，然后暂停询问是否继续。宝宝移开目光就结束。']
]
const games=toys.flatMap(([title,age,tag,body],i)=>prompts.slice(0,i<10?1:2).map(([p,instruction],j)=>
  [p+' · '+title,age,tag,body+'\n'+instruction]))
// 打卡记录使用确定性请求号（日期+条目编码），重试或重复点击不会生成第二条活动记录。
function playRecordId(date,id){
  const code=String(id).toLowerCase().replace(/[^a-z0-9]/g,'').slice(0,14)||'item'
  return ('pl-'+date.replace(/-/g,'')+'-'+code).slice(0,60)
}
function fresh(){return {done:[],liked:[],owned:[],custom:[],notes:{},skills:{},hidden:[],count:3,rotate:0,lang:'zh',swaps:{}}}
function getList(c,type){
 const library=(type==='book'?books.map(([title,min,lang,area,text])=>({title,min,lang,area,text})):(type==='toy'?toys:games).map(([title,min,area,text])=>({title,min,area,text})))
 return c.custom.filter(x=>x.type===type).concat(library.map((v,i)=>({...v,id:type+i,type})))
}
function pick(c,type,age,date,n){
 const seed=Math.floor(Date.parse(date)/86400000)
 const canStand=!!(c.skills['扶站']||c.skills['独站']||c.skills['走路'])
 const eligible=getList(c,type).filter(x=>x.min<=age&&(type!=='book'||x.lang===c.lang)&&!c.hidden.includes(x.id)&&
    (type==='book'||((canStand||!/扶站|站立/.test(x.title))&&(c.skills['走路']||!/走走|慢走|行走|学步|走路|跨步/.test(x.title))&&(c.skills['爬行']||!/爬行|钻爬/.test(x.title)))))
 const pool=eligible.map((x,i)=>({x,score:((i*37+seed*19)%Math.max(1,eligible.length))/Math.max(1,eligible.length)+
  (c.owned.includes(x.id)?1:0)+(c.liked.includes(x.id)?0.3:0)-(c.done.some(d=>d.id===x.id&&d.date<date&&d.date>=offset(date,-2))?0.5:0)}))
 pool.sort((a,b)=>b.score-a.score)
 const start=(c.swaps[date+type]||0)%Math.max(1,pool.length)
 return pool.slice(start).concat(pool.slice(0,start)).slice(0,n).map(z=>z.x)
}
function play(h){
 const {q,s,io,row,button:b,tabs,read,save,toggle,uid,write}=h
 const c=read('care',fresh())
 const edit=(label,fn,on)=>write&&b(label,fn,on)
 const commit=async()=>save('care',c)
 const tab=tabs('tab',['今日安排','亲子活动','绘本','玩具','成长树','本周'])
 const labels={game:'活动',book:'绘本',toy:'玩具'}
 const flip=(key,id)=>async()=>{c[key]=toggle(c[key],id);await commit()}
 function card(x,brief=false,future=false){
   const {title,id,type,min,area,text}=x
   const days=c.done.filter(d=>d.id===id)
   const completed=days.some(d=>d.date===s.date)
   const note=c.notes[id]||{}
   const own=c.owned.includes(id)
   const open=q.detail===id
   row(title,area+' · '+min+' 月起参考'+(type==='game'?' · 约 3–5 分钟':'')+' · '+days.length+' 次'+(own?' · 家中已有':'')+(completed?' · 今日已完成':'')+
     (open||brief?'\n'+text:'')+(open?'\n'+(note.value||'')+(days.length?'\n最近一次 '+days[0].date+' '+days[0].by:''):''),
    [b(open?'收起':'详情',()=>q.detail=open?'':id),
     !future&&edit(completed?'撤销今日':'完成打卡',async()=>{
       if(completed){
         c.done=c.done.filter(d=>d.id!==id||d.date!==s.date)
         await commit()
         // 同日同活动的首页记录号一致，撤销打卡时一并撤回；不存在则忽略。
         await h.undoRecord(playRecordId(s.date,id),s.date)
       }else{
         c.done.unshift({id,type,title,date:s.date,by:s.name})
         await commit()
         // 与首页活动记录共用实际记录、相似提醒和待同步队列。
         await h.addRecord('play','一起玩了「'+title+'」',{id:playRecordId(s.date,id),at:Date.now(),label:'活动记录'})
       }
     },completed),
     edit(c.liked.includes(id)?'已喜欢':'喜欢',flip('liked',id),c.liked.includes(id)),
     open&&type!=='game'&&edit(own?'移出家中':'标记家中已有',flip('owned',id)),
     open&&edit(c.hidden.includes(id)?'恢复推荐':'不再推荐',flip('hidden',id)),
     open&&type!=='game'&&edit(type==='book'?'上传封面':'上传照片',async()=>{
       const file=await io.pick('image')
       if(file){c.notes[id]={...note,photo:await io.persist(file)};await commit()}
     }),
     open&&edit('写备注',async()=>{
       const d=await io.ask('记录'+labels[type],[['value',type==='toy'?'收纳地点、清洁时间或玩法':type==='book'?'想买、喜欢的页面和词语':'兴趣与观察',note.value||'','textarea']])
       if(d){c.notes[id]={...note,...d};await commit()}
     })],'card',note.photo)
 }
 if(tab===0||tab===5){
   const day=tab===0?s.date:offset(s.date,tabs('ahead',['今天','明天','后天','第4天','第5天','第6天','第7天']))
   row(day+' · 亲子时光','按矫正月龄、家中已有和喜好筛选。先核对宝宝实际能力及产品年龄标识。全程近身看护，不用可吞咽小件。',[
    edit('每日设置',async()=>{
      const d=await io.ask('陪伴偏好',[['n','每天活动数',String(c.count),['1','2','3','4','5']],['lang','优先书架',c.lang==='zh'?'中文':'英文',['中文','英文']]])
      if(d){c.count=+d.n;c.lang=d.lang==='中文'?'zh':'en';await commit()}
    })])
   for(const type of ['game','book','toy']){
     row(labels[type]+(type==='book'?(c.lang==='zh'?' · 中文':' · 英文'):''),'',[edit('换一组',async()=>{const k=day+type;c.swaps[k]=(c.swaps[k]||0)+(type==='game'?c.count:1);await commit()})],'heading')
     const options=pick(c,type,h.age,day,type==='game'?c.count:1)
     if(!options.length)row('暂无合适内容','请核对档案或添加家庭自定义内容。')
     for(const x of options)card(x,true,day!==s.date)
   }
   return
 }
 if(tab===4){
   const firsts=h.read('firsts',[])
   if(firsts.length)row('今天学会了 · 第一次',firsts.slice(0,6).map(f=>f.title+' · '+f.date+' · '+f.by+(f.media?' · 附媒体':'')).join('\n')+'\n与纪念册、周报共用同一份记录。')
   row('小宝的第一次','按家庭观察记录，年龄仅供参考，不打分、不诊断。已记录 '+Object.keys(c.skills).length+' 项。')
   const i=tabs('area',areas)
   for(const x of skills.filter(x=>x.area===areas[i])){
     const a=c.skills[x.title]
     row((a?'✓ ':'')+x.title,a?a.date+' · '+a.by+' '+a.note:'',[edit(a?'修改':'记第一次',async()=>{
       const d=await io.ask(x.title,[['date','完成日期',a?a.date:s.date,'date'],['note','观察',a?a.note:'']])
       if(!d)return
       check(d.date&&d.date<=s.date&&d.date>=s.baby.birthday,'请核对日期')
       c.skills[x.title]={...d,by:s.name};await commit()
     }),a&&edit('撤销',async()=>{if(await io.confirm('撤销这条能力记录？')){delete c.skills[x.title];await commit()}})])
   }
   return
 }
 const type=['','game','book','toy'][tab]
 const lang=type==='book'?['zh','en'][tabs('lang',['中文书架','英文书架'],c.lang==='zh'?0:1)]:''
 const filter=tabs('filter',['全部','适合当前','喜欢','家中已有','自建'])
 const term=h.search()
 let arr=getList(c,type).filter(x=>(!lang||x.lang===lang)&&[true,x.min<=h.age,c.liked.includes(x.id),c.owned.includes(x.id),c.custom.some(v=>v.id===x.id)][filter]&&(x.title+x.area+x.text).toLowerCase().includes(term))
 row(labels[type]+'库 · '+arr.length+' 项','月龄为家庭筛选参考，实际需结合兴趣和能力。',[
   edit('添加'+labels[type],async()=>{
     const a=await io.ask('自建'+labels[type],[['title','名称',''],['min','参考起始月龄',String(Math.max(h.age,0)),'number'],['area','主题或能力','家庭'],['text','共读建议或玩法','','textarea']])
     if(!a)return
     check(a.title&&Number.isInteger(+a.min)&&+a.min>=0&&+a.min<=120,'请填写名称和月龄')
     c.custom.unshift({...a,id:uid(),min:+a.min,type,lang});q.filter=0;q.page=0;q.search='';await commit()
   }),
   type==='toy'&&b('本周轮换',()=>{q.rotation=!q.rotation},q.rotation)])
 if(type==='toy'&&q.rotation){
   const owned=arr.filter(t=>c.owned.includes(t.id))
   const index=(Math.floor(Date.parse(s.date)/604800000)*3)%Math.max(1,owned.length)
   arr=owned.slice(index).concat(owned.slice(0,index)).filter(x=>x.min<=h.age).slice(0,3)
   if(!arr.length)row('先标记家中已有的玩具','打开玩具详情，选择「家中已有」。')
 }
 for(const x of h.pages(arr,6))card(x)
}
module.exports=Object.assign(play,{games,skills,getList,pick,fresh,playRecordId})
