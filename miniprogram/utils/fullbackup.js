// 完整家庭备份：遍历所有宝宝、分页读取全部可访问的日明细；局部导出不冒充完整备份。
// 备份内不包含未到期（或任何）未来信件正文与录音，避免通过导出放宽可见性。
const {day}=require('./model')
const DATE=/^\d{4}-\d{2}-\d{2}$/
async function withRetry(fn,retries=2){
  let last
  for(let i=0;i<=retries;i++){
    try{return await fn()}catch(e){last=e}
  }
  throw last||new Error('请求失败，请重试')
}
async function collectChild(send,childId,{limit=14,retries=2}={}){
  return withRetry(async()=>{
    const first=await send('selectChild',{target:childId,history:true})
    if(!first||first.status!=='ready')throw Object.assign(new Error('无法读取宝宝资料'),{retryable:false})
    let days=[],expected=null,before='',guard=0
    while(true){
      const res=before?await send('history',{before,limit}):await send('history',{limit})
      const arc=res&&res.archive
      if(!arc||!Array.isArray(arc.days))throw new Error('归档读取失败')
      if(expected===null)expected=Number.isInteger(arc.total)?arc.total:0
      for(const d of arc.days){
        if(!d||!DATE.test(d.date)||!Array.isArray(d.records))throw new Error('归档明细格式异常')
        days.push({date:d.date,records:d.records})
      }
      if(!arc.hasMore)break
      if(!arc.nextBefore||arc.nextBefore===before||++guard>2000)throw new Error('归档分页未正确结束')
      before=arc.nextBefore
    }
    if(expected!==null&&days.length!==expected)throw new Error('备份明细数量校验不一致')
    return {childId,first,days,dayTotal:days.length,recordTotal:days.reduce((n,d)=>n+d.records.length,0),historyTotal:expected||days.length}
  },retries)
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
function checksum(text){
  let h=2166136261
  for(let i=0;i<text.length;i++){h^=text.charCodeAt(i);h=Math.imul(h,16777619)>>>0}
  return ('00000000'+h.toString(16)).slice(-8)
}
async function buildFullBackup(send,{retries=2,limit=14}={}){
  const root=await send('read',{history:true})
  if(!root||root.status!=='ready')throw new Error('请先加入家庭后再备份')
  const original=root.child
  const children=[]
  try{
    for(const c of root.children||[]){
      const got=await collectChild(send,c.id,{limit,retries})
      const first=got.first
      const media=mediaFromSpace(first.space,c.name)
      children.push({
        childId:c.id,name:c.name,baby:first.baby,space:first.space,records:first.records,history:first.history||[],
        days:got.days,dayTotal:got.dayTotal,recordTotal:got.recordTotal,historyTotal:got.historyTotal,
        mediaManifest:media,checksum:checksum(got.days.map(d=>d.date+':'+d.records.map(r=>r.id).join(',')).join('|'))
      })
    }
  }finally{
    if(original){
      try{await send('selectChild',{target:original})}catch(e){}
    }
  }
  const latest=await send('read')
  const mediaManifest=children.reduce((a,c)=>a.concat(c.mediaManifest),[])
  return {
    app:'morning-baby',kind:'full-backup',version:3,exportedAt:new Date().toISOString(),familyDate:day(),
    note:'完整备份：覆盖所有宝宝的全部可访问日明细（逐日分页读取）与原件引用清单。仅含数据与媒体引用，不含照片/视频/音频原件；未来信件正文与录音不在本备份内。',
    family:{name:root.name,members:root.members,enabled:root.enabled,children:root.children,prefs:root.space&&root.space.prefs||{},care:latest&&latest.care||null},
    children,mediaManifest,
    /** 单独保存原件的途径：拍摄设备/手机相册保留原件；云端原件位于家庭私有桶 morning-media，由管理员在维护窗口导出存储桶；应用内仅提供短时签名链接查看。 */
    originals:{included:false,storageBucketFamily:'morning-media',howTo:['在拍摄设备或手机相册单独保存原始照片、视频与录音','云端原件位于家庭私有存储桶，按备案的维护流程由管理员另行导出存储桶备份','应用内短时签名链接仅用于查看，不用于批量下载']},
    letters:{included:false,note:'未来信件（含已到期）正文与录音不在普通备份内，避免放宽可见成员与开信时间限制；请使用同一微信身份查看或由管理员备份云端数据'},
    totals:{children:children.length,days:children.reduce((n,c)=>n+c.dayTotal,0),records:children.reduce((n,c)=>n+c.recordTotal,0),mediaRefs:mediaManifest.length}
  }
}
function validateBackup(data){
  const issues=[]
  if(!data||typeof data!=='object')return {ok:false,issues:['备份文件为空或格式错误'],children:0,days:0,records:0}
  if(data.app!=='morning-baby'||data.kind!=='full-backup'||data.version!==3)issues.push('不是完整家庭备份文件')
  const children=Array.isArray(data.children)?data.children:[]
  if(!children.length)issues.push('缺少宝宝资料')
  let days=0,records=0
  for(const c of children){
    if(!c||typeof c.childId!=='string'||!c.space||!Array.isArray(c.days)){issues.push('宝宝资料不完整');continue}
    let recs=0
    for(const d of c.days){
      if(!d||!DATE.test(d.date)||!Array.isArray(d.records)){issues.push('记录日期格式错误');continue}
      recs+=d.records.length
    }
    if(c.dayTotal!==c.days.length)issues.push('日期数量与明细不一致')
    if(c.recordTotal!==recs)issues.push('记录数量与明细不一致')
    if(c.checksum&&c.checksum!==checksum(c.days.map(d=>d.date+':'+d.records.map(r=>r.id).join(',')).join('|')))issues.push('校验和与明细不一致')
    days+=c.days.length;records+=recs
  }
  if(data.totals&&(data.totals.children!==children.length||data.totals.days!==days||data.totals.records!==records))issues.push('汇总数量与明细不一致')
  return {ok:!issues.length,issues,children:children.length,days,records}
}
module.exports={buildFullBackup,validateBackup,mediaFromSpace,collectChild,checksum}
