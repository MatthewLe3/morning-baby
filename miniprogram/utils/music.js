const {check}=require('./model')
const publicAudio=require('./publicAudio')
const modes=['顺序播放','单曲循环','列表循环','随机播放']
const scenes=['全部','喜欢','起床','儿歌','游戏','午睡','晚安','故事','英语启蒙','家人录音']
function music(h){
 const {s,io,q,button:b,row,block,read,save,tabs,write,uid,toggle}=h
 const p=io.player()
 const state=p.status()
 const m=read('music',{items:h.demo?require('./melody').tracks:[],lists:[],fav:[]})
 if(!Array.isArray(m.items))m.items=[]
 if(!Array.isArray(m.lists))m.lists=[]
 if(!Array.isArray(m.fav))m.fav=[]
 const commit=async()=>{await save('music',m)}
 const edit=(label,fn,on)=>write&&b(label,fn,on)
 const active=state.active
 const key=s.child+'-'+s.me
 const queueItems=typeof p.queue==='function'?p.queue():m.items
 const activeIndex=active?queueItems.findIndex(x=>x.id===active.id):-1
 const fmtTime=sec=>{const n=Number(sec)||0;return Math.floor(n/60)+':'+String(Math.floor(n%60)).padStart(2,'0')}
 async function info(old,file){
   const allScenes=scenes.concat(m.lists)
   const curTag=old&&old.tags&&old.tags[0]?old.tags[0]:(q.scene!==undefined&&allScenes[q.scene]&&!['全部','喜欢'].includes(allScenes[q.scene])?allScenes[q.scene]:'儿歌')
   const fields=[['title','曲名',old?old.title:file.name],['lang','语言',(old?old.lang:['zh','en'][q.language||0]||'zh')==='en'?'英文':'中文',['中文','英文']],['tag','歌单',old?old.tags[0]:curTag,allScenes.slice(2)],['book','关联绘本（可选）',old&&old.book?old.book:''],['bed','加入睡前歌单',old&&old.bedtime?'是':'否',['否','是']]]
   if(!old)fields.push(['rights','版权确认','已确认家庭内分享权',['已确认家庭内分享权','未确认（不可上传）']])
   const d=await io.ask('音频资料',fields)
   if(!d)return
   check(d.title,'请填写名称')
   if(!old){
     check(d.rights==='已确认家庭内分享权','请先确认有权在家庭内分享这段音频，不上传无权使用的内容')
     check(file.size>0&&file.size<=20*1048576,'请选择 20 MB 以内的文件')
     const asset=await io.persist(file)
     old={id:uid(),...asset}
     m.items.unshift(old)
   }
   const tags=[d.tag]
   if(d.bed==='是'){if(!tags.includes('晚安'))tags.push('晚安')}else if(tags.includes('晚安'))tags.splice(tags.indexOf('晚安'),1)
   Object.assign(old,{title:d.title,lang:d.lang==='英文'?'en':'zh',book:String(d.book||'').trim().slice(0,60),bedtime:d.bed==='是',tags})
   await commit();q.scene=0;q.language=0
 }
 async function importAudio(){const file=await io.pick('audio');if(file)await info(null,file)}
 async function recordAudio(){const file=await io.record();if(file)await info(null,file)}
 async function createList(){
   const d=await io.ask('创建歌单',[['name','名称','']]);if(!d)return
   check(d.name&&!scenes.concat(m.lists).includes(d.name),'请换个名称')
   m.lists.push(d.name);await commit();q.scene=scenes.length+m.lists.length-1
 }
 async function setMode(){
   const a=await io.ask('播放模式',[['mode','模式',modes[state.mode]||modes[0],modes]])
   if(a)p.mode(Math.max(0,modes.indexOf(a.mode)))
 }
 async function setTimer(){
   const a=await io.ask('定时停止',[['end','方式','按分钟',['按分钟','播完列表','取消定时']],['n','分钟','30','number']])
   if(!a)return
   if(a.end==='按分钟')check(+a.n>0&&+a.n<=600,'时长需在 0 到 600 分钟之间')
   p.timer(a.end==='取消定时'?0:a.end==='播完列表'?-1:+a.n)
 }
 // 顶部三页：播放中 / 我的歌单 / 音频库
 const top=Math.min(2,Math.max(0,Number.isInteger(q.mtab)?q.mtab:0))
 row('','',['播放中','我的歌单','音频库'].map((label,i)=>b(label,()=>{q.mtab=i;q.page=0;q.search=''},top===i)),'tabs')
 if(top===0){
   const cover=active&&active.cover&&active.cover.ref?active.cover:null
   const sub=active?((active.tags||[]).slice(0,2).join(' / ')||'家庭歌单')+' · '+s.name:'还没有正在播放的声音'
   const mode=state.mode||0
   const modeLabel=modes[mode]||modes[0]
   const timerLabel=state.until===-1?'播完列表':state.until>0?'至 '+new Date(state.until).toTimeString().slice(0,5):'未开启'
   const prevAct=active?b('上一首',()=>p.next(-1)):null
   const playAct=active?b(state.playing?'暂停':'播放',()=>p.toggle(),!!state.playing):null
   const nextAct=active?b('下一首',()=>p.next()):null
   block('player',{activeId:active&&active.id||'',active:!!active,title:active?active.title:'选一首喜欢的声音',subtitle:sub,
     badge:active&&active.bedtime?'睡前歌单':(active?(active.book?'绘本 · '+active.book:'家庭音频'):''),
     media:cover,defaultCover:'/assets/za005-moon.svg',
     progress:Number(state.progress)||0,duration:Number(state.duration)||0,length:Math.max(1,Number(state.duration)||1),position:Math.floor(Number(state.progress)||0),
     displayTime:fmtTime(state.progress).padStart(5,'0'),elapsed:fmtTime(state.progress),total:state.duration?fmtTime(state.duration):'--:--',
     playing:!!state.playing,modeLabel,compactMode:['顺序','单曲','循环','随机'][mode],timerLabel:timerLabel,
     prevAct,playAct,nextAct,
     modeAct:b(modeLabel,setMode),timerAct:b('定时',setTimer),
     actions:[prevAct,playAct,nextAct,b('模式',setMode),b('定时',setTimer)].filter(Boolean)})
   if(!active){
     const resume=typeof io.recall==='function'&&io.recall('resume-'+key)
     const idleActions=[]
     const resumeList=resume&&publicAudio.tracks.some(x=>x.id===resume.id)?publicAudio.tracks:m.items
     if(resume&&resumeList.some(x=>x.id===resume.id))idleActions.push(b('继续上次',()=>p.play(resumeList,0,key,true),true))
     idleActions.push(b('公共库',()=>{q.mtab=2;q.library=1;q.page=0}))
     if(m.items.length)idleActions.push(b('播放歌单',()=>p.play(m.items,0,key)))
     if(write){idleActions.push(b('导入音频',importAudio));idleActions.push(b('录音',recordAudio))}
     if(idleActions.length)block('idle',{actions:idleActions,body:m.items.length?'':'仅导入有权分享的声音'})
     else if(!write)row('还没有音频','等待家人导入声音后即可播放。')
   }
   const up=active?queueItems.slice(activeIndex+1,activeIndex+3):m.items.slice(0,2)
   if(up.length){
     block('sectionhead',{title:'接下来',body:'',actions:[b('全部 '+m.items.length+' 首',()=>{q.mtab=2;q.page=0},false)]})
     up.forEach((a,i)=>{
       const idx=active?queueItems.indexOf(a):m.items.indexOf(a)
       block('queue',{num:String(idx+1).padStart(2,'0'),time:a.duration>0?fmtTime(a.duration):'',details:b('更多',()=>{q.trackInfo=q.trackInfo===a.id?'':a.id}),expanded:q.trackInfo===a.id,title:a.title,sub:(a.tags||[]).slice(0,2).join(' / ')+(a.lang==='en'?' · 英文':' · 中文'),
         actions:[b('播放',()=>p.play(active?queueItems:m.items,Math.max(0,idx),key),active&&state.playing&&active.id===a.id)],media:a.cover&&a.cover.ref?a.cover:null})
     })
   }
   return
 }
 if(top===1){
   const playlists=[{name:'全部音频',filter:()=>true},{name:'喜欢',filter:a=>m.fav.includes(a.id)},{name:'睡前歌单',filter:a=>a.tags&&a.tags.includes('晚安')}].concat(m.lists.map(n=>({name:n,filter:a=>(a.tags||[]).includes(n)})))
   const current=q.plist||'全部音频'
   const cur=playlists.find(x=>x.name===current)||playlists[0]
   const listTracks=m.items.filter(cur.filter)
   row('我的歌单','按家庭自己的场景或自定义清单播放；语言分组与完整管理放在「音频库」。',[
     edit('新建歌单',createList,true),
     listTracks.length&&b('播放这个歌单',()=>p.play(listTracks,0,key))
   ].filter(Boolean),'toolbar')
   for(const pl of playlists){
     const count=m.items.filter(pl.filter).length
     const open=pl.name===current
     row((open?'▸ ':'')+pl.name,count+' 首 · '+(open?'正在查看':(pl.name==='全部音频'?'全部家庭音频':pl.name==='喜欢'?'已收藏歌曲':pl.name==='睡前歌单'?'标签含晚安的歌':'自定义歌单')),[
       b(open?'展开中':'查看',()=>{q.plist=open?'':pl.name},open),
       count&&b('播放',()=>p.play(m.items.filter(pl.filter),0,key))
     ])
   }
   if(!listTracks.length)row('这个歌单还没有歌曲',write?'可在音频库导入或记录声音，并给歌曲设置歌单/标签。':'等待家人添加声音。')
   for(const a of h.pages(listTracks,10)){
     const ix=listTracks.indexOf(a)
     row(a.title,(a.lang==='en'?'英文':'中文')+' · '+(a.tags||[]).join(' / ')+(a.book?' · 绘本：'+a.book:'')+(a.bedtime?' · 睡前歌单':''),[
       b('播放',()=>p.play(listTracks,ix,key),active&&active.id===a.id),
       edit(m.fav.includes(a.id)?'已喜欢':'喜欢',async()=>{m.fav=toggle(m.fav,a.id);await commit()},m.fav.includes(a.id))
     ],'track',a.cover&&a.cover.ref?a.cover:null)
   }
   return
 }
 // 音频库：语言分组、场景筛选、收藏与管理
 const library=tabs('library',['家庭库','公共库'],m.items.length?0:1)
 if(library===1){
   const tracks=publicAudio.tracks
   row('公共音频库 · '+tracks.length+' 首','所有家庭均可播放。家人上传的音频和录音仅保存在家庭库。',[],'note')
   tracks.forEach((a,i)=>{
     const current=active&&active.id===a.id
     row(a.title,fmtTime(a.duration)+' · '+a.tags.join(' / '),[
       b(current&&state.playing?'暂停':'播放',async()=>{
         if(current)await p.toggle()
         else await p.play(tracks,i,key)
         q.mtab=0
       },true)
     ],'track')
   })
   return
 }
 const lang=['','zh','en'][tabs('language',['所有语言','中文','英文'])]
 const allScenes=scenes.concat(m.lists)
 const category=allScenes[tabs('scene',allScenes)]||'全部'
 const arr=m.items.filter(a=>(!lang||lang===a.lang)&&(category==='全部'||(category==='喜欢'?m.fav.includes(a.id):(a.tags||[]).includes(category))))
 row('家庭音频库 · '+arr.length+' 首',h.demo?'音频仅保存在当前设备，进度随本机身份保存。':'家人共用歌单，播放互不影响；仅导入有分享权的音频或家庭录音。',[
   edit('导入音频',importAudio,true),edit('录音',recordAudio),edit('新建歌单',createList)
 ].filter(Boolean),'toolbar')
 if(!arr.length)row('还没有符合条件的音频',write?'可导入有分享权的音频、录一段家人的声音，或切换语言/场景筛选。':'等待家人导入声音后即可播放。')
 for(const a of h.pages(arr,12)){
   const ix=arr.indexOf(a)
   function move(dir){
     const i=m.items.indexOf(a),j=m.items.indexOf(arr[ix+dir])
     if(j<0)return
     m.items[i]=m.items[j];m.items[j]=a
     return commit()
   }
   row(a.title,(a.lang==='en'?'英文':'中文')+' · '+(a.tags||[]).join(' / ')+(a.book?' · 绘本：'+a.book:'')+(a.bedtime?' · 睡前歌单':''),[
     b('播放',()=>p.play(arr,ix,key),active&&active.id===a.id),
     edit(m.fav.includes(a.id)?'已喜欢':'喜欢',async()=>{m.fav=toggle(m.fav,a.id);await commit()},m.fav.includes(a.id)),
     edit('编辑',()=>info(a)),ix>0&&edit('上移',()=>move(-1)),ix<arr.length-1&&edit('下移',()=>move(1)),
     edit('封面',async()=>{const f=await io.pick('image');if(f){a.cover=await io.persist(f);await commit()}}),
     h.admin&&edit('移出',async()=>{if(await io.confirm('从家庭音乐库移出这首音频？')){p.reset();m.items=m.items.filter(x=>x.id!==a.id);await commit()}})
   ].filter(Boolean),'track',a.cover&&a.cover.ref?a.cover:null)
 }
}
module.exports=music
