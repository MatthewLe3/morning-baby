const test=require('node:test')
const assert=require('node:assert/strict')
require('../prepare-cloud')
const {makeStoreForMain}=require('./helpers/cloud-client')
const fullbackup=require('../miniprogram/utils/fullbackup')
const {day}=require('../miniprogram/utils/model')
const DAY=86400000

async function freshFamily(){
  const fam=await makeStoreForMain(['openid-A'])
  const A=fam.clients['openid-A']
  await A.send('create',{name:'妈妈'})
  const famId=[...fam.docs.keys()].find(k=>k.startsWith('morning_families')).slice('morning_families'.length)
  return {fam,A,famId}
}
async function seedDays(A,n){
  const dates=[]
  const now=Date.now()
  for(let i=0;i<n;i++){
    const d=day(now-(n-i)*DAY)
    const at=Date.parse(d+'T10:00:00+08:00')
    const res=await A.send('add',{kind:'meal',value:'第'+(i+1)+'天辅食',id:'req-t4-d-'+String(i).padStart(3,'0'),at})
    assert.equal(res.status,'ready','写入第 '+(i+1)+' 天')
    dates.push(d)
  }
  return dates
}

test('任务004-3a：漏索引但保留登记与日文档时只读补读34天；不自动迁移；旧版本无登记标明覆盖受限',async()=>{
  const {fam,A,famId}=await freshFamily()
  try{
    const dates=await seedDays(A,34)
    const oldest=dates[0]
    const indexKey='morning_days'+famId+'-first-index'
    const regKey='morning_days'+famId+'-first-reg'
    const summaryKey='morning_days'+famId+'-first-summary'
    assert.ok(fam.docs.has(indexKey)&&fam.docs.has(regKey),'索引与独立日期登记均已建立')
    assert.ok(fam.docs.get(regKey).dates[oldest])
    // 只读精确查询仍可读到该日
    const exact=await A.send('history',{date:oldest})
    assert.equal(exact.archive.days[0].records[0].value,'第1天辅食')
    // 模拟仅移除最早一天的索引项，保留登记与日文档
    const idxBefore=structuredClone(fam.docs.get(indexKey))
    delete idxBefore.days[oldest]
    fam.docs.set(indexKey,idxBefore)
    assert.equal(Object.prototype.hasOwnProperty.call(fam.docs.get(indexKey).days,oldest),false)
    // 只读核对能发现 missing=1（不写入）
    const sizeBefore=fam.docs.size
    const dry=await A.send('migrate',{dryRun:true})
    assert.equal(dry.migration.missing,1,'只读核对识别漏掉的最早索引')
    assert.equal(fam.docs.size,sizeBefore,'只读核对与备份都不写入')
    assert.equal(fam.docs.get(indexKey).days[oldest],undefined,'未自动执行迁移')
    // 完整备份：从日期登记补读缺失日期，拿到完整 34 天
    const backup=await fullbackup.buildFullBackup(A.send)
    const child=backup.children[0]
    assert.equal(child.dayTotal,34,'漏索引时必须从登记补读回全部 34 天')
    assert.equal(child.coverage.expectedDays,34)
    assert.equal(child.coverage.registry,true)
    assert.equal(child.coverage.registryComplete,true)
    assert.ok(child.coverage.recoveredFromRegistry.includes(oldest),'记录从登记补读的日期')
    assert.equal(child.complete,true)
    assert.equal(backup.complete,true)
    assert.ok(JSON.stringify(child.days).includes('第1天辅食'))
    const v=fullbackup.validateBackup(backup)
    assert.equal(v.ok,true,v.issues.join('；'))
    assert.equal(v.days,34)
    assert.equal(v.complete,true)
    // 备份前后没有自动迁移索引、没有新增写入文档
    assert.equal(fam.docs.get(indexKey).days[oldest],undefined,'备份不得自动迁移生产索引')
    assert.equal(fam.docs.size,sizeBefore,'导出仅只读')
    // 篡改缺少某一天（不改覆盖信息）会被恢复校验识别
    const tampered=JSON.parse(JSON.stringify(backup))
    tampered.children[0].days.shift()
    assert.equal(fullbackup.validateBackup(tampered).ok,false)
    const tampered2=JSON.parse(JSON.stringify(backup))
    tampered2.children[0].days.shift()
    tampered2.children[0].dayTotal=33
    assert.equal(fullbackup.validateBackup(tampered2).ok,false,'即使同步改动 dayTotal，覆盖日期核对仍发现缺口')
    // 旧版本缺少日期登记/known 且摘要已裁剪：仍导出可读范围，但明确标注覆盖受限、不宣称完整
    const idx2=structuredClone(fam.docs.get(indexKey))
    delete idx2.days[dates[1]]
    delete idx2.known
    fam.docs.set(indexKey,idx2)
    fam.docs.delete(regKey)
    fam.docs.delete(summaryKey)
    const oldBackup=await fullbackup.buildFullBackup(A.send)
    const oldChild=oldBackup.children[0]
    assert.equal(oldChild.coverage.registry,false)
    assert.equal(oldChild.coverage.limited,true)
    assert.equal(oldChild.complete,false)
    assert.equal(oldBackup.complete,false)
    assert.match(oldBackup.note,/覆盖范围受限|旧版本/)
    assert.ok(oldBackup.coverage.notes.some(n=>/旧版本/.test(n)))
    assert.ok(oldChild.dayTotal<34,'无法发现的旧日期不冒充已包含')
    const oldV=fullbackup.validateBackup(oldBackup)
    assert.equal(oldV.ok,true,oldV.issues.join('；'))
    assert.equal(oldV.limited,true)
    assert.equal(oldV.complete,false)
  }finally{
    fam.cleanup()
  }
})

