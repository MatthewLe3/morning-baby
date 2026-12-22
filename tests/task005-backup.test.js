const test=require('node:test')
const assert=require('node:assert/strict')
require('../prepare-cloud')
const {makeStoreForMain}=require('./helpers/cloud-client')
const fullbackup=require('../miniprogram/utils/fullbackup')
const outbox=require('../miniprogram/utils/outbox')
const {day}=require('../miniprogram/utils/model')
const DAY=86400000

function famIdOf(docs){return [...docs.keys()].find(k=>k.startsWith('morning_families')).slice('morning_families'.length)}

test('任务005-1.1：新建首个宝宝与新增宝宝的信任空登记，0 天可证明；全撤回与从未记录分开',async()=>{
  const fam=await makeStoreForMain(['openid-A'])
  const A=fam.clients['openid-A']
  try{
    await A.send('create',{name:'妈妈'})
    const fid=famIdOf(fam.docs)
    // 创建家庭事务中建立可信空登记
    const reg=fam.docs.get('morning_days'+fid+'-first-reg')
    assert.ok(reg&&reg.empty===true&&Object.keys(reg.dates).length===0,'新首个宝宝应有可信空登记')
    const empty=await fullbackup.buildFullBackup(A.send)
    assert.equal(empty.totals.children,1)
    const child=empty.children[0]
    assert.equal(child.dayTotal,0)
    assert.equal(child.complete,true)
    assert.equal(child.coverage.neverWritten,true)
    assert.equal(child.coverage.emptyLabel,'暂无日记录 · 0 天')
    assert.equal(empty.complete,true)
    assert.equal(empty.coverage.childDays[0].label,'暂无日记录 · 0 天')
    const v0=fullbackup.validateBackup(empty)
    assert.equal(v0.ok,true,v0.issues.join('；'))
    assert.equal(v0.days,0)
    assert.equal(v0.complete,true)
    // 新增第二个宝宝：同样有可信空登记
    await A.send('newChild',{baby:{name:'二宝',birthday:day(Date.now()-200*DAY),earlyDays:0}})
    const reg2=fam.docs.get('morning_days'+fid+'-kid1-reg')
    assert.ok(reg2&&reg2.empty===true,'新增宝宝应有可信空登记')
    const two=await fullbackup.buildFullBackup(A.send)
    assert.equal(two.totals.children,2)
    assert.ok(two.children.every(c=>c.dayTotal===0&&c.complete&&c.coverage.neverWritten))
    assert.equal(fullbackup.validateBackup(two).complete,true)
    // 给二宝写入第一笔后不再是从未记录；备份显示真实天数
    const now=Date.now()
    await A.send('selectChild',{target:'kid1'})
    await A.send('add',{kind:'meal',value:'第一顿辅食',id:'req-t5-first-01',at:now})
    const one=await fullbackup.buildFullBackup(A.send)
    const k=one.children.find(c=>c.name==='二宝')
    assert.equal(k.dayTotal,1)
    assert.equal(k.coverage.neverWritten,false)
    assert.equal(k.complete,true)
    assert.equal(fullbackup.validateBackup(one).ok,true)
    // 撤回唯一记录：历史日全撤回与从未记录不同（记入 retractedDates，但不再标 emptyLabel）
    const d=day(now)
    await A.send('undo',{id:'req-t5-first-01',date:d})
    const back=await fullbackup.buildFullBackup(A.send)
    const r=back.children.find(c=>c.name==='二宝')
    assert.equal(r.dayTotal,0)
    assert.ok(r.coverage.retractedDates.includes(d),'全撤回的历史日期应保留记录痕迹')
    assert.equal(r.coverage.neverWritten,false,'全撤回不等于从未记录')
    assert.equal(r.coverage.emptyLabel,'')
    assert.equal(r.complete,true)
    assert.equal(fullbackup.validateBackup(back).ok,true)
  }finally{fam.cleanup()}
})

