const test=require('node:test')
const assert=require('node:assert/strict')
require('../prepare-cloud')
const {run}=require('../cloudfunctions/family/domain')
const growth=require('../miniprogram/utils/growth')
const sync=require('../miniprogram/utils/sync')
const outbox=require('../miniprogram/utils/outbox')
const {day}=require('../miniprogram/utils/model')
const start=Date.parse('2026-12-21T02:00:00Z')
const DAY=86400000
const HOUR=3600000

function memoryDb(){
  const docs=new Map()
  let now=start
  let tail=Promise.resolve()
  return {
    docs,
    now:()=>now,
    setNow:v=>{now=v},
    request(uid,cmd,at=now){
      const io={
        get:(c,id)=>{const k=c+id;return docs.has(k)?structuredClone(docs.get(k)):undefined},
        put:(c,id,v)=>docs.set(c+id,structuredClone(v))
      }
      const next=tail.then(()=>run(io,uid,cmd,at))
      tail=next.catch(()=>{})
      return next
    }
  }
}
async function family(){
  const db=memoryDb()
  const a=await db.request('openid-A',{op:'create',name:'妈妈'})
  const {code}=await db.request('openid-A',{op:'invite'})
  await db.request('openid-B',{op:'join',code,name:'爸爸'})
  let cur=await db.request('openid-A',{op:'read'})
  const bId=cur.pending[0].id
  cur=await db.request('openid-A',{op:'manage',target:bId,role:'carer',version:cur.version})
  const {code:c2}=await db.request('openid-A',{op:'invite'})
  await db.request('openid-C',{op:'join',code:c2,name:'奶奶'})
  cur=await db.request('openid-A',{op:'read'})
  const cId=cur.pending[0].id
  cur=await db.request('openid-A',{op:'manage',target:cId,role:'viewer',version:cur.version})
  return {db,aId:cur.me,bId,cId,version:cur.version}
}

