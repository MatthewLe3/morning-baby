const T=require('./travel'),K=require('./kit'),G=require('./guide'),C=require('./calendar')
const themes=['去公园找三种绿色','听一听身边的声音','和小动物打招呼','一起读一个故事','身体模仿秀','认识城市里的车','轮流玩一次','寻找圆形朋友']
const interests=[0,2,3,1,0,5]
const indoor=a=>[1,3,5,6,7].includes(a.kind)||a.label===2
function months(b,t=C.today()){
 if(!b.birth||b.premature&&!b.due)return null
 const start=b.premature?b.due:b.birth
 return Math.max(0,(+t.slice(0,4)-start.slice(0,4))*12+Number(t.slice(5,7))-Number(start.slice(5,7))-(t.slice(8)<start.slice(8)?1:0))
}
function enriched(k,a){
 const extra=(k.settings||[]).find(b=>T.key(a)===T.key(b))
 return {...extra,...a,...(extra?{stroller:extra.stroller,solo:extra.solo,minAge:extra.minAge,minHeight:extra.minHeight,fee:extra.fee}:{})}
}
function allowed(q,children){
 return children.every(c=>(!q.minAge||months({...c.baby,premature:false})>=q.minAge)&&(!q.minHeight||c.height>=q.minHeight)&&(!c.routine.stroller||q.stroller!==2))
}
function score(a,children,solo){
 return children.reduce((n,c)=>n+(c.guide.love&&a.kind===interests[c.guide.love]?6:0)+(c.routine.stroller&&a.stroller===1?4:0)-(c.visited.some(b=>T.key(b)===T.key(a))?4:0),0)+(solo&&a.solo===1?5:0)
}
function week(c,t=C.today()){
 const ms=86400000,date=Date.parse(t),day=(new Date(date).getUTCDay()+6)%7
 const monday=date-day*ms,id=Math.floor(monday/(7*ms))%themes.length
 const dates=[...new Set([...c.guide.days,...(c.challenges||[]),...c.games.map(g=>g.date),...c.visited.map(g=>g.date)])].filter(d=>Date.parse(d)>=monday&&d<=t)
 return {theme:themes[id],next:themes[(id+1)%themes.length],day,days:dates.length,games:c.games.filter(g=>Date.parse(g.date)>=monday).length,visits:c.visited.filter(g=>Date.parse(g.date)>=monday).length,done:(c.challenges||[]).includes(t),goal:Math.min(3,dates.length)}
}
function nextGame(c,skip=[],today=C.today()){
 const band=K.ageBand(c.baby)||1
 const ids=new Set(c.games.filter(a=>a.date===today).map(a=>a.id).concat(skip))
 const offset=Math.floor(Date.parse(today)/86400000)%120
 const fav=[0,1,5,2,1,3][c.guide.love]
 const weight=g=>(g.values[3]===fav?4:0)+(c.guide.move<=2&&g.easy?2:0)
 return K.games.filter(g=>(!band||band===g.values[0])&&!ids.has(g.id)).sort((a,b)=>weight(b)-weight(a)||(a.id+offset)%120-(b.id+offset)%120)[0]
}
function recommend(k,children,point,pool,wet,mode,t=T.now()){
 const party=children.filter(b=>b.selected),w=T.windowAt(party.map(b=>b.routine),t)
 const available=w.usable
 const seen=new Set()
 const rows=[]
 for(const raw of pool){
  const a=enriched(k,raw),id=T.key(a)
  if(seen.has(id)||!point||!allowed(a,party)||wet&&!indoor(a)||a.label===6||k.plan.solo&&a.solo===2)continue
  const km=T.distance(point,a),travel=G.mins(km,mode)
  const stay=Math.min(available-travel*2-15,...party.map(b=>[60,20,40,60,90][b.guide.stay]))
  if(travel>w.travel||stay<20)continue
  const saved=[...k.wishes,...(k.bookmarks||[])].some(p=>T.key(p)===id)
  rows.push({...a,km,travel,stay,leave:T.clock(T.minute(w.to)-travel),saved,rank:score(a,party,k.plan.solo)-travel/5})
  seen.add(id)
 }
 const radius=Math.max(0,(Math.floor(w.travel/5)*5-5)/[2.5,15,4,2][mode])
 return {rows:rows.sort((a,b)=>b.rank-a.rank),w,radius:Math.min(15,radius).toFixed(1),saved:rows.filter(a=>a.saved).length}
}
function family(k,s){return k.children.map((c,i)=>i?c:{...c,baby:s.baby,guide:s.guide})}
function home(s,root){
 const k=K.load(),kids=family(k,s),c=kids[k.active]
 const point=root.toolsOrigin||root.origin
 const info=recommend({...k,bookmarks:s.bookmarks},kids,point,[...k.wishes,...s.results,...s.bookmarks],s.forecast?.indoor,s.prefs.mode)
 const pick=info.rows[0],game=nextGame(c),report=week(c)
 const forecast=s.forecast&&root.outlook
 const weekend=[...k.wishes,...s.results,...s.bookmarks].filter(a=>!c.visited.some(v=>T.key(v)===T.key(a))&&allowed(enriched(k,a),kids.filter(b=>b.selected))).sort((a,b)=>Number(b.label===1)-Number(a.label===1))[0]
 return {weekend:weekend?.name||'',nick:c.guide.name||G.choices[0][2][c.guide.alias],report,game:game?.title||'今天的适龄推荐已玩完',point:!!point,radius:info.radius,tip:info.w.tip,next:info.w.next,count:info.rows.length,saved:info.saved,pick:pick?.name||'',stay:pick?.stay||0,leave:pick?.leave||'',index:forecast?.current?.score??'待查询',best:forecast?.best||'选城市或定位查看出行时段'}
}
function history(c){
 const counts=T.kinds.map((name,i)=>({name,n:c.visited.filter(a=>a.kind===i).length})).sort((a,b)=>b.n-a.n)
 const long=c.visited.filter(a=>Date.parse(C.today())-Date.parse(a.date)>=30*86400000).sort((a,b)=>a.date.localeCompare(b.date))[0]
 return {favorite:counts[0].n?counts[0].name:'待探索',long:long||null}
}
module.exports={week,nextGame,months,indoor,allowed,score,enriched,recommend,family,home,history}
