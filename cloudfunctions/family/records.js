const {check,clean,types,day}=require('./model')
// 记录长度与补记窗口：单日 300 条、单条 140 字、只允许补记近 62 天且不能晚于现在。
const LIMIT=300, WINDOW=10*60000, BACKFILL=62*86400000, AHEAD=60000
const ID=/^[a-z0-9-]{8,60}$/
const typeLabel=kind=>(types.find(t=>t.id===kind)||{label:kind}).label
function timeOf(date,clockText){
  if(typeof date!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(date))return NaN
  const c=typeof clockText==='string'&&/^\d{2}:\d{2}$/.test(clockText)?clockText:'12:00'
  return Date.parse(date+'T'+c+':00+08:00')
}
function atOf(at,now,baby){
  const t=at===undefined||at===null?now:at
  check(typeof t==='number'&&Number.isFinite(t),'请检查发生时间')
  check(t<=now+AHEAD,'发生时间不能晚于现在')
  check(t>=now-BACKFILL,'只能补记近 62 天内的记录')
  if(baby&&baby.birthday)check(day(t)>=baby.birthday,'发生日期不能早于出生日期')
  return Math.round(t)
}
function valueOf(kind,raw){
  let value=clean(raw,140)
  if(kind==='milk'){
    check(/^[1-9]\d{0,3}( ml)?$/.test(value),'请填写正整数奶量')
    value=value.replace(/ ml$/,'')+' ml'
  }
  return value
}
function norm(v){return String(v||'').toLowerCase().replace(/ ml$/,'').replace(/[\s，。,.、·:：;；!！?？"'“”‘’]/g,'')}
function similarValue(a,b){
  const x=norm(a),y=norm(b)
  if(!x||!y)return false
  if(x===y||x.includes(y)||y.includes(x))return true
  const n=Math.min(x.length,y.length,8)
  let k=0
  while(k<n&&x[k]===y[k])k++
  return k>=4
}
const samePlan=(a,b)=>!!(a&&b&&a.plan&&b.plan&&a.plan.key&&a.plan.key===b.plan.key)
// 仅作提醒与历史标记：同一计划餐次或短时间内相近记录需要家人判定，不吞掉真正的第二顿，也不自动合并已有记录。
function near(a,b){
  if(!(a&&b&&a.kind===b.kind&&a.id!==b.id&&!a.hidden&&!b.hidden))return false
  if(samePlan(a,b))return true
  if(Math.abs((a.time||0)-(b.time||0))>WINDOW)return false
  // 奶量在短时间内多次记录（数量可能不同）也要先提醒，由家人判断同一次并选正确值或另一次。
  if(a.kind==='milk')return true
  return similarValue(a.value,b.value)
}
function findNear(list,draft){
  let best=null,gap=Infinity
  for(const r of list){
    if(!near(r,draft))continue
    const d=samePlan(r,draft)?0:Math.abs((r.time||0)-(draft.time||0))
    if(d<gap){gap=d;best=r}
  }
  return best
}
function suspects(records){
  const sorted=records.filter(r=>!r.hidden).slice().sort((a,b)=>(a.time||0)-(b.time||0))
  const marked=new Set()
  for(let i=0;i<sorted.length;i++){
    for(let j=0;j<i;j++){
      if(near(sorted[i],sorted[j])){marked.add(sorted[i].id);break}
    }
  }
  return marked
}
function planOf(plan){
  if(plan===undefined||plan===null)return undefined
  check(typeof plan==='object'&&!Array.isArray(plan),'无效资料')
  const out={}
  if(typeof plan.key==='string'&&plan.key)out.key=plan.key.slice(0,80)
  if(typeof plan.title==='string'&&plan.title)out.title=plan.title.slice(0,80)
  if(typeof plan.recipeId==='string'&&plan.recipeId)out.recipeId=plan.recipeId.slice(0,40)
  if(typeof plan.date==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(plan.date))out.date=plan.date
  if(Number.isInteger(plan.slot)&&plan.slot>=0&&plan.slot<=4)out.slot=plan.slot
  return Object.keys(out).length?out:undefined
}
const SIMILAR_CODE='RECORD_SIMILAR'
function add(f,baby,list,uid,who,cmd,now,at){
  check(who&&(who.role==='admin'||who.role==='carer'),'当前为只读成员')
  check(typeof cmd.id==='string'&&ID.test(cmd.id),'请重试')
  const prior=list.find(r=>r.id===cmd.id&&r.author===uid)
  if(prior)return {record:prior,duplicate:true,idempotent:true,matched:false,group:prior.group||prior.id}
  check(types.some(t=>t.id===cmd.kind)&&f.enabled.includes(cmd.kind),'这类记录已关闭')
  const value=valueOf(cmd.kind,cmd.value)
  const draft={id:cmd.id,kind:cmd.kind,value,time:at}
  const plan=planOf(cmd.plan)
  if(plan)draft.plan=plan
  const decision=cmd.duplicate==='same'||cmd.duplicate==='separate'?cmd.duplicate:''
  let match=null
  if(decision==='same'){
    check(typeof cmd.matchId==='string'&&cmd.matchId,'请重新记录后确认匹配项')
    match=list.find(r=>r.id===cmd.matchId&&!r.hidden)
    check(match&&match.kind===draft.kind&&near(match,draft),'匹配记录已变化，请重新记录')
  }else{
    match=findNear(list,draft)
  }
  if(match&&!decision){
    // 不抛普通异常：由云函数返回明确结果码与匹配标识，客户端在这条结果上请家人判定。
    return {similar:{code:SIMILAR_CODE,matchId:match.id,matchValue:match.value,kind:match.kind,plan:!!samePlan(match,draft),message:'发现相似记录，请选择补充同一次或另一次'}}
  }
  check(list.length<LIMIT,'当天记录已满')
  const record={id:cmd.id,author:uid,by:who.name,kind:cmd.kind,value,time:at,created:now}
  if(plan)record.plan=plan
  if(match&&decision==='same'){
    const group=match.group||match.id
    match.group=group;record.group=group
    record.dup='same';record.matchId=match.id;record.keep=cmd.keep==='match'?'match':'new'
    list.unshift(record)
    // 同一次只保留一个代表值；数量不同由家人选择以哪次为准，两条原始记录与操作者都保留。
    for(const r of list)if(r&&(r.id===group||r.group===group))r.rep=cmd.keep==='match'?r.id===match.id:r.id===record.id
    return {record,duplicate:false,matched:true,merged:true,idempotent:false,group}
  }
  if(match&&decision==='separate')record.dup='separate'
  list.unshift(record)
  return {record,duplicate:false,matched:!!match,idempotent:false,group:record.group||record.id}
}
// source 是记录当前所在日期的列表；moved 为 true 时调用方需把 record 放入新日期桶。
function edit(f,baby,source,cmd,uid,who,now,newDate){
  check(who&&who.role!=='viewer','当前为只读成员')
  check(typeof cmd.id==='string','请重试')
  const index=source.findIndex(r=>r.id===cmd.id&&!r.hidden)
  check(index>=0,'记录不存在或已撤回')
  const r=source[index]
  check(who.role==='admin'||r.author===uid,'只能修改自己的记录')
  const value=cmd.value===undefined?r.value:valueOf(r.kind,cmd.value)
  const nextTime=cmd.at===undefined?r.time:atOf(cmd.at,now,baby)
  const oldDate=day(r.time)
  if(value===r.value&&nextTime===r.time)return {record:r,moved:false,unchanged:true,from:oldDate,to:oldDate}
  const entry={by:uid,byName:who.name,at:now,from:{value:r.value,time:r.time},to:{value,time:nextTime}}
  r.edits=(Array.isArray(r.edits)?r.edits:[]).concat(entry).slice(-20)
  r.value=value;r.time=nextTime;r.edited=now;r.editedBy=who.name
  const moved=oldDate!==newDate
  if(moved)source.splice(index,1)
  return {record:r,moved,unchanged:false,from:oldDate,to:newDate}
}
function undo(f,source,uid,who,cmd,now){
  check(typeof cmd.id==='string','请重试')
  const admin=who&&who.role==='admin'
  const r=source.find(x=>x.id===cmd.id&&(cmd.author?x.author===cmd.author:admin))
  check(r&&(admin||r.author===uid),'只能撤回自己的记录')
  check(!r.hidden,'记录已撤回')
  r.hidden=true;r.hiddenBy=uid;r.hiddenAt=now
  return {record:r}
}
module.exports={LIMIT,WINDOW,BACKFILL,ID,SIMILAR_CODE,timeOf,atOf,valueOf,similarValue,near,findNear,samePlan,suspects,planOf,add,edit,undo,typeLabel}