test('第5期 今天谁陪我：交接需本人确认、支持取消/未指定接手、只读不能接手、成员移除后清理',async()=>{
  const {db,aId,bId,cId}=await family()
  db.setNow(start+30*60000)
  let admin=await db.request('openid-A',{op:'read',slip:true})
  let carer=await db.request('openid-B',{op:'read',slip:true})
  let viewer=await db.request('openid-C',{op:'read',slip:true})
  assert.equal(admin.care.caregiver.name,'妈妈')
  assert.equal(admin.care.canStart,true)
  assert.equal(carer.care.canStart,false,'非当前照护人不能发起交接')
  assert.equal(viewer.care.canStart,false)
  assert.deepEqual(viewer.care.caregiver,{id:admin.care.caregiver.id,name:'妈妈',role:'admin'},'只读可看到当前照护人')
  assert.deepEqual(carer.care.caregiver.id,admin.care.caregiver.id)

  // 交接单：列出上次接手后的饮食、睡眠、留言和未办事项
  await db.request('openid-A',{op:'saveSpace',key:'tasks',value:[{title:'下午体检',date:day(start),clock:'16:00',owner:'爸爸'}],version:admin.version,child:'first'})
  admin=await db.request('openid-A',{op:'read',slip:true,history:true})
  await db.request('openid-A',{op:'add',kind:'milk',value:'150',id:'req-p5-milk-01',at:start})
  await db.request('openid-A',{op:'add',kind:'sleep',value:'午睡 40 分钟',id:'req-p5-sleep-01',at:start+600000,duplicate:'separate'})
  await db.request('openid-A',{op:'add',kind:'message',value:'下午四点记得量体温',id:'req-p5-msg-01',at:start+1200000})
  // 指定照护成员确认后才切换
  const startCmd={op:'handoff',action:'start',to:bId,note:'记得带体检本',id:'ho-00000001',version:admin.version}
  await assert.rejects(db.request('openid-B',startCmd),/只有当前照护人|只读/)
  const started=await db.request('openid-A',startCmd)
  assert.equal(started.care.caregiver.name,'妈妈','发起后尚未切换')
  assert.equal(started.care.pending.to.id,bId)
  assert.equal(started.care.pending.canAccept,false,'发起人不能自己确认')
  assert.equal(started.care.pending.canCancel,true)
  assert.equal(started.care.slip.food[0].value,'150 ml')
  assert.equal(started.care.slip.sleep[0].value,'午睡 40 分钟')
  assert.equal(started.care.slip.messages[0].value,'下午四点记得量体温')
  assert.equal(started.care.slip.undone[0].title,'下午体检')
  carer=await db.request('openid-B',{op:'read'})
  assert.equal(carer.care.pending.canAccept,true)
  assert.equal(carer.care.caregiver.name,'妈妈')
  viewer=await db.request('openid-C',{op:'read'})
  assert.equal(viewer.care.pending.canAccept,false,'只读成员不能确认接手')
  await assert.rejects(db.request('openid-C',{op:'handoff',action:'accept',version:viewer.version,child:'first'}),/只读/)
  await assert.rejects(db.request('openid-A',startCmd),/待确认的交接|刷新/)
  const staleErr=await db.request('openid-B',{op:'handoff',action:'accept',version:admin.version,child:'first'}).catch(e=>e)
  assert.match(staleErr.message,/刷新/)
  const accepted=await db.request('openid-B',{op:'handoff',action:'accept',version:carer.version,child:'first'})
  assert.equal(accepted.care.caregiver.id,bId)
  assert.equal(accepted.care.caregiver.name,'爸爸')
  assert.equal(accepted.care.pending,null)
  assert.equal(accepted.care.since,db.now(),'接手时间记录为确认时刻')
  const fresh=await db.request('openid-A',{op:'read'})
  await assert.rejects(db.request('openid-A',{op:'handoff',action:'start',id:'ho-00000002',to:cId,version:fresh.version,child:'first'}),/只有当前照护人/)

  // 支持取消；未指定接手人时任何其他照护成员可接手
  const bView=await db.request('openid-B',{op:'read'})
  const toCancel=await db.request('openid-B',{op:'handoff',action:'start',to:aId,id:'ho-00000003',version:bView.version,child:'first'})
  assert.equal(toCancel.care.pending.to.id,aId)
  const cancelled=await db.request('openid-B',{op:'handoff',action:'cancel',version:toCancel.version,child:'first'})
  assert.equal(cancelled.care.pending,null)
  const open=await db.request('openid-B',{op:'handoff',action:'start',id:'ho-00000004',note:'谁在家谁接手',version:cancelled.version,child:'first'})
  assert.equal(open.care.pending.to,null,'未指定成员时显示等待家人接手')
  const openView=await db.request('openid-B',{op:'read'})
  await assert.rejects(db.request('openid-B',{op:'handoff',action:'accept',version:openView.version,child:'first'}),/其他家人/)
  const adminNow=await db.request('openid-A',{op:'read'})
  const claimed=await db.request('openid-A',{op:'handoff',action:'accept',version:adminNow.version,child:'first'})
  assert.equal(claimed.care.caregiver.name,'妈妈')

  // 移出当前照护人后照护状态清空，只读仍不能接手，可由其他照护成员接手
  const a1=await db.request('openid-A',{op:'read'})
  await assert.rejects(db.request('openid-A',{op:'handoff',action:'start',to:cId,id:'ho-00000005',version:a1.version,child:'first'}),/请选择可接手的家人/)
  await assert.rejects(db.request('openid-A',{op:'handoff',action:'start',to:aId,id:'ho-00000007',version:a1.version,child:'first'}),/请选择另一位家人/)
  const toB=await db.request('openid-A',{op:'handoff',action:'start',to:bId,id:'ho-00000006',version:a1.version,child:'first'})
  const b2=await db.request('openid-B',{op:'read'})
  await db.request('openid-B',{op:'handoff',action:'accept',version:b2.version,child:'first'})
  const a2=await db.request('openid-A',{op:'read'})
  await db.request('openid-A',{op:'manage',target:bId,role:'remove',version:a2.version})
  const afterRemove=await db.request('openid-A',{op:'read'})
  assert.equal(afterRemove.care.caregiver,null,'被移出后不保留悬空照护人')
  assert.equal(afterRemove.care.canClaim,true)
  const v2=await db.request('openid-C',{op:'read'})
  await assert.rejects(db.request('openid-C',{op:'handoff',action:'claim',version:v2.version,child:'first'}),/只读/)
  const reClaim=await db.request('openid-A',{op:'handoff',action:'claim',version:afterRemove.version,child:'first'})
  assert.equal(reClaim.care.caregiver.name,'妈妈')
  assert.match(JSON.stringify(await db.request('openid-B',{op:'read'})),/removed/)
})

