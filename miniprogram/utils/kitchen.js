const F=require('./food')
const records=require('./records')
const {check,clock,day}=require('./model')
// 让同一页能看到多种主食和配菜。只改变浏览顺序，周计划和收藏仍使用原 ID。
const staples=['不限',...new Set(F.list.map(r=>r.parts[0]))]
const groups=staples.slice(1).map((name,j)=>{
  const group=F.list.filter(r=>r.parts[0]===name)
  // 每种主食有 10 种配菜、6 种蛋白搭配，错开相邻组合。排序不丢弃任何条目。
  return group.map((recipe,i)=>({recipe,rank:(i*19+j*7)%group.length}))
    .sort((a,b)=>a.rank-b.rank).map(item=>item.recipe)
})
const built=[]
for(let i=0;i<Math.max(...groups.map(g=>g.length));i++){
  for(const group of groups)if(group[i])built.push(group[i])
}
module.exports=h=>{
 const {q,s,io,row,button:b,tabs,save,read,admin,toggle,uid,block}=h
 const f=read('food',F.blank(false))
 if(!Array.isArray(f.deductions))f.deductions=[]
 if(!Array.isArray(f.history))f.history=[]
 const edit=(title,fn,active)=>h.write&&b(title,fn,active)
 const commit=async()=>{await save('food',f)}
 const recipes=F.catalog(f)
 const get=id=>recipes.find(x=>x.id===id)
 const start=q.week||F.monday(s.date)
 const warn='仅供家长排餐参考。先确认进食准备和食材，遵循随访医嘱。全程坐直看护，避免硬、圆、黏和带刺食物。'
 const who=()=>({id:s.me,name:s.name,role:s.role})
 function show(id,review=false){q.recipe=id;q.review=review;q.tab=1}
 function fail(){q.recipe='';q.slot='';q.page=0}
 function library(slot='',search=''){
   Object.assign(q,{tab:1,recipe:'',review:false,slot,search,page:0,scope:0,staple:''})
 }
 // 顶部四个入口：一周食谱 / 菜谱库 / 冰箱 / 更多
 const topIndex=()=>q.tab===1?1:q.tab===4?2:([2,3,5,6].includes(q.tab)?3:0)
 const top=topIndex()
 if(q.tab===undefined)q.tab=0
 row('','',['一周食谱','菜谱库','冰箱','更多'].map((label,i)=>b(label,()=>{
   if(i===1)return library()
   q.recipe='';q.slot='';q.page=0;q.search=''
   if(i===3){if(![2,3,5,6].includes(q.tab))q.tab=2}
   else q.tab=[0,1,4][i]
 },top===i)),'tabs')
 if(top===3){
   const subs=[2,3,5,6]
   const si=Math.max(0,subs.indexOf(q.tab))
   row('','',['食材','采购','偏好','尝试日历'].map((label,i)=>b(label,()=>{q.tab=subs[i];q.page=0;q.search=''},si===i)),'tabs sub')
 }
 const tab=q.tab
 // 菜谱记用餐与首页辅食写入同一条实际记录，计划餐次通过 plan.key 关联；报告不再重复计数。
 function rate(r,key){
   return h.write&&b('记用餐',async()=>{
     const a=await io.ask('记录用餐',[['value','实吃量、喜好与反应',''],['date','发生日期',key?key.slice(0,10):s.date,'date'],['clock','发生时间',clock(Date.now()),'time']])
     if(!a)return
     const at=records.timeOf(a.date,a.clock)
     check(Number.isFinite(at)&&a.value&&a.value.trim(),'请核对日期、时间和内容')
     await h.addRecord('meal',a.value,{at,label:'辅食记录',done:'已记入成长记录',
       plan:key?{key,date:key.slice(0,10),slot:Number(key.slice(-1))||0,recipeId:r.id,title:r.title}:undefined})
   })
 }
 // 吃完由家人确认扣减库存：先记一条统一用餐记录（可合并相似餐次），再按该餐的组号推导扣减号。
 function deductFor(r,key){
   return h.write&&b('吃完扣库存',async()=>{
     if(!await io.confirm('确认「'+r.title+'」已经吃完？先记录这一餐，再按配方扣减库存。\n同一餐重复点击或换人确认只扣一次；撤回可恢复已扣数量。'))return
     const now=Date.now()
     const a=await io.ask('记录这餐并扣库存',[['value','实吃量、喜好与反应','吃完了',''],['date','发生日期',key?key.slice(0,10):s.date,'date'],['clock','发生时间',clock(now),'time']])
     if(!a)return
     const at=records.timeOf(a.date,a.clock)
     check(Number.isFinite(at)&&a.value&&a.value.trim(),'请核对日期、时间和内容')
     const mealId='rc-'+now.toString(36)+'-'+Math.random().toString(36).slice(2,6)
     const plan=key?{key,date:key.slice(0,10),slot:Number(key.slice(-1))||0,recipeId:r.id,title:r.title}:{date:a.date,slot:0,recipeId:r.id,title:r.title}
     const res=await h.addRecord('meal',a.value,{id:mealId,at,label:'辅食记录',plan})
     if(!res.ok)return
     const saved=res.saved||{id:mealId,group:mealId,date:a.date}
     const dk=F.deductKey(saved.group||saved.id)
     let dd
     try{dd=F.deduct(f,s,{id:dk,recipeId:r.id,date:saved.date||a.date},who())}
     catch(e){io.toast(e.message||'无法扣减库存');return}
     if(dd.duplicate){io.toast('这一餐已扣过库存，未重复扣减');return}
     await commit()
     io.toast(dd.deduction.items.length?'已记录这一餐并扣减 '+dd.deduction.items.length+' 项库存':'已记录这一餐（没有可扣减的可用库存）')
   })
 }
 function undoDeduct(d){
   return h.write&&b('撤回扣减',async()=>{
     try{F.undoDeduct(f,d.id,who(),Date.now())}
     catch(e){io.toast(e.message||'无法撤回');return}
     await commit();io.toast('已恢复库存')
   })
 }
 async function preferences(){
     const modes=['自动','完全自定','混合'],confirm=['暂不安排','已确认可开始']
     const d=await io.ask('家长确认',[['ready','已结合医生建议和进食能力确认',confirm[+f.ready],confirm],['texture','可接受质地',F.textures[f.texture],F.textures],['mode','排餐模式',modes[f.mode],modes],['count','每天餐次',String(f.count),['1','2','3','4','5']],['limit','最长制作时间（分钟）',f.limit,'number'],['prefer','偏好，用空格分开',f.prefer],['avoid','额外禁用，用空格分开',f.avoid]])
     if(!d)return
     check(+d.limit>0&&+d.limit<=300,'请检查烹饪时间')
     Object.assign(f,d,{ready:d.ready===confirm[1],mode:modes.indexOf(d.mode),texture:F.textures.indexOf(d.texture),limit:+d.limit,count:+d.count})
     await commit()
 }
 async function updateFood(name){
   const status=f.tried[name]||'未尝试'
   const prev=f.history.find(x=>x.name===name)||{}
   const statusOptions=(['疑似过敏','禁用'].includes(status)&&!h.admin)?[status]:F.statuses
   const a=await io.ask(name,[['status','状态'+(['疑似过敏','禁用'].includes(status)&&!h.admin?'（解除限制仅管理员可改）':''),status,statusOptions],['accept','实际接受情况',prev.accept||'未记录',['未记录','很爱吃','愿意吃','勉强吃','拒绝']],['reaction','反应',prev.reaction||'无明显反应',['无明显反应','疑似皮疹','疑似呕吐','疑似腹泻','疑似咳嗽','其他']],['follow','随访备注',prev.follow||'','textarea']])
   if(!a)return
   if(['疑似过敏','禁用'].includes(status)&&!['疑似过敏','禁用'].includes(a.status)&&!await io.confirm('解除限制前请确认已获专业指导或随访意见。继续吗？'))return
   let nextStatus=a.status
   if(a.reaction&&a.reaction!=='无明显反应'&&!['疑似过敏','禁用'].includes(nextStatus)){
     if(await io.confirm('记录了「'+a.reaction+'」。是否同时把「'+name+'」标为疑似过敏并暂停推荐？'))nextStatus='疑似过敏'
   }
   f.tried[name]=nextStatus
   f.history.unshift({name,status:nextStatus,date:s.date,accept:a.accept,reaction:a.reaction,follow:a.follow||'',note:a.follow||'',by:s.name,time:Date.now()})
   await commit()
 }
 const SLOT_ORDER=[0,3,1,4,2].filter(j=>j<f.count)
 async function schedule(r,slot=''){
   let key=slot
   if(!key){
     const options=SLOT_ORDER.map(i=>F.slots[i])
     const a=await io.ask('加入餐单 · '+r.title,[['date','日期',s.date,'date'],['slot','餐次',options[0],options]])
     if(!a)return
     check(options.includes(a.slot)&&/^\d{4}-\d\d-\d\d$/.test(a.date)&&F.offset(a.date,0)===a.date,'请选择日期和餐次')
     key=a.date+'_'+F.slots.indexOf(a.slot)
   }
   const date=key.slice(0,10),j=Number(key.slice(-1))
   check(SLOT_ORDER.includes(j)&&!f.locked.includes(key),'该餐已锁定或已停用，请先调整餐单')
   const why=F.reason(r,f,s)
   check(!why,why)
   const old=f.plan[key],label=date+' '+F.slots[j]
   if(slot&&!old&&!await io.confirm('确认将「'+r.title+'」加入 '+label+'？'))return
   if(old&&old!==r.id&&!await io.confirm(label+' 已有「'+(get(old)?.title||'原菜谱')+'」，替换为「'+r.title+'」吗？'))return
   if(old!==r.id){f.plan[key]=r.id;await commit()}
   fail()
   q.tab=0;q.week=F.monday(date);q.weekday=(Date.parse(date)-Date.parse(q.week))/86400000
   q.openMeal=key;q.manageWeek=false
   io.toast('已安排到 '+label)
 }
 function recordsOn(date){
   const list=date===s.date?(s.records||[]):((s.history||[]).filter(r=>r&&(r.day===date||day(r.time)===date)))
   return list.filter(r=>r&&!r.hidden)
 }
 function week(){
   const bad=F.conflicts(f,s,start)
   const d=Math.min(6,Math.max(0,Number.isInteger(q.weekday)?q.weekday:(s.date>=start&&s.date<=F.offset(start,6)?Math.round((Date.parse(s.date)-Date.parse(start))/86400000):0)))
   const date=F.offset(start,d)
   const isToday=date===s.date
   const recs=recordsOn(date)
   const dayList=SLOT_ORDER.map(j=>{
     const key=date+'_'+j,r=get(f.plan[key]),lock=f.locked.includes(key),why=r?F.reason(r,f,s):''
     const linked=recs.some(x=>x.kind==='meal'&&x.plan&&x.plan.key===key)
     return {j,key,r,lock,why,linked}
   })
   const nowClock=clock(Date.now())
   const pickNext=()=>{
     if(isToday){
       const future=dayList.filter(x=>F.SLOT_TIMES[x.j]>nowClock)
       return future.find(x=>x.r&&!x.why&&!x.linked)||future.find(x=>x.r&&!x.why)||dayList.find(x=>x.r&&!x.why&&!x.linked)||dayList.find(x=>x.r)||null
     }
     return dayList.find(x=>x.r&&!x.why&&!x.linked)||dayList.find(x=>x.r&&!x.why)||dayList.find(x=>x.r)||null
   }
   const nx=pickNext()
   const nextKey=isToday&&nx&&!nx.linked&&!nx.why&&F.SLOT_TIMES[nx.j]>=nowClock?nx.key:null
   if(q.openMeal===undefined)q.openMeal=''
   // 一周日期条：每天一个可点日期；当前选中深绿，今天有小圆点
   const days=Array.from({length:7},(_,i)=>{
     const dt=F.offset(start,i)
     return {date:dt,week:'一二三四五六日'[i],num:dt.slice(8),isToday:dt===s.date,active:i===d,act:b(dt,()=>{q.weekday=i})}
   })
   const range=(Number(start.slice(5,7))+'月'+Number(start.slice(8))+'日 — '+(Number(F.offset(start,6).slice(5,7))+'月'+Number(F.offset(start,6).slice(8))+'日'))
   block('weekbar',{title:range,body:f.ready?'':'请先确认辅食准备与可接受质地',days,selected:d,
     actions:[b('换一周',()=>{q.weekPicker=!q.weekPicker})]})
   if(q.weekPicker)row('选择周次','',['上周','本周','下周'].map((label,i)=>b(label,()=>{
     q.week=i===1?F.monday(s.date):F.offset(start,(i-1)*7)
     q.weekday=i===1?Array.from({length:7},(_,j)=>F.offset(q.week,j)).indexOf(s.date):0
     q.weekPicker=false;q.openMeal='';q.manageWeek=false
   })),'toolbar')
   const management=()=>row('本周安排',(f.mode!==1?'自动模式按周生成；':'完全自定模式；')+'锁定餐次不会被生成或复制覆盖。',[
     f.mode!==1&&edit('生成本周',async()=>{F.generate(f,s,start,Date.now()%997);await commit();io.toast('已生成本周食谱，锁定餐次保留')},true),
     edit('复制到下周',async()=>{
       if(!await io.confirm('把本周未锁定且无冲突的餐次复制到下周？覆盖下周未锁定的对应餐次。'))return
       const res=F.copyNext(f,s,start)
       check(res.count,'没有可复制的餐次（可能全部锁定或存在冲突）')
       await commit();q.week=F.offset(start,7);q.weekday=0;io.toast('已复制 '+res.count+' 个餐次'+(res.skipped?'，跳过 '+res.skipped+' 个':''))
     })],'toolbar')
   if(!h.write)row('共享周计划','只读成员可查看；照护成员可记用餐，家庭排餐与扣减对全家可见。')
   if(bad.length)block('notice',{tone:'warn',title:'冲突餐次 · '+bad.length+' 个已暂停',body:bad.map(x=>x.date.slice(5)+' '+F.slots[x.slot]+(x.locked?'（已锁）':'')+' · '+x.title+' · '+x.reason).join('\n')+'\n与当前禁用/疑似过敏/未确认食材冲突，已暂停推荐，不随月龄自动解除，也不会擅自换菜。',
     actions:bad.filter(x=>x.locked&&edit).slice(0,4).map(x=>edit('解锁 '+x.date.slice(5)+' '+F.slots[x.slot],async()=>{f.locked=toggle(f.locked,x.key);await commit()}))})
   if(nx&&nx.r&&!nx.why){
     const r=nx.r,lock=nx.lock
     block('nextmeal',{locked:!!lock,badge:(isToday?(nextKey?'下一餐':'今日餐单'):date.slice(5))+'　/　'+F.SLOT_TIMES[nx.j]+' '+F.slots[nx.j],title:r.title,
       body:(isToday?'今天':date.slice(5))+' · '+r.parts.join('、')+' · 约 '+r.minutes+' 分钟'+(nx.linked?' · 已记实际用餐':lock?' · 已锁':''),
       art:'/assets/za005-bowl.svg',
       actions:[b('查看做法',()=>{q.slot='';show(r.id)}),rate(r,nx.key)]})
   }
   const emptyWeek=!Object.keys(f.plan).some(k=>k>=start&&k.slice(0,10)<=F.offset(start,6))
   if(emptyWeek)block('empty',{title:'这一周还没有安排',body:'菜谱库有 '+F.list.length+' 道内置搭配。先看看做法，再选日期和餐次。',actions:[b('浏览菜谱库',()=>library(),true),f.mode!==1&&edit('生成本周',async()=>{F.generate(f,s,start,Date.now()%997);await commit()}),b('查看偏好',()=>{q.tab=5})]})
   row(isToday?'今天的餐单':date.slice(5)+' 的餐单','',[edit(q.manageWeek?'收起':'调整食谱',()=>{q.manageWeek=!q.manageWeek})],'heading')
   if(h.write&&q.manageWeek)management()
   for(const x of dayList){
     const openKey=q.openMeal
     const status=!x.r?(h.write&&!x.lock?'选菜':'空闲'):x.why?'暂停':x.linked?'已记录':(nextKey===x.key?'下一餐':'计划')
     const core=[]
     if(x.r)core.push(b('做法',()=>{q.slot='';show(x.r.id)}))
     if(x.r&&!x.why)core.push(rate(x.r,x.key))
     if(x.r&&!x.lock)core.push(edit('从菜谱库选',()=>library(x.key)))
     const secondary=x.r?[
       deductFor(x.r,x.key),
       edit(x.lock?'解锁':'锁定',async()=>{f.locked=toggle(f.locked,x.key);await commit()}),
       !x.lock&&f.mode!==1&&edit('换一道',async()=>{F.generate(f,s,start,Date.now()%997,x.key);await commit()}),
       !x.lock&&edit('清空',async()=>{delete f.plan[x.key];await commit()})
     ].filter(Boolean):[]
     const open=openKey===x.key
     const expand=!x.r&&h.write&&!x.lock?b('选菜',()=>library(x.key)):b(open?'收起':x.r?'调整':'安排',()=>{q.openMeal=open?'':x.key})
     const actions=open?core.concat(secondary,expand):[expand]
     block('meal',{open,expand,locked:x.lock,time:F.SLOT_TIMES[x.j],slot:F.slots[x.j],name:x.r?x.r.title:'待安排',title:x.r?x.r.title:'待安排',status,body:x.why?x.why:(x.r?(x.r.parts.join('、')+' · '+x.r.minutes+' 分钟'+(x.r&&x.lock?' · 已锁':'')):'尚未安排'),warn:!!x.why,
       actions:actions.filter(Boolean)})
   }
   if(q.manageWeek||!h.write)row('本周一览',Array.from('一二三四五六日',(n,i)=>'周'+n+'　'+SLOT_ORDER.map(j=>{
     const r=get(f.plan[F.offset(start,i)+'_'+j])
     return !r?'—':F.reason(r,f,s)?'需核对':r.title
   }).join(' / ')).join('\n'),[],'detail')
 }
 if(tab===0){week();return}
if(tab===1){
   const selected=get(q.recipe)
   const assign=r=>edit(q.slot?'确认选菜':'加入餐单',()=>schedule(r,q.slot),true)
   const fav=r=>edit(f.favorites.includes(r.id)?'取消收藏':'收藏',async()=>{f.favorites=toggle(f.favorites,r.id);await commit()})
   if(selected){
     const r=selected,why=F.reason(r,f,s),d=F.detail(r,f)
     const target=q.slot?q.slot.slice(0,10)+' · '+F.slots[Number(q.slot.slice(-1))]:''
     const goBack=b('返回菜谱',()=>{q.recipe='';q.review=false})
     row(r.title,[target,r.parts.join(' · '),r.minutes+' 分钟'].filter(Boolean).join(' · '),[
       !why&&assign(r),fav(r),goBack,!why&&!q.slot&&rate(r),!why&&!q.slot&&deductFor(r)])
     if(!h.write)row('只读成员','可以查看做法，排餐请联系管理员或照护成员。',[],'note')
     else if(why){
       const needReady=!f.ready||F.months(s)<6
       block('notice',{title:'尚未加入餐单',body:why+(needReady&&!admin?'。请让管理员核对辅食设置。':'。')+'核对完成后可在本页确认选菜。',
         actions:[admin&&needReady&&b('核对辅食设置',preferences,true)]})
       row('核对这道菜的食材','按实际情况逐项登记，未尝试的食材请保留原状态。',[],'heading')
       for(const name of new Set(r.parts)){
         const status=f.tried[name]||'未尝试'
         const restricted=['疑似过敏','禁用'].includes(status)
         const problem=F.reason({parts:[name]},f,s)
         row(name+' · '+status,restricted?'已暂停，请在食材档案单独核对。':!needReady&&problem&&!problem.startsWith('尚未确认')?problem:'',
           [!restricted&&edit('更新状态',()=>updateFood(name))],'toolbar')
       }
     }else if(q.review)row('已完成核对',target?'点上方「确认选菜」加入这餐。':'点上方「加入餐单」选择日期和餐次。',[],'note')
     row('备料参考 · 非进食定量',d.prep+'\n建议质地：'+d.texture)
     row('替换方式（仅同组且已确认的食材）',r.parts.map(p=>p+' → '+(d.swaps[p]&&d.swaps[p].length?d.swaps[p].join(' / '):'暂无已确认的替换')).join('\n'))
     row('做法',r.steps+'\n'+['按家长确认的质地处理成均匀细泥，检查无硬块。','充分压软并切碎，检查无长纤维或硬块。','只保留可以轻松压烂的小颗粒，按咀嚼能力调整。'][f.texture]+'\n'+warn)
     row('出餐前核对',d.checks.join('\n')+'\n配料表与交叉接触风险需家长核对；现做现吃，吃剩的不再留用。自建菜谱须由家长审核。')
     return
   }
   if(q.slot)row(q.slot.slice(0,10)+' · '+F.slots[Number(q.slot.slice(-1))],'',[b('取消选菜',()=>{fail();q.tab=0})],'toolbar')
   const create=edit('自建菜谱',async()=>{
      const a=await io.ask('自建菜谱',[['title','菜名',''],['parts','食材，用空格分开',''],['grams','对应克数，用空格分开',''],['minutes','分钟','30','number'],['steps','制作步骤','','textarea'],['swap','替换方式（可选）',''],['checks','需特别核对的配料（可选）','']])
      if(!a)return
      const parts=F.split(a.parts),grams=F.split(a.grams).map(Number)
      check(a.title&&a.steps&&+a.minutes>0&&parts.length>0&&parts.every(x=>F.foods.includes(x))&&grams.length===parts.length&&grams.every(x=>x>0&&x<10000),'须使用食材库名称并逐项填写克数')
      check(!/蜂蜜|整粒坚果|整颗坚果|生鸡蛋/.test(a.title+a.steps),'请核对安全性，不能加入该食材或做法')
      check(await io.confirm('已核对全部配料、过敏原和制作步骤，并确认适合宝宝当前进食能力？'),'未添加菜谱')
      f.custom.unshift({...a,parts,grams,minutes:+a.minutes,id:uid(),swap:a.swap||'',checks:a.checks||''});await commit();library(q.slot);q.scope=3
   })
   const find=b('搜索',async()=>{
     const a=await io.ask('找菜谱',[['word','菜名或食材，用空格分开',q.search||''],['staple','主食',q.staple||staples[0],staples]])
     if(!a)return
     q.search=a.word.trim();q.staple=a.staple===staples[0]?'':a.staple;q.page=0
   })
   const terms=F.split((q.search||'').toLowerCase())
   const scope=q.scope||0
   const all=f.custom.concat(built).map(r=>({r,why:F.reason(r,f,s),star:f.favorites.includes(r.id)}))
   const available=all.filter(x=>!x.why).length
   const list=all.filter(({r,why,star})=>
     [true,!why,star,f.custom.includes(r)][scope]&&(!q.staple||r.parts.includes(q.staple))&&
     terms.every(t=>(r.title+' '+r.parts.join(' ')).toLowerCase().includes(t))
   ).sort((a,b)=>Number(!!a.why)-Number(!!b.why))
   const filter=[q.staple,q.search].filter(Boolean).join(' · ')
   const clear=b('重置筛选',()=>library(q.slot))
   const filters=['全部','可安排','已收藏','自建'].map((name,i)=>b(name,()=>{q.scope=i;q.page=0},scope===i))
   block('recipe-tools',{title:'内置 '+F.list.length+' 道 · 自建 '+f.custom.length+' 道',body:filter||'搜索菜名、食材或主食',find,create,filters,clear:filter?clear:null,
     actions:[find,create,...filters,filter&&clear]})
   if(!h.write)row('当前为只读成员','可查看做法，管理员和照护成员可以排餐。',[],'note')
   else if(!available)row('排餐前需要核对',q.slot?'点「选这道」核对这道菜的食材，原餐次会保留。':'点「加入餐单」逐项核对，再选日期和餐次。',[],'note')
   const size=10,total=Math.ceil(list.length/size)
   const page=q.page=Math.max(0,Math.min(q.page||0,total-1))
   if(!list.length)block('empty',{title:scope===2&&!filter?'还没有收藏菜谱':scope===3&&!filter?'还没有自建菜谱':'暂无符合条件的菜谱',body:'试试浏览全部搭配。',actions:[clear]})
   else{
     const summary=filter||scope?'找到 '+list.length+' 道':'可安排 '+available+' 道'
     row(summary,'',[page>0&&b('上一页',()=>{q.page--}),total>1&&b((page+1)+' / '+total,()=>{q.page=0}),page+1<total&&b('下一页',()=>{q.page++})],'toolbar')
   }
   for(const {r,why,star} of list.slice(page*size,(page+1)*size)){
     const view=b('查看做法',()=>show(r.id)),favorite=fav(r),add=!why&&assign(r)
     const review=why&&edit(q.slot?'选这道':'加入餐单',()=>show(r.id,true))
     block('recipe',{title:r.title,body:r.parts.join(' · '),minutes:r.minutes,star,why:f.ready&&F.months(s)>=6?why:'',view,favorite,add,review,actions:[view,favorite,add,review]})
   }
   if(page+1<total)row('','',[b('下一页',()=>{q.page++})],'tabs sub')
   return
 }
 if(tab===2){
   row('食材档案 · '+F.foods.length+' 项','登记项不代表适合当前月龄。疑似或确诊过敏先暂停并咨询专业人员。档案备注不参与自动识别，请逐项标记禁忌；疑似过敏与禁用不会因月龄增长自动解除。',[b(q.flag?'全部食材':'只看已标记',()=>{q.flag=!q.flag;q.page=0})])
   const word=h.search()
   for(const name of h.pages(F.foods.filter(n=>n.includes(word)&&(!q.flag||f.tried[n])))){
     const status=f.tried[name]||'未尝试'
     const hist=f.history.filter(x=>x.name===name)
     row(name+' · '+status,hist.length?'最近 '+hist[0].date+' · '+hist.length+' 条'+(prev.accept?' · 接受：'+prev.accept:'')+(prev.reaction&&prev.reaction!=='无明显反应'?' · 反应：'+prev.reaction:'')+(prev.follow?'\n随访：'+prev.follow:'')+'\n'+hist.slice(0,3).map(x=>x.date+' '+x.status+(x.accept?' '+x.accept:'')+(x.reaction?' '+x.reaction:'')).join('\n'):'',[
       edit('更新状态',()=>updateFood(name)),edit('禁用',async()=>{f.tried[name]='禁用';f.history.unshift({name,status:'禁用',date:s.date,accept:'',reaction:'',follow:'家长手动禁用',note:'家长手动禁用',by:s.name,time:Date.now()});await commit()})])
   }
   return
 }
 if(tab===3){
   const items=F.shopping(f,s,start).map(([n,g])=>n+' · '+g+' g').concat(f.extra)
   row('采购清单 · '+start,'按本周可用的餐次合并，扣除足够覆盖整周（至 '+F.offset(start,6)+'）的可用库存。已过期或会在周内到期的库存不抵扣采购量；过敏冲突的餐次不计入。',[
     edit('加一项',async()=>{const d=await io.ask('采购',[['name','物品和数量','']]);if(d&&d.name){f.extra.push(d.name);await commit()}})])
   if(!items.length)row('暂时无需采购','可先生成周食谱或手动添加。')
   for(const name of items){const k=start+name,on=f.bought.includes(k);row((on?'✓ ':'')+name,'',[edit(on?'取消购买':'买到了',async()=>{f.bought=toggle(f.bought,k);await commit()},on)])}
   return
 }
 if(tab===4){
   async function stock(n=''){
    const old=f.stock[n]||{}
    const d=await io.ask('登记库存',[['name','食材名',n],['grams','剩余克数',old.grams||'','number'],['expires','到期日期',old.expires||s.date,'date']])
    if(!d)return
    check(F.foods.includes(d.name)&&d.grams!==''&&+d.grams>=0&&+d.grams<100000&&d.expires,'请使用食材库名称，填写数量和日期')
    f.stock[d.name]={grams:+d.grams,expires:d.expires};await commit()
   }
   const {usable,expired,soon}=F.stockNow(f,s)
   const names=Object.keys(usable)
   if(!q.excluded||!Array.isArray(q.excluded))q.excluded=[]
   const picked=names.filter(n=>!q.excluded.includes(n))
   row('早安的小冰箱','勾选现有库存食材，下面优先列出「现在能做的菜」，再列还缺哪些食材。过期库存不计入可用量，也不会抵扣采购。',[edit('添加库存',()=>stock(),true)])
   if(names.length)row('勾选现有食材','点一下取消或重新勾选；当前已勾选 '+picked.length+' / '+names.length+' 项。',names.map(n=>b(n+' '+(q.excluded.includes(n)?'✕':'✓'),()=>{q.excluded=h.toggle(q.excluded,n)},!q.excluded.includes(n))))
   if(expired.length)row('已过期 · 未计入可用量',expired.join('、')+' 已过期，请勿给宝宝使用；过期库存不会抵扣采购清单。',[edit('修改/清理',()=>stock(expired[0]))])
   if(soon.length)row('临期提醒',soon.join('、')+' 将在 '+F.offset(s.date,3)+' 前到期，请尽快安排使用或核对新鲜度。')
   const res=F.cookable(f,s,picked)
   row('现在能做 · '+res.can.length+' 道',res.can.length?'优先列出现有库存就能覆盖的菜（最早到期的排前面）。':'当前勾选的库存还不足以覆盖任何完整菜谱；可勾选更多食材，或查看下方缺料列表。')
   for(const x of res.can.slice(0,6)){
     row(x.recipe.title,'可做 · 约 '+x.recipe.minutes+' 分钟 · 库存最早到期 '+(x.expires==='9999-12-31'?'不限':x.expires)+' · '+x.recipe.parts.map((p,i)=>p+' '+x.recipe.grams[i]+' g').join('、'),[
       b('做法',()=>show(x.recipe.id)),deductFor(x.recipe),edit('放入某餐',()=>schedule(x.recipe))
     ])
   }
   row('还缺食材 · '+res.lack.length+' 道',res.lack.length?'这些菜只差 1–2 样食材；补齐后即可加入「现在能做」。':'没有只差少量食材的候选。')
   for(const x of res.lack.slice(0,6))row(x.recipe.title,'还缺：'+x.missing.map(m=>m.name+' '+m.need+' g（现有 '+m.have+' g）').join('、'),[b('查看做法',()=>show(x.recipe.id))])
   row('库存明细','库存只影响采购与「现在能做」列表，不会自动改变已排或已锁的餐次。')
   if(!Object.keys(f.stock).length)row('还没有登记库存','先添加家中现有食材与到期日期。')
   for(const [n,u] of Object.entries(f.stock||{}))row(n+' · '+u.grams+' g',u.expires+(u.expires<s.date?' 已到期，请勿使用':u.expires<=F.offset(s.date,3)?' 即将到期':''),[edit('修改',()=>stock(n)),b('查菜谱',()=>library('',n))])
   const ds=(f.deductions||[]).slice(0,6)
   if(ds.length){
     row('最近扣减','吃完确认扣减库存；撤回会把当时扣掉的克数恢复。')
     for(const d of ds)row((d.undone?'已撤回 · ':'')+d.title,d.date+' · '+d.byName+(d.items.length?' · '+d.items.map(x=>x.name+' -'+x.used+' g（余 '+x.after+' g）').join('、'):' · 当时没有可用库存可扣'),[!d.undone&&undoDeduct(d)])
   }
   return
 }
 if(tab===6){
   row('食物尝试日历','按日期查看实际尝试、接受情况、反应与随访备注。疑似反应或禁用会阻止推荐，解除需家长明确确认，不随月龄自动解除。')
   const hist=(f.history||[]).slice().sort((a,b)=>String((b.date||'')+(b.time||'')).localeCompare(String((a.date||'')+(a.time||''))))
   if(!hist.length)row('还没有尝试记录','到「食材」页更新状态时，可同时记录接受情况、反应与随访备注。')
   const groups=[]
   for(const x of hist){
     const d=x.date||'未记日期'
     let g=groups.find(v=>v.date===d)
     if(!g){g={date:d,items:[]};groups.push(g)}
     g.items.push(x)
   }
   for(const g of groups.slice(0,7)){
     row(g.date+' · '+g.items.length+' 项',g.items.map(x=>x.name+' · '+x.status+(x.accept?' · 接受：'+x.accept:'')+(x.reaction&&x.reaction!=='无明显反应'?' · 反应：'+x.reaction:'')+(x.follow?' · 随访：'+x.follow:'')).join('\n'),[b('去食材页',()=>{q.tab=2;q.search=''})])
   }
   if(groups.length>7)row('还有更早的尝试记录','已按日期合并；完整历史保存在家庭资料中，可在「食材」页逐项查看。')
   return
 }
 row('辅食设置',warn+'\n'+(f.ready?'家长已确认':'尚未确认')+' · '+F.textures[f.texture]+' · 每日 '+f.count+' 餐\n'+['自动','自定','混合'][f.mode]+'模式 · 最长 '+f.limit+' 分钟\n优先 '+(f.prefer||'不限')+'　避免 '+(f.avoid||'无额外设置'),[
   h.admin&&b('修改设置',preferences,true)])
 row('推荐规则','自动模式将在首次打开未安排的本周时生成，混合模式可手动生成并锁定。食材登记需逐项核对，遇到禁用冲突时不自动放宽条件。仅作为备餐灵感，不代替个体营养评估。')
}
