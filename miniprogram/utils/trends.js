const sleepLib=require('./sleep')
const {day,clock}=require('./model')
const {offset}=require('./food')
function dates(end,n){return Array.from({length:n},(_,i)=>offset(end,-(n-1-i)))}
// 合并当天记录与最近摘要，按 作者|请求号 去重；摘要只作加速，不当作全部历史。
function allRecords(s){
  const out=[],seen=new Set()
  for(const r of [...(s.records||[]),...(s.history||[])]){
    if(!r||r.hidden)continue
    const k=(r.author||'')+'|'+(r.id||((r.time||0)+'|'+r.value))
    if(seen.has(k))continue
    seen.add(k)
    out.push(r)
  }
  return out
}
function sleepRows(space,end,n,now=Date.now()){
  const sl=sleepLib.ensure(JSON.parse(JSON.stringify((space&&space.sleep)||sleepLib.fresh())))
  return dates(end,n).map(d=>{
    const m=sleepLib.minutesOn(sl,d,now)
    return {date:d,value:m.total>0?m.total:null,night:m.total>0?m.night:null}
  })
}
function milkRows(s,end,n){
  const recs=allRecords(s)
  return dates(end,n).map(d=>{
    const rs=recs.filter(r=>r.kind==='milk'&&day(r.time)===d)
    return {date:d,value:rs.length?Math.round(rs.reduce((a,r)=>a+(parseFloat(r.value)||0),0)):null,count:rs.length}
  })
}
function mealRows(s,end,n){
  const recs=allRecords(s)
  return dates(end,n).map(d=>{
    const rs=recs.filter(r=>r.kind==='meal'&&day(r.time)===d)
    const groups=new Set(rs.map(r=>r.group||r.id))
    return {date:d,value:rs.length?groups.size:null,count:rs.length}
  })
}
function numberLogs(space,kind){
  return ((space&&space.logs)||[]).filter(l=>l&&l.kind===kind).map(l=>({day:l.day,value:parseFloat(l.text)})).filter(x=>Number.isFinite(x.value))
}
function growthRows(space,end,n,kind){
  const logs=numberLogs(space,kind)
  return dates(end,n).map(d=>{
    const xs=logs.filter(l=>l.day===d)
    return {date:d,value:xs.length?xs[xs.length-1].value:null}
  })
}
function doneItems(space){return ((space&&space.care&&space.care.done)||[]).filter(x=>x&&x.date)}
function readingRows(s,space,end,n){
  const done=doneItems(space).filter(x=>x.type==='book')
  return dates(end,n).map(d=>{
    const xs=done.filter(x=>x.date===d)
    return {date:d,value:xs.length?xs.length:null}
  })
}
function activityRows(s,space,end,n){
  const recs=allRecords(s).filter(r=>r.kind==='play')
  const done=doneItems(space).filter(x=>['game','toy'].includes(x.type))
  return dates(end,n).map(d=>{
    const groups=new Set(recs.filter(r=>day(r.time)===d).map(r=>r.group||r.id))
    const legacy=done.filter(x=>x.date===d&&!recs.some(r=>day(r.time)===d&&String(r.value).includes(x.title)))
    const n2=groups.size+legacy.length
    return {date:d,value:n2>0?n2:null}
  })
}
function stat(rows,key='value'){
  const vals=rows.map(r=>r[key]).filter(v=>v!==null&&v!==undefined&&Number.isFinite(v))
  return {days:vals.length,avg:vals.length?Math.round(vals.reduce((a,b)=>a+b,0)/vals.length*10)/10:null,total:vals.reduce((a,b)=>a+b,0)}
}
function line(rows,unit='',empty='未记录'){
  return rows.map(r=>r.date.slice(5)+' '+(r.value===null||r.value===undefined?empty:r.value+unit)).join(' · ')
}
function summaryText(rows,unit='',name=''){
  const st=stat(rows)
  return name+'：'+(st.days?'有记录 '+st.days+' 天，日均 '+st.avg+unit:'每天均未记录')+'（未记录不等于 0，不预测）'
}
// 周报：仅依据近 7 天真实记录生成，不虚构空白日期。
function weekly(s,space,end,n=7,now=Date.now()){
  const from=offset(end,-(n-1))
  const sleep=sleepRows(space,end,n,now),milk=milkRows(s,end,n),meal=mealRows(s,end,n),read=readingRows(s,space,end,n),act=activityRows(s,space,end,n)
  const firsts=(space.firsts||[]).filter(f=>f&&f.date>=from&&f.date<=end)
  const wishes=(space.wishes||[]).filter(w=>w&&w.done&&w.done>=from&&w.done<=end)
  const lines=[
    '睡眠：'+line(sleep,' 分钟'),
    '奶量：'+line(milk,' ml'),
    '辅食次数：'+line(meal,' 次'),
    '阅读：'+line(read,' 本'),
    '亲子活动：'+line(act,' 次'),
    summaryText(sleep,' 分钟','睡眠小结'),
    summaryText(milk,' ml','奶量小结'),
    summaryText(meal,' 次','辅食小结'),
    '第一次：'+(firsts.length?firsts.map(f=>f.title+'（'+f.date.slice(5)+'）').join('、'):'未记录'),
    '完成的小事：'+(wishes.length?wishes.map(w=>w.title+'（'+w.done.slice(5)+'）').join('、'):'未记录')
  ]
  return {from,to:end,title:'近 '+n+' 天周报（'+from+' 至 '+end+'）',lines,data:{sleep,milk,meal,read,act}}
}
const SECTIONS={
  sleep:{label:'睡眠',unit:' 分钟',rows:(s,sp,e,n,now)=>sleepRows(sp,e,n,now),name:'睡眠'},
  milk:{label:'奶量',unit:' ml',rows:(s,sp,e,n)=>milkRows(s,e,n),name:'奶量'},
  meal:{label:'辅食',unit:' 次',rows:(s,sp,e,n)=>mealRows(s,e,n),name:'辅食次数'},
  growth:{label:'身高体重',growth:true},
  reading:{label:'阅读',unit:' 本',rows:(s,sp,e,n)=>readingRows(s,sp,e,n),name:'阅读'},
  activity:{label:'活动',unit:' 次',rows:(s,sp,e,n)=>activityRows(s,sp,e,n),name:'亲子活动'},
  firsts:{label:'第一次',rows:(s,sp,e,n,now)=>null,text:(s,sp,e,n)=>{const from=offset(e,-(n-1));const xs=(sp.firsts||[]).filter(f=>f&&f.date>=from&&f.date<=e);return '第一次：'+(xs.length?xs.map(f=>f.title+'（'+f.date.slice(5)+'）').join('、'):'未记录')}},
  wishes:{label:'100 件小事',text:(s,sp,e,n)=>{const from=offset(e,-(n-1));const xs=(sp.wishes||[]).filter(w=>w&&w.done&&w.done>=from&&w.done<=e);return '完成的小事：'+(xs.length?xs.map(w=>w.title+'（'+w.done.slice(5)+'）').join('、'):'未记录')}}
}
const ALL_SECTIONS=['sleep','milk','meal','growth','reading','activity','firsts','wishes']
// 随访摘要：按家人勾选的项目生成可预览、可导出的文本；缺失数据明确写「未记录」。
function followup(s,space,end,selected=ALL_SECTIONS,days=7,now=Date.now()){
  const sel=ALL_SECTIONS.filter(k=>selected.includes(k))
  const lines=['随访摘要 · 近 '+days+' 天（'+offset(end,-(days-1))+' 至 '+end+'）','宝宝：'+s.baby.name+'　家庭日期：'+end]
  const data={}
  for(const k of sel){
    const sec=SECTIONS[k]
    if(sec.growth){
      const h=growthRows(space,end,days,'身高 cm'),w=growthRows(space,end,days,'体重 kg')
      data.growth={height:h,weight:w}
      const hl=h.filter(x=>x.value!==null),wl=w.filter(x=>x.value!==null)
      lines.push('身高：'+(hl.length?hl[hl.length-1].value+' cm（最近记录 '+hl[hl.length-1].date+'）':'未记录'))
      lines.push('体重：'+(wl.length?wl[wl.length-1].value+' kg（最近记录 '+wl[wl.length-1].date+'）':'未记录'))
    }else if(sec.text){lines.push(sec.text(s,space,end,days))}
    else{
      const rows=sec.rows(s,space,end,days,now)
      data[k]=rows
      lines.push(sec.label+'：'+line(rows,sec.unit))
      lines.push('　'+summaryText(rows,sec.unit,sec.name))
    }
  }
  const prefs=space.prefs||{}
  if(prefs.followNote)lines.push('家长就诊备注：'+prefs.followNote)
  lines.push('说明：仅汇总家人录入的数据，供就诊沟通参考，不做诊断；未记录不代表为零。')
  return {title:'随访摘要（近 '+days+' 天）',from:offset(end,-(days-1)),to:end,selected:sel,lines,text:lines.join('\n'),data}
}
module.exports={dates,allRecords,sleepRows,milkRows,mealRows,growthRows,readingRows,activityRows,stat,line,summaryText,weekly,followup,SECTIONS,ALL_SECTIONS}