test('第5期 统一用餐：相似先提醒再由家人判定同一次/另一次，报告只算一次，历史疑似重复只标记',async()=>{
  const {db}=await family()
  db.setNow(start+15*60000)
  const date=day(start)
  // A 从菜谱记午餐（带计划关联），B 从首页补充同一餐
  const first=await db.request('openid-A',{op:'add',kind:'meal',value:'南瓜鸡肉粥 半碗',id:'req-p5-meal-01',at:start,plan:{key:date+'_1',date,slot:1,recipeId:'r000',title:'南瓜鸡肉粥'}})
  assert.equal(first.records.length,1)
  assert.equal(first.records[0].plan.key,date+'_1')
  assert.equal(first.records[0].group,undefined)
  const bSame={op:'add',kind:'meal',value:'南瓜鸡肉粥 半碗',id:'req-p5-meal-02',at:start+300000}
  const ask=await db.request('openid-B',bSame)
  assert.equal(ask.similar.code,'RECORD_SIMILAR','相似提醒以明确结果码返回')
  assert.equal(ask.similar.matchId,first.records[0].id)
  assert.equal(ask.records.length,1,'提醒阶段不新增记录')
  let after=await db.request('openid-B',{...bSame,duplicate:'same',matchId:ask.similar.matchId})
  assert.equal(after.records.length,2)
  assert.equal(after.records[0].group,after.records[1].id,'补充记录归到同一餐')
  assert.equal(after.saved.merged,true)
  assert.match(growth.summary(after,date,date),/辅食 1 次/,'两次记录合并为一次用餐')
  // 同一请求重试不新增
  const replay=await db.request('openid-B',{...bSame,duplicate:'same',matchId:ask.similar.matchId})
  assert.equal(replay.records.length,2)
  assert.equal(replay.saved.id,'req-p5-meal-02')
  // 真正的第二顿：由家人判定为另一次后保留两条独立餐次
  after=await db.request('openid-B',{op:'add',kind:'meal',value:'南瓜鸡肉粥 半碗',id:'req-p5-meal-03',at:start+420000,duplicate:'separate'})
  assert.equal(after.records.length,3)
  assert.match(growth.summary(after,date,date),/辅食 2 次/)
  // 已有历史疑似重复只标记，不自动合并
  const marked=after.records.filter(r=>r.suspected)
  assert.equal(marked.length,2,'已有两条相近记录被标记为疑似重复')
  assert.equal(marked.map(r=>r.id).sort().join(','),['req-p5-meal-02','req-p5-meal-03'].sort().join(','))
  assert.equal(marked.every(r=>r.group===after.records.find(x=>x.id==='req-p5-meal-01').group||!r.group||r.group===r.id),true)
  // 活动打卡采用同一原则：首页活动与陪伴打卡相近时也要先问
  await db.request('openid-A',{op:'add',kind:'play',value:'一起读了两遍小熊绘本',id:'req-p5-play-01',at:start+600000})
  const playAsk=await db.request('openid-B',{op:'add',kind:'play',value:'一起读了两遍小熊绘本',id:'req-p5-play-02',at:start+700000})
  assert.equal(playAsk.similar.code,'RECORD_SIMILAR')
  const play=await db.request('openid-B',{op:'add',kind:'play',value:'一起读了两遍小熊绘本',id:'req-p5-play-02',at:start+700000,duplicate:'same',matchId:playAsk.similar.matchId})
  assert.match(growth.summary(play,date,date),/亲子活动 1(?!\d)/)
})

