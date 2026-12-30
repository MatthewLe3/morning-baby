const {mins}=require('./guide')
const {weather}=require('./explore')
const kinds=['公园','海洋馆','动物园','儿童图书馆','亲子农场','儿童乐园','亲子餐厅','博物馆']
const facilities=['母婴室','公共厕所','商场','停车场','便利店','餐厅','地铁站']
const labels=['想去','周末去','雨天备用','免费候选','短途','周边游','长大再去','想再去']
const clock=n=>(n>=1440?'次日 ':'')+String(Math.floor(n/60)%24).padStart(2,'0')+':'+String(n%60).padStart(2,'0')
const minute=t=>Number(t.slice(0,2))*60+Number(t.slice(3,5))
const now=()=>minute(new Date(Date.now()+28800000).toISOString().slice(11,16))
const key=p=>[p.lat,p.lng,p.name].join('|')
function distance(a,b){
 const k=Math.PI/180
 return Math.round(127420*Math.asin(Math.min(1,Math.sqrt(Math.sin((a.lat-b.lat)*k/2)**2+Math.cos(a.lat*k)*Math.cos(b.lat*k)*Math.sin((a.lng-b.lng)*k/2)**2))))/10
}
function place(p){
 const {name,city,address,lat,lng,kind=-1,km,category,district}=p
 return {name,city,address,lat,lng,kind,km,category,district}
}
const routineFields=['起床','上午小睡','午餐','午睡','晚餐','睡觉']
const budgetFields=['成人票单价','儿童票单价','交通','停车','餐饮','其他','预算上限']
const counts=['1','2','3','4','5','6']
const ride=['不限','15 分钟','30 分钟','45 分钟','60 分钟','90 分钟','120 分钟']
const defaults=()=>({times:['07:00','','11:30','12:30','18:00','20:30'],ride:2,stroller:true})
function windowAt(routines,t=now()){
 const wake=Math.max(...routines.map(r=>minute(r.times[0]||'00:00')))
 const start=Math.max(wake,t)
 const next=routines.flatMap(r=>r.times.map((x,i)=>x&&i?{time:minute(x),label:routineFields[i]}:null)).filter(x=>x&&x.time>start).sort((a,b)=>a.time-b.time)[0]
 const rideMax=Math.min(...routines.map(r=>[720,15,30,45,60,90,120][r.ride]))
 const end=next?next.time-10:start
 const usable=Math.max(0,end-start)
 const travel=Math.min(rideMax,Math.max(0,Math.floor((usable-35)/2)))
 return {from:clock(start),to:clock(Math.max(start,end)),next:next?clock(next.time)+' '+next.label:'今天没有后续安排',usable,travel,rideMax,tip:travel>=5?'单程控制在 '+travel+' 分钟内':'时间较短，试试家中小游戏'}
}
function forecast(data){
 const hours=(data.hours||[]).map(h=>{
  const ok=[h.temp,h.feel,h.rain,h.uv,h.wind,h.code].every(Number.isFinite)
  const score=ok?Math.max(0,Math.round(100-h.rain*.45-Math.max(0,Math.abs(h.feel-22)-5)*3-Math.max(0,h.wind-12)-Math.max(0,h.uv-3)*5-(h.code>=95?55:0))):null
  return {...h,label:h.at.slice(11,16),text:weather(h)?.text||'暂无',score}
 })
 const days=(data.days||[]).map(d=>({...d,label:d.date.slice(5),text:weather({code:d.code,temp:d.high,at:d.date})?.text.split(' · ')[0]||'暂无'}))
 const best=hours.filter(h=>h.score>=55&&h.at>=data.at&&h.label>='08:00'&&h.label<'18:00'&&h.at.slice(0,10)===data.at.slice(0,10)).sort((a,b)=>b.score-a.score)[0]
 let end=best?minute(best.label)+60:0
 if(best)for(const h of hours)if(h.at.slice(0,10)===best.at.slice(0,10)&&minute(h.label)===end&&h.score>=55&&end<1080)end+=60
 return {hours,days,best:best?'推荐 '+best.label+' – '+clock(end):'今天优先考虑室内备选',current:hours[0]||{}}
}
function money(plan){
 const b=plan.cost.map(v=>Math.round(Number(v||0)*100))
 const total=b[0]*plan.adults+b[1]*plan.kids+b.slice(2,6).reduce((a,b)=>a+b,0)
 return {total:(total/100).toFixed(2),average:(total/(plan.adults+plan.kids)/100).toFixed(2),balance:b[6]?(total>b[6]?'超出 ':'剩余 ')+(Math.abs(b[6]-total)/100).toFixed(2)+' 元':'未设预算上限'}
}
function draft(){return {stops:[],time:'09:00',span:0,mode:0,adults:2,kids:1,cost:Array(7).fill(''),packed:[],extra:[],rain:false,solo:false,nap:true,travel:30}}
const supplies=['纸尿裤与湿巾','换洗衣物','水与日常餐食','证件、预约凭证','防晒用品','备用电源','宝宝熟悉的玩具','清洁袋','野餐垫','小毛巾','围兜与餐具','便携餐椅','推车','背带','雨具','防水收纳袋','睡衣与洗漱包','安抚物','轻便背包','车内备用物品']
function packing(p,routines){
 const items=[0,1,2,3,7,...p.extra]
 if(p.stops.some(v=>[0,2,4].includes(v.kind)))items.push(4,8,9)
 if(p.stops.some(v=>v.kind===6))items.push(10)
 if(p.rain)items.push(14,15)
 if(routines.some(r=>r.infant))items.push(10,17)
 if(p.nap&&routines.some(r=>r.times[1]||r.times[3]))items.push(17)
 if(p.solo)items.push(18)
 if(p.mode===3)items.push(19)
 if(p.span===2)items.push(16,17)
 if(routines.some(r=>r.stroller))items.push(12)
 return [...new Set(items)].map(id=>({id,label:supplies[id],done:p.packed.includes(id)}))
}
function itinerary(plan,routines){
 const stops=plan.stops
 const rows=[],warnings=[]
 if(!stops.length)return {rows,warnings,finish:'待选地点'}
 if(plan.span===2&&stops.length<2)warnings.push('两日行程还需再添加一站')
 const split=plan.span===2?Math.ceil(stops.length/2):stops.length
 const outbound=Number.isFinite(stops[0].km)?mins(stops[0].km,plan.mode):plan.travel
 let t=minute(plan.time),day=1
 const push=(name,hint)=>rows.push({at:clock(t),day,name,hint})
 let meals=new Set()
 const allowed=windowAt(routines,t).rideMax
 for(let i=0;i<stops.length;i++){
  const p=stops[i]
  if(i===split){if(t-minute(plan.time)>660)warnings.push('首日时长超过 11 小时');push('当天结束','住宿和转场需自行确认');day++;meals=new Set();t=minute(plan.time)}
  const leg=i===0?outbound:mins(distance(stops[i-1],p),plan.mode)
  if(leg>allowed)warnings.push('前往'+p.name+'的单程超过宝宝偏好')
  if(leg>720)warnings.push('路程过长，请调整出行方式或地点')
  const stay=p.stay||40
  const breaks=routines.flatMap(r=>[r.times[2],r.times[4]]).filter(Boolean).map(minute).sort((a,b)=>a-b)
  for(const meal of breaks)if(!meals.has(meal)&&t<=meal+15&&t+leg+stay+15>meal){
   meals.add(meal)
   if(p.kind!==6){push('用餐与补水','建议就近休息 30 分钟');t+=30}
  }
  if(plan.nap){
   const naps=routines.flatMap(r=>[r.times[1],r.times[3]]).filter(Boolean).map(minute).sort((a,b)=>a-b)
   for(const nap of naps)if(t<nap+60&&t+leg+stay>nap){push('留出小睡时间','按作息预留至 '+clock(nap+60));t=nap+60}
  }
  push(i?'前往下一站':'准备出发','约 '+leg+' 分钟');t+=leg
  push(p.name,'游玩 '+stay+' 分钟 · 休息 15 分钟');t+=stay+15
  if(t>=1440)warnings.push('当天时间过长，建议减少地点')
 }
 const last=stops[stops.length-1]
 const back=Number.isFinite(last.km)?mins(last.km,plan.mode):plan.travel
 if(back>allowed)warnings.push('返程超过单程偏好')
 push('返程','约 '+back+' 分钟');t+=back
 if(t-minute(plan.time)>(plan.span===0?300:660))warnings.push('预计超出所选时长')
 for(const r of routines)if(r.times[5]&&t>minute(r.times[5]))warnings.push('晚于宝宝就寝时间')
 const elapsed=t-minute(plan.time)
 if(plan.limit&&elapsed>plan.limit)warnings.push('超出可用时间')
 return {rows,elapsed,warnings:[...new Set(warnings)],finish:(day===2?'第二天 ':'')+clock(t)}
}
function rank(pool,plan,routines,avoid=[]){
 const seen=new Set(avoid.map(key)),out=[]
 const limit=Math.max(plan.span===2?2:1,[2,3,5][plan.span]+(plan.energy===1?-1:plan.energy===2?1:0))
 const cap=Number(plan.cost[6]),fixed=Number(money(plan).total)
 let spent=fixed
 let prev
 const max=windowAt(routines).rideMax
 while(out.length<limit){
  const candidates=pool.filter(p=>!seen.has(key(p))&&(!plan.rain||[1,3,5,6,7].includes(p.kind)))
  const cost=p=>prev?mins(distance(prev,p),plan.mode):Number.isFinite(p.km)?mins(p.km,plan.mode):plan.travel
  const fee=q=>Number(q.fee||0)
  const fit=candidates.filter(p=>cost(p)<=max&&(!cap||spent+fee(p)<=Math.max(cap,fixed))&&(!plan.solo||p.solo!==2))
   .sort((a,b)=>cost(a)-cost(b)+(b.rank||0)-(a.rank||0)+(cap?((a.fee==null?10:0)-(b.fee==null?10:0)):0))
  if(!fit.length)break
  const v=fit[0];seen.add(key(v))
  const stop={...place(v),stay:plan.energy===1?20:plan.energy===2?60:v.stay||40}
  if(plan.limit&&itinerary({...plan,stops:[...out,stop]},routines).elapsed>plan.limit)continue
  spent+=fee(v);prev=v;out.push(stop)
 }
 return out
}
module.exports={kinds,facilities,labels,clock,minute,now,key,distance,place,routineFields,budgetFields,counts,ride,defaults,windowAt,forecast,money,draft,supplies,packing,itinerary,rank}
