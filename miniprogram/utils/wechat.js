const hub=require('./hub')
const navigation=require('./navigation')
const tabbar=require('./tabbar')
const store=require('./store')
const player=require('./player')
const backup=require('./backup')
const {check}=require('./model')
const call=(fn,opts={})=>new Promise((resolve,reject)=>fn({...opts,success:resolve,fail:e=>/cancel/.test(e.errMsg)?resolve(null):reject(Error(e.errMsg||'操作失败'))}))
let shared=null
function audio(){
 const a=wx.createInnerAudioContext()
 a.obeyMuteSwitch=false
 // 只在用户点播放时配置媒体输出；不改变设备音量。
 async function play(){
   if(typeof wx.setInnerAudioOption==='function'){
     await new Promise(resolve=>wx.setInnerAudioOption({obeyMuteSwitch:false,speakerOn:true,mixWithOther:true,complete:resolve}))
   }
   return a.play()
 }
 return {
   load(src,start){a.stop();a.src=src;a.startTime=start},
   play,pause:()=>a.pause(),seek:n=>a.seek(n),
   listen(fn){
     a.onTimeUpdate(()=>fn.time(a.currentTime,a.duration));a.onEnded(fn.end)
     a.onPause(fn.pause);a.onPlay(fn.play);a.onError(fn.error)
   }
 }
}
function closePlayer(){if(shared)shared.reset()}
// 跨页播放控制：音乐页与首页共用同一个播放器实例，切页不中断。
function playerState(){return shared?shared.status():null}
function playerAction(act){
  if(!shared)return null
  if(act==='toggle')shared.toggle()
  else if(act==='next')shared.next()
  else if(act==='prev')shared.next(-1)
  return shared.status()
}
function readBinary(path){
 return new Promise((resolve,reject)=>{
   wx.getFileSystemManager().readFile({filePath:path,success:r=>resolve(r&&r.data),fail:()=>reject(Error('读取文件失败'))})
 })
}
function putBinary(url,path,contentType){
 return readBinary(path).then(data=>{
   if(!data)throw Error('读取文件失败')
   return new Promise((resolve,reject)=>{
     wx.request({url,method:'PUT',data,header:{'content-type':contentType||'application/octet-stream'},timeout:120000,
       success:r=>r&&r.statusCode>=200&&r.statusCode<300?resolve(r):reject(Error('upload status')),
       fail:()=>reject(Error('upload fail'))})
   })
 })
}
const fmt=x=>Math.floor(x/60)+':'+String(Math.floor(x%60)).padStart(2,'0')
function progress(page){
 if(!shared)return
 shared.attach(st=>{
   const lines=page.data.lines||[]
   const i=lines.findIndex(line=>line.style==='player')
   if(i<0)return
   const row=lines[i]
   // 换曲时才重排队列。普通进度更新只改当前播放器，不刷新整页或覆盖表单。
   if((st.active&&st.active.id||'')!==row.activeId){
     if(!page.refreshQueued){
       page.refreshQueued=true
       setTimeout(()=>{page.refreshQueued=false;if(page.visible&&page.hub)page.hub.refresh()},0)
     }
     return
   }
   const patch={}
   const values={playing:st.playing,displayTime:fmt(st.progress).padStart(5,'0'),total:st.duration?fmt(st.duration).padStart(5,'0'):'--:--',position:Math.floor(st.progress),length:Math.max(1,Math.floor(st.duration||0))}
   for(const [key,v] of Object.entries(values))if(row[key]!==v)patch['lines['+i+'].'+key]=v
   if(Object.keys(patch).length)page.setData(patch)
 })
}
function ioFor(page){
 const fs=wx.getFileSystemManager()
 const io={
   audio,
   route:(...args)=>navigation.route(page,...args),
   recall:k=>wx.getStorageSync(k),remember:(k,v)=>wx.setStorageSync(k,v),
   player(){
     if(!shared)shared=player(io)
     progress(page)
     return shared
   },
   toast(text){wx.showToast({title:text,icon:'none',duration:2600})},
   // 相似记录交由家人判定：同一次 / 另一次 / 先不记录，服务端不会自动吞掉或合并。
   judge(message){
     return new Promise(resolve=>{
       const label=String(message||'发现相似记录').slice(0,40)
       const done=res=>resolve(res)
       if(typeof wx.showActionSheet!=='function'){done('');return}
       wx.showActionSheet({alertText:label,itemList:['补充同一次记录','这是另一次','先不记录'],
         success:res=>done(['same','separate',''][res.tapIndex]||''),fail:()=>done('')})
     })
   },
   // 两次奶量不同时由家人选择以哪次为准；取消则不新增记录。
   chooseValue(existing,current){
     return new Promise(resolve=>{
       if(typeof wx.showActionSheet!=='function'){resolve('');return}
       wx.showActionSheet({alertText:'两次奶量不同，请选择以哪次为准',itemList:['已有：'+String(existing==null?'':existing),'本次：'+String(current==null?'':current)],
         success:r=>resolve(r.tapIndex===0?'match':r.tapIndex===1?'new':''),fail:()=>resolve('')})
     })
   },
   async readText(path){return fs.readFileSync(path,'utf8')},
   // 导出结果区分「本机已生成」与「已另存/转发成功」：取消分享或转发失败时都保留本机副本，但不当作已保存。
   async exportFile(name,text){
     const path=wx.env.USER_DATA_PATH+'/'+name
     try{fs.writeFileSync(path,text,'utf8')}
     catch(e){return {ok:false,local:false,saved:false,cancelled:false,path:'',name,message:'本机文件生成失败'}}
     const share=()=>new Promise((resolve,reject)=>{
       if(typeof wx.shareFileMessage!=='function'){reject({errMsg:'shareFileMessage:fail not supported'});return}
       wx.shareFileMessage({filePath:path,fileName:name,success:()=>resolve(true),fail:e=>reject(e||{})})
     })
     try{
       await share()
       return {ok:true,local:true,saved:true,cancelled:false,path,name,message:'已另存成功'}
     }catch(e){
       const cancel=/cancel/i.test(String((e&&(e.errMsg||e.message))||''))
       return {ok:false,local:true,saved:false,cancelled:cancel,path,name,
         message:cancel?'已取消分享：文件已在本机生成，但尚未另存成功':'转发失败：文件已在本机生成，但尚未另存成功'}
     }
   },
   async confirm(content){const a=await call(wx.showModal,{title:'请确认',content});return !!(a&&a.confirm)},
   ask(title,fields){
     return new Promise(resolve=>{
       page.complete=resolve
       tabbar.setOverlay(page,{formTitle:title,fields:fields.map(([name,label,v,type])=>({
         name,label,value:String(v),type:Array.isArray(type)?'select':type||'text',options:Array.isArray(type)?type:[],
         index:Array.isArray(type)?Math.max(type.indexOf(v),0):0
       }))})
     })
   },
   display(lines,large){
     const version=++page.revision
     const inLibrary=rows=>rows.some(r=>r.style==='recipe-tools')
     const changed=inLibrary(page.data.lines||[])!==inLibrary(lines)
     page.setData({lines,large,failed:''})
     if(changed)wx.pageScrollTo({scrollTop:0,duration:0})
     lines.forEach((r,i)=>{
       if(r.media&&r.media.type==='image')io.url(r.media).then(src=>{
         if(version===page.revision)page.setData({['lines['+i+'].img']:src})
       }).catch(()=>{})
     })
   },
   async pick(type){
     if(type==='audio'||type==='backup'){
       const result=await call(wx.chooseMessageFile,{count:1,type:'file',extension:type==='audio'?['mp3','m4a','wav','aac']:['json']})
       return result&&{...result.tempFiles[0],type}
     }
     const result=await call(wx.chooseMedia,{count:1,mediaType:[type],sourceType:['album','camera'],sizeType:['compressed'],maxDuration:60})
     if(!result)return
     const f=result.tempFiles[0]
     return {name:'成长纪念',size:f.size,path:f.tempFilePath,type}
   },
   async persist(f){
     check(f.size>0&&f.size<=20*1048576,'单文件上限 20 MB')
     let ref
     if(store.demo){
       const saved=await call(fs.saveFile.bind(fs),{tempFilePath:f.path})
       ref=saved.savedFilePath
    }else{
      const ext=(f.path.match(/\.([a-z0-9]+)$/i)||[])[1]||'bin'
      const child=store.getState().child
      check(child,'请先刷新页面后重试')
      const plan=await store.callCloud('reserve',{type:f.type,ext,child})
      check(plan&&typeof plan.uploadUrl==='string'&&plan.uploadUrl&&typeof plan.ref==='string'&&plan.ref,'无法取得上传许可')
      try{await putBinary(plan.uploadUrl,f.path,plan.mime)}
      catch(e){console.warn('upload',e&&e.message);throw Error('文件上传失败，请检查网络后重试')}
      ref=plan.ref
      const verified=await store.callCloud('verify',{ref,child})
      check(verified&&verified.size===f.size,'上传文件校验失败')
    }
     return {type:f.type,size:f.size,ref}
   },
   async url(asset){
     const track=require('./publicAudio').find(asset)
     if(track){
       const dest=wx.env.USER_DATA_PATH+'/'+track.id+'.mp3'
       const bytes=await readBinary('assets/'+track.file)
       fs.writeFileSync(dest,bytes)
       return dest
     }
     if(store.demo){
       if([0,1].includes(asset.sample)){
         const path=wx.env.USER_DATA_PATH+'/morning-'+asset.sample+'.wav'
         fs.writeFileSync(path,require('./melody').wav(asset.sample))
         return path
       }
       check(typeof asset.ref==='string'&&/^(wxfile:\/\/|https?:\/\/(usr|store)\/)/.test(asset.ref),'原件暂不可用')
       return asset.ref
     }
    const data=await store.callCloud('mediaUrl',{ref:asset.ref})
    check(data&&typeof data.url==='string'&&data.url,'无法读取媒体')
    return data.url
   },
   async show(asset){
     const src=await io.url(asset)
     await call(wx.previewMedia,{sources:[{url:src,type:asset.type}]})
   },
   record(){
     const rec=wx.getRecorderManager()
     return new Promise((resolve,reject)=>{
       let discard=false
       rec.onError(()=>{tabbar.setOverlay(page,{recording:false});reject(Error('未能录音，请检查麦克风权限'))})
       rec.onStart(()=>tabbar.setOverlay(page,{recording:true}))
       rec.onStop(r=>{
         tabbar.setOverlay(page,{recording:false})
         resolve(discard?null:{path:r.tempFilePath,name:'家人录音',size:r.fileSize||fs.statSync(r.tempFilePath).size,type:'audio'})
       })
       page.finishRecording=e=>{discard=!!e;rec.stop()}
       rec.start({duration:180000,format:'mp3'})
     })
   },
   async backup(){
     let parsed
     try{parsed=JSON.parse(backup.backup(wx))}catch(e){parsed={version:1,data:wx.getStorageSync('morning.demo.v1')}}
     if(parsed&&parsed.data&&typeof parsed.data==='object'&&parsed.data.letters)delete parsed.data.letters
     return io.exportFile('morning-backup.json',JSON.stringify({...parsed,lettersExcluded:true,note:'本机演示备份不含照片/视频/音频原件，也不含未来信件正文/录音'}))
   },
   async restore(){
     const file=await io.pick('backup')
     if(file)backup.restore(wx,fs.readFileSync(file.path,'utf8'))
   },
   async report(title,text){
     const lines=text.split('\n').reduce((a,t)=>a.concat(t.match(/.{1,20}/gu)||['']),[])
     const height=240+lines.length*54
     const node=await new Promise(r=>wx.createSelectorQuery().in(page).select('#report').node(v=>r(v.node)).exec())
     node.width=800;node.height=height
     const c=node.getContext('2d')
     c.fillStyle='#fff4e1';c.fillRect(0,0,800,height);c.font='bold 40px sans-serif';c.fillStyle='#ac4822';c.fillText(title,40,80,720)
     c.fillStyle='#493127';c.font='30px sans-serif';lines.forEach((v,i)=>c.fillText(v,40,156+54*i,720))
     const file=await call(wx.canvasToTempFilePath,{canvas:node,width:800,height,destWidth:800,destHeight:height})
     await call(wx.previewImage,{urls:[file.tempFilePath]})
   }
 }
 return io
}
function makePage(section){
 return {
   ...require('./share'),
   ...tabbar.panelEvents,
   data:{...tabbar.panelState,isRoot:section!=='growth'&&section!=='layer',layerSection:'',lines:[],fields:[],current:'',playing:'',position:0,length:1,failed:'',recording:false,large:false},
   onResize(){
     if(this.data.isRoot&&this.setData)this.setData({topStyle:require('./layout').headerStyle()})
     this.resizePanel()
   },
   onLoad(options){
     this.section=section
     this.screenKey='root'
     if(section==='layer'){
       const stack=getCurrentPages(),parent=stack[stack.length-2]
       const entry=parent&&parent.outgoingFeature
       if(!entry){wx.switchTab({url:'/pages/home/index'});return}
       parent.outgoingFeature=null
       this.pendingFeature=entry
       this.section=entry.section
       this.setData({layerSection:entry.section})
     }
     this.onResize();this.revision=0;this.io=ioFor(this);this.hub=hub(this.io)
     this.initialGroup=options&&typeof options.group==='string'?options.group:''
   },
   async onShow(){
     if(!this.hub)return
     this.visible=true
     const entry=this.pendingFeature
     this.pendingFeature=null
     if(entry){
       this.screenKey=navigation.screen(this.section,entry.query)
       if(this.data.layerSection)wx.setNavigationBarTitle({title:navigation.title(this.section,entry.query)})
     }
     try{
       if(this.data.isRoot)tabbar.sync(this,'pages/'+section+'/index',!!this.data.large)
       await this.hub.open(this.section,!this.started,{group:this.initialGroup,entry})
       this.started=true
       if(this.section==='music')progress(this)
       if(this.data.isRoot)tabbar.sync(this,'pages/'+section+'/index',!!this.data.large)
     }
     catch(e){this.setData({failed:e.message||'请下拉重试'})}
   },
   onHide(){this.visible=false;if(this.data.recording&&this.finishRecording)this.finishRecording(true);if(this.section==='music'&&shared)shared.attach(()=>{})},
   onUnload(){this.onHide();if(this.complete)this.cancel()},
   async onPullDownRefresh(){try{await this.onShow()}finally{wx.stopPullDownRefresh()}},
   hit(e){return this.hub.hit(e.currentTarget.dataset.id)},
   layerBack(){
     if(this.afterFormClose){this.afterFormClose();return}
     if(this.data.recording){if(this.finishRecording)this.finishRecording(true)}
     else if(this.data.fields.length)this.cancel()
   },
   noop(){},
   seek(e){this.io.player().seek(e.detail.value)},
   finish(e){if(this.finishRecording)this.finishRecording(e.currentTarget.dataset.cancel)},
   field(e){
     const i=e.currentTarget.dataset.index
     const f=this.data.fields[i]
     if(!f)return
     let v=e.detail.value
     if(f.type==='select'){f.index=Number(v);v=f.options[f.index]}
     this.setData({['fields['+i+']']:{...f,value:v}})
   },
   confirmField(e){
     if(typeof e.detail.value==='string')this.field(e)
     if(this.data.fields.length===1)this.submit()
   },
   submit(){
     if(!this.complete||!this.data.fields.length)return
     const result={}
     this.data.fields.forEach(f=>result[f.name]=String(f.value).trim())
     const done=this.complete;this.complete=null
     // 先释放 page-container 的返回拦截，再执行可能跨页的提交逻辑。
     const finish=()=>{
       if(this.afterFormClose!==finish)return
       this.afterFormClose=null
       clearTimeout(timer)
       done(result)
     }
     this.afterFormClose=finish
     const timer=setTimeout(finish,350)
     tabbar.setOverlay(this,{fields:[]})
   },
   cancel(){
     if(this.data.recording||!this.complete)return
     this.complete(null);this.complete=null;tabbar.setOverlay(this,{fields:[]})
   }
 }
}
module.exports={makePage,closePlayer,ioFor,playerState,playerAction}
