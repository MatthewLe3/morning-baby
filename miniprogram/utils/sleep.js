const {check,day,clock}=require('./model')
// 睡眠按「起止时刻」保存：同一宝宝同一时刻只有一段进行中的睡眠；跨天按北京时间自然日拆分统计。
const DAY=86400000
const TZ=8*3600000
function fresh(){return {active:null,sessions:[]}}
function ensure(v){
  if(!v||typeof v!=='object'||Array.isArray(v))return fresh()
  if(!v.active||typeof v.active!=='object')v.active=null
  if(!Array.isArray(v.sessions))v.sessions=[]
  if(v.active&&!Array.isArray(v.active.wakes))v.active.wakes=[]
  return v
}
function nowId(now){return 'sl-'+now.toString(36)+'-'+Math.random().toString(36).slice(2,6)}
function start(v,who,at){
  ensure(v)
  check(who&&who.id&&who.role!=='viewer','当前为只读成员')
  check(!v.active,'已有一段进行中的睡眠，请先醒来或修正时间')
  check(typeof at==='number'&&Number.isFinite(at),'请检查入睡时间')
  check(at<=Date.now()+60000,'入睡时间不能晚于现在')
  check(at>=Date.now()-62*DAY,'只能补记近 62 天内的睡眠')
  v.active={id:nowId(at),start:at,by:who.id,byName:who.name,wakes:[]}
  return v
}
function wake(v,who,at){
  ensure(v)
  check(who&&who.id&&who.role!=='viewer','当前为只读成员')
  check(v.active,'当前没有进行中的睡眠')
  check(typeof at==='number'&&Number.isFinite(at),'请检查醒来时间')
  check(at>=v.active.start,'醒来时间不能早于入睡时间')
  check(at<=Date.now()+60000,'醒来时间不能晚于现在')
  const s={id:v.active.id,start:v.active.start,end:at,by:v.active.by,byName:v.active.byName,endedBy:who.id,endedByName:who.name,wakes:v.active.wakes||[],note:''}
  v.sessions.unshift(s)
  if(v.sessions.length>500)v.sessions.length=500
  v.active=null
  return s
}
function addWake(v,who,at,note,text){
  ensure(v)
  check(who&&who.id&&who.role!=='viewer','当前为只读成员')
  check(v.active,'当前没有进行中的睡眠')
  check(typeof at==='number'&&Number.isFinite(at)&&at>=v.active.start&&at<=Date.now()+60000,'请检查夜醒时间')
  check(!String(text||'').trim(),'夜醒只需选择时间，补充说明请填写备注')
  const cleanNote=String(note||'').trim().slice(0,80)
  v.active.wakes=(v.active.wakes||[]).concat({at,by:who.id,byName:who.name,note:cleanNote})
  return v
}
// 补记一段已结束的睡眠：不得与已有睡眠（含进行中）重叠，避免后续统计重复。
function backfill(v,who,start,end,now){
  ensure(v)
  check(who&&who.id&&who.role!=='viewer','当前为只读成员')
  check(typeof start==='number'&&Number.isFinite(start)&&typeof end==='number'&&Number.isFinite(end),'请检查起止时间')
  check(end>start,'醒来时间必须晚于入睡时间')
  check(start>=now-62*DAY,'只能补记近 62 天内的睡眠')
  check(end<=now+60000,'醒来时间不能晚于现在')
  const spansNow=[...v.sessions.map(x=>[x.start,x.end]),...(v.active?[[v.active.start,Math.max(now,v.active.start)]]:[])]
  check(!spansNow.some(([a,b])=>start<b&&end>a),'与已有睡眠时间重叠，请先修正或结束当前睡眠')
  const item={id:'sl-'+Math.round(start).toString(36)+'-'+Math.random().toString(36).slice(2,6),start,end,by:who.id,byName:who.name,endedBy:who.id,endedByName:who.name,wakes:[],note:''}
  v.sessions.unshift(item)
  if(v.sessions.length>500)v.sessions.length=500
  return item
}
// 修正时间：进行中的睡眠可改入睡时刻；已结束可改起止时刻。保留修改历史。
function correct(v,who,cmd,now){
  ensure(v)
  check(who&&who.id&&who.role!=='viewer','当前为只读成员')
  const isActive=v.active&&v.active.id===cmd.id
  const target=isActive?v.active:v.sessions.find(x=>x.id===cmd.id)
  check(target,'没有找到这段睡眠')
  const startAt=cmd.start===undefined?target.start:cmd.start
  const endAt=cmd.end===undefined?(isActive?undefined:target.end):cmd.end
  check(typeof startAt==='number'&&Number.isFinite(startAt),'请检查入睡时间')
  check(startAt<=now+60000&&startAt>=now-62*DAY,'只能修正近 62 天内的入睡时间')
  if(endAt!==undefined){
    check(typeof endAt==='number'&&Number.isFinite(endAt),'请检查醒来时间')
    check(endAt>startAt,'醒来时间必须晚于入睡时间')
    check(endAt<=now+60000,'醒来时间不能晚于现在')
  }
  if(startAt===target.start&&(endAt===undefined||endAt===target.end))return target
  target.edits=(Array.isArray(target.edits)?target.edits:[]).concat({by:who.id,byName:who.name,at:now,from:{start:target.start,end:isActive?undefined:target.end},to:{start:startAt,end:endAt}}).slice(-20)
  target.start=startAt
  if(endAt!==undefined)target.end=endAt
  target.editedBy=who.name
  return target
}
function spans(v,now){
  ensure(v)
  const out=v.sessions.map(s=>[s.start,s.end])
  if(v.active)out.push([v.active.start,now])
  return out
}
function minutesOn(v,date,now=Date.now()){
  const dayStart=Date.parse(date+'T00:00:00+08:00'), dayEnd=dayStart+DAY
  let total=0,night=0
  for(const [a,b] of spans(v,now)){
    const lo=Math.max(a,dayStart),hi=Math.min(b,dayEnd)
    if(hi<=lo)continue
    total+=(hi-lo)/60000
    const n1=Math.max(lo,dayStart),n2=Math.min(hi,dayStart+6*3600000)
    if(n2>n1)night+=(n2-n1)/60000
    const n3=Math.max(lo,dayStart+21*3600000),n4=Math.min(hi,dayEnd)
    if(n4>n3)night+=(n4-n3)/60000
  }
  return {total:Math.round(total),night:Math.round(night),day:Math.round(total-night)}
}
function minutesBetween(v,from,to,now=Date.now()){
  let at=Date.parse(from+'T00:00:00+08:00')
  const end=Date.parse(to+'T00:00:00+08:00')
  let total=0,night=0,recordedDays=0
  for(let d=at;d<=end;d+=DAY){
    const m=minutesOn(v,new Date(d+TZ).toISOString().slice(0,10),now)
    total+=m.total;night+=m.night
    if(m.total>0)recordedDays++
  }
  return {total,night,day:total-night,recordedDays}
}
function elapsed(active,now){
  if(!active)return 0
  return Math.max(0,Math.floor((now-active.start)/60000))
}
function fmt(minutes){
  if(!minutes||minutes<=0)return '0 分钟'
  if(minutes<60)return minutes+' 分钟'
  const h=Math.floor(minutes/60),m=minutes%60
  return h+' 小时'+(m?' '+m+' 分钟':'')
}
// 趋势：按家庭日期统计，数据不足 3 天时明确返回 insufficient，不做预测。
function trend(v,dates,now=Date.now()){
  const rows=dates.map(d=>({date:d,...minutesOn(v,d,now)}))
  const recorded=rows.filter(r=>r.total>0)
  return {rows,recordedDays:recorded.length,insufficient:recorded.length<3,
    avg:recorded.length?Math.round(recorded.reduce((a,r)=>a+r.total,0)/recorded.length):0}
}
module.exports={fresh,ensure,start,wake,addWake,backfill,correct,minutesOn,minutesBetween,elapsed,fmt,trend,DAY}