test('第5期 实际发生时间、补记、修改历史、撤回、跨天移动与两个宝宝隔离',async()=>{
  const {db}=await family()
  db.setNow(Date.parse('2026-12-21T16:00:00+08:00'))
  const day1='2026-12-21',day2='2026-12-22'
  let v=await db.request('openid-A',{op:'add',kind:'milk',value:'120',id:'req-p5-edit-01',at:Date.parse('2026-12-21T15:50:00+08:00')})
  assert.equal(v.records[0].time,Date.parse('2026-12-21T15:50:00+08:00'),'按实际发生时间记录')
  assert.equal(v.records[0].stamp,'15:50')
  db.setNow(start+DAY)
  // 跨天：次日读取今天不再含昨晚记录，但摘要历史仍可查
  const next=await db.request('openid-A',{op:'read',history:true,slip:true})
  assert.equal(next.records.length,0)
  assert.ok(next.history.some(r=>r.id==='req-p5-edit-01'),'旧记录保留可查')
  // 修改变更时间并移动到次日：需要原记录所在日期
  const moved=await db.request('openid-A',{op:'edit',id:'req-p5-edit-01',date:day1,value:'130',at:Date.parse('2026-12-22T00:05:00+08:00')})
  assert.equal(moved.records.length,1,'记录移动到新的日期桶')
  assert.equal(moved.records[0].value,'130 ml')
  assert.equal(moved.records[0].editCount,1)
  assert.equal(moved.records[0].edits[0].from.value,'120 ml')
  assert.equal(moved.records[0].editedBy,'妈妈')
  await assert.rejects(db.request('openid-B',{op:'edit',id:'req-p5-edit-01',date:day2,value:'140'}),/只能修改自己的记录/)
  const h1=await db.request('openid-A',{op:'read',history:true})
  assert.ok(!h1.history.some(r=>r.id==='req-p5-edit-01'),'原日期摘要不再保留已移走的记录')
  // 补记：把新记录补到前一天
  const backfill=await db.request('openid-A',{op:'add',kind:'meal',value:'补记昨天晚餐南瓜泥',id:'req-p5-backfill-1',at:Date.parse('2026-12-21T18:30:00+08:00')})
  assert.equal(backfill.records.length,1,'补记进入发生日期的桶，不混入今天')
  const hist=await db.request('openid-A',{op:'read',history:true})
  assert.ok(hist.history.some(r=>r.value==='补记昨天晚餐南瓜泥'))
  // 不能补记到未来或 62 天以前
  await assert.rejects(db.request('openid-A',{op:'add',kind:'milk',value:'90',id:'req-p5-future-1',at:start+DAY+10*60000}),/不能晚于现在/)
  await assert.rejects(db.request('openid-A',{op:'add',kind:'milk',value:'90',id:'req-p5-old-0001',at:start+DAY-70*DAY}),/62 天/)
  // 撤回保留操作者与记录历史
  const undone=await db.request('openid-A',{op:'undo',id:'req-p5-edit-01',author:moved.me,date:day2})
  assert.equal(undone.records.length,0)
  const doc=[...db.docs.entries()].find(([k])=>k.includes('-'+day2)&&k.startsWith('morning_days'))
  const stored=doc[1].records.find(r=>r.id==='req-p5-edit-01')
  assert.equal(stored.hidden,true)
  assert.equal(stored.hiddenBy,moved.me)
  assert.equal(stored.edits.length,1)
  // 两个宝宝记录分离
  const a=await db.request('openid-A',{op:'read'})
  const kid=await db.request('openid-A',{op:'newChild',baby:{name:'二宝',birthday:'2026-06-01',earlyDays:0},child:'first',version:a.version})
  assert.equal(kid.child,'kid1')
  assert.equal(kid.records.length,0)
  const k2=await db.request('openid-A',{op:'add',kind:'meal',value:'二宝的米糊',id:'req-p5-kid1-001',at:start+DAY})
  assert.equal(k2.records.length,1)
  assert.equal(k2.care.caregiver,null,'新宝宝尚未指定照护人')
  const back=await db.request('openid-A',{op:'selectChild',target:'first',child:'kid1',version:k2.version})
  assert.equal(back.child,'first')
  assert.equal(back.records.length,0,'切换回老大不包含二宝的记录')
  const backRead=await db.request('openid-A',{op:'read'})
  assert.equal(backRead.records.length,0)
  assert.ok(!JSON.stringify(backRead.records).includes('二宝的米糊'))
})