test('任务005-1.1：甲34天漏一索引补读、乙新建空宝宝0天，两者可证明时整体完整；导出不改状态与原队列',async()=>{
  const fam=await makeStoreForMain(['openid-A'])
  const A=fam.clients['openid-A']
  try{
    outbox.clear()
    await A.send('create',{name:'妈妈'})
    const fid=famIdOf(fam.docs)
    const dates=[]
    const now=Date.now()
    for(let i=0;i<34;i++){
      const dt=day(now-(34-i)*DAY)
      const at=Date.parse(dt+'T10:00:00+08:00')
      await A.send('add',{kind:'meal',value:'甲第'+(i+1)+'天',id:'req-t5-a-'+String(i).padStart(3,'0'),at})
      dates.push(dt)
    }
    // 模拟最早一天缺少索引，保留登记与日文档
    const idxKey='morning_days'+fid+'-first-index'
    const idx=structuredClone(fam.docs.get(idxKey));delete idx.days[dates[0]];fam.docs.set(idxKey,idx)
    // 新建空宝宝乙
    await A.send('newChild',{baby:{name:'乙',birthday:day(now-100*DAY),earlyDays:0}})
    const cur=await A.send('read')
    const vBefore=cur.version,childBefore=cur.child
    // 离线待同步一项：导出不得清空内存队列
    const orig=A.wx.cloud.callFunction
    A.wx.cloud.callFunction=async()=>{const e=new Error('request:fail timeout');e.errCode=-1;throw e}
    await require('../miniprogram/utils/sync').record({judge:async()=>''},A.send,{uid:cur.me,child:cur.child,label:'辅食记录'},'add',{kind:'meal',value:'乙离线待同步',id:'req-t5-pending',at:now})
    A.wx.cloud.callFunction=orig
    const queuedBefore=outbox.list().length
    const backup=await fullbackup.buildFullBackup(A.send)
    assert.equal(backup.complete,true)
    const a=backup.children.find(c=>c.name==='小宝')
    const b=backup.children.find(c=>c.name==='乙')
    assert.equal(a.dayTotal,34,'甲的 34 天从登记补读')
    assert.ok(a.coverage.recoveredFromRegistry.includes(dates[0]))
    assert.equal(b.dayTotal,0,'乙可证明为暂无日记录')
    assert.equal(b.coverage.emptyLabel,'暂无日记录 · 0 天')
    const v=fullbackup.validateBackup(backup)
    assert.equal(v.ok,true,v.issues.join('；'))
    assert.equal(v.days,34)
    assert.equal(v.complete,true)
    assert.equal(JSON.stringify(backup.coverage.childDays.map(x=>x.label)).includes('暂无日记录 · 0 天'),true)
    // 不改变当前宝宝/家庭版本/待同步队列/索引
    assert.equal(A.state().child,childBefore)
    assert.equal(A.state().version,vBefore)
    assert.equal(outbox.list().length,queuedBefore)
    assert.equal(fam.docs.get(idxKey).days[dates[0]],undefined,'导出不自动迁移索引')
    outbox.clear()
  }finally{fam.cleanup()}
})

test('任务005-1.1：旧登记缺失不能凭摘要空或日期为零标完整；提示具体宝宝暂时无法核实；并发首笔写入被指纹发现',async()=>{
  const fam=await makeStoreForMain(['openid-A'])
  const A=fam.clients['openid-A']
  try{
    await A.send('create',{name:'妈妈'})
    const fid=famIdOf(fam.docs)
    const k=day(Date.now())
    // 老档案场景：删除可信登记，且无索引/摘要/日文档（模拟历史空档案但无法证明）
    fam.docs.delete('morning_days'+fid+'-first-reg')
    const old=await fullbackup.buildFullBackup(A.send)
    const c=old.children[0]
    assert.equal(c.complete,false)
    assert.equal(c.coverage.limited,true)
    assert.equal(c.coverage.registry,false)
    assert.ok(c.coverage.notes.some(n=>/暂时无法核实历史范围/.test(n)),'明确提示无法核实历史范围')
    assert.match(old.note,/小宝.*暂时无法核实历史范围/)
    assert.equal(old.complete,false)
    const ov=fullbackup.validateBackup(old)
    assert.equal(ov.limited,true)
    assert.equal(ov.complete,false)
    // 恢复可信空登记后，并发首笔写入：备份期间指纹变化应拒绝并报告，重试成功
    fam.docs.set('morning_days'+fid+'-first-reg',{dates:{},empty:true,createdAt:Date.now()})
    let injected=false
    const race=async(op,data)=>{
      const res=await A.send(op,data)
      if(op==='backup'&&data.target==='first'&&!injected){
        injected=true
        await A.send('add',{kind:'meal',value:'并发首笔',id:'req-t5-race-01',at:Date.now()})
      }
      return res
    }
    await assert.rejects(fullbackup.buildFullBackup(race),/读取期间数据发生变化|读取期间家庭状态/)
    assert.equal(injected,true)
    const after=await fullbackup.buildFullBackup(A.send)
    const ac=after.children[0]
    assert.equal(ac.dayTotal,1)
    assert.equal(ac.coverage.neverWritten,false)
    assert.equal(ac.complete,true)
    assert.equal(fullbackup.validateBackup(after).ok,true)
  }finally{fam.cleanup()}
})
