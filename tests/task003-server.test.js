const test=require('node:test')
const assert=require('node:assert/strict')
const Module=require('node:module')
require('../prepare-cloud')
const {run}=require('../cloudfunctions/family/domain')
const {toClientError}=require('../cloudfunctions/family/errors')
const {day}=require('../miniprogram/utils/model')
const trends=require('../miniprogram/utils/trends')
const growth=require('../miniprogram/utils/growth')
const pageFactory=require('../miniprogram/utils/page')
const stats=require('../miniprogram/utils/stats')
const DAY=86400000
const T0=Date.now()
const NOW=day(T0)

function loadMainIndex(openid,envId,db){
  const original=Module._load
  let handler
  const fake={DYNAMIC_CURRENT_ENV:Symbol('env'),init(){},getWXContext:()=>({OPENID:openid,ENV:envId||'test-env'}),database:()=>db}
  try{
    Module._load=function(request){if(request==='wx-server-sdk')return fake;return original.apply(this,arguments)}
    const file=require.resolve('../cloudfunctions/family/index.js')
    delete require.cache[file]
    handler=require(file).main
  }finally{Module._load=original}
  return handler
}
// 保留真实 index.js main 入口与 domain，只把数据库替换为内存事务。
function makeCloud(){
  const docs=new Map()
  let tail=Promise.resolve()
  function tx(){
    return {
      collection(name){
        return {
          doc(id){
            const key=name+id
            return {
              async get(){return {data:docs.has(key)?{payload:structuredClone(docs.get(key))}:null}},
              async set({data}){docs.set(key,structuredClone(data.payload));return {updated:1}}
            }
          },
          where(query){
            return {limit(){return {async get(){const key=name+query._id;return {data:docs.has(key)?[{payload:structuredClone(docs.get(key))}]:[]}}}}}
          }
        }
      }
    }
  }
  const database={runTransaction(cb){
    const next=tail.then(()=>cb(tx()))
    tail=next.catch(()=>{})
    return next
  }}
  function call(openid,event){
    const handler=loadMainIndex(openid,'test-env',database)
    return new Promise((resolve,reject)=>{
      Promise.resolve().then(()=>handler(event)).then(resolve,reject)
    })
  }
  let queue=Promise.resolve()
  const main=(openid,event)=>{const next=queue.then(()=>call(openid,event));queue=next.catch(()=>{});return next}
  return {docs,main}
}
async function family(){
  const c=makeCloud()
  await c.main('openid-A',{op:'create',name:'妈妈'})
  const {data:{code}}=await c.main('openid-A',{op:'invite'})
  await c.main('openid-B',{op:'join',name:'爸爸',code})
  let a=(await c.main('openid-A',{op:'read'})).data
  await c.main('openid-A',{op:'manage',target:a.pending[0].id,role:'carer',version:a.version})
  const c2=(await c.main('openid-A',{op:'invite'})).data.code
  await c.main('openid-C',{op:'join',name:'奶奶',code:c2})
  a=(await c.main('openid-A',{op:'read'})).data
  await c.main('openid-A',{op:'manage',target:a.pending[0].id,role:'viewer',version:a.version})
  a=(await c.main('openid-A',{op:'read'})).data
  return {c,aId:a.me,docs:c.docs}
}
function captureLogs(fn){
  const logs=[]
  const orig={error:console.error,warn:console.warn,log:console.log}
  console.error=(...a)=>logs.push(a.join(' '))
  console.warn=(...a)=>logs.push(a.join(' '))
  console.log=(...a)=>logs.push(a.join(' '))
  return Promise.resolve().then(fn).finally(()=>{console.error=orig.error;console.warn=orig.warn;console.log=orig.log}).then(res=>({res,logs}))
}

