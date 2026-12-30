const A=require('../advice'),catalog=require('../catalog')
const sceneNames=['日常','公园','餐厅','自驾','雨天','过夜']
const filters=['全部地点','符合已填限制','已确认推车友好','适合独自带娃','有母婴室候选','没去过']
const times=[0,60,90,120,180,240]
const statusNames=['未核实','适合','不适合']
const trackRows=(c,k)=>[c.visited,k.wishes,s.bookmarks,k.wishes.filter(a=>a.label===7),c.visited.filter(a=>a.date.startsWith(C.today().slice(0,7))),s.bookmarks.slice(0,5)]
const sync=require('../kitSync')
const root=require('../controller'),s=root.state,T=require('../travel'),K=require('../kit')
const E=require('../explore'),G=require('../guide'),C=require('../calendar'),profile=require('../profile')
const titles={matches:'按作息找去处',weekly:'本周探索',daily:'今天玩什么',map:'地图找好去处',help:'附近设施',detail:'带娃去这里',weather:'出游天气',trip:'周末多站游',pack:'出发清单',money:'出游预算',kids:'多宝管理',routine:'作息助手',passport:'探索护照',wish:'心愿单',tracks:'足迹地图',library:'陪玩灵感库',easy:'省力陪玩',game:'一起玩吧'}
const modes=['综合估算','步行','公交','自驾'],spans=['半天','全天','两天一夜'],radii=[0,1,3,5,10,15]
const city=i=>({name:E.centers[i][0]+'市中心',lat:E.centers[i][1],lng:E.centers[i][2],center:i})
const clone=x=>JSON.parse(JSON.stringify(x))
const toast=title=>wx.showToast({title,icon:'none'})
const has=(arr,p)=>arr.some(q=>T.key(q)===T.key(p))
const toggle=(arr,id)=>arr.includes(id)?arr.filter(v=>v!==id):arr.concat(id)
const unique=arr=>arr.filter((p,i)=>arr.findIndex(q=>T.key(q)===T.key(p))===i)
const ask=content=>new Promise(resolve=>wx.showModal({title:'请确认',content,success:r=>resolve(r.confirm),fail:()=>resolve(false)}))
function personalize(k){
 return k.children.map((c,i)=>{
  const g=i?c.guide:s.guide,b=i?c.baby:s.baby
  return {...c,guide:g,baby:b,nick:g.name||G.choices[0][2][g.alias],art:['bear','sea','book','farm','park'][g.face],age:C.calculate(b)}
 })
}
function init(v,point,params={}){
 return {v,point,rows:[],kind:0,radius:0,only:false,list:false,mark:0,filter:0,filters:[0,0,0,0,0,0],term:'',fit:0,ease:0,status:'',...params}
}
Page({
 data:{},
 onLoad(q={}){
  this.k=K.load();this.stack=[];this.token=0
  this.base=root.toolsOrigin||root.origin||(s.center>=0?city(s.center):null)
  this.pool=s.results.slice()
  this.rain=root.toolRain
  const v=q.view!=='game'&&Object.prototype.hasOwnProperty.call(titles,q.view)?q.view:'library'
  sync.watch(state=>{
   if(this.closed)return
   if(!state.busy&&!state.conflict){const latest=K.load();if(JSON.stringify(latest)!==JSON.stringify(this.k)){this.k=latest;this.paint()}}
   this.setData({sync:state})
  })
  this.open(v,{p:root.focus})
  if(sync.status().enabled)sync.sync()
 },
 onShow(){if(wx.showShareMenu)wx.showShareMenu({menus:['shareAppMessage','shareTimeline']})},
 onShareAppMessage(e){return {title:'早安呀 · 亲子探索',imageUrl:'/share/card.png',path:e&&e.from==='button'?'/pages/index':'/pages/tools'}},
 onShareTimeline(){return {title:'早安呀 · 亲子探索',imageUrl:'/share/icon.png',query:''}},
 onUnload(){sync.watch(null);clearInterval(this.tick);this.token++;this.closed=true},
 open(v,params={}){
  clearInterval(this.tick)
  if(this.x){
   this.x.running=false
   this.stack.push(this.x)
   if(this.stack.length>15)this.stack.shift()
  }
  ++this.token
  const k=this.k,c=personalize(k)[k.active]
  const x=this.x=init(v,this.base,params)
  if(v==='daily'){
   const g=A.nextGame(c)
   if(g){x.v='game';x.id=g.id}else x.v='library'
  }
  if(v==='pack'&&!k.plan.rainSet&&(this.rain??s.forecast?.indoor))k.plan.rain=true
  if(v==='library')x.filters[0]=K.ageBand(c.baby)
  if(v==='map'&&!params.point&&!root.toolsOrigin){x.rows=s.results.slice();x.kind=s.kind}
  if(v==='tracks')x.point=c.visited[0]||k.wishes[0]||s.bookmarks[0]||this.base
  if(v==='detail'&&!x.p)x.v='map'
  this.paint()
  if(wx.pageScrollTo)wx.pageScrollTo({scrollTop:0,duration:0})
  if(v==='detail'&&x.p||v==='weather'&&x.point)this.query(true)
  if(v==='matches'&&this.base&&!this.matched.length)this.suggest()
  if(v==='weekly'&&this.base&&!this.weekend.length)this.suggest()
  if(v==='trip'&&k.plan.stops.some(a=>!A.indoor(a))&&!k.plan.backup?.length)this.backupAll()
  if((v==='help'||v==='map'&&!x.rows.length)&&x.point)this.query()
 },
 back(){
  clearInterval(this.tick)
  if(!this.stack.length){
   const home=()=>wx.switchTab({url:'/pages/index'})
   return getCurrentPages().length>1?wx.navigateBack({fail:home}):home()
  }
  this.token++
  this.x=this.stack.pop()
  this.x.busy=false
  this.paint();wx.pageScrollTo({scrollTop:0,duration:0})
 },
 store(){
  try{K.save(this.k);sync.changed()}catch(e){toast('本机空间不足，修改未保存')}
  this.paint()
 },
 async suggest(){
  const x=this.x
  x.busy=true;this.paint()
  try{const list=await this.lookup(this.base,(this.rain??s.forecast?.indoor)?3:0)
   if(x===this.x)this.pool=unique([...list,...this.pool])
  }catch(e){x.status='暂时无法推荐，请手选地点'}
  finally{x.busy=false;if(x===this.x)this.paint()}
 },
 async lookup(q,kind,facility){
  profile.initCloud()
  const data={lat:q.lat,lng:q.lng,scope:0,kind,center:q.center??-1}
  if(facility!=null)data.facility=facility
  const r=(await wx.cloud.callFunction({name:'outingSearch',data})).result
  if(!r?.results)throw Error('地点查询失败')
  return r.results.map(a=>({...a,kind}))
 },
 async backupAll(){
  const x=this.x,p=this.k.plan
  if(x.busy||!p.stops.length)return
  const snapshot=JSON.stringify(p.stops)
  x.busy=true;x.status='';this.paint()
  const out=[]
  try{
   for(const stop of p.stops){
    if(this.closed||x!==this.x)return
    let pick=stop
    if(!A.indoor(stop)){
     pick=null
     for(const kind of [3,5,7]){
      const list=await this.lookup(stop,kind)
      pick=list.find(q=>!has(out,q)&&!has(p.stops,q)&&A.allowed(A.enriched(this.k,q),personalize(this.k).filter(b=>b.selected)))
      if(pick)break
     }
    }
    if(!pick)throw Error('暂无完整室内方案')
    out.push({...T.place(pick),km:this.base?T.distance(this.base,pick):undefined,stay:stop.stay})
   }
   if(snapshot!==JSON.stringify(p.stops)||x!==this.x||p!==this.k.plan)return
   p.backup=out;this.store()
  }catch(e){x.status='未找到完整备选，请尝试逐站替换'}
  finally{x.busy=false;if(x===this.x)this.paint()}
 },
 async query(weather=false){
  const x=this.x,p=x.v==='detail'?x.p:x.point
  if(!p)return toast('请先选城市或定位')
  const id=++this.token
  x.busy=true;x.status=''
  if(weather)x.weather=null
  else{x.rows=[];x.mark=0;x.focusKey=null;x.fit=0;x.term=''}
  this.paint()
  try{
   profile.initCloud()
   const data=weather?{lat:+p.lat.toFixed(1),lng:+p.lng.toFixed(1)}:{lat:p.lat,lng:p.lng,center:p.center??-1,scope:0,kind:x.v==='help'?0:x.kind}
   if(x.v==='help')data.facility=x.kind
   const r=(await wx.cloud.callFunction({name:weather?'outingWeather':'outingSearch',data})).result
   if(id!==this.token)return
   if(!r||r.error)throw Error(r?.error||'查询失败')
   if(weather){
    x.weather={...T.forecast(r),...E.weather(r)}
    if(x.v==='weather')root.toolRain=this.rain=x.weather.current.rain>=50||r.code>=51
   }else{
    x.rows=r.results.map(p=>({...p,kind:x.kind}))
    if(x.v==='map')this.pool=unique([...x.rows,...this.pool]).slice(0,100)
    x.status=r.quota?'地图查询额度受限，请稍后重试':x.rows.length?'':'未找到结果，试试移动地图或换个类别'
   }
  }catch(e){x.status=weather?'天气暂时不可用，请重试':'地点暂时不可用，请换个区域或稍后重试'}
  finally{if(id===this.token){x.busy=false;this.paint()}}
 },
 paint(){
  if(this.closed)return
  const x=this.x,k=this.k,p=k.plan,v=x.v,children=personalize(k),c=children[k.active]
  const routines=children.filter(c=>c.selected).map(c=>({...c.routine,infant:[1,2].includes(K.ageBand(c.baby))}))
  const w=T.windowAt(routines)
  const d={sync:sync.status(),v,title:titles[v],active:k.active,c,children,point:x.point||null,cityNames:E.centers.map(a=>a[0]),busy:!!x.busy,status:x.status,weather:x.weather||null,plan:p,modes,spans,counts:T.counts,w,labels:T.labels,summary:T.money(p),rain:!!(this.rain??s.forecast?.indoor),today:C.today()}
  d.report=A.week(c);d.history=A.history(c)
  d.fold=!!x.fold;d.statusNames=statusNames;d.scenes=sceneNames;d.timeLimits=times.map(t=>t?t+' 分钟':'按行程时长');d.limitIndex=Math.max(0,times.indexOf(p.limit));d.energy=['正常节奏','轻松一点','精力充沛']
  if(v==='weekly'||v==='matches'||v==='routine'){
   const pool=unique([...k.wishes,...this.pool,...s.bookmarks])
   d.match=A.recommend({...k,bookmarks:s.bookmarks},children,this.base,pool,this.rain??s.forecast?.indoor,p.mode)
   this.matched=d.match.rows
   const weekend=pool.filter(a=>!has(c.visited,a)&&A.allowed(A.enriched(k,a),children.filter(b=>b.selected)))
   this.weekend=weekend.sort((a,b)=>Number(b.label===1)-Number(a.label===1)).slice(0,3)
   d.weekend=this.weekend
  }
  if(v==='kids'||v==='routine'){
   d.fields=G.choices.slice(0,4).map(([key,title,items])=>({key,title,items,value:c.guide[key]}))
   d.times=T.routineFields.map((label,i)=>({label,time:c.routine.times[i]}));d.ride=T.ride
  }
  if(v==='library'||v==='easy'){
   d.ease=x.ease;d.easeOptions=catalog.energy;d.fine=x.fine||0;d.ageRanges=['精细月龄','0–3 月','4–6 月','7–9 月','10–12 月','13–18 月','19–24 月','25–36 月','37–72 月'];d.filters=K.filters.map((items,i)=>({items,value:x.filters[i]}))
   d.only=x.only
   d.games=K.games.slice().sort((a,b)=>Number(b.easy&&c.guide.move<=2)-Number(a.easy&&c.guide.move<=2)).filter(g=>(v!=='easy'||g.easy&&catalog.matches(g,x.ease))&&(!x.fine||g.range===x.fine)&&(!x.only||k.likes.includes(g.id))&&x.filters.every((a,i)=>!a||a===g.values[i])).map(g=>({id:g.id,title:g.title,tags:g.values.map((a,i)=>K.filters[i][a]).join(' · '),liked:k.likes.includes(g.id)}))
  }
  if(v==='game'){
   d.game=K.games[x.id];d.remaining=x.remaining??d.game.minutes*60;d.running=!!x.running;d.like=k.likes.includes(x.id)
   d.done=c.games.some(g=>g.id===x.id&&g.date===d.today)
  }
  if(v==='passport')d.book=K.passport(c)
  if(['map','help','tracks','wish'].includes(v)){
   d.term=x.term;d.fit=x.fit;d.fitOptions=filters;d.trackOptions=['去过','心愿','收藏','想再去','本月','新收藏'];d.filter=x.filter;d.only=x.only;d.list=x.list
   d.kinds=v==='help'?T.facilities:T.kinds;d.kind=x.kind;d.radius=x.radius;d.radii=radii.map(a=>a?a+' km':'不限距离')
   let rows=v==='tracks'?trackRows(c,k)[x.filter]:v==='wish'?k.wishes.filter(a=>!x.filter||a.label===x.filter-1):x.rows
   if(v==='wish')rows=rows.slice().sort((a,b)=>Number(has(c.visited,a))-Number(has(c.visited,b)))
   if(v==='map'||v==='help')rows=rows.filter(a=>(a.name+' '+a.address+' '+(a.district||'')).includes(x.term))
   if(v==='map'&&x.fit)rows=rows.filter(raw=>{
    const a=A.enriched(k,raw)
    return [true,A.allowed(a,children.filter(c=>c.selected))&&(a.minAge!=null||a.minHeight!=null),a.stroller===1,a.solo===1,(x.facilities||[]).some(f=>T.distance(f,a)<=0.5),!has(c.visited,a)][x.fit]
   })
   d.rows=rows.map(a=>({...a,liked:has(s.bookmarks,a),seen:has(c.visited,a),tag:T.labels[a.label]||'',km:x.point?T.distance(a,x.point):a.km})).filter(a=>(!x.only||a.liked)&&(!x.radius||a.km<=radii[x.radius]))
   d.selected=d.rows[x.mark]||null
   // Keep the search origin independent from the map viewport.
   const focused=d.selected&&x.focusKey===T.key(d.selected)
   d.mapCenter=focused?{lat:d.selected.lat,lng:d.selected.lng}:x.point||null
   d.markers=d.rows.map((a,id)=>({id,latitude:a.lat,longitude:a.lng,width:28,height:28,iconPath:'/share/icon.png',callout:{content:(a.liked?'★ ':'')+a.name,color:'#164d40',bgColor:v==='tracks'?['#c6f2ca','#ffdea8','#fce28b','#ffb7ad','#bde5ff','#dbd2ff'][x.filter]:a.liked?'#ffd276':'#fff9ef',padding:5,borderRadius:8,display:id===x.mark||a.liked?'ALWAYS':'BYCLICK'}}))
   this.rows=d.rows
  }
  if(v==='detail'){
   const a=x.p,kind=a.kind??-1
   d.place=a;d.seen=has(c.visited,a);d.wished=k.wishes.find(q=>T.key(a)===T.key(q))||null
   d.added=has(p.stops,a);d.replace=x.replace!=null
   d.play=E.ideas[kind]||['park','找找身边的颜色','和宝宝指一指周围相同的颜色。']
   d.check=G.checks[kind]||'核实场所类型、开放时间和预约要求'
   const km=this.base?T.distance(this.base,a):a.km
   d.transport=Number.isFinite(km)?modes.slice(1).map((m,i)=>m+'约 '+G.mins(km,i+1)+' 分钟'):[]
   d.origin=this.base?.name||'搜索中心'
   d.rule=A.enriched(k,a)
   d.suitable=A.allowed(d.rule,children.filter(b=>b.selected))
   d.ageTip=['按宝宝节奏，多留休息时间','以抱着看、听声音为主','在安静处看一看、指一指','轮流模仿一个动作，短时多休息','找一处平地，做简单寻物游戏','请宝宝选一个目标，一起找线索'][K.ageBand(c.baby)]
   d.detailStay=[40,20,40,60,90][c.guide.stay];d.detailKm=km??null
   d.returnTime=Number.isFinite(km)?T.clock(T.now()+G.mins(km,p.mode)*2+d.detailStay+15):'先选择出发地'
   d.move=G.choices[2][2][c.guide.move]
  }
  if(v==='trip'){
   const priced=p.stops.map(a=>A.enriched(k,a))
   d.unpriced=priced.filter(a=>a.fee==null).length
   d.withFees=(Number(d.summary.total)+priced.reduce((n,a)=>n+(a.fee||0),0)).toFixed(2)
   d.over=Number(p.cost[6])>0&&Number(d.withFees)>Number(p.cost[6])
   d.route=T.itinerary(p,routines);d.saved=k.plans.map(a=>({name:a.stops[0].name,span:spans[a.span],total:(Number(T.money(a).total)+a.stops.reduce((sum,q)=>sum+(A.enriched(k,q).fee||0),0)).toFixed(2)}))
   d.single=!!s.realPlan;d.options=['独自带娃','双人同行','三代同行']
  }
  if(v==='money')d.budget=T.budgetFields
  if(v==='pack'){
   d.pack=T.packing({...p,extra:[...p.extra,...(k.must||[]),...[[],[4,8,9],[10,11],[19],[14,15],[16,17]][p.scene||0]]},routines);d.prepared=d.pack.filter(a=>a.done).length
   d.extra=T.supplies.map((label,id)=>({label,id,on:p.extra.includes(id),must:(k.must||[]).includes(id)}))
  }
  d.packCheck=x.packCheck||'';d.badge=x.badge||null;d.unlocked=x.unlocked||'';d.stays=['20 分钟','40 分钟','60 分钟','90 分钟','120 分钟']
  const next={kids:['routine','passport'],routine:['matches','trip','easy'],weekly:['passport','trip','map'],matches:['routine','map'],game:['passport'],passport:['tracks','library'],wish:['map','trip'],tracks:['map','wish','passport'],pack:['trip','money'],trip:['wish','routine'],weather:['pack'],library:['easy'],easy:['library'],help:['map'],map:['wish','trip']}
  d.links=(next[v]||[]).map(v=>({v,title:titles[v]}))
  this.setData(d)
 },
 marker(e){
  const id=Number(e.detail?.markerId??e.markerId)
  const row=this.rows?.[id]
  if(!Number.isInteger(id)||!row)return
  this.x.mark=id
  this.x.focusKey=T.key(row)
  this.paint()
 },
 regionChanged(e){
  const detail=e.detail||{}
  if((detail.type||e.type)!=='end'||(detail.causedBy||e.causedBy)!=='drag')return
  // A second tap on the same marker must also recenter after a manual pan.
  const rows=this.rows
  const sync=q=>{
   if(!this.closed&&this.rows===rows&&Number.isFinite(q.latitude)&&Number.isFinite(q.longitude))
    this.setData({mapCenter:{lat:q.latitude,lng:q.longitude}})
  }
  if(detail.centerLocation)sync(detail.centerLocation)
  else wx.createMapContext('places',this).getCenterLocation({success:sync})
 },
 changePoint(point){
  const x=this.x
  x.point=point;x.only=false;x.radius=0
  if(x.replace==null){this.base=root.toolsOrigin=point;this.rain=root.toolRain=undefined}
  return this.query(x.v==='weather')
 },
 async act(e){
  const {a,v,key,n}=e.currentTarget.dataset,i=Number(n),val=e.detail?.value,j=Number(val)
  const k=this.k,p=k.plan,x=this.x,c=k.children[k.active],r=c.routine
  const point=x.p||x.point
  if(a==='fold'){x.fold=!x.fold;return this.paint()}
  if(a==='challenge'){c.challenges=toggle(c.challenges||[],C.today());return this.store()}
  if(a==='match'||a==='weekPlace'||a==='long')return this.open('detail',{p:a==='match'?this.matched[i]:a==='long'?this.data.history.long:this.weekend[i]})
  if(a==='quick'){
   const q=this.matched[i]
   if(!q||p.stops.length&&!await ask('用当前空档安排一次短途游，替换草稿？'))return
   p.time=this.data.match.w.from;p.span=0;p.stops=[{...T.place(q),stay:q.stay}];p.packed=[];delete p.backup
   this.store();return this.open('trip')
  }
  if(a==='search'||a==='fit'){
   if(a==='search')x.term=val.trim()
   else x.fit=j
   x.mark=0;x.focusKey=null
   if(x.fit===4&&x.point){
    try{x.facilities=await this.lookup(x.point,0,0)}
    catch(e){x.fit=0;toast('设施查询失败，请重试')}
   }
   return this.paint()
  }
  if(a==='height'){
   if(!/^\d{0,3}$/.test(val)||j>220)return toast('身高请输入 1–220 的整数')
   c.height=j;return this.store()
  }
  if(a==='rule'){
   k.settings=k.settings||[]
   const id=T.key(x.p)
   let setting=k.settings.find(q=>T.key(q)===id)
   if(!setting){setting=T.place(x.p);k.settings.push(setting)}
   if(!['solo','stroller','minAge','minHeight','fee'].includes(key))return
   if(val==='')delete setting[key]
   else if(!Number.isInteger(j)||j<0||j>({minAge:216,minHeight:220,fee:100000,solo:2,stroller:2})[key])return toast('请核对输入范围')
   else setting[key]=j
   return this.store()
  }
  if(a==='ease'||a==='fine'){x[a]=j;if(a==='fine')x.filters[0]=0;return this.paint()}
  if(a==='nextGame'){
   const skip=[...(x.seen||[]),x.id,...c.games.filter(g=>g.date===C.today()).map(g=>g.id)]
   const next=x.options?K.games[x.options.find(id=>!skip.includes(id))]:A.nextGame(this.data.c,skip)
   if(!next)return toast('今天的适龄推荐已看完')
   clearInterval(this.tick);x.seen=[...(x.seen||[]),x.id];x.id=next.id;x.running=false;delete x.remaining;return this.paint()
  }
  if(a==='timer'){
   clearInterval(this.tick)
   if(x.running){x.running=false;return this.paint()}
   x.running=true
   const end=Date.now()+(this.data.remaining||this.data.game.minutes*60)*1000
   this.tick=setInterval(()=>{
    x.remaining=Math.max(0,Math.ceil((end-Date.now())/1000))
    if(!x.remaining){clearInterval(this.tick);x.running=false;toast('时间到，记得休息')}
    this.setData({remaining:x.remaining,running:x.running})
   },500)
   return this.paint()
  }
  if(a==='badge'){x.badge=this.data.book.awards[i];return this.paint()}
  if(a==='scene'){
   p.scene=j;p.extra=(k.templates?.[j]||k.extras).slice();p.packed=[];x.packCheck='';return this.store()
  }
  if(a==='must'){x.packCheck='';k.must=toggle(k.must||[],i);return this.store()}
  if(a==='checkPack'){
   const missing=this.data.pack.filter(q=>!q.done)
   x.packCheck=missing.length?'还缺 '+missing.map(q=>q.label).join('、'):'全部备齐，可以出发了'
   return this.paint()
  }
  if(a==='energy'||a==='limit'){p[a]=a==='energy'?j:times[j];return this.store()}
  if(a==='backupAll')return this.backupAll()
  if(a==='swap'&&p.backup?.length){
   const old=p.stops;p.stops=p.backup;p.backup=old;p.rain=!p.rain;p.rainSet=true;p.packed=[];return this.store()
  }
  if(a==='sync')return sync.sync('enable')
  if(a==='stopSync'){if(await ask('关闭本机自动同步？保留已有云端和本机资料。'))sync.stop();return}
  if(a==='local'||a==='cloud'){if(await ask('用选中的整份探索资料覆盖另一份？此操作无法撤销。'))return sync.sync(a);return}
  if(a==='back')return this.back()
  if(a==='open'){const idx=this.stack.map(z=>z.v).lastIndexOf(v);if(idx>=0){this.stack.length=idx+1;return this.back()}return this.open(v)}
  if(a==='primary'){s.editBaby=true;return wx.switchTab({url:'/pages/saved'})}
  if(a==='locate'&&!wx.getFuzzyLocation)return toast('当前版本请手选城市')
  if(a==='locate')return wx.getFuzzyLocation({type:'gcj02',success:q=>{if(x===this.x)this.changePoint({name:'当前位置',lat:q.latitude,lng:q.longitude})},fail:()=>toast('定位不可用，请手选城市')})
  if(a==='city')return this.changePoint(city(j))
  if(a==='center')return wx.createMapContext('places',this).getCenterLocation({success:q=>{if(x===this.x)this.changePoint({name:'地图中心',lat:q.latitude,lng:q.longitude})},fail:()=>toast('请稍后再试')})
  if(a==='query')return this.query(['weather','detail'].includes(x.v))
  if(a==='kind'){x.kind=i;return x.point?this.query():this.paint()}
  if(a==='nearby')return this.open(v,{point,kind:i||0,replace:x.replace,original:x.original})
  if(a==='only'||a==='list'){x[a]=!x[a];if(a==='only'){x.mark=0;x.focusKey=null}return this.paint()}
  if(a==='filter'||a==='radius'){
   x[a]=Number.isInteger(i)?i:j;x.mark=0;x.focusKey=null
   if(x.v==='tracks')x.point=trackRows(c,k)[x.filter][0]||this.base
   return this.paint()
  }
  if(a==='detail')return this.open('detail',{p:this.rows[Number.isInteger(i)?i:x.mark],replace:x.replace,original:x.original})
  if(a==='single'&&s.realPlan)return this.open('detail',{p:s.realPlan})
  if(a==='stop')return this.open('detail',{p:p.stops[i]})
  if(a==='navigate'){
   const q=x.p||this.rows[Number.isInteger(i)?i:x.mark]
   return wx.openLocation({latitude:q.lat,longitude:q.lng,name:q.name,address:q.address,fail:()=>toast('无法打开地图')})
  }
  if(['done','visit'].includes(a))x.before=K.passport(this.data.c).awards
  if(a==='wish'||a==='visit'){
   const arr=a==='wish'?k.wishes:c.visited
   const at=arr.findIndex(q=>T.key(q)===T.key(x.p))
   if(at>=0)arr.splice(at,1)
   if((a==='wish'&&val!=null)||(a==='visit'&&at<0))arr.unshift({...T.place(x.p),label:a==='wish'?j:0,date:C.today()})
  }
  if(['up','drop','stay','add'].includes(a))delete p.backup
  if(a==='add'){
   if(has(p.stops,x.p))return this.open('trip')
   if(x.replace==null&&p.stops.length>=8)return toast('最多安排八站')
   const q={...T.place(x.p),km:this.base?T.distance(x.p,this.base):undefined,stay:[40,20,40,60,90][this.data.c.guide.stay]}
   if(x.replace!=null){
    if(!p.stops[x.replace]||T.key(p.stops[x.replace])!==x.original)return toast('原行程已变更')
    p.stops[x.replace]=q
   }else p.stops.push(q)
   this.store()
   const idx=this.stack.map(z=>z.v).lastIndexOf('trip')
   if(idx>=0){this.stack.length=idx+1;return this.back()}
   return this.open('trip')
  }
  if(a==='newKid'){
   if(k.children.length>=6)return toast('最多六位宝宝')
   const b=K.kid();b.guide.alias=k.children.length;b.guide.face=k.children.length%5
   k.active=k.children.push(b)-1;p.kids=k.children.filter(b=>b.selected).length
  }
  if(a==='kid'){k.active=Number.isInteger(i)?i:j;if(x.v==='library')x.filters[0]=K.ageBand(personalize(k)[k.active].baby);if(x.v==='tracks'&&!x.filter){x.point=k.children[k.active].visited[0]||this.base;x.mark=0}}
  if(a==='deleteKid'&&k.active&&await ask('删除当前宝宝的本机档案、作息、足迹和玩法进度？')){
   k.plans.forEach(a=>a.party?.splice(k.active,1));k.children.splice(k.active,1);k.active=0
   if(!k.children.some(b=>b.selected))k.children[0].selected=true
   p.kids=k.children.filter(b=>b.selected).length
  }
  if(a==='select'){
   const target=k.children[i]
   if(target.selected&&k.children.filter(b=>b.selected).length===1)return toast('至少选择一位宝宝')
   target.selected=!target.selected;p.kids=k.children.filter(b=>b.selected).length
  }
  if(k.active){
   const b=c.baby
   if(a==='name')c.guide.name=String(val).trim().slice(0,8)
   if(a==='field')c.guide[key]=j
   if(a==='birth'||a==='premature'||a==='weeks'){
    const [week,day]=a==='weeks'?val.map(Number):C.calculate(b).selection
    if(a==='birth')b.birth=val
    if(a==='premature')b.premature=!b.premature
    b.due=b.birth&&b.premature&&(a==='weeks'||b.due)?new Date(Date.parse(b.birth)+(280-(week+20)*7-day)*86400000).toISOString().slice(0,10):''
   }
  }
  if(a==='time'||a==='clearTime'){
   const t=r.times.slice();t[i]=a==='time'?val:''
   const slots=t.filter(Boolean)
   if(slots.some((z,h)=>h&&z<=slots[h-1]))return toast('请按从早到晚的顺序设置')
   r.times=t
  }
  if(a==='ride')r.ride=j
  if(a==='stroller')r.stroller=!r.stroller
  if(a==='gameFilter'){if(i===0)x.fine=0;x.filters[i]=j;return this.paint()}
  if(a==='reset'){x.ease=0;x.fine=0;x.filters.fill(0);x.only=false;return this.paint()}
  if(a==='game')return this.open('game',{id:i,options:this.data.games.map(g=>g.id)})
  if(a==='like')k.likes=toggle(k.likes,x.id)
  if(a==='done'){
   if(this.data.done)c.games=c.games.filter(g=>g.id!==x.id||g.date!==C.today())
   else c.games.unshift({id:x.id,date:C.today()})
  }
  if(a==='span'||a==='mode')p[a]=j
  if(a==='start')p.time=val
  if(a==='group'){p.adults=[1,2,4][j];p.solo=j===0}
  if(a==='adults'||a==='kids'){p[a]=j+1;p.solo=p.adults===1}
  if(a==='rain')p.rainSet=true
  if(a==='rain'||a==='nap')p[a]=!p[a]
  if(a==='auto'||a==='weekPlan'){
   if(a==='weekPlan'&&this.weekend.length)this.pool=unique([...this.weekend,...this.pool])
   if((!this.pool.length||p.rain&&!this.pool.some(A.indoor))&&this.base){
    try{this.pool=unique([...(await this.lookup(this.base,p.rain?3:0)),...this.pool])}catch(e){toast('搜索失败，将尝试使用收藏')}
   }
   const party=personalize(k).filter(b=>b.selected)
   const pool=unique([...k.wishes,...this.pool,...s.bookmarks,...p.stops,...(s.realPlan?[s.realPlan]:[])]).map(q=>({...q,km:this.base?T.distance(this.base,q):q.km}))
   const candidates=pool.map(q=>A.enriched(k,q)).filter(q=>A.allowed(q,party)&&q.label!==6).map(q=>({...q,rank:A.score(q,party,p.solo)+(a==='weekPlan'&&has(this.weekend,q)?20:0)}))
   const stops=T.rank(candidates,p,k.children.filter(b=>b.selected).map(b=>b.routine))
   if(!stops.length)return toast('暂无合适地点，请先搜索或放宽车程限制')
   if(p.stops.length&&!await ask('按距离重新生成路线，替换当前各站？'))return
   p.stops=stops;delete p.backup;p.packed=[]
   if(a==='weekPlan'){this.store();return this.open('trip')}
   if(stops.some(q=>!A.indoor(q))){this.store();return this.backupAll()}
  }
  if(a==='backup')return this.open('map',{point:p.stops[i],kind:3,replace:i,original:T.key(p.stops[i])})
  if(a==='up'&&i)p.stops.splice(i-1,0,p.stops.splice(i,1)[0])
  if(a==='drop')p.stops.splice(i,1)
  if(a==='stay')p.stops[i].stay=[20,40,60,90,120][j]
  if(a==='save'){
   if(!p.stops.length)return toast('请先添加地点')
   if(k.plans.length>=12)return toast('最多保存十二条，请先移除旧方案')
   k.plans.unshift({...clone(p),party:k.children.map(b=>b.selected)});toast('方案已保存到本机')
  }
  if(a==='resume'&&await ask('用这个方案替换当前草稿？')){
   k.plan=clone(k.plans[i])
   if(k.plan.party?.some((selected,index)=>selected&&k.children[index]))k.children.forEach((child,index)=>{child.selected=!!k.plan.party[index]})
  }
  if(a==='remove'&&await ask('删除这个已保存方案？'))k.plans.splice(i,1)
  if(a==='new'&&await ask('清空当前草稿？已保存方案会保留。')){
   k.plan=T.draft();k.plan.extra=k.extras.slice();k.plan.kids=k.children.filter(b=>b.selected).length
  }
  if(a==='cost'){
   if(!/^\d{0,6}(\.\d{0,2})?$/.test(val)||val==='.'){this.setData({['plan.cost['+i+']']:p.cost[i]});return toast('最多六位整数、两位小数')}
   p.cost[i]=val
  }
  if(['packed','extra','rain','unpack'].includes(a))x.packCheck=''
  if(a==='packed'||a==='extra')p[a]=toggle(p[a],i)
  if(a==='template'){k.templates=k.templates||Array.from({length:6},()=>[]);k.templates[p.scene||0]=p.extra.slice();if(!p.scene)k.extras=p.extra.slice();toast('已保存当前场景模板')}
  if(a==='unpack')p.packed=[]
  if(['done','visit'].includes(a)){
   const got=K.passport(personalize(k)[k.active]).awards.find((b,i)=>b.done&&!x.before[i].done)
   x.unlocked=got?.title||''
  }
  this.store()
 }
})
