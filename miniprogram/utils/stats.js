// 首页、成长报告、趋势与导出共用的统计口径：
// 1. 以 group（同一次记录的组）为单位统计；未分组视为独立一次。
// 2. 同组选一个代表值（rep 标记优先，其次时间最新），原始记录与操作者都保留。
// 3. 旧「用餐」日志只有在没有与之对应的统一辅食记录时才计为一次；同一天存在其它新餐次时不会被整日忽略。
function visible(records){return (records||[]).filter(r=>r&&!r.hidden)}
function groupKey(r){return r.group||r.id}
function groupsOf(records,kind){
  const map=new Map()
  for(const r of visible(records)){
    if(kind&&r.kind!==kind)continue
    const k=groupKey(r)
    if(!map.has(k))map.set(k,[])
    map.get(k).push(r)
  }
  return map
}
function repOf(list){
  if(!list||!list.length)return null
  const marked=list.filter(r=>r.rep===true)
  const pool=marked.length?marked:list
  return pool.slice().sort((a,b)=>(b.time||0)-(a.time||0)||String(b.created||0).localeCompare(String(a.created||0)))[0]
}
function numberValue(v){
  const n=parseFloat(String(v==null?'':v))
  return Number.isFinite(n)?n:null
}
function milkByGroup(records){
  const map=groupsOf(records,'milk'),rows=[]
  for(const [group,list] of map){
    const rep=repOf(list)
    const value=numberValue(rep&&rep.value)
    rows.push({group,value:value===null?0:value,rep:rep&&rep.id,records:list})
  }
  return rows
}
function milkTotal(records){
  return milkByGroup(records).reduce((a,r)=>a+r.value,0)
}
function mealGroups(records){return groupsOf(records,'meal')}
function playGroups(records){return groupsOf(records,'play')}
// 旧版菜谱记用餐日志：文本为「菜名 · 实吃量」。只有同一天存在对应统一记录（计划菜名 + 实吃量）才视为已并入。
function legacyMealLogs(records,logs,from,to){
  const meals=visible(records).filter(r=>r.kind==='meal')
  return (logs||[]).filter(l=>{
    if(!l||l.kind!=='用餐')return false
    if(from&&l.day<from)return false
    if(to&&l.day>to)return false
    const text=String(l.text||'')
    const matched=meals.some(r=>r.time&&new Date(r.time+28800000).toISOString().slice(0,10)===l.day&&r.plan&&r.plan.title&&
      (text===r.plan.title+' · '+r.value||text.startsWith(r.plan.title+' · ')))
    return !matched
  })
}
// 旧版活动打卡（care.done）只有同一天存在同标题的统一活动记录时才视为已并入。
function legacyActivityDone(records,done,from,to){
  const plays=visible(records).filter(r=>r.kind==='play')
  return (done||[]).filter(x=>{
    if(!x||!['game','toy'].includes(x.type))return false
    if(from&&x.date<from)return false
    if(to&&x.date>to)return false
    const matched=plays.some(r=>r.time&&new Date(r.time+28800000).toISOString().slice(0,10)===x.date&&String(r.value||'').includes(x.title))
    return !matched
  })
}
function mealCount(records,logs,from,to){
  return mealGroups(records).size+legacyMealLogs(records,logs,from,to).length
}
function playCount(records,done,from,to){
  return playGroups(records).size+legacyActivityDone(records,done,from,to).length
}
module.exports={visible,groupKey,groupsOf,repOf,numberValue,milkByGroup,milkTotal,mealGroups,playGroups,legacyMealLogs,legacyActivityDone,mealCount,playCount}