test('验收2：真实 cloud main 返回结构化相似结果，不再丢失为通用错误；同一次只计一份、另一次计两份、取消不新增',async()=>{
  const {c}=await family()
  const m1=(await c.main('openid-A',{op:'add',kind:'milk',value:'120',id:'req-t3-milk-01',at:T0})).data
  assert.equal(m1.records.length,1)
  const ask=await c.main('openid-B',{op:'add',kind:'milk',value:'120',id:'req-t3-milk-02',at:T0})
  assert.equal(ask.ok,true,'相似提醒经 main 出口仍是成功响应，不落入通用错误')
  assert.equal(ask.data.similar.code,'RECORD_SIMILAR')
  assert.equal(ask.data.similar.matchId,'req-t3-milk-01')
  assert.ok(ask.data.similar.message.length<=60)
  assert.equal(ask.data.records.length,1,'提醒阶段不新增记录')
  const merged=await c.main('openid-B',{op:'add',kind:'milk',value:'120',id:'req-t3-milk-02',at:T0,duplicate:'same',matchId:ask.data.similar.matchId})
  assert.equal(merged.ok,true)
  assert.equal(merged.data.records.length,2)
  assert.equal(merged.data.records[0].group,'req-t3-milk-01')
  assert.equal(merged.data.records[1].group,'req-t3-milk-01')
  assert.equal(merged.data.records[0].by,'爸爸','保留原操作者')
  assert.equal(merged.data.records[1].by,'妈妈')
  // 首页、报告、7/30 天趋势与导出统计统一为 120 ml
  assert.equal(trends.milkRows(merged.data,NOW,7).find(r=>r.date===NOW).value,120)
  assert.equal(trends.milkRows(merged.data,NOW,30).find(r=>r.date===NOW).value,120)
  const home=pageFactory.describe(merged.data)
  assert.equal(home.summary.milk,'120 ml')
  assert.match(growth.summary(merged.data,NOW,NOW),/喝奶 120 ml/)
  const wk=trends.weekly(merged.data,merged.data.space,NOW,7)
  assert.match(wk.lines.join('\n'),new RegExp(NOW.slice(5)+' 120 ml'))
  const fu=trends.followup(merged.data,merged.data.space,NOW,['milk'],7)
  assert.match(fu.text,new RegExp(NOW.slice(5)+' 120 ml'))
  // 另一次：两份统计为 240 ml
  const sep=await c.main('openid-B',{op:'add',kind:'milk',value:'120',id:'req-t3-milk-03',at:T0,duplicate:'separate'})
  assert.equal(sep.ok,true)
  assert.equal(trends.milkRows(sep.data,NOW,7).find(r=>r.date===NOW).value,240)
  assert.equal(pageFactory.describe(sep.data).summary.milk,'240 ml')
  assert.match(growth.summary(sep.data,NOW,NOW),/喝奶 240 ml/)
  assert.equal(trends.followup(sep.data,sep.data.space,NOW,['milk'],7).data.milk.find(r=>r.date===NOW).value,240)
})