test('第5期 归档分页（按宝宝日期）、只读校验与可恢复索引迁移',async()=>{
  const {db}=await family()
  const base=Date.parse('2026-12-01T10:00:00+08:00')
  for(let i=0;i<9;i++){
    const at=base+i*DAY
    db.setNow(at)
    await db.request('openid-A',{op:'add',kind:'meal',value:'第'+(i+1)+'天辅食',id:'req-p5-arch-0'+i,at})
  }
  db.setNow(base+10*DAY)
  const p1=await db.request('openid-A',{op:'history',limit:4})
  assert.equal(p1.archive.days.length,4)
  assert.equal(p1.archive.hasMore,true)
  assert.equal(p1.archive.total,9)
  assert.equal(p1.archive.days[0].date,day(base+8*DAY),'从最新日期开始倒序')
  const p2=await db.request('openid-A',{op:'history',limit:4,before:p1.archive.nextBefore})
  const p3=await db.request('openid-A',{op:'history',limit:4,before:p2.archive.nextBefore})
  assert.equal(p3.archive.hasMore,false)
  const all=p1.archive.days.concat(p2.archive.days,p3.archive.days)
  assert.equal(all.length,9)
  assert.equal(new Set(all.map(d=>d.date)).size,9,'分页不重复不遗漏')
  const values=all.flatMap(d=>d.records.map(r=>r.value))
  assert.equal(values.length,9)
  assert.ok(values.includes('第1天辅食'),'超过摘要 32 天之外的早期日期仍可按索引取回')

  // 模拟旧数据只有摘要、尚未建立归档索引：只读校验不写入，确认后迁移并保留旧索引备份
  const indexKey=[...db.docs.keys()].find(k=>k.startsWith('morning_days')&&k.endsWith('-index'))
  assert.ok(indexKey)
  const originalIndex=structuredClone(db.docs.get(indexKey))
  db.docs.delete(indexKey)
  const before=[...db.docs.keys()].length
  const dry=await db.request('openid-A',{op:'migrate',dryRun:true})
  assert.equal(dry.migration.missing,9)
  assert.equal(dry.migration.dryRun,true)
  assert.equal(db.docs.has(indexKey),false,'只读校验不写入索引')
  assert.ok([...db.docs.keys()].length>=before-0)
  await assert.rejects(db.request('openid-C',{op:'migrate',apply:true}),/仅管理员/)
  const applied=await db.request('openid-A',{op:'migrate',apply:true})
  assert.equal(applied.migration.applied,9)
  assert.ok(db.docs.has(indexKey))
  const backups=[...db.docs.keys()].filter(k=>k.includes('-index-backup-'))
  assert.equal(backups.length,1,'迁移前另存旧索引副本')
  const days=[...db.docs.keys()].filter(k=>/^morning_days.*2026-12-\d\d$/.test(k))
  assert.equal(days.length,9,'原始日记录未被修改或删除')
  const again=await db.request('openid-A',{op:'history',limit:4})
  assert.equal(again.archive.total,9)
  const second=await db.request('openid-A',{op:'migrate',apply:true})
  assert.equal(second.migration.missing,0)
  assert.equal(originalIndex.days[Object.keys(originalIndex.days)[0]],1)
})

