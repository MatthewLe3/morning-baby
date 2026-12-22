const {check,day,types,clock}=require('./model')
const {offset}=require('./food')
const store=require('./store')
const ui=require('./ui')
const config=require('./config')
const sleepLib=require('./sleep')
const calendar=require('./calendar')
const trends=require('./trends')
const wishes=require('./wishes')
const stats=require('./stats')
const fullbackup=require('./fullbackup')
const outbox=require('./outbox')
const records=require('./records')
const sleep=require('./sleep')
const categories=['身高 cm','体重 kg','头围 cm','饮水 ml','户外 分钟','睡眠 分钟','体温 ℃','换尿布','洗澡','出牙','纪念日','观察']
const labelOf=kind=>(types.find(x=>x.id===kind)||{label:kind}).label
function summary(s,from,to){
 const month=d=>d>=from&&d<=to
 const {logs=[],care={},tasks=[],media=[],firsts=[]}=s.space
 const actual=[...s.records,...(s.history||[])].filter(x=>month(day(x.time)))
 const count=kind=>actual.filter(x=>x.kind===kind).length
 const amount=stats.milkTotal(actual)
 // 统一记录口径：同一餐/活动按 group 只计一次，旧版「用餐」日志只在其对应统一记录不存在时计入（同天有其他新餐次也不整日忽略）。
 const selected=logs.filter(x=>month(x.day))
 const allLogs=logs||[]
 const mealCount=stats.mealCount(actual,allLogs,from,to)
 const done=(care.done||[]).filter(x=>month(x.date))
 const tally=k=>done.filter(x=>x.type===k).length
 const playCount=stats.playCount(actual,care.done||[],from,to)
 const sum=k=>selected.filter(x=>x.kind===k).reduce((a,x)=>a+(parseFloat(x.text)||0),0)
 const top=type=>{
   const histogram=new Map()
   for(const x of done.filter(x=>x.type===type))histogram.set(x.title,(histogram.get(x.title)||0)+1)
   return [...histogram].sort((a,b)=>b[1]-a[1])[0]?.[0]
 }
 const first=Object.entries(care.skills||{}).filter(([,v])=>month(v.date)).map(([k])=>k)
 const tracked=sleepLib.minutesBetween(s.space.sleep||sleepLib.fresh(),from,to)
 const sleepLine=tracked.total>0
   ?'睡眠 '+sleepLib.fmt(tracked.total)+(tracked.night?'（夜间 '+sleepLib.fmt(tracked.night)+'）':'')+(tracked.recordedDays<3?' · 记录不足 3 天，不做预测':'')
   :'睡眠 '+(sum('睡眠 分钟')?sum('睡眠 分钟')+' 分钟':count('sleep')?count('sleep')+' 笔，未统计时长（仅文字备注不折算）':'未记录')
 const rangeFirsts=firsts.filter(x=>x&&month(x.date))
 return ['喝奶 '+(amount?amount+' ml':'未记录')+' · 辅食 '+(mealCount?mealCount+' 次':'未记录'),
  sleepLine+' · 户外 '+(sum('户外 分钟')?sum('户外 分钟')+' 分钟':'未记录'),
  '绘本 '+(tally('book')||'未记录')+' · 亲子活动 '+(playCount||'未记录')+' · 玩具 '+(tally('toy')||'未记录'),
  top('book')?'常读的书 · '+top('book'):'',top('toy')?'常玩 · '+top('toy'):'',
  first.length?'学会了 '+first.join('、'):'',
  rangeFirsts.length?'第一次 '+rangeFirsts.length+' 次 · '+rangeFirsts.slice(0,3).map(x=>x.title).join('、'):'',
  '照片及视频 '+(media.filter(x=>month(x.day)).length||'未记录')+' · 完成任务 '+(tasks.filter(t=>t.done&&month(t.done)).length||'未记录')].filter(Boolean).join('\n')
}
function growth(h){
 const {s,q,io,row,button:b,tabs,read,save,write,admin,uid,toggle}=h
 const edit=(label,fn,active)=>write&&b(label,fn,active)
 // 导出结果区分：已另存成功 / 已在本机生成但取消或转发失败 / 未生成；并注明原件与未来信件排除项。
 const exportOut=async(label,promise,extra)=>{
   let r
   try{r=await promise}catch(e){io.toast(label+'未生成：'+(e.message||'请重试'));return null}
   const tail=extra?'；'+extra:''
   if(r&&r.ok&&r.saved)io.toast(label+'已另存成功'+tail)
   else if(r&&r.local)io.toast(label+'已在本机生成，但未另存成功（'+(r.cancelled?'已取消分享':'转发失败')+'）'+tail)
   else if(r&&r.ok)io.toast(label+'已另存成功'+tail)
   else io.toast(label+'未生成，请重试'+tail)
   return r
 }
 const GROUP={records:'成长记录',care:'家庭交接',album:'家庭纪念册',display:'显示与记录',data:'数据管理'}
 const group=GROUP[q.group]?q.group:'records'
 q.group=group
 // 成员个人的大字与首页排序在显示与记录分组内维护
 if(group==='records'){
   const sub=tabs('sub',['时间轴','第一次','成长日历','报告与随访'])
   if(sub===0){

   const logs=read('logs',[])
   const prefs=h.prefs
   const enabled=categories.filter(x=>!(prefs.hide||[]).includes(x))
   row('记录成长','数值只作记录，不做发育或疾病判断。',enabled.map((kind,i)=>edit(kind,async()=>{
     const numeric=categories.indexOf(kind)<7
     const d=await io.ask('记录'+kind,[['date','日期',s.date,'date'],['value',kind,'',numeric?'decimal':'textarea'],['note','备注','']])
     if(!d)return
     check(d.date&&d.date<=s.date&&d.date>=s.baby.birthday&&d.value&&(!numeric||(+d.value>=0&&isFinite(+d.value))),'请检查日期和记录值')
     logs.unshift({kind,text:d.value+(d.note?' · '+d.note:''),by:s.name,day:d.date,time:Date.now()})
     await save('logs',logs)
   })))
   const firsts=read('firsts',[])
   row('今天学会了 · 第一次','成长树、纪念册和周报共用同一份记录；改日期或撤销后各处一致，附带媒体受家庭媒体权限保护。',[edit('记第一次',async()=>{
     const n=await io.ask('记下第一次',[['title','学会了什么',''],['date','发生日期',s.date,'date'],['note','观察或想说的话','','textarea']])
     if(!n)return
     check(n.title&&n.date&&n.date<=s.date&&n.date>=s.baby.birthday,'请填写内容并核对日期')
     firsts.unshift({id:'ft-'+uid(),title:n.title.trim().slice(0,40),date:n.date,note:(n.note||'').trim().slice(0,200),by:s.name,createdAt:Date.now()})
     await save('firsts',firsts)
   },true)])
   for(const f of firsts.slice(0,8)){
     row(f.title,f.date+' · '+f.by+(f.note?'\n'+f.note:'')+(f.media?'\n已附'+(f.media.type==='video'?'视频':'照片')+'，可在纪念册查看':''),[
       edit('改日期',async()=>{
         const d=await io.ask('修改第一次的日期',[['date','发生日期',f.date,'date']])
         if(!d)return
         check(d.date&&d.date<=s.date&&d.date>=s.baby.birthday,'请核对日期')
         f.date=d.date;await save('firsts',firsts)
       }),
       edit('修改内容',async()=>{
         const d=await io.ask('修改第一次',[['title','学会了什么',f.title],['note','观察或想说的话',f.note||'','textarea']])
         if(!d)return
         check(d.title&&d.title.trim(),'请填写内容')
         f.title=d.title.trim().slice(0,40);f.note=(d.note||'').trim().slice(0,200);await save('firsts',firsts)
       }),
       edit('撤销',async()=>{
         if(await io.confirm('撤销这条第一次？附带的媒体会从纪念册移出引用，原件不会被删除。'))await save('firsts',firsts.filter(x=>x!==f))
       })
     ])
   }
   const sl=sleep.ensure(JSON.parse(JSON.stringify(read('sleep',sleep.fresh()))))
   if(sl.active)row('睡眠中 · '+sleep.fmt(sleep.elapsed(sl.active,Date.now())),sleep.clock(sl.active.start)+' 入睡 · '+sl.active.byName+'\n可在首页「醒来了」结束，或由另一位照护人接手结束。')
   for(const se of sl.sessions.slice(0,5)){
     row('睡眠 '+sleep.fmt(Math.round(Math.max(0,se.end-se.start)/60000)),day(se.start)+' '+clock(se.start)+' → '+day(se.end)+' '+clock(se.end)+' · '+se.byName+(se.endedByName?' → '+se.endedByName:'')+(Array.isArray(se.edits)&&se.edits.length?' · 已修正 '+se.edits.length+' 次':''),[
       edit('修正时间',async()=>{
         const a=await io.ask('修正睡眠时间',[['sd','入睡日期',day(se.start),'date'],['st','入睡时间',clock(se.start),'time'],['ed','醒来日期',day(se.end),'date'],['et','醒来时间',clock(se.end),'time']])
         if(!a||!a.sd||!a.st||!a.ed||!a.et)return
         const startAt=records.timeOf(a.sd,a.st),endAt=records.timeOf(a.ed,a.et)
         check(Number.isFinite(startAt)&&Number.isFinite(endAt),'请检查日期和时间')
         sleep.correct(sl,{id:s.me,name:s.name,role:s.role},{id:se.id,start:startAt,end:endAt},Date.now())
         await save('sleep',sl)
       })
     ])
   }
   {
     const today=s.date
     const dates=Array.from({length:7},(_,i)=>offset(today,i-6))
     const tr=sleep.trend(sl,dates,Date.now())
     row('近 7 天睡眠趋势',tr.rows.map(r=>r.date.slice(5)+' '+ (r.total>0?sleep.fmt(r.total)+(r.night?'（夜 '+r.night+' 分）':''):'未记录')).join('\n')+'\n'+(tr.insufficient?'有记录的天数不足 3 天，暂不计算平均或预测；未记录不代表没有睡。':'有记录 '+tr.recordedDays+' 天，日均 '+sleep.fmt(tr.avg)+'。仅统计已按起止时刻记录或修正的睡眠。'))
   }
   const word=h.search()
   const fromRecord=r=>{
     const tag=[r.group?'同一次':'',r.suspected?'疑似重复·仅标记':'',r.editCount?'已修改 '+r.editCount+' 次':''].filter(Boolean).join(' · ')
     return {kind:labelOf(r.kind),text:r.value+(tag?' · '+tag:''),day:day(r.time),time:r.time,by:r.by}
   }
   const history=logs.concat([...s.records,...(s.history||[])].map(fromRecord)).sort((a,b)=>b.day.localeCompare(a.day)||b.time-a.time)
   for(const r of h.pages(history.filter(r=>(r.kind+r.text+r.day).toLowerCase().includes(word))))row(r.kind+' · '+r.text,r.day+'　'+r.by,[admin&&logs.includes(r)&&b('撤回',async()=>{if(await io.confirm('撤回此条记录？')){logs.splice(logs.indexOf(r),1);await save('logs',logs)}})])
   // 长期明细按宝宝与日期分页读取；摘要只保存最近有限天数，不当作完整历史。
   row('归档明细（按日期分页）','按天读取云端原始日记录，不受摘要 32 天限制。归档索引最多保留约 1000 个有记录日期。',[
     b(h.archive?'重新加载':'加载更早记录',async()=>{
       const first=!h.archive
       let res
       try{res=await store.send('history',first?{limit:7}:{before:h.archive.nextBefore,limit:7})}
       catch(e){io.toast(e.message||'读取归档失败');return}
       if(!res.archive)return
       h.archive={days:(first?[]:h.archive.days).concat(res.archive.days),nextBefore:res.archive.nextBefore,hasMore:res.archive.hasMore,total:res.archive.total}
       h.s=res
     }),
     h.archive&&b('收起归档',()=>{h.archive=null})
   ])
   if(h.archive){
     row('共 '+h.archive.total+' 个有记录日期','已加载 '+h.archive.days.length+' 天')
     for(const d of h.archive.days){
       row(d.date+' · '+d.records.length+' 条','',[],'heading')
       if(!d.records.length)row('这一天没有记录','撤回或移出后的记录不会出现在归档里。')
       for(const r of d.records)row(labelOf(r.kind)+' · '+r.stamp,r.value+' · '+r.by+(r.group?' · 同一次记录':'')+(r.editCount?' · 已修改 '+r.editCount+' 次':''))
     }
     if(h.archive.hasMore)row('还有更早的记录','再次点击「加载更早记录」继续向前分页。')
   }

   }else if(sub===1){
   const firsts=read('firsts',[])
   row('今天学会了 · 第一次','成长树、纪念册和周报共用同一份记录；改日期或撤销后各处一致，附带媒体受家庭媒体权限保护。',[edit('记第一次',async()=>{
     const n=await io.ask('记下第一次',[['title','学会了什么',''],['date','发生日期',s.date,'date'],['note','观察或想说的话','','textarea']])
     if(!n)return
     check(n.title&&n.date&&n.date<=s.date&&n.date>=s.baby.birthday,'请填写内容并核对日期')
     firsts.unshift({id:'ft-'+uid(),title:n.title.trim().slice(0,40),date:n.date,note:(n.note||'').trim().slice(0,200),by:s.name,createdAt:Date.now()})
     await save('firsts',firsts)
   },true)])
   for(const f of firsts.slice(0,8)){
     row(f.title,f.date+' · '+f.by+(f.note?'\n'+f.note:'')+(f.media?'\n已附'+(f.media.type==='video'?'视频':'照片')+'，可在纪念册查看':''),[
       edit('改日期',async()=>{
         const d=await io.ask('修改第一次的日期',[['date','发生日期',f.date,'date']])
         if(!d)return
         check(d.date&&d.date<=s.date&&d.date>=s.baby.birthday,'请核对日期')
         f.date=d.date;await save('firsts',firsts)
       }),
       edit('修改内容',async()=>{
         const d=await io.ask('修改第一次',[['title','学会了什么',f.title],['note','观察或想说的话',f.note||'','textarea']])
         if(!d)return
         check(d.title&&d.title.trim(),'请填写内容')
         f.title=d.title.trim().slice(0,40);f.note=(d.note||'').trim().slice(0,200);await save('firsts',firsts)
       }),
       edit('撤销',async()=>{
         if(await io.confirm('撤销这条第一次？附带的媒体会从纪念册移出引用，原件不会被删除。'))await save('firsts',firsts.filter(x=>x!==f))
       })
     ])
   }

   }else if(sub===2){

   const cal=calendar.ensure(JSON.parse(JSON.stringify(read('calendar',calendar.fresh()))))
   const month=q.month||s.date.slice(0,7)
   const imgs=calendar.images(s.space||{})
   const pickCover=date=>edit('选封面',async()=>{
     if(!imgs.length){io.toast('先在纪念册添加照片，或给第一次附照片');return}
     const labels=imgs.map((x,i)=>(i+1)+'. '+(x.title||x.source||'照片')+'（'+x.source+'）')
     const a=await io.ask('选择 '+date+' 的封面',[['pick','从已有照片中选一张（不重复保存原件）',labels[0],labels]])
     if(!a)return
     const asset=imgs[labels.indexOf(a.pick)]
     if(!asset)return
     calendar.setCover(cal,date,asset)
     await save('calendar',cal)
   })
   row('成长日历 · '+month,'每天可选一张已有照片作封面；按事件发生时的双月龄查看照片、第一次、留言与睡眠。保留原始记录，封面只引用照片原件不重复存储。',[
     b('上月',()=>{q.month=calendar.addMonth(month,-1);q.calDay=''}),b('本月',()=>{q.month=s.date.slice(0,7);q.calDay=''}),
     b('下月',()=>{q.month=calendar.addMonth(month,1);q.calDay=''}),
     b('导出本月日历',async()=>{const data=calendar.exportMonth(s,cal,month);await exportOut('本月日历',io.exportFile('morning-calendar-'+month+'.json',JSON.stringify(data)),'不含原件与未来信件')})
   ])
   const days=calendar.monthDays(s,cal,month)
   if(!days.length)row('这个月还没有记录或封面','空白月份不虚构数据；有记录或设置封面后会出现在日历中。')
   for(const d of days){
     const weekday='日一二三四五六'[new Date(Date.parse(d.date+'T00:00:00Z')).getUTCDay()]
     const age=calendar.ageAt(s.baby,d.date)
     row(d.date.slice(5)+' 周'+weekday+(d.cover?' · 已选封面':'')+' · '+d.count+' 条',age?'当天月龄 '+age.corrected+' · 实际 '+age.actual:'',[
       b(q.calDay===d.date?'收起当天':'查看当天',()=>{q.calDay=q.calDay===d.date?'':d.date}),
       edit(d.cover?'换封面':'选封面',()=>pickCover(d.date)),
       d.cover&&edit('移出封面',async()=>{if(await io.confirm('移出 '+d.date+' 的封面？可在日历下方「已移出封面」恢复，原始照片不受影响。')){calendar.removeCover(cal,d.date,Date.now());await save('calendar',cal)}})
     ],'card',d.cover||'')
   }
   if(q.calDay){
     const events=calendar.eventsOn(s,q.calDay)
     row(q.calDay+' · 当天事件 · '+events.length+' 条','每条按事件发生当天的双月龄显示；原始记录不改写。',[],'heading')
     if(!events.length)row('这一天没有更多事件','')
     for(const e of events){
       row((e.stamp?e.stamp+' ':'')+e.title,e.text+(e.by?'\n记录人 '+e.by:'')+(e.age?' · 事件时纠正 '+e.age.corrected+' / 实际 '+e.age.actual:''),e.media?[b(e.media.type==='video'?'播放视频':'查看照片',()=>io.show(e.media))]:[], 'card')
     }
   }
   if(cal.trash.length){
     row('已移出封面 · 可恢复','移出封面只影响日历展示，原照片与记录仍在；点「恢复」会放回对应日期（若该日期已有新封面则保留新封面）。')
     for(const t of cal.trash.slice(0,6))row(t.date+' · 已移出',new Date(t.removedAt).toISOString().slice(0,10),[edit('恢复',async()=>{calendar.restoreCover(cal,cal.trash.indexOf(t));await save('calendar',cal)})],'card',t.cover)
   }
   row('缩略图与容量','封面以缩略图方式展示并复用已保存照片（上传照片时已使用压缩图选项），不重复保存原件。视频额度与原件备份见「更多」。')

   }else{

   const n=tabs('period',['日','近七日','本月'])
   const from=n===2?s.date.slice(0,8)+'01':offset(s.date,n===1?-6:0)
   const report=summary(s,from,s.date)
   row(s.baby.name+'的成长报告',from+' 至 '+s.date+'\n\n'+report,[b('保存报告图片',()=>io.report(s.baby.name+'的成长报告',from+' 至 '+s.date+'\n'+report))])
   row('统计口径','仅按家人录入的数据汇总。手写的睡眠备注不折算为分钟，请使用「睡眠 分钟」。没有记录的项目不能推断为零；同一餐的补充记录只计一次。')
   const span=tabs('trendSpan',['近 7 天','近 30 天'])
   const days=span===1?30:7
   const space=s.space||{}
   const sl=trends.sleepRows(space,s.date,days)
   const mk=trends.milkRows(s,s.date,days),ml=trends.mealRows(s,s.date,days)
   const hh=trends.growthRows(space,s.date,days,'身高 cm'),ww=trends.growthRows(space,s.date,days,'体重 kg')
   const rd=trends.readingRows(s,space,s.date,days),ac=trends.activityRows(s,space,s.date,days)
   row('睡眠趋势 · '+days+' 天',trends.line(sl,' 分钟')+'\n'+trends.summaryText(sl,' 分钟','睡眠')+'\n请以家庭「睡眠」记录的起止时刻为准；未记录的日子不显示为 0。')
   row('进食趋势 · '+days+' 天','奶量：'+trends.line(mk,' ml')+'\n辅食次数：'+trends.line(ml,' 次')+'\n'+trends.summaryText(mk,' ml','奶量')+'\n'+trends.summaryText(ml,' 次','辅食'))
   row('身高体重 · '+days+' 天','身高：'+trends.line(hh,' cm')+'\n体重：'+trends.line(ww,' kg')+'\n仅显示已记录的日期，空白为「未记录」，不补零、不连线推测。')
   row('阅读与活动 · '+days+' 天','阅读：'+trends.line(rd,' 本')+'\n亲子活动：'+trends.line(ac,' 次')+'\n'+trends.summaryText(rd,' 本','阅读')+'\n'+trends.summaryText(ac,' 次','亲子活动'))
   const wk=trends.weekly(s,space,s.date,7)
   row('周报预览 · '+wk.from+' 至 '+wk.to,wk.lines.join('\n'),[b('保存周报图片',()=>io.report(wk.title,wk.lines.join('\n')))])
   if(!Array.isArray(q.exportSel))q.exportSel=trends.ALL_SECTIONS.slice()
   const fup=trends.followup(s,space,s.date,q.exportSel,days)
   row('随访摘要 · 选择要包含的项目','只导出勾选的项目；缺失数据写明「未记录」，仅作就诊沟通参考，不做诊断。',trends.ALL_SECTIONS.map(k=>b((q.exportSel.includes(k)?'✓ ':'')+trends.SECTIONS[k].label,()=>{q.exportSel=toggle(q.exportSel,k)})))
   row('随访摘要预览',fup.text,[b('保存摘要图片',()=>io.report(fup.title,fup.text)),b('导出所选（JSON）',()=>exportOut('随访摘要',io.exportFile('morning-followup-'+s.date+'.json',JSON.stringify({app:'morning-baby',kind:'followup',title:fup.title,from:fup.from,to:fup.to,selected:fup.selected,text:fup.text,data:fup.data,note:'仅含所选项目，缺失为 null 或未记录；不含媒体原件，也不含未来信件正文与录音'})),'不含原件与未来信件'))],'card')
   row('家长就诊备注',(h.prefs&&h.prefs.followNote)||'未填写',[admin&&b('编辑备注',async()=>{
     const d=await io.ask('就诊备注',[['note','想和医生沟通的问题或观察（300 字内）',(h.prefs&&h.prefs.followNote)||'','textarea']])
     if(d)await save('prefs',{...h.prefs,followNote:String(d.note||'').trim().slice(0,300)})
   })])
   row('提醒方式','站内提醒为基础：待办与周报只在打开小程序时显示，不依赖订阅消息。订阅消息需当前主体有可用模板、成员自愿授权并在真机验证；当前未配置模板，不使用订阅消息也不影响站内提醒、周报、随访摘要和导出。')

   }
   return
 }
 if(group==='care'){
   const care=s.care
   if(care){
     const careLine=care.caregiver?(care.caregiver.name+' 照护中 · 自 '+care.sinceText+(care.pending?('\n待确认：'+care.pending.from.name+' 发起交接'+(care.pending.to?'给 '+care.pending.to.name:'等待家人接手')+(care.pending.note?' · '+care.pending.note:'')):'')):'暂未指定照护人'
     row('当前照护与交接',careLine,[
       b('回今天处理',()=>{if(typeof wx!=='undefined'&&wx.switchTab)wx.switchTab({url:'/pages/home/index'})})
     ])
     if(care.slip){
       const sl=care.slip
       row('交接单 · 自 '+(sl.sinceText||care.sinceText),['饮食：'+(sl.food||[]).map(x=>x.time+' '+x.by+' · '+x.value).join('；')||'暂无','睡眠：'+(sl.sleep||[]).map(x=>x.time+' '+x.by+' · '+x.value).join('；')||'暂无','留言：'+(sl.messages||[]).map(x=>x.time+' '+x.by+' · '+x.value).join('；')||'暂无','未办事项：'+(sl.undone||[]).map(x=>x.date+' '+x.clock+' '+x.title+' · '+x.owner).join('；')||'暂无'].join('\n'))
     }
   }

   const tasks=read('tasks',[])
   const today=s.date
   const form=async(item)=>{
     const a=await io.ask('照护日程',[['title','任务或提醒',item?item.title:''],['date','日期',item?item.date:today,'date'],['clock','时间',item?item.clock:'09:00','time'],['owner','负责人',item?item.owner:'全家',['全家',...s.members.map(m=>m.name)]],['type','类别',item?item.type:'交接',['交接','体检','疫苗预约','生日','喂养','阅读','户外','自定义']]])
     if(!a)return
     check(a.title&&a.date&&a.clock,'请补充日期时间和内容')
     if(item)Object.assign(item,a,{seen:[]})
     else tasks.unshift({...a,id:uid(),by:s.name,seen:[]})
     await save('tasks',tasks)
   }
   row('家庭待办','打开小程序查看到期事项。提醒只在应用内显示。',[edit('新增提醒',()=>form(),true)])
   tasks.sort((a,b)=>Number(!!a.done)-Number(!!b.done)||Number(!!b.pin)-Number(!!a.pin)||(a.date+a.clock).localeCompare(b.date+b.clock))
   for(const t of h.pages(tasks)){
     const change=async v=>{Object.assign(t,v);await save('tasks',tasks)}
     row((t.pin?'置顶 · ':'')+(t.done?'已完成 · ':t.date<today?'已逾期 · ':'')+t.title,
       t.type+' · '+t.owner+' · '+t.date+' '+t.clock+'\n'+t.by+' 创建 · '+t.seen.length+' 人已读'+(t.done?' · '+t.finishedBy+' 完成':''),
       [edit(t.done?'重新打开':'完成',()=>change({done:t.done?'':today,finishedBy:s.name}),!t.done),
        !t.seen.includes(s.me)&&edit('已读',()=>change({seen:[...t.seen,s.me]})),
        edit(t.pin?'取消置顶':'置顶',()=>change({pin:!t.pin})),edit('编辑',()=>form(t))])
   }

   return
 }
 if(group==='album'){
   const sub=tabs('sub',['照片与视频','未来信件','100 件小事'])
   if(sub===0){

   const media=read('media',[])
   const used=media.filter(x=>x.type==='video').reduce((n,x)=>n+x.size,0)
   const cap=h.prefs.cap||500
   const upload=type=>async()=>{
     const file=await io.pick(type)
     if(!file)return
     check(file.size>0&&file.size<=20971520,'单个文件最多 20 MB')
     if(type==='video')check(used+file.size<=cap*1048576,'视频空间不足')
     const a=await io.ask('成长纪念',[['title','纪念时刻',''],['date','日期',s.date,'date'],['note','想对宝宝说的话','','textarea']])
     if(!a)return
     check(a.date&&a.date<=s.date&&a.title,'请确认日期及标题')
     const asset=await io.persist(file)
     media.unshift({...asset,id:uid(),title:a.title,day:a.date,note:a.note,type,by:s.name})
     await save('media',media)
   }
   row('成长纪念册','视频已用 '+(used/1048576).toFixed(1)+' / '+cap+' MB · 单个文件上限 20 MB。演示空间还受设备限制。',[edit('添加照片',upload('image'),true),edit('添加视频',upload('video'))])
   for(const f of read('firsts',[]).filter(x=>x&&x.media).slice(0,6)){
     row('第一次 · '+f.title,f.date+' · '+f.by+(f.note?'\n'+f.note:''),[b(f.media.type==='video'?'播放视频':'查看照片',()=>io.show(f.media))],'card',f.media)
   }
   for(const m of h.pages(media.slice().sort((a,b)=>b.day.localeCompare(a.day)),5)){
     row(m.title,m.day+' · '+m.by+'\n'+m.note,[b(m.type==='image'?'查看照片':'播放视频',()=>io.show(m)),admin&&b('移出相册',async()=>{
       if(await io.confirm('从相册移出？已保存的原文件不会被覆盖。'))await save('media',media.filter(x=>x.id!==m.id))
     })],'card',m)
   }

   }else if(sub===1){
   if(q.letterChild!==s.child){q.letterChild=s.child;q.letterItems=undefined;q.lettersNext=undefined;q.lettersHasMore=undefined;q.letter=undefined}
   const letterList=Array.isArray(q.letterItems)?q.letterItems:(s.letters||[])
   const lettersHasMore=q.lettersHasMore!==undefined?q.lettersHasMore:!!s.lettersHasMore
   const lettersNext=q.lettersNext!==undefined?q.lettersNext:(s.lettersNext||'')
   row('写给未来的早安','写文字或录音，按当前宝宝保存，设定开信日与可见成员。提前只显示信封标题、收信人与开信日；正文与录音由服务端在到期且你属于可见成员时返回，未到期内容不进入普通家庭快照、缓存或导出。未到期信件仅保存在云端，请勿当作永久保管；换设备需使用同一微信身份，并由管理员定期备份云端数据。',[
     write&&b('写一封信',async()=>{
       const recipients=[{label:'全家（当前及以后的家庭成员）',value:'*'}].concat(s.members.filter(m=>m.id!==s.me).map(m=>{
         const roleLabel=m.role==='admin'?'管理员':m.role==='carer'?'照护成员':'只读成员'
         return {label:m.name+'（'+roleLabel+' · 成员 '+m.id+'）',value:m.id}
       }))
       const labels=recipients.map(r=>r.label)
       const a=await io.ask('写给未来的早安',[['title','信封标题（不剧透内容，40 字内）',''],['to','可见成员（按成员 ID 区分同名家人）',labels[0],labels],['date','开信日期',offset(s.date,30),'date'],['clock','开信时间','09:00','time'],['text','信件正文（到期后才能查看，2000 字内）','','textarea'],['rec','附带录音',['否','是'][0],['否','是']]])
       if(!a)return
       check(a.title&&a.text&&a.date&&a.clock,'请填写信封标题、正文和开信时间')
       const openAt=records.timeOf(a.date,a.clock)
       check(Number.isFinite(openAt)&&openAt>Date.now(),'开信时间需晚于现在（以服务器时间为准）')
       const rec=recipients[labels.indexOf(a.to)]
       check(rec,'请选择可见成员')
       let audio=null
       if(a.rec==='是'){
         const file=await io.pick('audio')
         check(file,'未选择录音')
         check(file.size>0&&file.size<=20971520,'请选择 20 MB 以内的音频')
         audio=await io.persist(file)
       }
       const whoLabel=rec.value==='*'?'全家（当前及以后的家庭成员）':rec.label
       if(!await io.confirm('确认信封信息：\n标题：'+a.title.trim()+'\n可见成员：'+whoLabel+'\n开信时间：'+a.date+' '+a.clock+'\n到期前仅显示信封信息，正文与录音由服务端校验后返回。'))return
       try{const res=await store.send('letterSave',{title:a.title.trim(),text:a.text.trim(),to:[rec.value],openAt,audio});h.s=res;q.letterItems=res.letters||[];q.lettersNext=res.lettersNext||'';q.lettersHasMore=!!res.lettersHasMore;io.toast('信已封存，等待开信日')}
       catch(e){io.toast(e.message||'未能保存信件')}
     }),
     b(letterList.length?'刷新信封':'查看我的信封',async()=>{
       try{const res=await store.send('letters');h.s=res;q.letterItems=res.letters||[];q.lettersNext=res.lettersNext||'';q.lettersHasMore=!!res.lettersHasMore;io.toast((res.lettersTotal||(res.letters||[]).length)?'共 '+(res.lettersTotal||(res.letters||[]).length)+' 封可见信封':'还没有可见的信封')}
       catch(e){io.toast(e.message||'读取信封失败')}
     })
   ].filter(Boolean))
   for(const e of letterList){
     const created=Number(e.createdAt)||0
     const envInfo=' 写于 '+day(created)+' '+clock(created)+' · 开信 '+day(e.openAt)+' '+clock(e.openAt)+' · 可见：'+e.to.join('、')+(e.due?' · 已到开信日':' · 未到期，仅显示信封信息')
     row('信封 · '+e.title,e.author+envInfo,[
       b(e.due?'打开信封':'查看信封',async()=>{
         try{const res=await store.send('letterOpen',{id:e.id});h.s=res;if(res.letter){q.letter=res.letter;io.toast('已打开信封')}else io.toast('尚未到开信日，仅显示信封信息')}
         catch(err){io.toast(err.message||'暂时不能打开')}
       })
     ])
   }
   if(lettersHasMore)row('更多信封','已加载 '+letterList.length+' 封，还有更早的信封可回查。',[
     b('加载更多信封',async()=>{
       try{const res=await store.send('letters',{before:lettersNext});h.s=res;q.letterItems=letterList.concat(res.letters||[]);q.lettersNext=res.lettersNext||'';q.lettersHasMore=!!res.lettersHasMore}
       catch(e){io.toast(e.message||'读取失败')}
     })
   ])
   if(q.letter){
     const l=q.letter
     row('信件 · '+l.title,l.authorName+' 写于 '+day(l.createdAt)+' '+clock(l.createdAt)+' · 开信于 '+day(l.openedAt||Date.now())+' '+clock(l.openedAt||Date.now())+'\n\n'+l.text,[
       l.audio?b('播放信内录音',async()=>{
         if(!l.audioUrl){io.toast(l.audioUnavailable?'录音暂不可用':'录音暂不可播放，请重试');return}
         try{const a=io.audio();a.load(l.audioUrl,0);await a.play()}catch(e){io.toast('录音播放失败，请核对网络')}
       }):null
     ].filter(Boolean))
   }

   }else{

   const list=read('wishes',[])
   const who={id:s.me,name:s.name,role:s.role}
   const names=id=>{const m=s.members.find(x=>x.id===id);return m?m.name:'家人'}
   const commit=async()=>{await save('wishes',list)}
   const act=(label,fn,on)=>write&&b(label,fn,on)
   const doneCount=list.filter(w=>w&&w.done).length
   row('我们的 100 件小事','完全可选的家庭愿望清单：可以认领、一起完成、补充照片和故事，也可以跳过或换一个。没有强制进度、连续打卡或排名。'+(list.length?' 已一起完成 '+doneCount+' 件 / 当前清单 '+list.length+' 件。':''),[
     act('添加小事',async()=>{
       const a=await io.ask('添加一件小事',[['title','想一起做的小事（40 字内）',''],['note','备注（可选）','']])
       if(!a)return
       try{wishes.add(list,{id:uid(),title:a.title,note:a.note,by:s.me,byName:s.name});await commit()}
       catch(e){io.toast(e.message||'未能添加')}
     },true),
     act('从可选愿望挑一件',async()=>{
       const rest=wishes.remainingIdeas(list)
       if(!rest.length){io.toast('可选愿望都已在清单里，可以自己添加');return}
       const a=await io.ask('可选愿望（共 '+rest.length+' 条，仅作灵感）',[['pick','挑一件想做的事',rest[0],rest]])
       if(!a||!rest.includes(a.pick))return
       wishes.add(list,{id:uid(),title:a.pick,by:s.me,byName:s.name});await commit()
     })
   ])
   if(!list.length)row('清单还是空的','添加自家想法或从可选愿望里挑一件；不添加也完全不影响其他功能。')
   for(const w of list){
     const owners=(w.owners||[]).map(names).join('、')
     row((w.skipped?'已跳过 · ':'')+w.title,(w.done?'一起完成：'+(w.doneBy||[]).map(names).join('、')+' · '+w.done+' · ':'')+(owners?'认领：'+owners:'')+(w.note?'\n'+w.note:'')+(w.story?'\n故事：'+w.story:'')+(w.photo?'\n已附照片':'')+(w.skipped&&!w.done?'\n已跳过，不参与完成统计，可随时恢复':''),
       [ !w.done&&act((w.owners||[]).includes(s.me)?'取消认领':'认领',async()=>{try{wishes.claim(w,who);await commit()}catch(e){io.toast(e.message||'未能认领')}},(w.owners||[]).includes(s.me)),
         !w.done&&act('一起完成',async()=>{
           if(!await io.confirm('把「'+w.title+'」记为今天一起完成？完成后会保留认领人和故事。'))return
           try{wishes.complete(w,who,s.date);await commit()}catch(e){io.toast(e.message||'未能完成')}
         }),
         w.done&&act('撤销完成',async()=>{if(await io.confirm('撤销完成？故事与照片会保留，可再次完成。')){wishes.reopen(w);await commit()}}),
         !w.done&&act(w.skipped?'恢复':'跳过',async()=>{try{wishes.skip(w);await commit()}catch(e){io.toast(e.message||'未能跳过')}}),
         act(w.done?'补充故事与照片':'换一个',async()=>{
           const a=await io.ask(w.done?'补充故事与照片':'更换这件小事',[['title','标题',w.title],['story','小故事或想说的话（可选）',w.story||'','textarea'],['photo','添加/更换照片',['否','是'][0],['否','是']]])
           if(!a)return
           if(!w.done){
             check(a.title&&a.title.trim(),'请填写标题')
             w.title=a.title.trim().slice(0,40);w.note='';w.skipped=false
             if(a.story&&a.story.trim())w.note=a.story.trim().slice(0,120)
             await commit();return
           }
           let photo=w.photo
           if(a.photo==='是'){
             const f=await io.pick('image')
             if(f){try{photo=await io.persist(f)}catch(e){io.toast(e.message||'照片上传失败');return}}
           }
           wishes.story(w,a.story,s.name,photo);await commit()
         }),
         w.done&&w.photo&&b('查看照片',()=>io.show(w.photo)),
         act('移除',async()=>{if(await io.confirm('从清单移除「'+w.title+'」？已完成的记录与照片仍保留在家庭记录与媒体中。')){list.splice(list.indexOf(w),1);await commit()}})
       ].filter(Boolean),'card',w.photo)
   }
   return
   }
   return
 }
 if(group==='display'){
   const myLarge=ui.largeFor(s.me,h.prefs)
   const order=ui.get(s.me).order
   row('我的显示','只影响当前成员自己的界面；其他家人的显示不变。',[
     b('我的大字：'+(myLarge?'已开启':'关闭'),()=>{ui.save(s.me,{large:!myLarge})},myLarge)
   ])
   row('首页模块排序','只影响自己的首页，顶部宝宝、当前状态、今日汇总、后续安排与快捷记录保持固定。',order.map(k=>b((k==='activities'?'活动':k==='nextMeal'?'下一餐':k==='messages'?'置顶留言':'时间轴')+' ↑',()=>ui.save(s.me,{order:ui.move(order,k,-1)}))).concat(order.map(k=>b((k==='activities'?'活动':k==='nextMeal'?'下一餐':k==='messages'?'置顶留言':'时间轴')+' ↓',()=>ui.save(s.me,{order:ui.move(order,k,1)})))))
   if(admin)row('记录开关','高亮表示开启；关闭只隐藏入口，不删除历史。',types.map(t=>b(t.label,async()=>{
     try{const next=await store.send('toggle',{kind:t.id,on:!s.enabled.includes(t.id)});h.s=next}catch(e){io.toast(e.message||'未能保存')}
   },s.enabled.includes(t.id))))
   if(admin){

   row('切换宝宝','每位宝宝有独立的档案、日程、记录和歌单。',s.children.map(x=>b(x.name,async()=>{
     io.player().reset()
     await store.send('selectChild',{target:x.id,history:true});h.s=await store.send('read',{history:true,slip:true});q.group='records';q.sub=0;h.archive=null
   },x.id===s.child)))
   if(admin){
     row('家庭设置','家庭默认大字适用于吃饭、陪伴、音乐和成长页面；每位成员可在首页「排序与大字」里只为自己开关大字。默认实际年龄满两岁后按实际月龄筛选，可按随访建议继续使用纠正月龄。',[
       b('新增宝宝',async()=>{
         const a=await io.ask('新增宝宝',[['name','昵称',''],['birthday','出生日期',s.date,'date'],['earlyDays','提前天数','0','number']])
         if(!a)return
         io.player().reset()
         h.s=await store.send('newChild',{baby:{...a,earlyDays:+a.earlyDays},history:true});q.group='records';q.sub=0;h.archive=null
       }),b('家庭默认大字',()=>save('prefs',{...h.prefs,large:!h.prefs.large}),h.prefs.large),
       b('满两岁继续纠正',()=>save('prefs',{...h.prefs,keepCorrected:!h.prefs.keepCorrected}),h.prefs.keepCorrected),
       b('视频总额度',async()=>{
         const a=await io.ask('视频空间',[['n','1 至 500 MB',h.prefs.cap||500,'number']])
         if(!a)return
         check(+a.n>=1&&+a.n<=500,'请输入 1 至 500')
         await save('prefs',{...h.prefs,cap:+a.n})
       })])
     row('成长记录入口','高亮表示开启。隐藏不会删除历史。',categories.map(n=>b(n,()=>save('prefs',{...h.prefs,hide:h.toggle(h.prefs.hide||[],n)}),!(h.prefs.hide||[]).includes(n))))
   }

   }
   return
 }
 // data
 const info=outbox.legacyInfo(),capInfo=outbox.capability()
 row('本机暂存与待同步','当前仅本次打开期间保留，退出可能丢失；未提供可用安全密钥保管与认证加密，已停用新的本机暂存写入。'+(info.count||info.stored?' 发现旧版本机暂存副本'+(info.count?' '+info.count+' 条':'')+'，仅在本人核对身份后同步或明确移除时清理。':''),[
   outbox.unsynced(s.me).length?b('重试同步',async()=>{
     try{const res=await require('./sync').flush(store.send,io);if(res.state)h.s=res.state;if(res.error)io.toast(res.error);else if(res.ok)io.toast('已同步 '+res.ok+' 条')}catch(e){io.toast(e.message||'同步失败')}
   }):null,
   (info.count||info.stored)?b('清理旧本机副本',async()=>{
     if(!await io.confirm('清理当前成员与宝宝在本机的旧版本机暂存副本？当前内存中的未同步记录仍会保留，退出小程序后可能丢失。'))return
     const n=outbox.clearLegacyScope();io.toast('已清理 '+n+' 条旧副本；内存未同步记录保留')
   }):null
 ].filter(Boolean))
   const space=s.space||{}
   const albums=space.media||[]
   const tracks=(space.music&&space.music.items)||[]
   const used=albums.filter(x=>x.type==='video').reduce((n,x)=>n+x.size,0)
   const cap=h.prefs.cap||500
   const size=JSON.stringify(space).length
   row('局部数据导出（当前宝宝最近记录）','只导出当前宝宝的资料、最近 32 天摘要与最近 14 个记录日；这不是完整备份。需要覆盖所有宝宝全部可访问历史与恢复校验时，请使用下方「完整备份」。导出不含媒体原件与未来信件。',[
     b('导出局部数据',async()=>{
       const pending=outbox.unsynced(s.me)
       if(pending.length){
         const go=await io.confirm('当前还有 '+pending.length+' 条待同步记录尚未进入云端，局部导出不会包含这些内容。\n建议先在首页「重试同步」后再导出。仍要导出云端已有数据吗？')
         if(!go){io.toast('已取消导出：请先同步待同步记录');return}
       }
       let full
       try{full=await store.send('read',{history:true});const page=await store.send('history',{limit:14});h.s=page}
       catch(e){io.toast(e.message||'导出失败');return}
       const data={app:'morning-baby',version:2,exportedAt:new Date().toISOString(),scope:'partial-current-child',
         note:'局部导出：仅当前宝宝最近 14 个记录日与摘要，不含全部历史、不含媒体原件与未来信件正文/录音；不是完整备份。',
         family:{name:full.name,baby:full.baby,children:full.children,members:full.members,enabled:full.enabled,prefs:full.space&&full.space.prefs},
         space:full.space,records:full.records,history:full.history||[],archive:(h.s&&h.s.archive)||{days:[]},care:full.care||null}
       if(pending.length)data.localPending={included:false,count:pending.length,note:'导出时本机有 '+pending.length+' 条待同步记录未包含，请同步后重新导出'}
       await exportOut('局部导出',io.exportFile('morning-partial-'+s.date+'.json',JSON.stringify(data)),'不含原件与未来信件')
     })
   ])
   row('完整备份（所有宝宝 · 全部可访问历史）','按服务端成员权限只读分页读取每位宝宝，不切换当前选中宝宝、不改家庭版本、不影响其他成员编辑与本机待同步队列。导出前交叉核对日期登记、归档索引与真实日明细；旧版本缺少/不完整登记时会明确标注覆盖范围受限，无法证明完整则停止并报告缺口。此操作不会自动迁移索引。仅含云端已同步数据与媒体引用；本机待同步记录需先同步，授权不包括照片/视频/音频原件与未来信件正文/录音。',[
     b('导出完整备份',async()=>{
       const pending=outbox.unsynced(s.me)
       if(pending.length){
         const go=await io.confirm('当前还有 '+pending.length+' 条待同步记录尚未进入云端，完整备份不会包含这些内容。\n建议先到首页点「重试同步」，同步成功后再导出。\n仍要只导出云端已有数据吗？')
         if(!go){io.toast('已取消导出：请先同步待同步记录');return}
       }
       try{
         const data=await fullbackup.buildFullBackup(store.send)
         const chk=fullbackup.validateBackup(data)
         if(!chk.ok){io.toast('备份核对未通过：'+chk.issues[0]);return}
         data.validation={ok:true,children:chk.children,days:chk.days,records:chk.records,complete:chk.complete,limited:chk.limited}
         if(pending.length)data.localPending={included:false,count:pending.length,note:'导出时本机有 '+pending.length+' 条待同步记录未包含，请同步后重新导出'}
         q.backupSummary=data.children.map(c=>(c.name||'宝宝')+'：'+(c.coverage.limited?((c.coverage.notes&&c.coverage.notes[0])||'暂时无法核实历史范围'):(c.coverage.emptyLabel||(c.dayTotal===0&&c.complete?'暂无日记录 · 0 天':c.dayTotal+' 天')))).join('\n')
         h.s=await store.send('read',{history:true})
         const summary=chk.children+' 位宝宝 / '+chk.days+' 天 / '+chk.records+' 条记录'
         const label=chk.complete?'完整备份':'备份（覆盖范围受限）'
         let r
         try{r=await io.exportFile('morning-full-backup-'+s.date+'.json',JSON.stringify(data))}
         catch(e){io.toast(label+'未生成：'+(e.message||'请重试'));return}
         const tail='（不含原件与未来信件'+(pending.length?'，不含 '+pending.length+' 条待同步':'')+'）'
         if(r&&r.ok&&r.saved)io.toast((chk.complete?'完整备份已另存成功：'+summary:label+'已另存成功：'+summary)+tail)
         else if(r&&r.local)io.toast(label+'已在本机生成，但未另存成功（'+(r.cancelled?'已取消分享':'转发失败')+'）：'+summary+tail)
         else if(r&&r.ok)io.toast((chk.complete?'完整备份已另存成功：'+summary:label+'已另存成功：'+summary)+tail)
         else io.toast(label+'未生成，请重试')
       }catch(e){io.toast(e.message||'完整备份失败，请重试；未成功前请勿当作已备份')}
     }),
     b('恢复演练（只读校验）',async()=>{
       const file=await io.pick('backup')
       if(!file)return
       let data
       try{data=JSON.parse(String(await io.readText(file.path)))}catch(e){io.toast('备份文件无法解析');return}
       const v=fullbackup.validateBackup(data)
       if(!v.ok){io.toast('校验未通过：'+v.issues[0]);return}
       const scope=v.limited?'（覆盖范围受限：'+((data.coverage&&data.coverage.notes&&data.coverage.notes[0])||'旧版本缺少日期登记')+'）':''
       if(!await io.confirm('恢复演练校验通过：'+v.children+' 位宝宝、'+v.days+' 天、'+v.records+' 条记录。'+scope+'\n本次只读校验，不会覆盖现有家庭数据；实际恢复需管理员在维护窗口按云端备份流程执行。'))return
       io.toast(v.limited?'恢复演练通过（覆盖范围受限，未覆盖任何数据）':'恢复演练通过，未写入或覆盖任何数据')
     })
   ])
   if(q.backupSummary)row('最近一次备份核对',q.backupSummary)
   row('原件备份（与数据导出分开）','数据导出与完整备份均只带媒体引用，不含原件字节。单独保存原件的途径：1）在拍摄设备或手机相册保存原始照片、视频与录音；2）云端原件位于家庭私有存储桶，由管理员按维护流程另行导出存储桶备份；3）应用内短时签名链接仅用于查看。\n当前索引：纪念册 '+albums.length+' 个 · 音频 '+tracks.length+' 首。视频已用 '+(used/1048576).toFixed(1)+' / '+cap+' MB。',[
     b('导出原件引用清单',async()=>{
       const manifest={app:'morning-baby',kind:'media-manifest',exportedAt:new Date().toISOString(),
         note:'仅媒体引用清单，不含原件；请与原件一起另行备份；不含未来信件正文/录音',
         items:albums.concat(tracks).filter(x=>x&&x.ref).map(x=>({type:x.type,size:x.size,ref:x.ref,title:x.title||''}))}
       await exportOut('原件引用清单',io.exportFile('morning-media-list-'+s.date+'.json',JSON.stringify(manifest)),'不含原件与未来信件')
     })
   ])
   const daysLeft=Math.max(0,Math.round((Date.parse(config.envExpiry+'T00:00:00+08:00')-Date.parse(s.date+'T00:00:00+08:00'))/86400000))
   row('数据与用量','当前宝宝资料约 '+(size/1024).toFixed(1)+' KB（家庭文档上限约 235 KB，单项超限会提示先导出整理）\n当天记录 '+s.records.length+' / 300 条 · 最近同步 '+(store.getSyncedAt()?require('./model').clock(store.getSyncedAt()):'—')+'\n体验版云环境有效期至 '+config.envExpiry+'（按家庭日期约剩 '+daysLeft+' 天），到期前请导出备份；此处为配置提示，不会实时查询云端余量。')
   row('归档索引校验（只读优先）','归档索引以真实日明细为准、不再截断；摘要仍只保留最近 32 天且不超过 100KB。先只读核对，确认已导出完整备份后再补齐或清理归档索引；原始每日明细不会被修改或删除。',[
     b('只读校验',async()=>{
       try{const r=await store.send('migrate',{dryRun:true});if(r.migration){h.s=r;io.toast('只读核对 '+r.migration.dates+' 天：缺失 '+r.migration.missing+'，不一致 '+r.migration.changed+'（未写入）')}}
       catch(e){io.toast(e.message||'校验失败')}
     }),
     admin&&b('迁移索引',async()=>{
       if(!await io.confirm('迁移前请确认已导出家庭数据备份。仅补齐归档索引并另存旧索引副本，不改动原始记录。继续吗？'))return
       try{const r=await store.send('migrate',{apply:true});if(r.migration){h.s=r;io.toast(r.migration.applied?'已迁移 '+r.migration.applied+' 天':'索引已是最新')}}
       catch(e){io.toast(e.message||'迁移失败')}
     })
   ])

   if(h.demo)row('本机演示数据备份（不含媒体原件）','导出本机演示档案与记录，只包含媒体引用，不包含照片、视频、音频原件与未来信件正文/录音。备份含虚拟资料，请妥善保管；恢复只适用于本机演示。',[
     b('导出本机数据（不含原件）',async()=>{await exportOut('本机演示备份',io.backup(),'不含原件与未来信件')}),b('恢复本机备份',async()=>{if(await io.confirm('将用选中的演示备份替换本机记录，继续吗？')){await io.restore();io.player().reset();h.s=await store.send('read',{history:true})}})])

 }
function groupTitle(h){const g=h&&h.q&&h.q.group;return ({records:'成长记录',care:'家庭交接',album:'家庭纪念册',display:'显示与记录',data:'数据管理'})[g]||'成长记录'}
module.exports=Object.assign(growth,{summary,categories,groupTitle})