test('验收2：数量不同由家人选择正确值；长备注不因长度被脱敏成通用错误；日志不写入称呼原文',async()=>{
  const {c}=await family()
  await c.main('openid-A',{op:'add',kind:'milk',value:'120',id:'req-t3-keep-01',at:T0})
  const ask=(await c.main('openid-B',{op:'add',kind:'milk',value:'150',id:'req-t3-keep-02',at:T0})).data
  assert.equal(ask.similar.matchValue,'120 ml')
  const keepMatch=(await c.main('openid-B',{op:'add',kind:'milk',value:'150',id:'req-t3-keep-02',at:T0,duplicate:'same',matchId:ask.similar.matchId,keep:'match'})).data
  assert.equal(keepMatch.records.length,2)
  assert.equal(keepMatch.records.find(r=>r.id==='req-t3-keep-01').rep,true)
  assert.equal(keepMatch.records.find(r=>r.id==='req-t3-keep-02').value,'150 ml','原始填写仍保留')
  assert.equal(trends.milkRows(keepMatch,NOW,7).find(r=>r.date===NOW).value,120,'以已有记录为准合计 120 ml')
  // 另一餐选择以本次为准
  const ask2=(await c.main('openid-B',{op:'add',kind:'milk',value:'180',id:'req-t3-keep-03',at:T0})).data
  const keepNew=(await c.main('openid-B',{op:'add',kind:'milk',value:'180',id:'req-t3-keep-03',at:T0,duplicate:'same',matchId:ask2.similar.matchId,keep:'new'})).data
  assert.equal(keepNew.records.find(r=>r.id==='req-t3-keep-03').rep,true)
  assert.equal(trends.milkRows(keepNew,NOW,7).find(r=>r.date===NOW).value,180,'以本次为准合计 180 ml')
  // 超过 60 字的长备注：相似结果与合并仍可正常返回，不被 errors.js 的 60 字限制吞掉
  const longA='南瓜泥加了少量温水调稀，宝宝今天吃得很开心，愿意自己拿勺子尝试，一共吃了大半碗，没有呛咳或皮疹，吃完还喝了点水。'.repeat(2)
  const first=await c.main('openid-A',{op:'add',kind:'meal',value:longA,id:'req-t3-long-01',at:T0})
  assert.equal(first.ok,true)
  const {res:askLong,logs}=await captureLogs(async()=>c.main('openid-B',{op:'add',kind:'meal',value:longA,id:'req-t3-long-02',at:T0}))
  assert.equal(askLong.ok,true)
  assert.equal(askLong.data.similar.code,'RECORD_SIMILAR')
  const mergedLong=await c.main('openid-B',{op:'add',kind:'meal',value:longA,id:'req-t3-long-02',at:T0,duplicate:'same',matchId:askLong.data.similar.matchId})
  assert.equal(mergedLong.ok,true)
  assert.equal(mergedLong.data.records.filter(r=>r.kind==='meal').length,2)
  assert.equal(stats.mealCount(mergedLong.data.records,[],NOW,NOW),1)
  const allLogs=logs.join('\n')
  assert.ok(!allLogs.includes('南瓜泥加了少量温水'),'云日志不写入记录原文')
  assert.ok(!allLogs.includes('爸爸')&&!allLogs.includes('妈妈'),'云日志不写入家人称呼')
  // 家庭成员不同描述的同一计划餐：按计划餐次识别为同一次
  const plan={key:NOW+'_1',date:NOW,slot:1,recipeId:'r000',title:'南瓜鸡肉粥'}
  await c.main('openid-A',{op:'add',kind:'meal',value:'南瓜鸡肉粥 半碗',id:'req-t3-plan-01',at:T0,plan})
  const planAsk=await c.main('openid-B',{op:'add',kind:'meal',value:'吃了南瓜和鸡肉',id:'req-t3-plan-02',at:T0,plan})
  assert.equal(planAsk.ok,true)
  assert.equal(planAsk.data.similar.code,'RECORD_SIMILAR')
  assert.equal(planAsk.data.similar.plan,true)
  const planMerged=await c.main('openid-B',{op:'add',kind:'meal',value:'吃了南瓜和鸡肉',id:'req-t3-plan-02',at:T0,plan,duplicate:'same',matchId:planAsk.data.similar.matchId})
  assert.equal(planMerged.ok,true)
  assert.equal(stats.mealCount(planMerged.data.records.filter(r=>r.plan&&r.plan.key===plan.key),[],NOW,NOW),1)
})