test('第5期 离线待同步、同步成功、冲突分流与重试前复核身份宝宝',async()=>{
  outbox.clear()
  const key={uid:'u-a',child:'first',label:'辅食记录'}
  const draft={kind:'meal',value:'南瓜泥',id:'req-p5-sync-01',at:start}
  const offline=async()=>{const e=new Error('暂时无法连接家庭服务');e.retryable=true;throw e}
  const queued=await sync.record({judge:async()=>''},offline,key,'add',draft)
  assert.equal(queued.queued,true)
  assert.equal(queued.ok,false)
  assert.equal(outbox.list()[0].status,'pending')
  assert.equal(outbox.list()[0].statusText,'待同步')

  // 重试前先核对身份与宝宝：不一致时转为冲突，不发送旧数据
  const callsMismatch=[]
  const mismatch=await sync.flush(async(op,data)=>{callsMismatch.push(op);if(op==='read')return {status:'ready',me:'u-b',child:'first',role:'carer'};throw Error('不应发送')},{})
  assert.equal(mismatch.error,undefined)
  assert.equal(callsMismatch.join(','),'read')
  assert.equal(outbox.list()[0].status,'conflict')
  assert.match(outbox.list()[0].error,/身份或宝宝/)
  assert.equal(outbox.list()[0].statusText,'需核对')

  // 同一请求号重试成功：只新增一条，状态变为已同步
  outbox.clear()
  await sync.record({judge:async()=>''},offline,key,'add',draft)
  const sent=[]
  const server=new Map()
  const online=async(op,data)=>{
    sent.push({op,...data})
    if(op==='read')return {status:'ready',me:'u-a',child:'first',role:'carer'}
    if(server.has(data.id))return server.get(data.id)
    const state={status:'ready',me:'u-a',child:'first',role:'carer',records:[{id:data.id,value:data.value}],saved:{id:data.id,group:data.id,date:start}}
    server.set(data.id,state)
    return state
  }
  const first=await sync.flush(online,{})
  assert.equal(first.ok,1)
  assert.equal(outbox.list()[0].status,'synced')
  assert.equal(outbox.list()[0].statusText,'已同步')
  assert.deepEqual(sent.filter(x=>x.op==='add').map(x=>x.id),['req-p5-sync-01'],'重试沿用同一请求号')
  const second=await sync.flush(online,{})
  assert.equal(second.empty,true,'已同步项不重复发送')
  assert.equal(sent.filter(x=>x.op==='add').length,1)

  // 只读成员不能补记
  outbox.clear()
  await sync.record({judge:async()=>''},offline,key,'add',{...draft,id:'req-p5-sync-02'})
  await sync.flush(async(op,data)=>{if(op==='read')return {status:'ready',me:'u-a',child:'first',role:'viewer'};throw Error('不应发送')},{})
  assert.equal(outbox.list()[0].status,'conflict')
  assert.match(outbox.list()[0].error,/只读/)

  // 相似结果（RECORD_SIMILAR）先进入需核对；resolve 前复核身份与宝宝，再带匹配标识重发
  outbox.clear()
  await sync.record({judge:async()=>''},offline,key,'add',{...draft,id:'req-p5-sync-03'})
  const similarResult={status:'ready',me:'u-a',child:'first',role:'carer',records:[],similar:{code:'RECORD_SIMILAR',matchId:'req-old-01',matchValue:'南瓜泥',kind:'meal',message:'发现相似记录，请选择补充同一次或另一次'}}
  const similarServer=async(op,data)=>{
    if(op==='read')return {status:'ready',me:'u-a',child:'first',role:'carer'}
    if(data.duplicate){assert.equal(data.matchId,'req-old-01');return {status:'ready',me:'u-a',child:'first',role:'carer',records:[{id:data.id,group:'req-old-01'}],saved:{id:data.id,group:'req-old-01',date:start,merged:true}}}
    return similarResult
  }
  await sync.flush(similarServer,{})
  const conflict=outbox.list()[0]
  assert.equal(conflict.status,'conflict')
  assert.equal(conflict.similar.code,'RECORD_SIMILAR')
  assert.equal(conflict.similar.matchId,'req-old-01')
  // resolve 也先核对身份：换成另一成员时拒绝并标为需核对
  let touched=false
  const wrong=await sync.resolve(conflict.key,'same',async(op)=>{touched=true;if(op==='read')return {status:'ready',me:'u-other',child:'first',role:'carer'};throw Error('不应发送')},{})
  assert.equal(wrong.ok,false)
  assert.equal(touched,true)
  assert.match(outbox.list()[0].error,/身份或宝宝/)
  outbox.patch(conflict.key,{status:'conflict',error:'需核对'})
  const fixed=await sync.resolve(conflict.key,'same',similarServer,{})
  assert.equal(fixed.ok,true)
  assert.equal(outbox.list()[0].status,'synced')

  // 首次提交时相似提醒：由家人选择另一次，保留两条；取消则不写入
  outbox.clear()
  const choices=[]
  const res=await sync.record({judge:async()=>{choices.push(1);return 'separate'}},async(op,data)=>{
    if(!data.duplicate)return similarResult
    assert.equal(data.duplicate,'separate')
    return {status:'ready',me:'u-a',child:'first',role:'carer',records:[{id:data.id,dup:'separate'}]}
  },key,'add',{...draft,id:'req-p5-sync-04'})
  assert.equal(res.ok,true)
  assert.equal(res.state.records[0].dup,'separate','家人选择另一次后原样保留')
  assert.equal(choices.length,1)
  const cancelled=await sync.record({judge:async()=>''},async()=>similarResult,key,'add',{...draft,id:'req-p5-sync-05'})
  assert.equal(cancelled.cancel,true)
  assert.equal(outbox.list().filter(x=>x.status==='pending').length,0)

  // 两次奶量不同且选同一次：必须再选择以哪次为准，并带 matchId 与 keep 重发
  let milkSent=null
  const milkRes=await sync.record({judge:async()=>'same',chooseValue:async(a,b)=>{assert.equal(a,'120 ml');assert.equal(b,'150 ml');return 'match'}},async(op,data)=>{
    if(!data.duplicate)return {status:'ready',me:'u-a',child:'first',role:'carer',records:[],similar:{code:'RECORD_SIMILAR',matchId:'req-milk-old',matchValue:'120 ml',kind:'milk',message:'发现相似记录'}}
    milkSent={duplicate:data.duplicate,matchId:data.matchId,keep:data.keep}
    return {status:'ready',me:'u-a',child:'first',role:'carer',records:[{id:data.id,group:'req-milk-old'}]}
  },key,'add',{kind:'milk',value:'150 ml',id:'req-p5-sync-06',at:start})
  assert.equal(milkRes.ok,true)
  assert.deepEqual(milkSent,{duplicate:'same',matchId:'req-milk-old',keep:'match'})
  // 选同一次但取消选择正确值：不新增记录
  const milkCancel=await sync.record({judge:async()=>'same',chooseValue:async()=>''},async(op,data)=>{if(!data.duplicate)return {status:'ready',me:'u-a',child:'first',role:'carer',records:[],similar:{code:'RECORD_SIMILAR',matchId:'req-milk-old',matchValue:'120 ml',kind:'milk',message:'发现相似记录'}};throw Error('不应发送')},key,'add',{kind:'milk',value:'150 ml',id:'req-p5-sync-07',at:start})
  assert.equal(milkCancel.ok,false)
  assert.equal(milkCancel.cancel,true)
})

