module.exports=function views({assets,types,roles,ages,describe,asset}){
const esc=v=>String(v==null?'':v).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;')
const src=p=>asset?asset(p):''
const btn=(action,label,cls='',extra='')=>`<button type="button" class="${cls}" data-act="${action}" ${extra}>${label}</button>`
const roleText=r=>r==='admin'?'管理员':r==='carer'?'照护成员':'只读成员'
function fmtMinutes(m){m=Math.max(0,Math.floor(m));if(!m)return '0 分钟';if(m<60)return m+' 分钟';const h=Math.floor(m/60),r=m%60;return h+' 小时'+(r?' '+r+' 分钟':'')}
function home(state){
 const d=describe(state)
 const pending=d.care&&d.care.pending
 const sleepActive=d.sleepActive
 const minutes=sleepActive?Math.floor(Math.max(0,Date.now()-sleepActive.start)/60000):0
 const quick=d.quickActions.map(x=>`<button type="button" class="quick-item" data-act="add:${x.kind}"><span class="q-icon ${x.tone}"><img alt="" src="${src(x.icon)}"></span><span class="q-label">${esc(x.label)}</span></button>`).join('')
 const upcoming=d.upcoming[0]
 const timeline=d.timeline||d.records
 const recent=timeline.slice(0,2).map(r=>`<div class="record-line" data-act="timeline"><span class="record-time">${esc(r.stamp)}</span><span class="record-point"></span><span class="record-summary">${esc(r.label)} · ${esc(r.value)}</span><span class="record-author">${esc(r.by)}</span></div>`).join('')
 const total=d.statSleep
 const duration=total.recorded?((total.hours?total.hours+'<span class="stat-unit"> 小时 </span>':'')+(total.minutes||!total.hours?total.minutes+'<span class="stat-unit">'+(total.hours?' 分':' 分钟')+'</span>':'')):'未记录'
 const sync=(state.demoOffline||(state.space&&state.space.demoOffline))?`<div class="panel-card sync-card"><div class="card-head"><span class="em">记录同步 · 有记录需核对</span>${btn('sync','重试同步','link')}</div><div class="muted">当前仅本次打开期间保留，退出可能丢失（新本机暂存写入已停用）。</div><div class="sync-item"><div class="grow"><div class="em">辅食记录 · 旧版本机暂存 · 待同步</div><div class="muted">发现旧版本机暂存副本：请先核对家庭、成员、宝宝与权限后选择同步或移除。</div></div></div></div>`:''
 return `<div class="hello">
  <div class="hello-main" data-act="profile">
   <div class="hello-name-row"><span class="hello-name">${esc(d.s.baby.name||'宝宝')}</span><span class="hello-chev">⌄</span></div>
   <div class="hello-sub">${d.age?`<span>纠正 ${esc(d.briefAge.corrected)}  ·  实际 ${esc(d.briefAge.actual)}</span>`:'<span>未建档 · 点此完善宝宝档案</span>'}</div>
  </div>
  <div class="hello-care" data-act="handoff"><span class="hello-care-text">${d.care&&d.care.caregiver?esc(d.care.caregiver.name)+'照护中':'暂未指定照护人'}</span><span class="hello-care-link"> · 交接 ›</span></div>
 </div>
 ${d.s.baby.note?`<div class="care-note" data-act="profile"><span class="em">照护提醒　</span><span>${esc(d.s.baby.note)}</span></div>`:''}
 ${pending?`<div class="alert-card"><div class="alert-title">${esc(pending.from.name)} 发起交接${pending.to?'给 '+esc(pending.to.name):'，等待家人接手'} · ${esc(pending.atText)}</div>${pending.note?`<div class="alert-body">${esc(pending.note)}</div>`:''}<div class="alert-actions">${pending.canAccept?`<span class="pill-btn solid" data-act="handoff:accept">确认接手</span>`:''}${pending.canCancel?`<span class="pill-btn" data-act="handoff:cancel">取消交接</span>`:''}${!pending.canAccept&&!pending.canCancel?'<span class="muted">等待对方确认</span>':''}</div></div>`:''}
 ${d.care&&!pending&&!d.care.caregiver&&d.care.canClaim?`<div class="alert-card soft"><div class="alert-title">暂未指定照护人</div><div class="alert-body">谁在宝宝身边，谁就可以接手照护，让家人知道今天谁在陪。</div><div class="alert-actions"><span class="pill-btn solid" data-act="handoff:claim">我来接手</span></div></div>`:''}
 ${sleepActive?`<div class="sleep-card sleeping ${minutes>=300?'compact':'wide'}"><img class="sleep-art nap ${minutes>=300?'small':''}" alt="" src="${src('nap005.jpg')}"><div class="sleep-text"><div class="sleep-start">${esc(sleepActive.startText)} 入睡</div><div class="sleep-elapsed">${minutes?'<span class="sleep-label">已睡</span>':''}${minutes&&minutes<60?'<span class="clock-number">'+minutes+'</span><span class="sleep-label">分钟</span>':'<span class="sleep-time">'+(minutes?fmtMinutes(minutes):'刚刚入睡')+'</span>'}</div><div class="sleep-actions"><span class="btn-green" data-act="sleep">醒来了</span><span class="sleep-menu" data-act="sleepmenu">···</span></div></div></div>`
 :`<div class="sleep-card awake"><img class="sleep-art morning" alt="" src="${src('morning.svg')}"><div class="sleep-text"><div class="sleep-start">醒着</div><div class="sleep-elapsed"><span class="sleep-label">今日睡眠 </span><span class="sleep-time">${esc(d.summary.sleepText)}</span></div><div class="sleep-by">${d.sleep&&d.sleep.dayTotal?'已记录 '+d.sleep.sessions+' 段':'还没有睡眠记录'}</div>${d.s.role!=='viewer'?`<div class="sleep-actions"><span class="btn-green" data-act="sleep">一键入睡</span></div>`:'<div class="sleep-actions"><span class="sleep-muted">只读成员可查看睡眠状态</span></div>'}</div></div>`}
 <div class="stats-row">
  <div class="stat"><div class="stat-num ${d.statMilk.recorded?'':'small'}">${d.statMilk.recorded?esc(d.statMilk.value)+'<span class="stat-unit"> '+esc(d.statMilk.unit)+'</span>':'未记录'}</div><div class="stat-label">今日奶量</div></div><div class="stat-div"></div>
  <div class="stat"><div class="stat-num ${d.statMeals.recorded?'':'small'}">${d.statMeals.recorded?esc(d.statMeals.value)+'<span class="stat-unit"> '+esc(d.statMeals.unit)+'</span>':'未记录'}</div><div class="stat-label">已吃辅食</div></div><div class="stat-div"></div>
  <div class="stat"><div class="stat-num ${d.statSleep.recorded?'':'small'}">${duration}</div><div class="stat-label">累计睡眠</div></div>
 </div>
 ${d.s.role!=='viewer'?`<div class="quick-row">${quick}<button type="button" class="quick-item" data-act="more"><span class="q-icon more"><span class="dots">···</span></span><span class="q-label">更多记录</span></button></div>`:'<div class="readonly-note">只读成员可查看照护状态、今日汇总与记录。</div>'}
 ${sync}
 <div class="section-head"><span class="sec-title">接下来</span>${d.upcoming.length?btn('tasks','全部安排 ›','sec-link'):''}</div>
 ${upcoming?`<div class="upcoming-card" data-act="tasks"><span class="up-time">${esc(upcoming.date===state.date&&upcoming.clock?upcoming.clock:upcoming.when)}</span><span class="up-title">${upcoming.pin?'置顶 · ':''}${upcoming.overdue?'已逾期 · ':''}${esc(upcoming.title)}</span><span class="chev">›</span></div>`:`<div class="empty-line" data-act="growth">暂无待办安排，去成长与交接添加 ›</div>`}
 <div class="section-head"><span class="sec-title">最近记录</span>${btn('timeline','时间轴 ›','sec-link')}</div>
 ${recent?`<div class="timeline">${recent}</div>`:'<div class="empty-line">今天还没有记录，点上方快捷入口记一笔。</div>'}
 ${d.firsts&&d.firsts.length?`<div class="section-head"><span class="sec-title">最近学会的第一次</span><span class="sec-link" data-act="growth">全部 ${d.firsts.length} 条 ›</span></div><div class="simple-card">${d.firsts.slice(0,3).map(f=>`<div class="simple-row"><div class="grow"><span class="em">${esc(f.title)}</span><span class="muted"> · ${esc(f.date)} · ${esc(f.by)}</span>${f.note?`<div class="copy">${esc(f.note)}</div>`:''}</div></div>`).join('')}</div>`:''}`
}
function moreSheet(d){
 const items=(d.moreItems||[]).map(it=>`<button type="button" class="more-item" data-more="${esc(it.key)}"><span>${esc(it.label)}</span><span class="more-chev">›</span></button>`).join('')
 const now=new Date()
 const t=String(now.getHours()).padStart(2,'0')+':'+String(now.getMinutes()).padStart(2,'0')
 return `<div class="sheet more-sheet"><div class="handle"></div><div class="sheet-head"><span class="sheet-title">记一笔</span><span class="link" data-close>关闭</span></div><div class="more-sub">今天 ${t} · ${esc(d.s.baby.name)}</div><div class="more-grid">${items}</div><div class="more-foot"><span class="muted">补记时可修改发生时间</span><span class="sec-link" data-act="timeline">查看记录 ›</span></div></div>`
}
function family(state){
 const d=describe(state);const s=d.s
 const pending=s.pending&&s.pending.length
 const kids=(s.children||[]).length>1?`<div class="child-chips">${s.children.map(k=>btn('child:'+k.id,esc(k.name),'child-chip'+(k.id===s.child?' on':''))).join('')}</div>`:''
 return `<div class="page-title">我家</div>
 <div class="baby-card" data-act="profile"><div class="baby-avatar"><img alt="" src="${src('tab/sun-on.svg')}"></div><div class="grow"><div class="baby-name">${esc(s.baby.name||'宝宝')}</div><div class="baby-sub">宝宝档案 · ${d.age?'纠正 '+esc(d.briefAge.corrected):'完善出生日期与档案'}</div></div><span class="chev">›</span></div>${kids}
 <div class="group-title">一起照护</div><div class="menu">
  <div class="menu-row" data-act="members"><span class="menu-label">家庭成员</span><div class="menu-right"><span class="menu-sub">${pending?pending+' 条待审批 · ':''}${s.members.length} 人</span><span class="chev">›</span></div></div>
  <div class="menu-row" data-act="group:care"><span class="menu-label">家庭交接</span><div class="menu-right"><span class="menu-sub">${d.care&&d.care.caregiver?esc(d.care.caregiver.name)+' 照护中':'暂未指定照护人'}</span><span class="chev">›</span></div></div>
 </div>
 <div class="group-title">成长与回忆</div><div class="menu">
  <div class="menu-row" data-act="group:records"><span class="menu-label">成长记录</span><div class="menu-right"><span class="menu-sub">日历、第一次、报告</span><span class="chev">›</span></div></div>
  <div class="menu-row" data-act="group:album"><span class="menu-label">家庭纪念册</span><div class="menu-right"><span class="menu-sub">相册、未来信件、100 件小事</span><span class="chev">›</span></div></div>
 </div>
 <div class="group-title">偏好与数据</div><div class="menu">
  <div class="menu-row" data-act="group:display"><span class="menu-label">显示与记录</span><div class="menu-right"><span class="menu-sub">大字、首页排序、记录开关</span><span class="chev">›</span></div></div>
  <div class="menu-row" data-act="group:data"><span class="menu-label">数据管理</span><div class="menu-right"><span class="menu-sub">待同步、备份与导出</span><span class="chev">›</span></div></div>
 </div>
 <div class="family-foot muted">本机演示</div>`
}
function members(state){
 const s=state; return `<div class="page-title">${esc(s.name)}的家庭</div><div class="identity-card"><div class="grow"><div class="id-name">${esc(s.name)}</div><div class="muted">当前称呼 · ${roleText(s.role)} · 本机演示</div></div>${btn('family','返回我家','link')}</div><div class="group-title">切换演示身份</div><div class="menu">${s.members.map(m=>`<div class="member-row"><div class="grow"><div class="mem-name">${esc(m.name)}${m.id===s.me?'<span class="me-tag">当前身份</span>':''}</div><div class="muted">${roleText(m.role)}</div></div>${m.id!==s.me?btn('switch:'+m.id,'切换','link'):''}</div>`).join('')}</div>`
}
function profile(state,returnTo){
 const b=state.baby||{};let age={actual:'待填写',corrected:'—',actualReady:false,correctedNote:'提前 0 天出生'}
 try{age=ages(b.birthday||state.date,b.earlyDays||0,state.date);age.actualReady=!!b.birthday}catch(e){}
 return `<div class="row"><div class="page-title">宝宝档案</div>${btn(returnTo||'home','返回','link')}</div>
 <div class="age-card"><div class="age-main"><div class="age-label">实际月龄</div><div class="age-value ${age.actualReady?'':'placeholder'}">${esc(age.actual)}</div><div class="muted">${esc(state.date)}</div></div><div class="age-div"></div><div class="age-sub"><div class="age-label">纠正月龄</div><div class="age-corrected">${esc(age.corrected)}</div><div class="muted">提前 ${b.earlyDays||0} 天出生</div></div></div>
 <div class="section-head"><span class="sec-title">基础信息</span><span class="muted">公历日期，不能晚于今天</span></div>
 <form id="baby"><div class="form-card">
  <div class="field"><div class="field-label">宝宝昵称</div><input class="box" name="name" maxlength="20" value="${esc(b.name)}" required></div>
  <div class="field"><div class="field-label">出生日期</div><input class="box" name="birthday" type="date" max="${state.date}" value="${esc(b.birthday||'')}" required></div>
  <div class="field"><div class="field-label">提前出生天数</div><input class="box" name="earlyDays" type="number" value="${esc(b.earlyDays||0)}" min="0" max="180" required></div>
  <div class="field"><div class="field-label">照护备忘</div><textarea class="box memo" maxlength="300" name="note">${esc(b.note||'')}</textarea></div>
 </div><button class="primary">保存档案</button></form>`
}
return {home,family,members,profile,moreSheet,btn,roleText}
}
