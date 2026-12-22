const {ages}=require('./age')
const {day,clock,types}=require('./model')
const labelOf=kind=>(types.find(t=>t.id===kind)||{label:kind}).label
function fresh(){return {covers:{},trash:[]}}
function ensure(v){
  if(!v||typeof v!=='object'||Array.isArray(v))return fresh()
  if(!v.covers||typeof v.covers!=='object'||Array.isArray(v.covers))v.covers={}
  if(!Array.isArray(v.trash))v.trash=[]
  return v
}
// 可作封面的图片来自已经保存的家庭媒体（纪念册照片与第一次附带照片），只引用不重复存储。
function images(space){
  const out=[],seen=new Set()
  const add=(m,title,source)=>{
    if(!m||m.type!=='image'||!m.ref||seen.has(m.ref+'|'+m.size))return
    seen.add(m.ref+'|'+m.size)
    out.push({type:'image',size:m.size,ref:m.ref,title:title||'',source:source||''})
  }
  for(const m of space.media||[])add(m,m.title,'纪念册')
  for(const f of space.firsts||[])if(f&&f.media)add(f.media,f.title,'第一次')
  return out
}
function setCover(cal,date,asset){
  ensure(cal)
  if(!/^\d{4}-\d{2}-\d{2}$/.test(date)||!asset||asset.type!=='image'||typeof asset.ref!=='string')return false
  cal.covers[date]={type:'image',size:asset.size,ref:asset.ref}
  return true
}
function removeCover(cal,date,now){
  ensure(cal)
  if(!cal.covers[date])return false
  cal.trash.unshift({date,cover:cal.covers[date],removedAt:now||Date.now()})
  if(cal.trash.length>50)cal.trash.length=50
  delete cal.covers[date]
  return true
}
function restoreCover(cal,index){
  ensure(cal)
  const t=cal.trash[index]
  if(!t)return false
  if(!cal.covers[t.date])cal.covers[t.date]=t.cover
  cal.trash.splice(index,1)
  return true
}
function ageAt(baby,date){
  if(!baby||!baby.birthday)return null
  try{return ages(baby.birthday,baby.earlyDays,date)}catch(e){return null}
}
// 某一天的全部记录：统一记录（含留言）、第一次、纪念册媒体、成长日志、睡眠；每项带事件当天的双月龄。
function eventsOn(s,date){
  const space=s.space||{}
  const out=[]
  const push=(kind,title,text,time,by,extra)=>{
    const d=time?day(time):date
    const age=ageAt(s.baby,d)
    out.push({kind,title,text,time:time||0,stamp:time?clock(time):'',by:by||'',age,day:d,...(extra||{})})
  }
  const recs=[...s.records||[],...(s.history||[])].filter(r=>r&&day(r.time)===date&&!r.hidden)
  const seen=new Set()
  for(const r of recs){
    const k=r.author+'|'+r.id
    if(seen.has(k))continue
    seen.add(k)
    push(r.kind,labelOf(r.kind),r.value,r.time,r.by)
  }
  for(const f of space.firsts||[])if(f&&f.date===date)push('first','第一次 · '+f.title,f.note||'',f.createdAt||null,f.by,{media:f.media||null})
  for(const m of space.media||[])if(m&&m.day===date)push('media',m.title||'纪念册媒体',m.type==='video'?'视频':'照片',m.createdAt||null,m.by,{media:m})
  for(const l of space.logs||[])if(l&&l.day===date)push('log',l.kind,l.text,l.time,l.by)
  const sl=space.sleep
  if(sl&&Array.isArray(sl.sessions))for(const se of sl.sessions){
    if(se&&(day(se.start)===date||day(se.end)===date)){
      const night=day(se.start)!==day(se.end)||((se.start+28800000)%86400000<6*3600000)
      push('sleep',night?'夜间睡眠':'睡眠',clock(se.start)+' → '+(day(se.start)===day(se.end)?'':day(se.end).slice(5)+' ')+clock(se.end)+' · '+se.byName+(se.endedByName?' → '+se.endedByName:''),se.start,se.byName)
    }
  }
  out.sort((a,b)=>(a.time||0)-(b.time||0))
  return out
}
function addMonth(month,delta){
  const [y,m]=month.split('-').map(Number)
  const d=new Date(Date.UTC(y,m-1+delta,1))
  return d.toISOString().slice(0,7)
}
function daysInMonth(month){
  const [y,m]=month.split('-').map(Number)
  const n=new Date(Date.UTC(y,m,0)).getUTCDate()
  return Array.from({length:n},(_,i)=>month+'-'+String(i+1).padStart(2,'0'))
}
// 按月汇总：只列有封面或有事件的日子；空白日期不虚构数据。
function monthDays(s,cal,month){
  ensure(cal)
  return daysInMonth(month).map(date=>{
    const events=eventsOn(s,date)
    return {date,cover:cal.covers[date]||null,events,count:events.length}
  }).filter(d=>d.cover||d.count>0)
}
function exportMonth(s,cal,month){
  ensure(cal)
  const days=monthDays(s,cal,month).map(d=>({date:d.date,age:ageAt(s.baby,d.date),cover:d.cover?{type:'image',size:d.cover.size,ref:d.cover.ref,note:'仅引用封面图片，不含原件字节'}:null,
    events:d.events.map(e=>({kind:e.kind,title:e.title,text:e.text,stamp:e.stamp,by:e.by,age:e.age}))}))
  return {app:'morning-baby',kind:'calendar-month',month,exportedAt:new Date().toISOString(),note:'成长日历按月导出：含事件文字与封面引用，不含照片/视频原件与未来信件正文/录音；空白日期不出现。',days}
}
module.exports={fresh,ensure,images,setCover,removeCover,restoreCover,ageAt,eventsOn,addMonth,daysInMonth,monthDays,exportMonth}