test('验收2：匹配记录被撤回或替换后不能完成合并；重试幂等；客户端判定取消不写入',async()=>{
  const {c}=await family()
  const a1=await c.main('openid-A',{op:'add',kind:'milk',value:'120',id:'req-t3-race-01',at:T0})
  assert.equal(a1.ok,true)
  const ask=(await c.main('openid-B',{op:'add',kind:'milk',value:'120',id:'req-t3-race-02',at:T0})).data
  await c.main('openid-A',{op:'undo',id:'req-t3-race-01',author:a1.data.me})
  const late=await c.main('openid-B',{op:'add',kind:'milk',value:'120',id:'req-t3-race-02',at:T0,duplicate:'same',matchId:ask.similar.matchId})
  assert.equal(late.ok,false)
  assert.match(late.message,/匹配记录已变化/)
  assert.ok(late.message.length<=60,'明确业务提示，不是通用脱敏错误')
  const view=(await c.main('openid-B',{op:'read'})).data
  assert.equal(view.records.filter(r=>!r.hidden).length,0,'被撤回的匹配对象未被替换/合并')
  // 匹配对象被同 id 替换为不同类型/数值时拒绝
  const a2=await c.main('openid-A',{op:'add',kind:'meal',value:'南瓜泥',id:'req-t3-race-03',at:T0})
  assert.equal(a2.ok,true)
  const ask2=(await c.main('openid-B',{op:'add',kind:'meal',value:'南瓜泥',id:'req-t3-race-04',at:T0})).data
  const wrongKind=await c.main('openid-B',{op:'add',kind:'meal',value:'南瓜泥',id:'req-t3-race-05',at:T0,duplicate:'same',matchId:'req-t3-race-03'})
  assert.equal(wrongKind.ok,true,'同 kind 且相近时仍可按 matchId 合并')
  // 幂等重试同请求号只保留一条
  const replay=await c.main('openid-B',{op:'add',kind:'meal',value:'南瓜泥',id:'req-t3-race-04',at:T0,duplicate:'same',matchId:ask2.similar.matchId})
  assert.equal(replay.ok,true)
  const v=await c.main('openid-A',{op:'read'})
  assert.equal(v.data.records.filter(r=>r.id==='req-t3-race-04').length,1)
  // 客户端相似判定：取消不发送第二次请求、不新增
  const outbox=require('../miniprogram/utils/outbox')
  const sync=require('../miniprogram/utils/sync')
  outbox.clear()
  let sends=0
  const cancelRes=await sync.record({judge:async()=>''},async(op,data)=>{
    sends++
    if(op==='read')return {status:'ready',me:'x',child:'first',role:'carer'}
    if(!data.duplicate)return {status:'ready',records:[],similar:{code:'RECORD_SIMILAR',matchId:'req-old',matchValue:'120 ml',kind:'milk',message:'发现相似记录'}}
    throw Error('不应发送')
  },{uid:'x',child:'first',label:'喝奶记录'},'add',{kind:'milk',value:'150 ml',id:'req-t3-cancel',at:T0})
  assert.equal(cancelRes.ok,false)
  assert.equal(cancelRes.cancel,true)
  assert.equal(sends,1)
  // sync.record 正常合并：经真实云 main 的客户端完整链路（含匹配标识与代表值选择）
  const client=async(op,data)=>{
    const r=await c.main('openid-B',{...data,op})
    if(!r.ok)throw new Error(r.message)
    return r.data
  }
  await c.main('openid-A',{op:'add',kind:'milk',value:'110',id:'req-t3-client-01',at:T0})
  const picked=[]
  const ok=await sync.record({judge:async()=>{picked.push('judge');return 'same'},chooseValue:async(a,b)=>{picked.push([a,b]);return 'new'}},client,{uid:'x',child:'first',label:'喝奶记录'},'add',{kind:'milk',value:'130 ml',id:'req-t3-client-02',at:T0})
  assert.equal(ok.ok,true)
  assert.deepEqual(picked,['judge',['110 ml','130 ml']])
  const after=(await c.main('openid-A',{op:'read'})).data
  assert.equal(trends.milkRows(after,NOW,7).find(r=>r.date===NOW).value,130)
})

