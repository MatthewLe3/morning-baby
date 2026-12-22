const {randomBytes}=require('crypto')
const model=require('./model')
const space=require('./space')
const care=require('./care')
const recordsLib=require('./records')
const {check,clean,day,clock}=model
const key=()=>randomBytes(12).toString('hex')
const MAX_FILE=20971520
// PG 模式云存储的 cloudPath 第一段必须是已创建的 Bucket 名称；桶内路径仍保存为 morning/<家庭>/<随机名>.<扩展名>。
const BUCKET='morning-media'
// 每种媒体只接受明确的白名单扩展名，避免任意可执行/脚本后缀进入私有桶。
const EXT={
  image:['jpg','jpeg','png','gif','webp','heic','heif'],
  audio:['mp3','m4a','wav','aac','ogg'],
  video:['mp4','mov','m4v','3gp']
}
const MIME={
  jpg:'image/jpeg',jpeg:'image/jpeg',png:'image/png',gif:'image/gif',webp:'image/webp',heic:'image/heic',heif:'image/heif',
  mp3:'audio/mpeg',m4a:'audio/mp4',wav:'audio/wav',aac:'audio/aac',ogg:'audio/ogg',
  mp4:'video/mp4',mov:'video/quicktime',m4v:'video/x-m4v','3gp':'video/3gpp'
}
const DATE=/^\d{4}-\d{2}-\d{2}$/
const OPS=new Set(['read','create','join','cancel','invite','manage','toggle','baby','add','edit','undo','handoff','history','migrate','letters','letterSave','letterOpen','backup','saveSpace','newChild','selectChild','reserve','verify','mediaUrl'])

function mediaRefs(space){
  const out=[]
  if(Array.isArray(space&&space.media))out.push(...space.media)
  const music=space&&space.music
  if(music&&Array.isArray(music.items)){
    for(const track of music.items){
      if(!track)continue
      out.push(track)
      if(track.cover)out.push(track.cover)
    }
  }
  const notes=space&&space.care&&space.care.notes
  if(notes&&typeof notes==='object'){
    for(const note of Object.values(notes))if(note&&note.photo)out.push(note.photo)
  }
  // 第一次与写给未来的早安等资料中的媒体同样纳入家庭媒体引用与撤权检查。
  if(Array.isArray(space&&space.firsts))for(const f of space.firsts)if(f&&f.media)out.push(f.media)
  // 成长日历封面与移出封面同样引用家庭已有图片，纳入媒体引用与撤权检查。
  const cal=space&&space.calendar
  if(cal&&cal.covers&&typeof cal.covers==='object')for(const a of Object.values(cal.covers))if(a)out.push(a)
  if(cal&&Array.isArray(cal.trash))for(const t of cal.trash)if(t&&t.cover)out.push(t.cover)
  // 100 件小事附带照片同样纳入家庭媒体引用检查。
  if(Array.isArray(space&&space.wishes))for(const w of space.wishes)if(w&&w.photo)out.push(w.photo)
  return out
}
function validateAsset(asset,family){
  const prefix='morning/'+family+'/'
  check(asset&&typeof asset.ref==='string'&&asset.ref.startsWith('cloud://'),'文件标识无效')
  const rest=asset.ref.slice(8)
  const slash=rest.indexOf('/')
  check(slash>0,'文件标识无效')
  const host=rest.slice(0,slash)
  const path=rest.slice(slash+1)
  check(path.startsWith(prefix)&&path.split('/').length===3&&/^[a-f0-9]{24}\.[a-z0-9]{1,8}$/i.test(path.split('/').pop()),'文件不属于当前家庭')
  // PG 存储的 fileID 形如 cloud://<环境ID>.morning-media/morning/...，只接受本应用私有桶，防止引用其他环境或桶。
  check(host===BUCKET||host.endsWith('.'+BUCKET),'文件标识无效')
  return path
}
const fileKey=path=>path.split('/').pop().split('.')[0]
// 每次上传许可单独一条记录，按家庭与随机文件名定位，避免同一成员并发上传音频与封面时互相覆盖；记录内保存上传者 uid。
const assetDocId=(family,path)=>family+'_'+fileKey(path)
const matches=(x,y)=>!!(x&&y&&x.ref===y.ref&&x.size===y.size&&x.type===y.type)
function digestOf(text){
  let h=2166136261
  for(let i=0;i<text.length;i++){h^=text.charCodeAt(i);h=Math.imul(h,16777619)>>>0}
  return ('00000000'+h.toString(16)).slice(-8)
}
const summaryOf=list=>list.filter(r=>!r.hidden).map(r=>({
  id:r.id,author:r.author,time:r.time,kind:r.kind,by:r.by,value:r.value,
  ...(r.group?{group:r.group}:{}),...(r.rep?{rep:true}:{}),...(r.suspected?{suspected:true}:{})
}))
function summaryRecords(summary,since){
  const out=[]
  if(!summary||typeof summary!=='object')return out
  for(const d of Object.keys(summary)){
    for(const r of summary[d]||[]){if(r&&(r.time||0)>=since)out.push({...r,day:d})}
  }
  return out
}