test('第5期 资料长度与日志上限收紧，超限给出可读提示',async()=>{
  const {db}=await family()
  const a=await db.request('openid-A',{op:'read'})
  await assert.rejects(db.request('openid-A',{op:'saveSpace',key:'logs',version:a.version,child:'first',value:Array(301).fill({kind:'观察',text:'x'})}),/无效资料/)
  await assert.rejects(db.request('openid-A',{op:'saveSpace',key:'logs',version:a.version,child:'first',value:Array(50).fill({kind:'观察',text:'x'.repeat(1001)})}),/无效资料/)
  await assert.rejects(db.request('openid-A',{op:'saveSpace',key:'logs',version:a.version,child:'first',value:Array(300).fill({kind:'观察',text:'x'.repeat(1000)})}),/资料较多/)
  await assert.rejects(db.request('openid-A',{op:'saveSpace',key:'food',version:a.version,child:'first',value:{ready:true,texture:0,tried:{},custom:Array.from({length:90},(_,i)=>({id:'c'+i,title:'x'.repeat(1800),steps:''})),favorites:[],plan:{},locked:[],stock:{},bought:[],extra:[],history:[],mode:0,count:3,limit:40,prefer:'',avoid:''}}),/资料较多，请先导出备份/)
  const ok=await db.request('openid-A',{op:'saveSpace',key:'logs',version:a.version,child:'first',value:Array(300).fill({kind:'观察',text:'简短记录'})})
  assert.equal(ok.space.logs.length,300)
})
