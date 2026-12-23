const model=require('./model')
const space=require('./space')
const care=require('./care')
const recordsLib=require('./records')
const {day:today}=model
const KEY='morning.demo.v1'
// 真实 AppID 使用云端家庭；游客 AppID 或 Node/浏览器环境使用本机演示。
// 云端异常时只提示错误，绝不回退到演示数据。
const CLOUD_ENV='morning-baby-d2gxs9pun5e0db88b'
function cloudEnabled(){
  if(!CLOUD_ENV||typeof wx==='undefined')return false
  try{
    const info=typeof wx.getAccountInfoSync==='function'?wx.getAccountInfoSync():null
    const appid=info&&info.miniProgram&&info.miniProgram.appId
    return !!appid&&appid!=='touristappid'
  }catch(e){return false}
}
const ENV=cloudEnabled()?CLOUD_ENV:''
let state={status:'loading'}
const demo=!ENV
let initialized=false
const DATE=/^\d{4}-\d{2}-\d{2}$/
function init(){
  if(demo||initialized||typeof wx==='undefined'||!wx.cloud)return
  wx.cloud.init({env:ENV,traceUser:false})
  initialized=true
}
function seed(now){
  const family=model.create('a','妈妈')
  family.members.push({id:'b',name:'爸爸',role:'carer'},{id:'c',name:'奶奶',role:'viewer'})
  family.baby={name:'小宝',birthday:today(now-402*86400000),earlyDays:42,note:'小宝最近喜欢翻绘本，今天可以一起读一读。'}
  const date=today(now)
  const start=Date.parse(date+'T00:00:00+08:00')
  const days={[date]:[]}
  ;[['milk','160'],['play','一起读了两遍小熊绘本']].forEach(([kind,value],i)=>{
    model.update(family,days[date],i?'b':'a',{op:'add',id:'sample-00'+i,kind,value},Math.max(start,now-(2-i)*3600000))
  })
  space.child(family,'a')
  care.ensure(family,'a',now)
  return {family,days,id:'a'}
}
function bucketRecords(data){
  const c=space.child(data.family,data.id)
  const prefix=c.id==='first'?'':c.id+'-'
  const out=[]
  for(const k of Object.keys(data.days)){
    if(!k.startsWith(prefix))continue
    const date=k.slice(-10)
    if(!DATE.test(date))continue
    for(const r of data.days[k]||[])out.push({...r,day:date})
  }
  return out
}
function archive(data,cmd){
  const c=space.child(data.family,data.id)
  const prefix=c.id==='first'?'':c.id+'-'
  const before=typeof cmd.before==='string'&&DATE.test(cmd.before)?cmd.before:'9999-12-31'
  let exact=null
  if(cmd.date!==undefined){
    model.check(typeof cmd.date==='string'&&DATE.test(cmd.date)&&new Date(cmd.date+'T00:00:00Z').toISOString().slice(0,10)===cmd.date,'日期无效')
    if(c.baby&&c.baby.birthday)model.check(cmd.date>=c.baby.birthday,'日期早于宝宝出生日期')
    model.check(cmd.date<=model.day(),'日期不能晚于今天')
    exact=cmd.date
  }
  const limit=Math.min(14,Math.max(1,Number.isInteger(cmd.limit)?cmd.limit:7))
  const dates=exact?[exact]:Object.keys(data.days).filter(k=>k.startsWith(prefix)&&DATE.test(k.slice(-10))&&k.slice(-10)<before)
    .map(k=>k.slice(-10)).sort().reverse()
  const page=dates.slice(0,limit)
  const who=data.family.members.find(m=>m.id===data.id)
  const admin=who&&who.role==='admin'
  const days=[]
  for(const d of page){
    const records=(data.days[prefix+d]||[]).filter(r=>!r.hidden).map(r=>({...r,stamp:model.clock(r.time),canUndo:admin||r.author===data.id,canEdit:admin||r.author===data.id}))
      .sort((a,b)=>(b.time||0)-(a.time||0))
    if(exact&&!records.length)continue
    days.push({date:d,records})
  }
  return {
    days,
    nextBefore:dates.length>limit?page[page.length-1]:'',hasMore:dates.length>limit,total:exact?days.length:dates.length,exact:exact||''
  }
}
async function local(cmd) {
  const now=Date.now(), date=today(now)
  const data=wx.getStorageSync(KEY)||seed(now)
  // 仅给最初的虚拟档案补一份样例，不覆盖后来建立的宝宝或手工清空的计划。
  const current=space.child(data.family,data.id)
  if(current.id==='first'&&!current.space.food){
    const F=require('./food')
    const sample=current.baby.name==='小宝'&&current.baby.earlyDays===42&&current.baby.note==='小宝最近喜欢翻绘本，今天可以一起读一读。'
    const f=F.blank(sample)
    const st={date,baby:current.baby}
    if(sample&&F.months(st)>=6)F.generate(f,st,F.monday(date))
    current.space.food=f
  }
  const family=data.family
  const group=()=>space.namespace(family,data.id,date)
  if(cmd.op==='backup'){
    const who=family.members.find(m=>m.id===data.id)
    model.check(who,'请先加入家庭')
    const target=family.children.find(c=>c.id===cmd.target)
    model.check(target,'未找到宝宝')
    const isFirst=target.id==='first'
    const pref=isFirst?'':target.id+'-'
    const keyOf=d=>pref+d
    const dates=Object.keys(data.days).filter(k=>DATE.test(isFirst?k:(k.startsWith(pref)?k.slice(pref.length):''))&&Array.isArray(data.days[k])).map(k=>isFirst?k:k.slice(pref.length)).sort()
    const visibleOf=d=>(data.days[keyOf(d)]||[]).filter(r=>r&&!r.hidden)
    if(cmd.action==='days'||Array.isArray(cmd.dates)){
      const out=(cmd.dates||[]).map(d=>({date:d,exists:Object.prototype.hasOwnProperty.call(data.days,keyOf(d)),records:visibleOf(d).map(r=>({...r,stamp:model.clock(r.time),day:d}))}))
      return {status:'ready',backup:{kind:'days',target:target.id,days:out}}
    }
    const indexDays={},known={}
    for(const d of dates){const n=visibleOf(d).length;known[d]=1;if(n>0)indexDays[d]=n}
    const summaryDates=dates.slice(-32)
    const today=date
    const history=[]
    for(const d of dates)if(d!==today)for(const r of visibleOf(d))history.push({...r,day:d})
    return {status:'ready',backup:{kind:'meta',target:target.id,version:family.version,name:target.baby.name,baby:target.baby,space:target.space,history,
      records:visibleOf(today).map(r=>({...r,stamp:model.clock(r.time),day:today})),
      index:{days:indexDays,known:Object.keys(known)},registry:dates,neverWritten:dates.length===0,registryState:dates.length===0?'verified-empty':'registered',summaryDates}}
  }
  if(!data.days[group()])data.days[group()]=[]
  const records=data.days[group()]
  let migration=null
  let letterResult=null
  let similarOut=null
  let savedOut=null
  if(['letters','letterSave','letterOpen'].includes(cmd.op)){
    const who=family.members.find(m=>m.id===data.id)
    data.letters=data.letters||{}
    const list=Object.values(data.letters)
    const visible=e=>e&&e.child===current.id&&(e.to.includes('*')||e.to.includes(data.id)||e.author===data.id)
    if(cmd.op==='letters'){
      const locator=e=>(e.createdAt||0)+'|'+e.id
      const before=typeof cmd.before==='string'?cmd.before:''
      const limit=Math.min(50,Math.max(1,Number.isInteger(cmd.limit)?cmd.limit:20))
      const all=list.filter(visible).sort((a,b)=>(b.createdAt||0)-(a.createdAt||0)||String(b.id).localeCompare(String(a.id)))
      const filtered=before?all.filter(e=>locator(e)<before):all
      const page=filtered.slice(0,limit)
      letterResult={envelopes:page.map(e=>({id:e.id,title:e.title,author:e.authorName,to:e.to.includes('*')?['全家']:e.to.map(id=>{const m=family.members.find(x=>x.id===id);return m?m.name:'已离开成员'}),toIds:e.to,openAt:e.openAt,createdAt:e.createdAt,due:Date.now()>=e.openAt})),
        nextBefore:filtered.length>limit?locator(page[page.length-1]):'',hasMore:filtered.length>limit,total:all.length}
    }
    else if(cmd.op==='letterSave'){
      model.check(who&&who.role!=='viewer','当前为只读成员')
      model.check(typeof cmd.title==='string'&&cmd.title.trim()&&cmd.title.trim().length<=40,'请填写信封标题（40 字以内）')
      model.check(typeof cmd.text==='string'&&cmd.text.trim()&&cmd.text.trim().length<=2000,'请填写信件内容（2000 字以内）')
      model.check(typeof cmd.openAt==='number'&&Number.isFinite(cmd.openAt)&&cmd.openAt>Date.now(),'开信日需晚于现在')
      const to=Array.isArray(cmd.to)&&cmd.to.length?[...new Set(cmd.to)]:['*']
      model.check(to.length<=20,'可见成员过多')
      model.check(to.every(id=>id==='*'||family.members.some(m=>m.id===id)),'可见成员无效')
      if(cmd.audio){
        model.check(cmd.audio.type==='audio'&&Number.isSafeInteger(cmd.audio.size)&&cmd.audio.size>0&&cmd.audio.size<=20971520,'音频无效')
      }
      const id='lt-'+Date.now().toString(36)+Math.random().toString(36).slice(2,8)
      data.letters[id]={id,child:current.id,title:cmd.title.trim(),text:cmd.text.trim(),audio:cmd.audio?{type:'audio',size:cmd.audio.size,ref:cmd.audio.ref}:null,author:data.id,authorName:who.name,to,openAt:cmd.openAt,createdAt:Date.now()}
      letterResult={saved:id}
    }else{
      model.check(typeof cmd.id==='string'&&data.letters[cmd.id],'没有找到这封信')
      const l=data.letters[cmd.id]
      model.check(l.child===current.id,'请先切换到写信时的宝宝再打开')
      model.check(l.to.includes('*')||l.to.includes(data.id)||l.author===data.id,'这封信不在你的可见成员里')
      model.check(Date.now()>=l.openAt,'还没到开信日，不能提前查看')
      letterResult={letter:{...l,audioUrl:l.audio&&l.audio.ref?l.audio.ref:'',audio:l.audio||null}}
    }
  }else if(cmd.op==='switch'){
    model.member(family,cmd.target)
    data.id=cmd.target
  }else if(cmd.op==='handoff'){
    care.ensure(family)
    care.apply(family,data.id,{...cmd,child:space.child(family,data.id).id},now)
  }else if(['saveSpace','newChild','selectChild'].includes(cmd.op)){
    space.change(family,data.id,cmd,date)
    care.ensure(family)
  }else if(['add','edit','undo'].includes(cmd.op)){
    const who=family.members.find(m=>m.id===data.id)
    const c=space.child(family,data.id)
    if(cmd.op==='add'){
      const at=recordsLib.atOf(cmd.at,now,c.baby)
      const k=space.namespace(family,data.id,model.day(at))
      if(!data.days[k])data.days[k]=[]
      const res=recordsLib.add(family,c.baby,data.days[k],data.id,who,cmd,now,at)
      if(res.similar)similarOut=res.similar
      else savedOut={id:res.record.id,group:res.group||res.record.group||res.record.id,date:model.day(at),merged:!!res.merged,idempotent:!!res.idempotent}
    }else if(cmd.op==='edit'){
      model.check(typeof cmd.date==='string'&&DATE.test(cmd.date),'请刷新后重试')
      const at=cmd.at===undefined?undefined:recordsLib.atOf(cmd.at,now,c.baby)
      const toDate=at===undefined?cmd.date:model.day(at)
      const sk=space.namespace(family,data.id,cmd.date)
      if(!data.days[sk])data.days[sk]=[]
      const res=recordsLib.edit(family,c.baby,data.days[sk],cmd,data.id,who,now,toDate)
      if(res.moved){
        const nk=space.namespace(family,data.id,toDate)
        if(!data.days[nk])data.days[nk]=[]
        data.days[nk].unshift(res.record)
      }
    }else{
      const d=typeof cmd.date==='string'&&DATE.test(cmd.date)?cmd.date:date
      const k=space.namespace(family,data.id,d)
      if(!data.days[k])data.days[k]=[]
      recordsLib.undo(family,data.days[k],data.id,who,cmd,now)
    }
  }else if(cmd.op==='migrate'){
    const who=family.members.find(m=>m.id===data.id)
    model.check(who,'请重新加入家庭')
    if(cmd.apply)model.check(who.role!=='viewer','记录只读成员不能迁移归档索引')
    const dates=Object.keys(data.days).filter(k=>DATE.test(k.slice(-10)))
    migration={dryRun:!cmd.apply,dates:dates.length,missing:0,stale:0,changed:0,plan:[],applied:0,note:'演示模式明细保存在本机，无需迁移'}
  }else if(cmd.op!=='read'&&cmd.op!=='history'){
    model.check(cmd.op!=='manage','演示模式请直接切换身份')
    const c=space.child(family,data.id)
    family.baby=c.baby
    model.update(family,records,data.id,cmd,now)
    if(cmd.op==='baby')space.applyProfile(c,family.baby)
  }
  if(cmd.op!=='history'&&cmd.op!=='migrate')wx.setStorageSync(KEY,data)
  const shown=space.child(family,data.id)
  const result=model.view(family,data.days[group()]||[],data.id,now)
  const prefix=group().slice(0,-10)
  result.history=Object.keys(data.days).filter(k=>k.slice(0,-10)===prefix&&k!==group()&&DATE.test(k.slice(-10))).sort().slice(-31)
    .reduce((a,k)=>a.concat(data.days[k].filter(r=>!r.hidden).map(r=>({...r,day:k.slice(-10)}))),[])
  if(cmd.op==='history')result.archive=archive(data,cmd)
  if(migration)result.migration=migration
  if(similarOut)result.similar=similarOut
  if(savedOut)result.saved=savedOut
  if(cmd.op==='letters'){result.letters=letterResult.envelopes;result.lettersNext=letterResult.nextBefore;result.lettersHasMore=letterResult.hasMore;result.lettersTotal=letterResult.total}
  else if(cmd.op==='letterSave')result.letterSaved=letterResult.saved
  else if(cmd.op==='letterOpen')result.letter=letterResult.letter
  const wantSlip=!!cmd.slip||cmd.op==='handoff'
  result.care=care.view(family,shown.id,data.id,now,wantSlip?bucketRecords(data):null,shown.space.tasks)
  return space.snapshot(family,data.id,result)
}
function callFailure(e){
  const text=(e&&(e.errMsg||e.message))||''
  return /FUNCTIONS_NOT_FOUND|-505005|FunctionName parameter could not be found/i.test(text)?
    '家庭服务正在准备中，请稍后重试':'暂时无法连接家庭服务，请检查网络后重试'
}
function retryable(message){const e=new Error(message);e.retryable=true;return e}
async function request(data){
  if(typeof wx==='undefined'||!wx.cloud){
    throw retryable('当前微信版本不支持云服务，请升级微信后重试')
  }
  try{init()}
  catch(e){throw new Error('云服务初始化失败，请稍后重试')}
  let res
  try{
    res=await wx.cloud.callFunction({name:'family',data})
  }catch(e){
    console.warn('family',e&&e.errCode)
    throw retryable(callFailure(e))
  }
  if(!res||!res.result||!res.result.ok){
    throw new Error((res&&res.result&&res.result.message)||'连接失败，请刷新')
  }
  if(!res.result.data||typeof res.result.data!=='object'){
    throw retryable('家庭服务返回异常，请稍后重试')
  }
  return res.result.data
}
let queue=Promise.resolve()
let syncedAt=0
// 待同步队列作用域与成员的「本机暂存」开关同步；仅在状态就绪且已有成员/宝宝标识时配置。
function syncOutboxScope(){
  try{
    if(!state||state.status!=='ready'||!state.me||!state.child)return
    require('./outbox').configure({uid:state.me,child:state.child,persist:require('./ui').pendingPref(state.me)})
  }catch(e){}
}
function send(op='read',data={}){
  const cmd={version:state.version,child:state.child,...data,op}
  const work=async()=>{
    if(demo){
      if(cmd.op==='backup')return await local(cmd)
      state=await local(cmd)
      syncedAt=Date.now()
      syncOutboxScope()
      return state
    }
    try{
      const next=await request(cmd)
      if(typeof next.status!=='string')throw retryable('家庭服务返回异常，请稍后重试')
      // 只读分页备份数据不替换主页面状态，避免影响选中宝宝、版本与其他成员编辑状态。
      if(cmd.op==='backup')return next
      state=next
      syncedAt=Date.now()
      syncOutboxScope()
      return state
    }catch(e){
      // 断网等可重试失败保留上次已同步的页面快照；业务拒绝（如只读、无权限）仍进入错误态。
      if(!(e&&e.retryable)||!state||state.status!=='ready')state={status:'error'}
      throw e
    }
  }
  const next=queue.then(work)
  queue=next.catch(()=>{})
  return next
}
// 供媒体上传/读取等非家庭快照操作使用：复用同一初始化与错误映射，不改写页面状态。
async function callCloud(op,data={}){
  if(demo)throw new Error('演示模式不连接云端')
  return request({...data,op})
}
function getState(){return state}
function getSyncedAt(){return syncedAt}
// 只读旁路查询：例如首页「一年前的今天」等非必需资料。失败不回写、不破坏当前主页面状态；
// 身份失效/撤权由调用方识别后主动刷新主状态清除家庭资料。
async function query(op,data={}){
  const cmd={version:state.version,child:state.child,...data,op}
  if(demo)return local(cmd)
  return request(cmd)
}
function add(kind,value,id){return send('add',{kind,value,id})}
function saveBaby(baby){return send('baby',{baby})}
module.exports={init,getState,getSyncedAt,send,query,callCloud,saveBaby,add,demo,today}