// All reads and writes in one operation use the same CloudBase transaction.
// 所有读操作先于写操作，避免事务内先写后读带来的锁与兼容性问题。
async function run(io,uid,cmd,now=Date.now()){
  check(!!uid,'请用微信打开')
  check(cmd&&typeof cmd==='object'&&!Array.isArray(cmd)&&typeof cmd.op==='string','请求无效')
  const op=cmd.op
  check(OPS.has(op),'未知操作')
  const get=(table,id)=>io.get('morning_'+table,id)
  const put=(table,id,data)=>io.put('morning_'+table,id,data)
  let u=await get('users',uid)
  if(!u||!u.family){
    if(op==='cancel')return {status:'new'}
    if(op==='read')return u&&u.notice?{status:'new',notice:u.notice}:{status:'new'}
    if(op==='create'){
      const name=clean(cmd.name,12)
      const id=key()
      const family=key()
      const f=model.create(id,name)
      f.pending=[]
      f.accounts={[id]:uid}
      space.child(f,id)
      care.ensure(f,id,now)
      await put('families',family,f)
      // 新家庭首个宝宝建立可信空登记：从未写入与登记缺失可区分。
      await put('days',family+'-first-reg',{dates:{},empty:true,createdAt:now})
      await put('users',uid,{family,id})
      const first=model.view(f,[],id,now)
      first.care=care.view(f,id,id,now,null,[])
      return space.snapshot(f,id,first)
    }
    check(op==='join','请先创建或加入家庭')
    const code=typeof cmd.code==='string'?cmd.code.trim().toUpperCase():''
    check(/^[A-F0-9]{16}$/.test(code),'请检查邀请码')
    const name=clean(cmd.name,12)
    const invite=await get('invites',code)
    check(invite,'邀请码无效')
    check(!invite.used,'邀请码已使用，请让管理员重新生成')
    check(invite.expires>now,'邀请码已过期，请让管理员重新生成')
    const family=invite.family
    const f=await get('families',family)
    check(f&&Array.isArray(f.members)&&f.accounts,'家庭信息异常，请联系管理员')
    if(!Array.isArray(f.pending))f.pending=[]
    check(f.pending.length+f.members.length<16,'家庭人数已满')
    const id=key()
    f.pending.push({id,name})
    f.accounts[id]=uid
    f.version=(Number.isInteger(f.version)?f.version:0)+1
    await put('users',uid,{family,id})
    await put('families',family,f)
    await put('invites',code,{used:true})
    return {status:'pending'}
  }
  const f=await get('families',u.family)
  check(f&&f.accounts&&f.accounts[u.id]===uid,'请重新加入家庭')
  if(!Array.isArray(f.pending))f.pending=[]
  if(f.pending.some(p=>p.id===u.id)){
    if(op==='cancel'){
      f.pending=f.pending.filter(p=>p.id!==u.id)
      delete f.accounts[u.id]
      f.version++
      await put('families',u.family,f)
      await put('users',uid,{family:null})
      return {status:'new'}
    }
    check(op==='read'||op==='create'||op==='join','请等待管理员批准')
    return {status:'pending'}
  }
  check(op!=='join','已在家庭中，无需重复加入')
  const who=model.member(f,u.id)
  const admin=who.role==='admin'
  const current=space.child(f,u.id)
  if(op==='backup'){
    // 只读分页导出：按目标宝宝读取必要索引与日明细，不切换成员选中宝宝、不改家庭版本、不写库。
    const target=typeof cmd.target==='string'?f.children.find(c=>c.id===cmd.target):null
    check(target,'未找到宝宝')
    const bucketPrefix=u.family+'-'+(target.id==='first'?'':target.id+'-')
    const metaPrefix=u.family+'-'+target.id+'-'
    if(cmd.action==='days'||Array.isArray(cmd.dates)){
      check(Array.isArray(cmd.dates)&&cmd.dates.length>0&&cmd.dates.length<=14,'日期批次无效')
      const seen=new Set(),days=[]
      for(const d of cmd.dates){
        check(typeof d==='string'&&DATE.test(d)&&new Date(d+'T00:00:00Z').toISOString().slice(0,10)===d,'日期无效')
        check(!seen.has(d),'日期批次重复')
        seen.add(d)
        const doc=await get('days',bucketPrefix+d)
        const list=doc&&Array.isArray(doc.records)?doc.records:[]
        const visible=list.filter(r=>r&&!r.hidden).map(r=>({...r,stamp:clock(r.time),day:d}))
        days.push({date:d,exists:!!doc,records:visible,rawCount:list.length})
      }
      return {status:'ready',backup:{kind:'days',target:target.id,days}}
    }
    const idx=(await get('days',metaPrefix+'index'))||{}
    const reg=await get('days',metaPrefix+'reg')
    const summary=(await get('days',metaPrefix+'summary'))||{}
    const neverWritten=!!(reg&&reg.empty===true&&reg.dates&&typeof reg.dates==='object'&&Object.keys(reg.dates).length===0)
    const history=[]
    const today=day(now)
    for(const k of Object.keys(summary||{}).sort()){
      if(k===today)continue
      for(const r of summary[k]||[])if(r&&!r.hidden)history.push({...r,day:k})
    }
    const todayDoc=await get('days',bucketPrefix+today)
    const todayList=todayDoc&&Array.isArray(todayDoc.records)?todayDoc.records:[]
    const todayOut=todayList.filter(r=>r&&!r.hidden).map(r=>({...r,stamp:clock(r.time),day:today}))
    return {status:'ready',backup:{kind:'meta',target:target.id,version:Number.isInteger(f.version)?f.version:0,
      name:target.baby&&target.baby.name||'',baby:target.baby,space:target.space,history,records:todayOut,
      index:{days:idx&&idx.days&&typeof idx.days==='object'?idx.days:{},known:Object.keys((idx&&idx.known)||{}).sort()},
      registry:reg&&reg.dates&&typeof reg.dates==='object'?Object.keys(reg.dates).sort():null,
      neverWritten,registryState:reg?(neverWritten?'verified-empty':'registered'):'missing',
      summaryDates:Object.keys(summary||{}).sort(),summaryDigest:digestOf(JSON.stringify(summary||{})),
      recordsDigest:digestOf(todayOut.map(r=>r.id+':'+r.value).join('|'))}}
  }
  if(op==='mediaUrl'){
    check(typeof cmd.ref==='string'&&cmd.ref,'文件标识无效')
    check(mediaRefs(current.space).some(v=>v&&v.ref===cmd.ref),'媒体未加入家庭')
    const path=validateAsset(cmd,u.family)
    return {ref:cmd.ref,path}
  }
  if(op==='reserve'){
    check(who.role!=='viewer','需要照护权限')
    check(cmd.child===current.id,'请先刷新当前宝宝')
    const allowed=typeof cmd.type==='string'&&Array.isArray(EXT[cmd.type])?EXT[cmd.type]:null
    check(allowed&&typeof cmd.ext==='string'&&/^[a-z0-9]{1,8}$/i.test(cmd.ext)&&allowed.includes(cmd.ext.toLowerCase()),'文件类型无效')
    const ext=cmd.ext.toLowerCase()
    const path='morning/'+u.family+'/'+key()+'.'+ext
    await put('assets',assetDocId(u.family,path),{family:u.family,path,child:current.id,type:cmd.type,uid:u.id,expires:now+900000})
    return {path,cloudPath:BUCKET+'/'+path,mime:MIME[ext]||'application/octet-stream'}
  }
  if(op==='verify'){
    check(who.role!=='viewer','需要照护权限')
    const path=validateAsset(cmd,u.family)
    const asset=await get('assets',assetDocId(u.family,path))
    check(asset&&asset.uid===u.id&&asset.path===path&&asset.child===current.id&&asset.expires>now&&!asset.revoked,'上传许可失效')
    if(!io.verifiedSize)return {path}
    check(Number.isSafeInteger(io.verifiedSize)&&io.verifiedSize>0&&io.verifiedSize<=MAX_FILE,'文件超过上限')
    await put('assets',assetDocId(u.family,path),{family:u.family,path,child:current.id,type:asset.type,uid:u.id,ref:cmd.ref,size:io.verifiedSize,expires:now+900000})
    return {size:io.verifiedSize}
  }

  const action=(op==='create'||op==='join')?'read':op
  if(op!=='read'&&cmd.child&&op!=='migrate')check(cmd.child===current.id,'请先刷新当前宝宝')
  f.baby=current.baby
  const today=day(now)
  const daily=u.family+'-'+space.namespace(f,u.id,today)
  let records=((await get('days',daily))||{}).records||[]
  const summaryKey=c=>u.family+'-'+c.id+'-summary'
  const indexKey=u.family+'-'+current.id+'-index'
  const regKey=u.family+'-'+current.id+'-reg'
  const childWillChange=action==='newChild'||action==='selectChild'
  const wantHistory=!!cmd.history
  const needSummaryWrite=['add','edit','undo'].includes(action)
  const wantSlip=!!cmd.slip||action==='handoff'
  const needIndex=needSummaryWrite||action==='history'||action==='migrate'||action==='read'
  let idx=null
  let reg=null
  if(needIndex){
    idx=await get('days',indexKey)
    if(!idx||typeof idx!=='object'||!idx.days||typeof idx.days!=='object')idx={days:{}}
    // 独立的不删除日期登记：即使索引文档被旧版本裁剪或误删，迁移仍能发现更早的记录日。
    reg=await get('days',regKey)
    if(!reg||typeof reg!=='object'||!reg.dates||typeof reg.dates!=='object')reg={dates:{}}
  }
  let summary=null
  let historySummary=null
  if(needSummaryWrite||(wantHistory&&!childWillChange)||wantSlip||action==='migrate'||action==='history'){
    summary=(await get('days',summaryKey(current)))||{}
    if(typeof summary!=='object'||Array.isArray(summary))summary={}
    if(wantHistory)historySummary=summary
  }
  // 写给未来的早安：信封索引与内容分开保存；未到期内容绝不进入普通快照，只在 letterOpen 中校验时间与可见成员后返回。
  const lettersOp=action==='letters'||action==='letterSave'||action==='letterOpen'
  let letterIndex=null, letterDoc=null, letterOut=null, letterAsset=null
  if(lettersOp){
    letterIndex=(await get('days',u.family+'-letters'))||{items:[]}
    if(!Array.isArray(letterIndex.items))letterIndex.items=[]
    if(action==='letterOpen'&&typeof cmd.id==='string'&&/^[a-z0-9-]{8,80}$/.test(cmd.id))letterDoc=(await get('days',u.family+'-letter-'+cmd.id))||null
    if(action==='letterOpen'&&letterDoc&&letterDoc.audio){
      try{letterAsset=await get('assets',assetDocId(u.family,validateAsset(letterDoc.audio,u.family)))}catch(e){letterAsset=null}
    }
  }
  // 记录操作的目标日期桶（补记/改时间会落到其它日期）全部在写入前读好。
  let at=0, targetDate='', targetKey='', targetBucket=null, sourceDate='', sourceKey='', sourceBucket=null
  if(action==='add'){
    at=recordsLib.atOf(cmd.at,now,current.baby)
    targetDate=day(at)
    targetKey=u.family+'-'+space.namespace(f,u.id,targetDate)
    targetBucket=targetDate===today?{records:records.slice()}:(await get('days',targetKey))||{records:[]}
    if(!Array.isArray(targetBucket.records))targetBucket={records:[]}
  }else if(action==='edit'){
    check(typeof cmd.date==='string'&&DATE.test(cmd.date),'请刷新后重试')
    at=cmd.at===undefined?undefined:recordsLib.atOf(cmd.at,now,current.baby)
    targetDate=at===undefined?cmd.date:day(at)
    targetKey=u.family+'-'+space.namespace(f,u.id,targetDate)
    targetBucket=targetDate===today?{records:records.slice()}:(await get('days',targetKey))||{records:[]}
    if(!Array.isArray(targetBucket.records))targetBucket={records:[]}
    if(targetDate!==cmd.date){
      sourceDate=cmd.date
      sourceKey=u.family+'-'+space.namespace(f,u.id,sourceDate)
      sourceBucket=sourceDate===today?{records:records.slice()}:(await get('days',sourceKey))||{records:[]}
      if(!Array.isArray(sourceBucket.records))sourceBucket={records:[]}
    }else sourceBucket=targetBucket
  }else if(action==='undo'){
    targetDate=typeof cmd.date==='string'&&DATE.test(cmd.date)?cmd.date:today
    targetKey=u.family+'-'+space.namespace(f,u.id,targetDate)
    targetBucket=targetDate===today?{records:records.slice()}:(await get('days',targetKey))||{records:[]}
    if(!Array.isArray(targetBucket.records))targetBucket={records:[]}
  }
  let code
  let migration=null
  let currentRecords=records
  let similarOut=null
  let savedOut=null
  const letterVisible=(e,childId)=>!!e&&e.child===childId&&(e.to.includes('*')||e.to.includes(u.id)||e.author===u.id)
  const toNames=to=>to.includes('*')?['全家']:to.map(id=>{const m=f.members.find(x=>x.id===id);return m?m.name:'已离开成员'})
  if(lettersOp){
    if(action==='letters'){
      const locator=e=>(e.createdAt||0)+'|'+e.id
      const before=typeof cmd.before==='string'?cmd.before:''
      const limit=Math.min(50,Math.max(1,Number.isInteger(cmd.limit)?cmd.limit:20))
      const all=letterIndex.items.filter(e=>letterVisible(e,current.id)).sort((a,b)=>(b.createdAt||0)-(a.createdAt||0)||String(b.id).localeCompare(String(a.id)))
      const filtered=before?all.filter(e=>locator(e)<before):all
      const page=filtered.slice(0,limit)
      letterOut={envelopes:page.map(e=>({id:e.id,title:e.title,author:e.authorName,to:toNames(e.to),toIds:e.to,openAt:e.openAt,createdAt:e.createdAt,due:now>=e.openAt})),
        nextBefore:filtered.length>limit?locator(page[page.length-1]):'',hasMore:filtered.length>limit,total:all.length}
    }else if(action==='letterSave'){
      check(who.role!=='viewer','当前为只读成员')
      check(typeof cmd.title==='string'&&cmd.title.trim()&&cmd.title.trim().length<=40,'请填写信封标题（40 字以内）')
      check(typeof cmd.text==='string'&&cmd.text.trim()&&cmd.text.trim().length<=2000,'请填写信件内容（2000 字以内）')
      check(typeof cmd.openAt==='number'&&Number.isFinite(cmd.openAt),'请选择开信日')
      check(cmd.openAt>now,'开信日需晚于现在')
      check(cmd.openAt<=now+50*365*86400000,'开信日过远')
      const to=Array.isArray(cmd.to)&&cmd.to.length?[...new Set(cmd.to)]:['*']
      check(to.length<=20,'可见成员过多')
      for(const id of to)check(id==='*'||f.members.some(m=>m.id===id),'可见成员无效')
      let audio=null
      if(cmd.audio!==undefined&&cmd.audio!==null){
        check(typeof cmd.audio==='object'&&cmd.audio.type==='audio'&&Number.isSafeInteger(cmd.audio.size)&&cmd.audio.size>0&&cmd.audio.size<=MAX_FILE,'音频无效')
        const path=validateAsset(cmd.audio,u.family)
        const ad=await get('assets',assetDocId(u.family,path))
        check(ad&&matches(ad,cmd.audio)&&(ad.uid===u.id||admin)&&ad.expires>now&&!ad.revoked,'媒体无有效上传许可')
        check(ad.child===current.id,'录音不属于当前宝宝')
        audio={type:'audio',size:cmd.audio.size,ref:cmd.audio.ref}
      }
      const id='lt-'+key()
      const doc={id,family:u.family,child:current.id,title:cmd.title.trim(),text:cmd.text.trim(),audio,author:u.id,authorName:who.name,to,openAt:cmd.openAt,createdAt:now}
      await put('days',u.family+'-letter-'+id,doc)
      // 信封索引只追加、不截断；旧信由自身文档授权，不依赖最近列表是否存在。
      letterIndex.items.unshift({id,child:current.id,title:doc.title,author:doc.author,authorName:doc.authorName,to,openAt:doc.openAt,createdAt:now})
      await put('days',u.family+'-letters',{items:letterIndex.items})
      letterOut={saved:id}
    }else if(action==='letterOpen'){
      check(typeof cmd.id==='string'&&/^[a-z0-9-]{8,80}$/.test(cmd.id),'请选择信封')
      check(letterDoc&&letterDoc.family===u.family,'没有找到这封信')
      check(letterDoc.child===current.id,'请先切换到写信时的宝宝再打开')
      check(letterDoc.to.includes('*')||letterDoc.to.includes(u.id)||letterDoc.author===u.id,'这封信不在你的可见成员里')
      check(now>=letterDoc.openAt,'还没到开信日，不能提前查看')
      let audio=null,audioUnavailable=false
      if(letterDoc.audio){
        try{
          const path=validateAsset(letterDoc.audio,u.family)
          if(letterAsset&&matches(letterAsset,letterDoc.audio)&&letterAsset.child===letterDoc.child&&!letterAsset.revoked)audio={...letterDoc.audio,path}
          else audioUnavailable=true
        }catch(e){audioUnavailable=true}
      }
      if(!letterDoc.openedBy)await put('days',u.family+'-letter-'+cmd.id,{...letterDoc,openedBy:u.id,openedAt:now})
      letterOut={letter:{id:letterDoc.id,title:letterDoc.title,text:letterDoc.text,audio,audioUnavailable,authorName:letterDoc.authorName,createdAt:letterDoc.createdAt,openedAt:letterDoc.openedAt||now,openAt:letterDoc.openAt}}
    }
  }else if(action==='invite'){
    check(admin,'仅管理员可邀请')
    code=randomBytes(8).toString('hex').toUpperCase()
    await put('invites',code,{family:u.family,expires:now+900000})
  }else if(action==='manage'){
    check(admin&&f.version===cmd.version,'需要管理员权限或刷新家庭信息')
    const pending=f.pending.find(p=>p.id===cmd.target)
    if(pending){
      check(['carer','viewer','remove'].includes(cmd.role),'无效角色')
      f.pending=f.pending.filter(p=>p!==pending)
      if(cmd.role!=='remove')f.members.push({...pending,role:cmd.role})
      f.version++
    }else model.update(f,records,u.id,cmd,now)
    if(cmd.role==='remove'||cmd.role==='viewer'){
      const targetUid=f.accounts[cmd.target]
      if(cmd.role==='remove'&&targetUid){
        // 拒绝申请或移出成员后保留一次性状态提示；对方下次读取即可看到，且不暴露家庭内容。
        await put('users',targetUid,{family:null,notice:pending?'rejected':'removed'})
      }
      if(cmd.role==='remove')delete f.accounts[cmd.target]
      care.remove(f,cmd.target)
    }
    await put('families',u.family,f)
  }else if(action==='handoff'){
    care.ensure(f)
    care.apply(f,u.id,cmd,now,who)
    await put('families',u.family,f)
  }else if(action==='migrate'){
    const dryRun=!cmd.apply
    if(!dryRun)check(admin,'仅管理员可迁移归档索引')
    const cand=new Set([...Object.keys(idx.known||{}),...Object.keys(summary||{}),...Object.keys(idx.days||{}),...Object.keys((reg&&reg.dates)||{})])
    if(Array.isArray(cmd.dates)){
      check(cmd.dates.length<=200,'一次最多核对 200 个日期')
      for(const d of cmd.dates){check(typeof d==='string'&&DATE.test(d)&&new Date(d+'T00:00:00Z').toISOString().slice(0,10)===d,'日期无效');cand.add(d)}
    }
    // 只读核对：按真实日明细文档的可见条数比较索引，不以已裁剪的摘要为准。
    const plan=[]
    for(const d of [...cand].sort()){
      const doc=await get('days',u.family+'-'+space.namespace(f,u.id,d))
      const list=doc&&Array.isArray(doc.records)?doc.records:[]
      const actual=list.filter(r=>r&&!r.hidden).length
      const existing=Object.prototype.hasOwnProperty.call(idx.days||{},d)?idx.days[d]:null
      const want=actual>0?actual:null
      if(existing!==want)plan.push({date:d,from:existing,to:want})
    }
    const missing=plan.filter(p=>p.from===null&&p.to!==null).length
    const stale=plan.filter(p=>p.to===null).length
    if(!dryRun&&plan.length){
      // 迁移前把旧索引另存为可恢复备份；不改动任何原始日记录。
      await put('days',indexKey+'-backup-'+now,{index:idx,at:now,family:u.family,child:current.id})
      idx.known=idx.known&&typeof idx.known==='object'?idx.known:{}
      reg=reg||{dates:{}}
      for(const p of plan){idx.known[p.date]=1;reg.dates[p.date]=1;if(p.to)idx.days[p.date]=p.to;else delete idx.days[p.date]}
      await put('days',indexKey,idx)
      await put('days',regKey,reg)
    }
    migration={dryRun,dates:cand.size,missing,stale,changed:plan.length,plan:plan.slice(0,50),applied:dryRun?0:plan.length}
  }else if(['newChild','selectChild','saveSpace'].includes(action)){
    const before=action==='saveSpace'&&['media','music','care','firsts','calendar','wishes'].includes(cmd.key)?mediaRefs({[cmd.key]:current.space[cmd.key]}):null
    space.change(f,u.id,cmd,today)
    care.ensure(f)
    let removed=[]
    if(action==='saveSpace'&&before){
      const after=mediaRefs({[cmd.key]:cmd.value})
      const already=mediaRefs(current.space).filter(x=>x&&!after.includes(x))
      for(const asset of after){
        if(before.some(old=>matches(old,asset)))continue
        // 已在家庭其它资料中保存过的同一媒体（同引用、同大小、同类型）允许复用，不要求重新上传。
        if(!before.includes(asset)&&already.some(old=>matches(old,asset)))continue
        const path=validateAsset(asset,u.family)
        const assetDoc=await get('assets',assetDocId(u.family,path))
        check(assetDoc&&(assetDoc.uid===u.id||admin)&&matches(assetDoc,asset)&&assetDoc.child===current.id&&assetDoc.expires>now&&!assetDoc.revoked,'媒体无有效上传许可')
      }
      removed=before.filter(old=>!after.some(x=>matches(old,x)))
      if(!admin)check(removed.length===0,'仅管理员可移出媒体')
      // 管理员移出媒体时同时撤销对应上传许可，避免上传者在许可有效期内重新加入。
      const revoke=[]
      for(const asset of removed){
        let path
        try{path=validateAsset(asset,u.family)}catch(e){continue}
        const id=assetDocId(u.family,path)
        const assetDoc=await get('assets',id)
        if(assetDoc&&assetDoc.ref===asset.ref)revoke.push([id,assetDoc])
      }
      for(const [id,assetDoc] of revoke)await put('assets',id,{...assetDoc,revoked:true,expires:0})
    }
    if(action==='newChild'){
      // 新增宝宝在同一事务建立可信空登记，避免空档案被误判为旧版登记缺失。
      const added=space.child(f,u.id)
      await put('days',u.family+'-'+added.id+'-reg',{dates:{},empty:true,createdAt:now})
    }
    if(wantHistory&&childWillChange)historySummary=(await get('days',summaryKey(space.child(f,u.id))))||{}
    await put('families',u.family,f)
  }else if(['add','edit','undo'].includes(action)){
    const touched=new Set()
    if(action==='add'){
      const res=recordsLib.add(f,current.baby,targetBucket.records,u.id,who,cmd,now,at)
      if(res.similar){
        similarOut=res.similar
      }else{
        savedOut={id:res.record.id,group:res.group||res.record.group||res.record.id,date:targetDate,merged:!!res.merged,idempotent:!!res.idempotent}
        await put('days',targetKey,{records:targetBucket.records})
        touched.add(targetDate)
        if(targetDate===today)currentRecords=targetBucket.records
      }
    }else if(action==='edit'){
      const res=recordsLib.edit(f,current.baby,sourceBucket.records,cmd,u.id,who,now,targetDate)
      if(res.moved){
        targetBucket.records.unshift(res.record)
        await put('days',sourceKey,{records:sourceBucket.records})
        await put('days',targetKey,{records:targetBucket.records})
        touched.add(sourceDate);touched.add(targetDate)
        if(sourceDate===today)currentRecords=sourceBucket.records
        if(targetDate===today)currentRecords=targetBucket.records
      }else{
        await put('days',targetKey,{records:targetBucket.records})
        touched.add(targetDate)
        if(targetDate===today)currentRecords=targetBucket.records
      }
    }else{
      recordsLib.undo(f,targetBucket.records,u.id,who,cmd,now)
      await put('days',targetKey,{records:targetBucket.records})
      touched.add(targetDate)
      if(targetDate===today)currentRecords=targetBucket.records
    }
    if(touched.size){
      // 摘要是按宝宝与日期的加速索引，只保留最近 32 天且不超过 100KB；完整明细仍在每日文档中。
      for(const d of touched){
        const list=d===targetDate?targetBucket.records:(d===sourceDate?sourceBucket.records:[])
        summary[d]=summaryOf(list)
      }
      {
        const keys=Object.keys(summary).sort()
        for(const k of keys.slice(0,Math.max(0,keys.length-32)))delete summary[k]
        while(JSON.stringify(summary).length>100000&&Object.keys(summary).length>1)delete summary[Object.keys(summary).sort()[0]]
      }
      await put('days',summaryKey(current),summary)
      // 归档索引以真实日明细的可见条数为准，不受摘要裁剪影响，也不因超过 32 天或 1000 个记录日而丢弃。
      idx.known=idx.known&&typeof idx.known==='object'?idx.known:{}
      for(const d of touched){
        const list=d===targetDate?targetBucket.records:(d===sourceDate?sourceBucket.records:[])
        const count=list.filter(r=>r&&!r.hidden).length
        idx.known[d]=1
        if(count>0)idx.days[d]=count
        else delete idx.days[d]
      }
      for(const d of touched){reg.dates[d]=1}
      await put('days',indexKey,idx)
      await put('days',regKey,reg)
      if(wantHistory)historySummary=historySummary||summary
    }
  }else if(action==='history'){
    // 只读分页：不写入；摘要之外的更早日期按归档索引逐日读取。
  }else if(action!=='read'){
    model.update(f,records,u.id,cmd,now)
    if(action==='baby')space.applyProfile(current,f.baby)
    await put('families',u.family,f)
  }
  const shown=space.child(f,u.id)
  const historyView={}
  if(wantHistory){
    const saved=historySummary||{}
    for(const k of Object.keys(saved))if(k!==today)historyView[k]=saved[k]
  }
  const result=model.view(f,childWillChange?[]:currentRecords,u.id,now,today)
  if(wantHistory)result.history=Object.keys(historyView).sort().flatMap(k=>historyView[k].map(r=>({...r,day:k})))
  if(action==='history'){
    let exact=null
    if(cmd.date!==undefined){
      check(typeof cmd.date==='string'&&DATE.test(cmd.date)&&new Date(cmd.date+'T00:00:00Z').toISOString().slice(0,10)===cmd.date,'日期无效')
      if(current.baby&&current.baby.birthday)check(cmd.date>=current.baby.birthday,'日期早于宝宝出生日期')
      check(cmd.date<=today,'日期不能晚于今天')
      exact=cmd.date
    }
    const before=typeof cmd.before==='string'&&DATE.test(cmd.before)?cmd.before:'9999-12-31'
    const limit=Math.min(14,Math.max(1,Number.isInteger(cmd.limit)?cmd.limit:7))
    let dates
    if(exact)dates=[exact]
    else dates=[...new Set([...Object.keys(idx.days||{}),...Object.keys(summary||{})])].filter(d=>DATE.test(d)&&d<before).sort().reverse()
    const pageDates=dates.slice(0,limit)
    const daysOut=[]
    for(const d of pageDates){
      const bucketKey=u.family+'-'+space.namespace(f,u.id,d)
      const doc=await get('days',bucketKey)
      const list=doc&&Array.isArray(doc.records)?doc.records:[]
      const visible=list.filter(r=>!r.hidden).map(r=>({...r,stamp:clock(r.time),canUndo:admin||u.id===r.author,canEdit:admin||u.id===r.author}))
      if(exact&&!visible.length)continue
      daysOut.push({date:d,records:visible})
    }
    result.archive={days:daysOut,nextBefore:dates.length>limit?pageDates[pageDates.length-1]:'',hasMore:dates.length>limit,total:exact?daysOut.length:dates.length,exact:exact||''}
  }
  if(similarOut)result.similar=similarOut
  if(savedOut)result.saved=savedOut
  if(migration)result.migration=migration
  if(admin)result.pending=f.pending
  if(code)result.code=code
  if(lettersOp&&letterOut){
    if(action==='letters'){result.letters=letterOut.envelopes;result.lettersNext=letterOut.nextBefore;result.lettersHasMore=letterOut.hasMore;result.lettersTotal=letterOut.total}
    else if(action==='letterSave')result.letterSaved=letterOut.saved
    else if(action==='letterOpen')result.letter=letterOut.letter
  }
  let careRecords=null
  if(wantSlip&&!childWillChange&&summary){
    const states=care.ensure(f)
    const since=(states[shown.id]&&states[shown.id].since)||0
    careRecords=summaryRecords(summary,since)
  }
  result.care=care.view(f,shown.id,u.id,now,careRecords,shown.space.tasks)
  return space.snapshot(f,u.id,result)
}
module.exports={run,BUCKET}