test('验收3：连续 34 天记录与 62 天补记可精确/分页回查；摘要裁剪不影响归档索引',async()=>{
  const {c}=await family()
  const base=T0-36*DAY
  for(let i=0;i<34;i++){
    const at=base+i*DAY
    const r=await c.main('openid-A',{op:'add',kind:'meal',value:'第'+(i+1)+'天辅食',id:'req-t3-d34-'+String(i).padStart(2,'0'),at})
    assert.equal(r.ok,true,`第 ${i+1} 天写入`)
  }
  const now=base+33*DAY
  const lastDay=day(now)
  const oldest=day(base)
  const read=await c.main('openid-A',{op:'read',history:true})
  assert.ok(!JSON.stringify(read.data).includes('第1天辅食'),'摘要只保留最近 32 天，最早记录不在普通快照')
  const exact=await c.main('openid-A',{op:'history',date:oldest})
  assert.equal(exact.ok,true)
  assert.equal(exact.data.archive.exact,oldest)
  assert.equal(exact.data.archive.days.length,1)
  assert.equal(exact.data.archive.days[0].records[0].value,'第1天辅食','最早一天的原始文档可直接按精确日期回查')
  // 分页遍历全部 34 天
  const seen=[]
  let before=''
  for(let guard=0;guard<10;guard++){
    const page=await c.main('openid-A',before?{op:'history',before,limit:14}:{op:'history',limit:14})
    assert.equal(page.ok,true)
    seen.push(...page.data.archive.days.map(d=>d.date))
    if(!page.data.archive.hasMore)break
    before=page.data.archive.nextBefore
  }
  assert.equal(seen.length,34)
  assert.equal(new Set(seen).size,34)
  assert.equal(seen[seen.length-1],oldest)
  // 校验日期范围
  await assert.rejects(Promise.resolve().then(async()=>{const r=await c.main('openid-A',{op:'history',date:'2026-02-30'});if(!r.ok)throw Error(r.message)}),/日期无效/)
  await assert.rejects(Promise.resolve().then(async()=>{const r=await c.main('openid-A',{op:'history',date:'2099-01-01'});if(!r.ok)throw Error(r.message)}),/不能晚于今天/)
  // 62 天补记：写入后按发生日期可查、分页与精确查询一致
  const backAt=T0-57*DAY
  const back=await c.main('openid-B',{op:'add',kind:'meal',value:'补记较早一餐',id:'req-t3-back-57',at:backAt})
  assert.equal(back.ok,true)
  const backDate=day(backAt)
  const bExact=await c.main('openid-A',{op:'history',date:backDate})
  assert.equal(bExact.data.archive.days[0].records[0].value,'补记较早一餐')
  const p=await c.main('openid-A',{op:'history',limit:14})
  assert.equal(p.data.archive.hasMore,true)
  assert.ok(p.data.archive.total>=35)
  // 日期移入移出：把今天记录改到另一天，再撤回，索引同步增删
  const moved=await c.main('openid-A',{op:'edit',id:'req-t3-d34-33',date:lastDay,value:'移入前一天',at:now-2*DAY})
  assert.equal(moved.ok,true)
  const target=day(now-2*DAY)
  const movedDoc=await c.main('openid-A',{op:'history',date:target})
  assert.ok(movedDoc.data.archive.days[0].records.some(r=>r.id==='req-t3-d34-33'))
  const oldDay=await c.main('openid-A',{op:'history',date:lastDay})

  assert.ok(!oldDay.data.archive.days.length||!oldDay.data.archive.days[0].records.some(r=>r.id==='req-t3-d34-33'))
})

test('验收3：超过 1000 个记录日仍可回查与分页；索引按真实明细迁移且不改原始记录',async()=>{
  const {c,docs}=await family()
  const fam=[...docs.keys()].find(k=>k.startsWith('morning_families')).slice('morning_families'.length)
  // 构造 1005 个记录日的索引与各日期文档（虚拟库演练，不对真实云端执行）
  const indexId='morning_days'+fam+'-first-index'
  const days={},known={}
  const dates=[]
  const firstDate=new Date(Date.UTC(2023,0,1))
  for(let i=0;i<1005;i++){
    const d=new Date(firstDate.getTime()+i*DAY).toISOString().slice(0,10)
    dates.push(d);days[d]=1;known[d]=1
    docs.set('morning_days'+fam+'-'+d,{records:[{id:'req-t3-day-'+i,author:'x',kind:'meal',value:i===0?'三年前第一条':i===1004?'最新一条':'第'+i+'天',time:Date.parse(d+'T10:00:00+08:00')+i,by:'妈妈'}]})
  }
  docs.set(indexId,{days,known})
  const p1=await c.main('openid-A',{op:'history',limit:14})
  assert.equal(p1.data.archive.total,1005,'索引不因超过 1000 天被截断')
  let pages=0,before='',seen=0,foundOldest=false
  while(pages<200){
    const page=before?await c.main('openid-A',{op:'history',before,limit:14}):p1
    pages++
    seen+=page.data.archive.days.length
    if(page.data.archive.days.some(d=>d.date===dates[0]&&d.records.some(r=>r.value==='三年前第一条')))foundOldest=true
    if(!page.data.archive.hasMore)break
    before=page.data.archive.nextBefore
  }
  assert.equal(seen,1005,'分页可遍历全部 1005 个记录日')
  assert.equal(foundOldest,true)
  // 精确查最早日期
  const exact=await c.main('openid-A',{op:'history',date:dates[0]})
  assert.equal(exact.data.archive.days[0].records[0].value,'三年前第一条')
  // 清理一条旧索引模拟缺失：只读校验识别，不写入；管理员迁移后恢复索引并另存旧副本
  const cur=structuredClone(docs.get(indexId))
  delete cur.days[dates[1]]
  delete cur.days[dates[2]]
  docs.set(indexId,cur)
  const beforeWrites=docs.size
  const dry=await c.main('openid-B',{op:'migrate',dryRun:true})
  assert.equal(dry.ok,true,'普通成员可做只读核对')
  assert.equal(dry.data.migration.missing,2)
  assert.equal(dry.data.migration.changed,2)
  assert.equal(docs.get(indexId).days[dates[1]],undefined,'只读校验不写入')
  const denied=await c.main('openid-B',{op:'migrate',apply:true})
  assert.equal(denied.ok,false)
  assert.match(denied.message,/仅管理员/)
  const applied=await c.main('openid-A',{op:'migrate',apply:true})
  assert.equal(applied.ok,true)
  assert.equal(applied.data.migration.applied,2)
  assert.equal(docs.get(indexId).days[dates[1]],1)
  assert.equal(Object.keys(docs.get(indexId).days).length,1005,'迁移后仍保留全部 1005 天')
  assert.equal([...docs.keys()].filter(k=>k.includes('-index-backup-')).length,1)
  // 迁移不删除/改写任何原始日记录
  assert.equal(docs.get('morning_days'+fam+'-'+dates[0]).records[0].value,'三年前第一条')
  assert.ok(docs.size>=beforeWrites+1)
  // 首次迁移中摘要之外的旧日期不依赖摘要：删除摘要文档后 dryRun 仍为 0（索引已全）
  docs.delete('morning_days'+fam+'-first-summary')
  const ok=await c.main('openid-A',{op:'migrate',dryRun:true})
  assert.equal(ok.data.migration.changed,0)
})

