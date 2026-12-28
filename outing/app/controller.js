const calendar=require('./calendar')
const explore=require('./explore')
const profile=require('./profile')
const kinds=['公园','海洋馆','动物园','儿童图书馆','亲子农场','儿童乐园','亲子餐厅','博物馆']
const cities=[
 {name:'云川市 · 森林公园',km:42,art:'park',idea:'沿树荫慢慢走，听一听小鸟的声音。'},
 {name:'溪谷市 · 自然博物馆',km:76,art:'book',idea:'挑一个动物展厅，看看宝宝喜欢哪种动物。'},
 {name:'海岚市 · 海洋馆',km:105,art:'sea',idea:'在光线柔和的展缸前找一条小鱼。'}
]
const places=[
 ['park','白鹭湖公园','自然','户外',0,1.2,40,'看小鸭游泳','在远离水边的步道上，抱着宝宝找小鸭。指给宝宝看，轻轻说“嘎嘎，游走啦”。','宝宝看向别处，就跟着他的视线找一找。没看到鸭子也可以找树影。','主路平坦','入口旁','无需门票'],
 ['book','小树绘本馆','绘本','室内',0,2.1,30,'谁躲在书里？','挑一本动物硬纸书，翻到一只小狗，学两声汪汪，再等宝宝翻页。','宝宝只想翻页？让他翻，你给停下的那一页配个声音。','可通行','待确认','亲子区开放时间待确认'],
 ['sea','蓝湾海洋馆','动物','室内',68,3.6,60,'跟着小鱼转转头','在安静的展缸前停一停，手指跟着一条鱼慢慢移动，说“小鱼往这边游”。','宝宝跟着看就换个方向。怕暗就回到明亮的大厅。','待确认','一楼','低龄票价待确认'],
 ['farm','风车小农场','郊游','户外',38,8.2,60,'找一找风车','在平整的小路上看风车转动，伸出手指画个圈，说“呼，风来啦”。','如果风停了，看看哪些叶子还在动。','部分碎石路','待确认','需确认开放日期'],
 ['bear','松果低幼乐园','乐园','室内',49,4.2,45,'小熊来敲门','在低幼区拿起大号软玩偶，让小熊从你的肩膀后露出头来。','宝宝笑了就再来一次，想伸手时把小熊递给他。','入口停放','有','需确认一岁宝宝准入'],
 ['cafe','麦芽亲子餐厅','餐厅','室内',58,2.8,50,'小手学招呼','落座后，一位家长走到宝宝看得见的地方，挥挥手说“你好”。','如果宝宝没有挥手，就模仿他正在做的小动作。','可通行','待确认','儿童餐椅待确认']
].map(([art,name,type,env,price,km,mins,title,how,next,cart,room,notice],id)=>({art,name,type,env,price,km,mins,title,how,next,cart,room,notice,id}))
const games=[
 ['bear','小熊躲哪儿了？','在家 · 不用准备道具','双手遮住你自己的脸，等一拍再露出来，说“在这里！”第二次留一只眼睛偷看。','如果宝宝笑了，换另一边探头。宝宝只看着你，就慢一点，多等两秒。'],
 ['book','一本书，三种声音','睡前 · 一本硬纸书','挑有小动物的一页，先用平常声音叫一声，再轻声叫一次，最后只做口型。','等宝宝发出声音，再学着他的声音回应。'],
 ['farm','风吹到哪儿啦？','散步 · 不用道具','找一棵有风吹动的树，指给宝宝看，再和宝宝一起挥挥手。','宝宝对车声更好奇，就顺着声音看看车开向了哪里。'],
 ['sea','你拍一，我拍一','两人陪玩 · 徒手','两位家长坐在宝宝两侧，一人轻拍一下手，另一人轻轻拍腿，轮流来。','宝宝看向谁，谁就接着拍。宝宝想休息就停下。'],
 ['cafe','勺子回家啦','餐桌 · 大号软勺和空碗','拿一把宝宝平时用的大号软勺，慢慢放进空碗里。拿出来，交给宝宝试试。','宝宝喜欢把勺子拿出来？你负责放，他负责拿，交换着玩。']
].map(([art,title,tag,how,next],id)=>({art,title,tag,how,next,id}))
const scenes=options(['全部','在家','散步','睡前','餐桌','两人陪玩'])
const packing=['尿布和湿巾','备用衣物','日常喂养用品','推车或背带','确认开放时间和低龄准入']
const tabs=require('./navigation')
const shareTitles=[
 '早安呀 · 今天和宝宝玩什么？',
 '早安呀 · 找找附近和周边城市的亲子好去处',
 '早安呀 · 抽一个和宝宝一起玩的小游戏',
 '早安呀 · 安排一次亲子半日游',
 '早安呀 · 发现亲子好去处，收藏喜欢的玩法'
]
const areas=['湖滨片区','城北片区','南郊片区']
const filters=['全部','免费','室内','户外','3公里内','1小时内','推车友好']
const starts=['09:00','10:00','14:00','15:00','16:00']
const pad=n=>String(n).padStart(2,'0')
const time=n=>(n>=1440?'次日 ':'')+pad(Math.floor(n/60)%24)+':'+pad(n%60)
function options(list){return list.map((name,id)=>({name,id}))}
function render(s){
 const age=calendar.calculate(s.baby)
 const gear=packing.map((name,id)=>({id,name,done:s.packed.includes(id)}))
 const sceneGames=games.filter(g=>!s.scene||g.tag.startsWith(scenes[s.scene].name))
 const daily=games[Math.abs(Math.floor((Date.parse(age.today)-Date.parse(age.anchor===age.today?'2020-01-01':age.anchor))/86400000))%games.length]
 const all=places.map(p=>{
   const km=s.area===0?p.km:[[4,1,2,10,1.6,3],[6,5,7,1.4,4,2]][s.area-1][p.id]
   const travel=Math.ceil(km*3/5)*5+5
   return {...p,km,travel,fee:p.price?'约 ¥'+p.price:'免费',duration:travel*2+p.mins}
 }).sort((a,b)=>a.km-b.km)
 const pref=s.prefs
 const types=['','自然','动物','动物','绘本','郊游','乐园','餐厅','展馆']
 function score(p){
   const minutes=[p.travel,Math.ceil(p.km*15),p.travel+10,p.travel][pref.mode]
   return (pref.interest&&types[pref.interest]===p.type?8:0)+
    (pref.duration&&minutes<=[0,30,60,120][pref.duration]?3:0)+
    (pref.budget&&p.price<=[0,0,100,300][pref.budget]?4:0)+
    (pref.facility===1&&['主路平坦','可通行'].includes(p.cart)||pref.facility===2&&p.room!=='待确认'?3:0)+
    (s.favorites.some(id=>places[id].type===p.type)?1:0)
 }
 const list=all.filter(p=>[true,!p.price,p.env==='室内',p.env==='户外',p.km<=3,p.duration<=60,['主路平坦','可通行'].includes(p.cart)][s.filter])
 list.sort((a,b)=>score(b)-score(a)||a.km-b.km)
 const pick=all.find(p=>p.id===s.pick)
 const dest=s.realPlan||all.find(p=>p.id===s.dest)
 const game=games[s.game]
 const t=parseInt(starts[s.start],10)*60
 const route=[[0,s.realPlan?'准备出发':'从'+areas[s.area]+'出发','预计路上 '+dest.travel+' 分钟，带好日常用品。'],[dest.travel,dest.name,dest.how],[dest.travel+dest.mins,'休息一下','预留 15 分钟，按宝宝状态调整。'],[dest.travel+dest.mins+15,'返程','预计 '+time(t+dest.duration+15)+' 回到出发地。']].map(([offset,name,desc])=>({clock:time(t+offset),name,desc}))
 const saved=s.favorites.map(id=>all.find(p=>p.id===id)).filter(Boolean)
 const marked=s.favorites.includes(pick.id)
 const results=s.results.map((r,index)=>({...r,index,marked:s.bookmarks.some(b=>b.lat===r.lat&&b.lng===r.lng&&b.name===r.name)}))
 const tripCards=s.trips.map(t=>t.venue?{name:t.venue.name,art:explore.ideas[t.kind][0],when:t.venue.city+' · '+starts[t.start]}:({...t,name:places[t.dest].name,art:places[t.dest].art,when:areas[t.area]+' · '+starts[t.start]}))
 const likedGames=s.liked.map(i=>games[i])
 const metrics=['收藏地点','我的行程','收藏玩法'].map((label,id)=>({label,id,count:[saved.length+s.bookmarks.length,tripCards.length,likedGames.length][id]}))
 const settings=profile.settings.map((p,id)=>({...p,id,index:pref[p.field],value:p.choices[pref[p.field]]}))
 const forecast=s.forecast
 const suggestion=forecast&&forecast.indoor?3:s.prefs.interest?s.prefs.interest-1:0
 const realHome=!profile.demo||s.center>=0||!!forecast
 const candidate=results.length?results[0]:null
 return {...s,age,daily,gear,packedCount:s.packed.length,scenes,sceneGames,realHome,cityNames:explore.centers.map(c=>c[0]),cityLabel:s.center<0?'选择城市':explore.centers[s.center][0]+'市中心',suggestion,
   hasPlan:!!s.realPlan||profile.demo||s.showSample,
   suggestionText:forecast&&forecast.indoor?forecast.tip:'去探索附近的'+kinds[suggestion],candidate,
   settings,metrics,tripCards:tripCards.map((t,index)=>({...t,index})),bookmarks:s.bookmarks.map((b,index)=>({...b,index})),likedGames,demo:profile.demo,
   likedNow:s.liked.includes(game.id),tripSaved:s.trips.some(t=>profile.sameTrip(t,s)),saved,marked,results,tabs,areas,kinds:options(kinds),cities,scopeName:['附近游','周边城市游'][s.scope],filters:options(filters),starts,location:areas[s.area],startTime:starts[s.start],list,pick,dest,game,route,games,
   sky:s.area===1?'小雨  19°C':'晴间多云  23°C',
   hero:['去湖边看小鸭','雨天去读绘本','去农场找风车'][s.area],
   featured:all[0],
   heading:['今天怎么玩？','附近去哪儿？','陪玩盲盒','半日小行程','我的'][s.tab]}
}
const initial={baby:{birth:"",premature:false,due:""},scene:0,packed:[],center:-1,forecast:null,weatherNote:"",realPlan:null,showSample:false,...profile.defaults(),connected:false,syncing:false,profileError:'',group:0,privacy:false,legacy:false,scope:0,kind:0,live:false,busy:false,results:[],status:"",tab:0,area:0,filter:0,pick:0,dest:0,game:0,start:0,detail:false,drawn:false,check:false,turn:0}
const shared={...initial}
let sequence=0,weatherSequence=0,weatherCenter=null,foreground,started=false
function refresh(){
 if(foreground)foreground.setData(render(shared))
}
const actions=['save','remove','bookmark','like','saveTrip','dropTrip','pref','refresh','import','erase']
module.exports=function register(id){
Page({
 data:render(initial),
 async locate(manual=false,onlyWeather=false){
   const s=this.state,seq=++sequence
   const previous=manual&&s.center>=0?s.forecast:null
   const pendingWeather=manual&&!onlyWeather&&weatherCenter===s.center
   if(!pendingWeather)weatherCenter=null
   const weatherId=pendingWeather?weatherSequence:++weatherSequence
   if(!previous&&!pendingWeather){s.forecast=null;s.weatherNote=''}
   function show(status,results=[],busy=false){
     if(seq!==sequence)return
     if(!onlyWeather)Object.assign(s,{live:true,status,results,busy})
     else s.weatherNote=status
     refresh()
   }
   if(!manual&&(!wx.getFuzzyLocation||!wx.cloud))return show(profile.demo?'离线样版无法定位。请在微信小程序内使用。':'当前微信版本不支持定位，请手选城市或更新微信。')
   show(manual?'正在查询市中心…':'正在获取大致位置…',[],true)
   try{
     const source=manual?explore.centers[s.center]:null
     const p=source?{latitude:source[1],longitude:source[2]}:await new Promise((resolve,reject)=>wx.getFuzzyLocation({type:'gcj02',success:resolve,fail:reject}))
     if(seq!==sequence)return
     if(!manual){s.center=-1;s.hasOrigin=true}
     if(!profile.demo)profile.initCloud()
     const reuseWeather=pendingWeather||(previous&&!onlyWeather&&Date.now()-s.weatherAt<600000)
     if(!reuseWeather){s.forecast=null;s.weatherNote='天气更新中…'}
     const data={scope:s.scope,kind:s.kind,lat:p.latitude,lng:p.longitude,center:source?s.center:-1}
     const weather=async()=>{
       weatherCenter=data.center
       try{
         const round=x=>Number(x.toFixed(1))
         const r=await wx.cloud.callFunction({name:'outingWeather',data:{lat:round(data.lat),lng:round(data.lng)}})
         if(weatherId!==weatherSequence)return
         s.forecast=explore.weather(r.result)
         s.weatherAt=Date.now()
         s.weatherNote=s.forecast?'Open-Meteo · '+s.forecast.at:'天气暂时不可用'
       }catch(e){if(weatherId===weatherSequence)s.weatherNote='天气暂时不可用'}
       if(weatherId===weatherSequence){weatherCenter=null;refresh()}
     }
     if(onlyWeather)return weather()
     show('正在查询'+kinds[s.kind]+'…',[],true)
     if(!reuseWeather)weather()
     try{
       const {result:r}=await wx.cloud.callFunction({name:'outingSearch',data})
       if(seq!==sequence)return
       if(r.error)return show(r.error)
       show(r.city+' · '+(s.scope?'搜索城市：'+(r.targets.join('、')||'范围内没有邻市'):'约 15 公里内')+
         (r.quota?'（地点搜索额度受限，仅显示部分结果）':r.missed.length?'（部分查询失败）':'')+(r.results.length?'':' · 未找到匹配场所'),r.results.map(v=>({...v,kind:data.kind})))
     }catch(e){show('云端搜索暂不可用，请检查服务是否已部署。')}
   }catch(e){s.hasOrigin=false;show('未能获得位置，请检查微信定位授权，或手选城市。')}
 },
 onLoad(){
   this.state=shared
   foreground=this
   shared.baby=calendar.load()
   shared.legacy=profile.hasLegacy()
   this.setData(render(shared))
   if(!started&&profile.auto())profile.perform(shared,"refresh",0,0,refresh)
   started=true
 },
 onShow(){
   foreground=this
   const bar=this.getTabBar&&this.getTabBar()
   if(bar)bar.setData({tab:id})
   shared.tab=id
   if(id===1&&!profile.demo&&!shared.live)shared.status="点击定位查找，或手选城市。"
   this.setData(render(shared))
   if(wx.showShareMenu)wx.showShareMenu({menus:['shareAppMessage','shareTimeline']})
   if(id===1&&shared.pendingCity&&shared.center>=0){
     shared.pendingCity=false
     return this.locate(true)
   }
 },
 // Keep share cards independent of private page state, including the thumbnail.
 onShareAppMessage(event){
   const app=event&&event.from==='button'
   const route=tabs.find(tab=>tab.id===(app?0:id)).route
   return {title:app?'早安呀 · 亲子探索':shareTitles[id],path:'/pages/'+route,imageUrl:'/share/card.png'}
 },
 onShareTimeline(){
   return {title:shareTitles[id],query:'',imageUrl:'/share/icon.png'}
 },
 act(e){
   const s=this.state
   const a=e.currentTarget.dataset.a
   const n=Number(e.currentTarget.dataset.n)
   if(s.busy&&['locate','scope','kind','weatherNow','retry'].includes(a))return
   if(s.syncing&&actions.includes(a)){wx.showToast({title:'正在同步，请稍候',icon:'none'});return}
   if(['birth','due','premature','clearDates'].includes(a)){
     calendar.change(s,a,e.detail&&e.detail.value)
     refresh()
     return
   }
   if(a==='scene'){s.scene=n;s.game=games.find(g=>!n||g.tag.startsWith(scenes[n].name)).id}
   if(a==='pack')s.packed=s.packed.includes(n)?s.packed.filter(i=>i!==n):[...s.packed,n]
   if(['resume','planResult','add'].includes(a))s.packed=[]
   if(a==='manual'){
     s.center=Number(e.detail.value);s.results=[];s.forecast=null;s.status='';s.busy=false
     s.hasOrigin=false;s.pendingCity=s.tab!==1&&!profile.demo
     if(!profile.demo)s.live=true
     return this.locate(true,s.tab!==1)
   }
   if(a==='retry')return this.locate(s.center>=0)
   if(a==='weatherNow'&&(s.center>=0||s.hasOrigin))return this.locate(s.center>=0,true)
   if(a==='suggest'){s.kind=this.data.suggestion;Object.assign(s,{tab:1,scope:0,live:true,results:[],status:'点击定位或选择城市查找'+kinds[s.kind]})}
   if(a==='scope'||a==='kind'){
     if(s[a]===n)return
     s[a]=n
     if(s.live&&(s.center>=0||s.hasOrigin))return this.locate(s.center>=0)
   }
   if(a==='sample'){++sequence;Object.assign(s,{live:false,busy:false,results:[],status:''})}
   if(a==='locate')return this.locate(false)
   if(actions.includes(a)){
     return profile.perform(s,a,n,Number(e.detail&&e.detail.value),refresh,()=>{
       ++sequence;++weatherSequence;weatherCenter=null
       Object.assign(s,{busy:false,hasOrigin:false,pendingCity:false,showSample:false,check:false,scene:0})
     })
   }
   if(a==='privacy')s.privacy=!s.privacy
   if(a==='group')s.group=n
   if(a==='resume'&&s.trips[n]){
     const t=s.trips[n]
     if(t.venue)Object.assign(s,{realPlan:explore.plan(t.venue,t.kind,0,0,t.travel),start:t.start,tab:3,check:false})
     else Object.assign(s,t,{tab:3,check:false,showSample:true,realPlan:null})
   }
   if(a==='planResult'&&s.results[n]){
     const p=s.results[n]
     Object.assign(s,{tab:3,check:false,realPlan:explore.plan(p,p.kind,p.km,s.prefs.mode)})
   }
   if(a==='map'||a==='savedMap'||a==='routeMap'){
     const p=a==='routeMap'?s.realPlan:a==='map'?s.results[n]:s.bookmarks[n]
     if(p&&wx.openLocation)wx.openLocation({latitude:p.lat,longitude:p.lng,name:p.name,address:p.address,fail:()=>wx.showToast({title:'地图暂不可用',icon:'none'})})
     return
   }
   if(a==='tab')Object.assign(s,{tab:n,detail:false})
   if(a==='near')Object.assign(s,{tab:1,filter:n,turn:0,scope:0,live:false,results:[],status:'',busy:false})
   if(a==='city')Object.assign(s,{tab:1,scope:1,live:false,results:[],status:'',busy:false})
   if(['near','city','suggest'].includes(a)){
     ++sequence;s.busy=false
     if(!profile.demo){
       s.live=true;s.pendingCity=s.center>=0
       s.status=s.pendingCity?'准备查询…':'请选择定位或手选城市'
     }
   }
   if(a==='filter')Object.assign(s,{filter:n,turn:0})
   if(a==='open')Object.assign(s,{detail:true,pick:n})
   if(a==='back')s.detail=false
   if(a==='decide'){
     const list=this.data.list
     if(!list.length)return
     Object.assign(s,{detail:true,pick:list[s.turn++%list.length].id})
   }
   if(a==='add')Object.assign(s,{dest:s.pick,realPlan:null,showSample:true,tab:3,detail:false,check:false})
   if(a==='game')Object.assign(s,{scene:0,game:n,tab:2,drawn:true})
   if(a==='draw'){
     const pool=(s.tab===2&&this.data.sceneGames.length>1?this.data.sceneGames:games).filter(g=>g.id!==s.game)
     s.game=pool[Math.floor(Math.random()*pool.length)].id
     if(this.data.sceneGames.length<=1||s.tab!==2)s.scene=0
     s.tab=2;s.drawn=true
   }
   if(a==='check')s.check=!s.check
   if(a==='area')Object.assign(s,{area:+e.detail.value,filter:0,turn:0,detail:false})
   if(a==='start')s.start=+e.detail.value
   if(wx.switchTab&&s.tab!==id){
     const route=tabs.find(t=>t.id===s.tab).route
     wx.switchTab({url:'/pages/'+route,fail:()=>{
       s.tab=id
       this.setData(render(s))
       wx.showToast({title:'切换失败，请重试',icon:'none'})
     }})
     return
   }
   this.setData(render(s))
   if(!['pack','group','privacy','check','start','filter','scope','kind'].includes(a))wx.pageScrollTo({scrollTop:0,duration:0})
 }
})
}