test('任务004-3b：分页缺失/重复/跨页变化/中途失败明确处理；历史日全撤回不误报',async()=>{
  const {fam,A}=await freshFamily()
  try{
    const dates=await seedDays(A,20)
    const valid=await fullbackup.buildFullBackup(A.send)
    assert.equal(valid.children[0].dayTotal,20)
    assert.equal(fullbackup.validateBackup(valid).ok,true)
    // 分页缺失某一天：明确报告缺口并停止宣称完整
    let dropped=false
    const drop=async(op,data)=>{
      const res=await A.send(op,data)
      if(op==='backup'&&data.action==='days'&&!dropped&&Array.isArray(data.dates)&&data.dates.includes(dates[16])){
        dropped=true
        const clone=JSON.parse(JSON.stringify(res))
        clone.backup.days=clone.backup.days.filter(x=>x.date!==dates[16])
        return clone
      }
      return res
    }
    await assert.rejects(fullbackup.buildFullBackup(drop),/缺少日期|无法证明完整/)
    assert.equal(dropped,true)
    // 重复同一日期但数据一致：去重并记入覆盖说明，不重复计数
    let duped=false
    const dup=async(op,data)=>{
      const res=await A.send(op,data)
      if(op==='backup'&&data.action==='days'&&!duped&&res.backup.days.length){
        duped=true
        const clone=JSON.parse(JSON.stringify(res))
        clone.backup.days.push(JSON.parse(JSON.stringify(clone.backup.days[0])))
        return clone
      }
      return res
    }
    const withDup=await fullbackup.buildFullBackup(dup)
    assert.equal(withDup.children[0].dayTotal,20,'重复页不重复计数')
    assert.ok(withDup.children[0].coverage.duplicateDates.length>=1)
    assert.equal(fullbackup.validateBackup(withDup).ok,true)
    // 重复日期但数据不一致：检测为跨页数据冲突并停止
    let conflict=false
    const clash=async(op,data)=>{
      const res=await A.send(op,data)
      if(op==='backup'&&data.action==='days'&&!conflict&&res.backup.days.length){
        conflict=true
        const clone=JSON.parse(JSON.stringify(res))
        const copy=JSON.parse(JSON.stringify(clone.backup.days[0]))
        copy.records[0].value='被篡改的重复页'
        clone.backup.days.push(copy)
        return clone
      }
      return res
    }
    await assert.rejects(fullbackup.buildFullBackup(clash),/重复日期且数据不一致/)
    // 跨页数据变化：读取第一批后家庭新增记录，最终核对发现不一致
    let changed=false
    const cross=async(op,data)=>{
      const res=await A.send(op,data)
      if(op==='backup'&&data.action==='days'&&!changed&&res.backup.days.length){
        changed=true
        await A.send('add',{kind:'meal',value:'跨页新增记录',id:'req-t4-cross-01',at:Date.now()})
      }
      return res
    }
    await assert.rejects(fullbackup.buildFullBackup(cross),/读取期间数据发生变化/)
    assert.equal(changed,true)
    // 中途分页失败：重试用尽则失败，不返回成功；随后正常重试成功
    const vBefore=A.state().version
    let calls=0
    const broken=async(op,data)=>{
      if(op==='backup'&&data.action==='days'&&++calls>=2){const e=new Error('网络中断');e.retryable=true;throw e}
      return A.send(op,data)
    }
    await assert.rejects(fullbackup.buildFullBackup(broken,{retries:1}),/网络中断/)
    assert.equal(A.state().version,vBefore)
    const retried=await fullbackup.buildFullBackup(A.send)
    assert.equal(retried.children[0].dayTotal,21,'跨页新增后重试可拿到最新完整天数')
    assert.equal(fullbackup.validateBackup(retried).ok,true)
    // 历史日全撤回：日文档保留（全部隐藏）、索引清零、登记保留，备份不误报缺失/失败
    const now=Date.now()
    const d1=day(now-35*DAY)
    const at=Date.parse(d1+'T09:00:00+08:00')
    await A.send('add',{kind:'meal',value:'将被撤回的历史记录',id:'req-t4-retract-01',at})
    let r1=await fullbackup.buildFullBackup(A.send)
    assert.equal(r1.children[0].dayTotal,22)
    await A.send('undo',{id:'req-t4-retract-01',date:d1})
    const r2=await fullbackup.buildFullBackup(A.send)
    const cov=r2.children[0].coverage
    assert.ok(cov.retractedDates.includes(d1),'全撤回的历史日应记录为已核对但无可见记录')
    assert.equal(r2.children[0].dayTotal,21,'全撤回的日期不计入明细天数')
    assert.equal(r2.children[0].complete,true)
    const v2=fullbackup.validateBackup(r2)
    assert.equal(v2.ok,true,v2.issues.join('；'))
    assert.equal(v2.days,21)
  }finally{
    fam.cleanup()
  }
})
