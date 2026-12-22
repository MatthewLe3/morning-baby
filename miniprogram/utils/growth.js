const {check,day,types,clock}=require('./model')
const {offset}=require('./food')
const store=require('./store')
const config=require('./config')
const sleepLib=require('./sleep')
const records=require('./records')
const sleep=require('./sleep')
const categories=['身高 cm','体重 kg','头围 cm','饮水 ml','户外 分钟','睡眠 分钟','体温 ℃','换尿布','洗澡','出牙','纪念日','观察']
const labelOf=kind=>(types.find(x=>x.id===kind)||{label:kind}).label
function summary(s,from,to){
 const month=d=>d>=from&&d<=to
 const {logs=[],care={},tasks=[],media=[],firsts=[]}=s.space
 const actual=[...s.records,...(s.history||[])].filter(x=>month(day(x.time)))
 const count=kind=>actual.filter(x=>x.kind===kind).length
 const amount=actual.filter(x=>x.kind==='milk').reduce((a,x)=>a+(parseFloat(x.value)||0),0)
 // 统一记录：同一餐（group 相同）只计一次；旧版「用餐」日志仅在该日没有统一辅食记录时计入，避免重复也不丢历史。
 const mealRecords=actual.filter(x=>x.kind==='meal')
 const mealGroups=new Set(mealRecords.map(x=>x.group||x.id))
 const selected=logs.filter(x=>month(x.day))
 const legacyMeals=selected.filter(x=>x.kind==='用餐'&&!mealRecords.some(r=>day(r.time)===x.day))
 const mealCount=mealGroups.size+legacyMeals.length
 const done=(care.done||[]).filter(x=>month(x.date))
 const tally=k=>done.filter(x=>x.type===k).length
 const playRecords=actual.filter(x=>x.kind==='play')
 const playGroups=new Set(playRecords.map(x=>x.group||x.id))
 const legacyPlay=done.filter(x=>['game','toy'].includes(x.type)&&!playRecords.some(r=>day(r.time)===x.date&&String(r.value).includes(x.title)))
 const playCount=playGroups.size+legacyPlay.length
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
 const {s,q,io,row,button:b,tabs,read,save,write,admin,uid}=h
 const edit=(label,fn,active)=>write&&b(label,fn,active)
 const tab=tabs('tab',['成长记录','家庭交接','纪念册','报告','更多'])
 if(tab===0){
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
 }else if(tab===1){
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
 }else if(tab===2){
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
 }else if(tab===3){
   const n=tabs('period',['日','近七日','本月'])
   const from=n===2?s.date.slice(0,8)+'01':offset(s.date,n===1?-6:0)
   const report=summary(s,from,s.date)
   row(s.baby.name+'的成长报告',from+' 至 '+s.date+'\n\n'+report,[b('保存报告图片',()=>io.report(s.baby.name+'的成长报告',from+' 至 '+s.date+'\n'+report))])
   row('统计口径','仅按家人录入的数据汇总。手写的睡眠备注不折算为分钟，请使用「睡眠 分钟」。没有记录的项目不能推断为零；同一餐的补充记录只计一次。')
 }else{
   row('切换宝宝','每位宝宝有独立的档案、日程、记录和歌单。',s.children.map(x=>b(x.name,async()=>{
     io.player().reset()
     await store.send('selectChild',{target:x.id,history:true});h.s=await store.send('read',{history:true,slip:true});q.tab=0;h.archive=null
   },x.id===s.child)))
   if(admin){
     row('家庭设置','家庭默认大字适用于吃饭、陪伴、音乐和成长页面；每位成员可在首页「排序与大字」里只为自己开关大字。默认实际年龄满两岁后按实际月龄筛选，可按随访建议继续使用矫正月龄。',[
       b('新增宝宝',async()=>{
         const a=await io.ask('新增宝宝',[['name','昵称',''],['birthday','出生日期',s.date,'date'],['earlyDays','提前天数','0','number']])
         if(!a)return
         io.player().reset()
         h.s=await store.send('newChild',{baby:{...a,earlyDays:+a.earlyDays},history:true});q.tab=0;h.archive=null
       }),b('家庭默认大字',()=>save('prefs',{...h.prefs,large:!h.prefs.large}),h.prefs.large),
       b('满两岁继续矫正',()=>save('prefs',{...h.prefs,keepCorrected:!h.prefs.keepCorrected}),h.prefs.keepCorrected),
       b('视频总额度',async()=>{
         const a=await io.ask('视频空间',[['n','1 至 500 MB',h.prefs.cap||500,'number']])
         if(!a)return
         check(+a.n>=1&&+a.n<=500,'请输入 1 至 500')
         await save('prefs',{...h.prefs,cap:+a.n})
       })])
     row('成长记录入口','高亮表示开启。隐藏不会删除历史。',categories.map(n=>b(n,()=>save('prefs',{...h.prefs,hide:h.toggle(h.prefs.hide||[],n)}),!(h.prefs.hide||[]).includes(n))))
   }
   const space=s.space||{}
   const albums=space.media||[]
   const tracks=(space.music&&space.music.items)||[]
   const used=albums.filter(x=>x.type==='video').reduce((n,x)=>n+x.size,0)
   const cap=h.prefs.cap||500
   const size=JSON.stringify(space).length
   row('家庭数据导出','导出家庭档案、当前宝宝资料与设置、最近记录、最近 32 天摘要与最近 14 个记录日明细。文件含家庭资料，请妥善保管；恢复时导入前请先备份。',[
     b('导出家庭数据',async()=>{
       let full
       try{full=await store.send('read',{history:true});const page=await store.send('history',{limit:14});h.s=page}
       catch(e){io.toast(e.message||'导出失败');return}
       const data={app:'morning-baby',version:2,exportedAt:new Date().toISOString(),scope:'family',
         note:'仅含数据与媒体引用清单，不含照片、视频、音频原件；不保证云端永久保管，请自行备份。',
         family:{name:full.name,baby:full.baby,children:full.children,members:full.members,enabled:full.enabled,prefs:full.space&&full.space.prefs},
         space:full.space,records:full.records,history:full.history||[],archive:(h.s&&h.s.archive)||{days:[]},care:full.care||null}
       await io.exportFile('morning-family-'+s.date+'.json',JSON.stringify(data))
     })
   ])
   row('原件备份（与数据导出分开）','家庭数据导出只带媒体引用，不含原件字节。请另行保存手机相册照片、视频与录音原件；换设备时先备份原件，再恢复引用。',
     '当前索引：纪念册 '+albums.length+' 个 · 音频 '+tracks.length+' 首。视频已用 '+(used/1048576).toFixed(1)+' / '+cap+' MB。',[
     b('导出原件引用清单',async()=>{
       const manifest={app:'morning-baby',kind:'media-manifest',exportedAt:new Date().toISOString(),
         note:'仅媒体引用清单，不含原件；请与原件一起另行备份',
         items:albums.concat(tracks).filter(x=>x&&x.ref).map(x=>({type:x.type,size:x.size,ref:x.ref,title:x.title||''}))}
       await io.exportFile('morning-media-list-'+s.date+'.json',JSON.stringify(manifest))
     })
   ])
   const daysLeft=Math.max(0,Math.round((Date.parse(config.envExpiry+'T00:00:00+08:00')-Date.parse(s.date+'T00:00:00+08:00'))/86400000))
   row('数据与用量','当前宝宝资料约 '+(size/1024).toFixed(1)+' KB（家庭文档上限约 235 KB，单项超限会提示先导出整理）\n当天记录 '+s.records.length+' / 300 条 · 最近同步 '+(store.getSyncedAt()?require('./model').clock(store.getSyncedAt()):'—')+'\n体验版云环境有效期至 '+config.envExpiry+'（按家庭日期约剩 '+daysLeft+' 天），到期前请导出备份；此处为配置提示，不会实时查询云端余量。')
   row('归档索引校验（只读优先）','摘要只保留最近 32 天且不超过 100KB。先只读核对摘要覆盖的日期，确认已导出家庭数据备份后再补齐归档索引；原始每日明细不会被修改或删除。',[
     b('只读校验',async()=>{
       try{const r=await store.send('migrate',{dryRun:true});if(r.migration){h.s=r;io.toast('核对：摘要 '+r.migration.dates+' 天，未入索引 '+r.migration.missing+' 天')}}
       catch(e){io.toast(e.message||'校验失败')}
     }),
     admin&&b('迁移索引',async()=>{
       if(!await io.confirm('迁移前请确认已导出家庭数据备份。仅补齐归档索引并另存旧索引副本，不改动原始记录。继续吗？'))return
       try{const r=await store.send('migrate',{apply:true});if(r.migration){h.s=r;io.toast(r.migration.applied?'已迁移 '+r.migration.applied+' 天':'索引已是最新')}}
       catch(e){io.toast(e.message||'迁移失败')}
     })
   ])
   if(h.demo)row('本机演示数据备份（不含媒体原件）','导出所有演示档案与记录，只包含媒体引用，不包含照片、视频、音频原件。备份含虚拟资料，请妥善保管；恢复只适用于本机演示。',[
     b('导出本机数据（不含原件）',io.backup),b('恢复本机备份',async()=>{if(await io.confirm('将用选中的演示备份替换本机记录，继续吗？')){await io.restore();io.player().reset();h.s=await store.send('read',{history:true})}})])
 }
}
module.exports=Object.assign(growth,{summary,categories})
