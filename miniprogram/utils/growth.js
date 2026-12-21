const {check,day}=require('./model')
const {offset}=require('./food')
const store=require('./store')
const categories=['身高 cm','体重 kg','头围 cm','饮水 ml','户外 分钟','睡眠 分钟','体温 ℃','换尿布','洗澡','出牙','纪念日','观察']
function summary(s,from,to){
 const month=d=>d>=from&&d<=to
 const {logs=[],care={},tasks=[],media=[]}=s.space
 const days=[...s.records,...(s.history||[])].filter(x=>month(day(x.time)))
 const count=kind=>days.filter(x=>x.kind===kind).length
 const amount=days.filter(x=>x.kind==='milk').reduce((a,x)=>a+parseFloat(x.value),0)
 const done=(care.done||[]).filter(x=>month(x.date))
 const tally=k=>done.filter(x=>x.type===k).length
 const selected=logs.filter(x=>month(x.day))
 const sum=k=>selected.filter(x=>x.kind===k).reduce((a,x)=>a+(parseFloat(x.text)||0),0)
 const top=type=>{
   const histogram=new Map()
   for(const x of done.filter(x=>x.type===type))histogram.set(x.title,(histogram.get(x.title)||0)+1)
   return [...histogram].sort((a,b)=>b[1]-a[1])[0]?.[0]
 }
 const first=Object.entries(care.skills||{}).filter(([,v])=>month(v.date)).map(([k])=>k)
 return ['喝奶 '+(amount?amount+' ml':'未记录')+' · 辅食 '+(count('meal')+selected.filter(x=>x.kind==='用餐').length||'未记录'),
  '睡眠 '+(sum('睡眠 分钟')?sum('睡眠 分钟')+' 分钟':count('sleep')?count('sleep')+' 笔，未统计时长':'未记录')+' · 户外 '+(sum('户外 分钟')?sum('户外 分钟')+' 分钟':'未记录'),
  '绘本 '+(tally('book')||'未记录')+' · 亲子活动 '+(tally('game')+count('play')||'未记录')+' · 玩具 '+(tally('toy')||'未记录'),
  top('book')?'常读的书 · '+top('book'):'',top('toy')?'常玩 · '+top('toy'):'',
  first.length?'学会了 '+first.join('、'):'',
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
   const word=h.search()
   const history=logs.concat([...s.records,...(s.history||[])].map(r=>({kind:require('./model').types.find(x=>x.id===r.kind)?.label||r.kind,text:r.value,day:day(r.time),time:r.time,by:r.by}))).sort((a,b)=>b.day.localeCompare(a.day)||b.time-a.time)
   for(const r of h.pages(history.filter(r=>(r.kind+r.text+r.day).toLowerCase().includes(word))))row(r.kind+' · '+r.text,r.day+'　'+r.by,[admin&&logs.includes(r)&&b('撤回',async()=>{if(await io.confirm('撤回此条记录？')){logs.splice(logs.indexOf(r),1);await save('logs',logs)}})])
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
   row('统计口径','仅按家人录入的数据汇总。手写的睡眠备注不折算为分钟，请使用「睡眠 分钟」。没有记录的项目不能推断为零。')
 }else{
   row('切换宝宝','每位宝宝有独立的档案、日程、记录和歌单。',s.children.map(x=>b(x.name,async()=>{
     io.player().reset()
     await store.send('selectChild',{target:x.id,history:true});h.s=await store.send('read',{history:true});q.tab=0
   },x.id===s.child)))
   if(admin){
     row('家庭设置','大字模式适用于吃饭、陪伴、音乐和成长页面。默认实际年龄满两岁后按实际月龄筛选，可按随访建议继续使用矫正月龄。',[
       b('新增宝宝',async()=>{
         const a=await io.ask('新增宝宝',[['name','昵称',''],['birthday','出生日期',s.date,'date'],['earlyDays','提前天数','0','number']])
         if(!a)return
         io.player().reset()
         h.s=await store.send('newChild',{baby:{...a,earlyDays:+a.earlyDays},history:true});q.tab=0
       }),b('长辈大字',()=>save('prefs',{...h.prefs,large:!h.prefs.large}),h.prefs.large),
       b('满两岁继续矫正',()=>save('prefs',{...h.prefs,keepCorrected:!h.prefs.keepCorrected}),h.prefs.keepCorrected),
       b('视频总额度',async()=>{
         const a=await io.ask('视频空间',[['n','1 至 500 MB',h.prefs.cap||500,'number']])
         if(!a)return
         check(+a.n>=1&&+a.n<=500,'请输入 1 至 500')
         await save('prefs',{...h.prefs,cap:+a.n})
       })])
     row('成长记录入口','高亮表示开启。隐藏不会删除历史。',categories.map(n=>b(n,()=>save('prefs',{...h.prefs,hide:h.toggle(h.prefs.hide||[],n)}),!(h.prefs.hide||[]).includes(n))))
     if(h.demo)row('本机备份','导出所有演示档案与记录，不包含媒体原件。备份含私人资料，请妥善保管。恢复只适用于本机演示。',[
       b('导出备份',io.backup),b('恢复备份',async()=>{if(await io.confirm('将用选中的演示备份替换本机记录，继续吗？')){await io.restore();io.player().reset();h.s=await store.send('read',{history:true})}})])
   }
 }
}
module.exports=Object.assign(growth,{summary,categories})
