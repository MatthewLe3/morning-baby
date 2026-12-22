const {check}=require('./model')
const modes=['顺序播放','单曲循环','列表循环','随机播放']
const scenes=['全部','喜欢','起床','儿歌','游戏','午睡','晚安','故事','英语启蒙','家人录音']
function music(h){
 const {s,io,q,button:b,row,read,save,tabs,write,uid,toggle}=h
 const p=io.player()
 const state=p.status()
 const m=read('music',{items:h.demo?require('./melody').tracks:[],lists:[],fav:[]})
 const commit=async()=>{await save('music',m)}
 const edit=(label,fn,on)=>write&&b(label,fn,on)
 const all=scenes.concat(m.lists)
 const lang=['','zh','en'][tabs('language',['所有语言','中文','英文'])]
 const category=all[tabs('scene',all)]||'全部'
 const arr=m.items.filter(a=>(!lang||lang===a.lang)&&(category==='全部'||(category==='喜欢'?m.fav.includes(a.id):a.tags.includes(category))))
 const active=state.active
 const key=s.child+'-'+s.me
 row(active?active.title:'选一首喜欢的声音',active?'使用下方进度条定位':h.demo?'已备好两段原创纯音乐，可直接试听。':'仅导入有权分享的音频，也可录制家人的声音。',[
   active&&b('上一首',()=>p.next(-1)),active&&b('播放 / 暂停',()=>p.toggle(),true),active&&b('下一首',()=>p.next()),
   arr.length&&b(io.recall('resume-'+key)?'继续上次':'播放歌单',()=>p.play(arr,0,key,true))],'player')
 row('播放设置',state.until===-1?'播完列表停止':state.until>0?'定时停止 · '+new Date(state.until).toTimeString().slice(0,5):'未开启定时',[
  ...modes.map((label,i)=>b(label,()=>p.mode(i),state.mode===i)),
  b('定时停止',async()=>{
    const a=await io.ask('定时停止',[['end','方式','按分钟',['按分钟','播完列表','取消定时']],['n','分钟','30','number']])
    if(!a)return
    if(a.end==='按分钟')check(+a.n>0&&+a.n<=600,'时长需在 0 到 600 分钟之间')
    p.timer(a.end==='取消定时'?0:a.end==='播完列表'?-1:+a.n)
  })])
 async function info(old,file){
   const fields=[['title','曲名',old?old.title:file.name],['lang','语言',(old?old.lang:lang)==='en'?'英文':'中文',['中文','英文']],['tag','歌单',old?old.tags[0]:category==='全部'||category==='喜欢'?'儿歌':category,all.slice(2)],['book','关联绘本（可选）',old&&old.book?old.book:''],['bed','加入睡前歌单',old&&old.bedtime?'是':'否',['否','是']]]
   if(!old)fields.push(['rights','版权确认','已确认家庭内分享权',['已确认家庭内分享权','未确认（不可上传）']])
   const d=await io.ask('音频资料',fields)
   if(!d)return
   check(d.title,'请填写名称')
   if(!old){
     check(d.rights==='已确认家庭内分享权','请先确认有权在家庭内分享这段音频，不上传无权使用的内容')
     check(file.size>0&&file.size<=20*1048576,'请选择 20 MB 以内的文件')
     const asset=await io.persist(file)
     old={id:uid(),...asset};m.items.splice(m.items.filter(x=>x.sample===undefined).length,0,old)
   }
   const tags=[d.tag]
   if(d.bed==='是'){if(!tags.includes('晚安'))tags.push('晚安')}else if(tags.includes('晚安'))tags.splice(tags.indexOf('晚安'),1)
   Object.assign(old,{title:d.title,lang:d.lang==='英文'?'en':'zh',book:String(d.book||'').trim().slice(0,60),bedtime:d.bed==='是',tags})
   await commit();q.scene=0;q.language=0
 }
 row('家庭音频 · '+arr.length+' 首',h.demo?'音频仅保存在当前设备，进度随本机身份保存。':'家人共用歌单，播放互不影响。',[
   edit('导入音频',async()=>{const file=await io.pick('audio');if(file)await info(null,file)},true),
   edit('录音',async()=>{const file=await io.record();if(file)await info(null,file)}),
   edit('新建歌单',async()=>{const d=await io.ask('创建歌单',[['name','名称','']]);if(!d)return;check(d.name&&!all.includes(d.name),'请换个名称');m.lists.push(d.name);await commit();q.scene=all.length})])
 for(const a of h.pages(arr,12)){
   const ix=arr.indexOf(a)
   function move(dir){
     const i=m.items.indexOf(a),j=m.items.indexOf(arr[ix+dir])
     if(j<0)return
     m.items[i]=m.items[j];m.items[j]=a
     return commit()
   }
   row(a.title,(a.lang==='en'?'英文':'中文')+' · '+a.tags.join(' / ')+(a.book?' · 绘本：'+a.book:'')+(a.bedtime?' · 睡前歌单':''),[
     b('播放',()=>p.play(arr,ix,key),active&&active.id===a.id),
     edit(m.fav.includes(a.id)?'已喜欢':'喜欢',async()=>{m.fav=toggle(m.fav,a.id);await commit()}),
     edit('编辑',()=>info(a)),ix>0&&edit('上移',()=>move(-1)),ix<arr.length-1&&edit('下移',()=>move(1)),
     edit('封面',async()=>{const f=await io.pick('image');if(f){a.cover=await io.persist(f);await commit()}}),
     h.admin&&edit('移出',async()=>{if(await io.confirm('从家庭音乐库移出这首音频？')){p.reset();m.items=m.items.filter(x=>x.id!==a.id);await commit()}})
   ],'card',a.cover)
 }
}
module.exports=music