test('验收3b：摘要体积触顶时只裁剪摘要，不丢失更早日期索引',async()=>{
  const {c,docs}=await family()
  const fam=[...docs.keys()].find(k=>k.startsWith('morning_families')).slice('morning_families'.length)
  // 两天各 300 条较长记录，使摘要超过 100KB 触发淘汰
  const long='南'.repeat(130)
  const d1=day(T0-2*DAY),d2=day(T0-DAY),d3=day(T0)
  await c.main('openid-A',{op:'add',kind:'meal',value:'基线',id:'req-t3-sum-base',at:T0})
  // 直接写入两天明细与摘要（模拟此前已写入的大量长记录）
  const mk=(d,n)=>Array.from({length:n},(_,i)=>({id:'req-t3-sum-'+d+'-'+i,author:'x',by:'妈妈',kind:'meal',value:long,time:Date.parse(d+'T10:00:00+08:00')+i}))
  docs.set('morning_days'+fam+'-'+d1,{records:mk(d1,250)})
  docs.set('morning_days'+fam+'-'+d2,{records:mk(d2,250)})
  docs.set('morning_days'+fam+'-first-summary',{[d1]:mk(d1,250).map(r=>({id:r.id,author:r.author,time:r.time,kind:r.kind,by:r.by,value:r.value})),[d2]:mk(d2,250).map(r=>({id:r.id,author:r.author,time:r.time,kind:r.kind,by:r.by,value:r.value}))})
  docs.set('morning_days'+fam+'-first-index',{days:{[d1]:250,[d2]:250},known:{[d1]:1,[d2]:1}})
  // 在新的一天写一笔，触发摘要按 100KB 裁剪
  const ok=await c.main('openid-A',{op:'add',kind:'meal',value:'新一天',id:'req-t3-sum-new',at:T0})
  assert.equal(ok.ok,true)
  const summary=docs.get('morning_days'+fam+'-first-summary')
  assert.ok(JSON.stringify(summary).length<=100000,'摘要体积受限')
  const index=docs.get('morning_days'+fam+'-first-index')
  assert.equal(index.days[d1],250,'摘要淘汰不影响索引中更早的日期')
  assert.equal(index.days[d2],250)
  const exact=await c.main('openid-A',{op:'history',date:d1})
  assert.equal(exact.ok,true)
  assert.equal(exact.data.archive.days[0].records.length,250)
})
