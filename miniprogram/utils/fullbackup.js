// 完整家庭备份：按服务端成员权限只读分页读取每个宝宝，不切换选中宝宝、不改家庭版本、不触碰本机待同步队列。
// 导出前用日期登记、归档索引与真实日明细交叉核对；漏索引时从登记补读，无法证明完整时明确报缺口并停止。
// 备份内不包含未到期（或任何）未来信件正文与录音，也不包含照片/视频/音频原件。
const {day}=require('./model')
const DATE=/^\d{4}-\d{2}-\d{2}$/
const VERSION=3
const isEmpty=v=>v===null||v===undefined
function validDate(d){return typeof d==='string'&&DATE.test(d)&&new Date(d+'T00:00:00Z').toISOString().slice(0,10)===d}
async function withRetry(fn,retries=2){
  let last
  for(let i=0;i<=retries;i++){
    try{return await fn()}catch(e){last=e}
  }
  throw last||new Error('请求失败，请重试')
}
function checksum(text){
  let h=2166136261
  for(let i=0;i<text.length;i++){h^=text.charCodeAt(i);h=Math.imul(h,16777619)>>>0}
  return ('00000000'+h.toString(16)).slice(-8)
}
function recordList(records){
  if(!Array.isArray(records))throw new Error('备份日明细格式异常')
  for(const r of records)if(!r||typeof r!=='object'||typeof r.id!=='string')throw new Error('备份记录格式异常')
  return records
}
function metaShape(res,target){
  const m=res&&res.backup
  if(!res||res.status!=='ready'||!m||m.kind!=='meta'||m.target!==target)throw new Error('备份信息读取失败')
  if(!m.space||typeof m.space!=='object')throw new Error('备份资料读取失败')
  if(!m.records||!Array.isArray(m.records))m.records=[]
  if(!Array.isArray(m.history))m.history=[]
  const idx=m.index&&typeof m.index==='object'?m.index:{}
  const indexDays=idx.days&&typeof idx.days==='object'&&!Array.isArray(idx.days)?idx.days:{}
  const known=Array.isArray(idx.known)?idx.known.filter(validDate):[]
  const registry=Array.isArray(m.registry)?[...new Set(m.registry.filter(validDate))].sort():null
  const summaryDates=Array.isArray(m.summaryDates)?[...new Set(m.summaryDates.filter(validDate))].sort():[]
  const neverWritten=Array.isArray(m.registry)&&m.registry.length===0&&m.neverWritten===true&&metaRawEmptyRegistry(m)
  return {raw:m,indexDays,known,registry,summaryDates,neverWritten}
}
function metaRawEmptyRegistry(m){
  // 服务端仅在新建家庭/新增宝宝时写入可信空登记（empty:true 且从未写入日期）。
  return m.registryState==='verified-empty'
}
function metaFingerprint(m){
  return JSON.stringify({version:m.raw.version,indexDays:m.indexDays,known:[...m.known].sort(),registry:m.registry,summaryDates:[...m.summaryDates].sort(),
    summaryDigest:m.raw.summaryDigest||'',recordsDigest:m.raw.recordsDigest||''})
}
async function collectChild(send,childId,{limit=14,retries=2}={}){
  const batch=Math.max(1,Math.min(14,Number.isInteger(limit)?limit:14))
  const metaRes=await withRetry(()=>send('backup',{target:childId}),retries)
  const meta=metaShape(metaRes,childId)
  const indexDates=Object.keys(meta.indexDays).filter(validDate)
  const candidates=new Set([...indexDates,...meta.known,...meta.summaryDates,...(meta.registry||[])])
  const expectedDates=[...candidates].filter(validDate).sort()
  // 登记存在且已覆盖索引/已登记/摘要全部已知日期时，才能证明登记外没有遗漏的旧日期。
  const registryPresent=meta.registry!==null
  const baseDates=[...new Set([...indexDates,...meta.known,...meta.summaryDates])]
  const registryComplete=registryPresent&&baseDates.every(d=>meta.registry.includes(d))
  const days=[],retractedDates=[],recoveredFromRegistry=[],indexMismatch=[],duplicates=[]
  for(let i=0;i<expectedDates.length;i+=batch){
    const chunk=expectedDates.slice(i,i+batch)
    const res=await withRetry(()=>send('backup',{action:'days',target:childId,dates:chunk}),retries)
    const back=res&&res.backup
    if(!res||res.status!=='ready'||!back||back.kind!=='days'||back.target!==childId)throw new Error('备份分页格式异常，无法证明完整')
    const got=Array.isArray(back.days)?back.days:[]
    const byDate=new Map()
    for(const item of got){
      if(!item||!validDate(item.date)||!Array.isArray(item.records))throw new Error('备份日明细格式异常')
      if(!chunk.includes(item.date))throw new Error('备份分页包含未请求日期 '+item.date+'，无法证明完整')
      const records=recordList(item.records)
      const sig=JSON.stringify(records)
      if(byDate.has(item.date)){
        if(byDate.get(item.date).sig!==sig)throw new Error('备份分页重复日期且数据不一致：'+item.date)
        duplicates.push(item.date)
        continue
      }
      byDate.set(item.date,{item,records,sig})
    }
    for(const d of chunk){
      if(!byDate.has(d))throw new Error('备份分页缺少日期 '+d+'，无法证明完整')
      const {item,records}=byDate.get(d)
      if(item.exists!==true)throw new Error('缺少已登记日期 '+d+' 的日明细，无法证明完整')
      const indexCount=Object.prototype.hasOwnProperty.call(meta.indexDays,d)?meta.indexDays[d]:null
      if(records.length===0){
        retractedDates.push(d)
        if(indexCount!==null&&indexCount!==0)indexMismatch.push({date:d,index:indexCount,actual:0})
        continue
      }
      days.push({date:d,records})
      if(indexCount===null)recoveredFromRegistry.push(d)
      else if(indexCount!==records.length)indexMismatch.push({date:d,index:indexCount,actual:records.length})
    }
  }
  // 读完后再次核对目标宝宝的索引/登记/摘要指纹，发现跨页数据变化则停止宣称完整。
  const lastRes=await withRetry(()=>send('backup',{target:childId}),retries)
  const lastMeta=metaShape(lastRes,childId)
  if(metaFingerprint(meta)!==metaFingerprint(lastMeta))throw new Error('备份读取期间数据发生变化，请重试导出')
  const accounted=[...days.map(d=>d.date),...retractedDates].sort()
  if(accounted.length!==expectedDates.length||accounted.some((d,i)=>d!==expectedDates[i]))throw new Error('备份日期核对不一致，无法证明完整')
  const notes=[]
  if(!registryPresent)notes.push('暂时无法核实历史范围（旧版本缺少日期登记，不能仅凭摘要为空判断从未写入）')
  else if(!registryComplete)notes.push('暂时无法核实历史范围（旧版本日期登记不完整，覆盖范围为归档索引、已登记日期与当前摘要）')
  if(recoveredFromRegistry.length)notes.push('已从日期登记补读索引缺失的 '+recoveredFromRegistry.length+' 天')
  if(indexMismatch.length)notes.push('索引与日明细有 '+indexMismatch.length+' 天计数不一致，已以日明细为准')
  const neverWritten=registryPresent&&meta.neverWritten&&expectedDates.length===0
  const coverage={registry:registryPresent,registryComplete,limited:!registryComplete,neverWritten,
    emptyLabel:neverWritten?'暂无日记录 · 0 天':'',
    expectedDays:expectedDates.length,expectedDates,
    readDays:days.length,retractedDays:retractedDates.length,retractedDates,
    recoveredFromRegistry,indexMismatch,duplicateDates:[...new Set(duplicates)],notes}
  const first={space:meta.raw.space,baby:meta.raw.baby,records:meta.raw.records,history:meta.raw.history}
  days.sort((a,b)=>a.date.localeCompare(b.date))
  return {childId,first,days,dayTotal:days.length,
    recordTotal:days.reduce((n,d)=>n+d.records.length,0),
    historyTotal:days.length,coverage,
    complete:registryComplete}
}
function mediaFromSpace(space,childName){
  const out=[]
  const add=(m,source,title)=>{if(m&&m.ref)out.push({child:childName,source,title:title||'',type:m.type||'',size:m.size||0,ref:m.ref})}
  for(const m of (space&&space.media)||[])add(m,'纪念册',m.title)
  for(const it of ((space&&space.music&&space.music.items)||[])){add(it,'家庭音乐',it.title);if(it.cover)add(it.cover,'音乐封面',it.title)}
  for(const f of (space&&space.firsts)||[])if(f&&f.media)add(f.media,'第一次',f.title)
  for(const [d,c] of Object.entries((space&&space.calendar&&space.calendar.covers)||{}))add(c,'成长日历封面',d)
  for(const t of ((space&&space.calendar&&space.calendar.trash)||[]))if(t&&t.cover)add(t.cover,'已移出日历封面',t.date)
  for(const w of (space&&space.wishes)||[])if(w&&w.photo)add(w.photo,'100 件小事',w.title)
  return out
}
async function buildFullBackup(send,{retries=2,limit=14}={}){
  const root=await withRetry(()=>send('read',{history:true}),retries)
  if(!root||root.status!=='ready')throw new Error('请先加入家庭后再备份')
  const list=Array.isArray(root.children)?root.children.slice():[]
  if(!list.length)throw new Error('缺少宝宝资料')
  const children=[]
  for(const c of list){
    if(!c||typeof c.id!=='string')throw new Error('宝宝资料异常，无法证明完整')
    const got=await collectChild(send,c.id,{limit,retries})
    const first=got.first
    const media=mediaFromSpace(first.space,c.name)
    children.push({
      childId:c.id,name:c.name,baby:first.baby,space:first.space,records:first.records,history:first.history,
      days:got.days,dayTotal:got.dayTotal,recordTotal:got.recordTotal,historyTotal:got.historyTotal,
      coverage:got.coverage,complete:got.complete,emptyLabel:got.coverage.emptyLabel||'',
      mediaManifest:media,checksum:checksum(got.days.map(d=>d.date+':'+d.records.map(r=>r.id).join(',')).join('|'))
    })
  }
  const latest=await withRetry(()=>send('read'),retries)
  if(!latest||latest.status!=='ready')throw new Error('备份期间家庭状态发生变化，请重试导出')
  const before=list.map(c=>c.id).sort().join(','),after=(latest.children||[]).map(c=>c.id).sort().join(',')
  if(before!==after)throw new Error('备份期间宝宝资料发生变化，请重试导出')
  const complete=children.every(c=>c.complete)
  const mediaManifest=children.reduce((a,c)=>a.concat(c.mediaManifest),[])
  const limitedDays=children.reduce((n,c)=>n+(c.coverage.limited?c.coverage.expectedDays:0),0)
  return {
    app:'morning-baby',kind:'full-backup',version:VERSION,exportedAt:new Date().toISOString(),familyDate:day(),
    complete,
    note:complete
      ?'完整备份：覆盖所有宝宝经日期登记、归档索引与日明细核对的全部可访问日明细（不改变选中宝宝）。仅含云端已同步数据与媒体引用，不含本机待同步队列、照片/视频/音频原件；未来信件正文与录音不在本备份内。'
      :'备份已导出，但覆盖范围受限或尚未证明完整：'+
        children.filter(c=>c.coverage.limited).map(c=>c.name+'（'+c.coverage.notes.join('；')+'）').join(' / ')+
        '。仅含云端已同步数据与媒体引用，不含本机待同步队列、原件与未来信件正文/录音。',
    family:{name:root.name,members:root.members,enabled:root.enabled,children:root.children,prefs:root.space&&root.space.prefs||{},care:latest.care||null},
    children,mediaManifest,
    coverage:{complete,limited:!complete,expectedDays:children.reduce((n,c)=>n+c.coverage.expectedDays,0),
      readDays:children.reduce((n,c)=>n+c.dayTotal,0),
      retractedDays:children.reduce((n,c)=>n+c.coverage.retractedDays,0),
      limitedDays,
      notes:complete?children.reduce((a,c)=>a.concat(c.coverage.notes),[]):children.reduce((a,c)=>a.concat(c.coverage.limited?c.coverage.notes.map(n=>c.name+'：'+n):[]),[]),
      childDays:children.map(c=>({childId:c.childId,name:c.name,days:c.dayTotal,label:c.coverage.emptyLabel||c.dayTotal+' 天',limited:!!c.coverage.limited,neverWritten:!!c.coverage.neverWritten&&c.dayTotal===0}))},
    /** 单独保存原件的途径：拍摄设备/手机相册保留原件；云端原件位于家庭私有桶 morning-media，由管理员在维护窗口导出存储桶；应用内仅提供短时签名链接查看。 */
    originals:{included:false,storageBucketFamily:'morning-media',howTo:['在拍摄设备或手机相册单独保存原始照片、视频与录音','云端原件位于家庭私有存储桶，按备案的维护流程由管理员另行导出存储桶备份','应用内短时签名链接仅用于查看，不用于批量下载']},
    letters:{included:false,note:'未来信件（含已到期）正文与录音不在普通备份内，避免放宽可见成员与开信时间限制；请使用同一微信身份查看或由管理员备份云端数据'},
    localPending:{included:false,note:'本机待同步记录尚未进入云端，不在云端备份内；请先在首页重试同步后再导出。'},
    totals:{children:children.length,days:children.reduce((n,c)=>n+c.dayTotal,0),records:children.reduce((n,c)=>n+c.recordTotal,0),mediaRefs:mediaManifest.length}
  }
}
function validateBackup(data){
  const issues=[]
  if(!data||typeof data!=='object')return {ok:false,issues:['备份文件为空或格式错误'],children:0,days:0,records:0,limited:false,complete:false}
  if(data.app!=='morning-baby'||data.kind!=='full-backup'||data.version!==VERSION)issues.push('不是完整家庭备份文件')
  const children=Array.isArray(data.children)?data.children:[]
  if(!children.length)issues.push('缺少宝宝资料')
  let days=0,records=0,limited=false
  for(const c of children){
    if(!c||typeof c.childId!=='string'||!c.space||!Array.isArray(c.days)){issues.push('宝宝资料不完整');continue}
    const seen=new Set()
    let recs=0
    for(const d of c.days){
      if(!d||!validDate(d.date)||!Array.isArray(d.records)){issues.push('记录日期格式错误');continue}
      if(seen.has(d.date))issues.push('存在重复日期：'+d.date)
      seen.add(d.date)
      let n=0
      for(const r of d.records)if(r&&typeof r==='object')n++
      recs+=d.records.length
      if(n!==d.records.length)issues.push('存在无效记录')
    }
    if(c.dayTotal!==c.days.length)issues.push('日期数量与明细不一致')
    if(c.recordTotal!==recs)issues.push('记录数量与明细不一致')
    if(c.checksum&&c.checksum!==checksum(c.days.map(d=>d.date+':'+d.records.map(r=>r.id).join(',')).join('|')))issues.push('校验和与明细不一致')
    const cov=c.coverage
    if(cov&&Array.isArray(cov.expectedDates)){
      const expected=new Set()
      for(const d of cov.expectedDates){
        if(!validDate(d)){issues.push('覆盖日期格式错误');continue}
        if(expected.has(d))issues.push('覆盖日期重复：'+d)
        expected.add(d)
      }
      if(typeof cov.expectedDays==='number'&&cov.expectedDays!==expected.size)issues.push('覆盖日期数量不一致')
      const retracted=Array.isArray(cov.retractedDates)?cov.retractedDates:[]
      const got=new Set(seen)
      for(const d of retracted){
        if(!validDate(d)){issues.push('撤回日期格式错误');continue}
        if(got.has(d))issues.push('同一天同时出现在明细与撤回列表：'+d)
        got.add(d)
      }
      if(typeof cov.retractedDays==='number'&&cov.retractedDays!==retracted.length)issues.push('撤回日期数量不一致')
      if(typeof cov.readDays==='number'&&!cov.limited&&cov.readDays!==c.days.length)issues.push('读取天数与明细不一致')
      for(const d of expected)if(!got.has(d))issues.push('缺少已登记日期明细：'+d)
      for(const d of got)if(!expected.has(d))issues.push('包含覆盖范围外日期：'+d)
      if(cov.limited)limited=true
      if(cov.expectedDays!==c.dayTotal+retracted.length)issues.push('覆盖天数与明细合计不一致')
    }else{
      limited=true
    }
    if(c.complete===false)limited=true
    days+=c.days.length;records+=recs
  }
  if(data.coverage&&data.coverage.limited)limited=true
  if(Array.isArray(data.gaps)&&data.gaps.length)issues.push('存在未补齐缺口：'+data.gaps[0])
  if(data.complete===false&&!limited)issues.push('备份未证明完整')
  if(data.totals&&(data.totals.children!==children.length||data.totals.days!==days||data.totals.records!==records))issues.push('汇总数量与明细不一致')
  if(data.coverage&&typeof data.coverage.expectedDays==='number'&&data.coverage.expectedDays!==days+children.reduce((n,c)=>n+((c.coverage&&Array.isArray(c.coverage.retractedDates))?c.coverage.retractedDates.length:0),0))issues.push('覆盖汇总与明细不一致')
  return {ok:!issues.length,issues,children:children.length,days,records,limited,complete:!issues.length&&!limited}
}
module.exports={buildFullBackup,validateBackup,mediaFromSpace,collectChild,checksum,VERSION}
