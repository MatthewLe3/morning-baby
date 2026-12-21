module.exports=function views({assets,types,roles,ages}){
const esc=v=>String(v).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;')
const btn=(action,label,cls='link')=>`<button type="button" class="${cls}" data-act="${action}">${label}</button>`
const line=(a,b)=>`<div class="line"><div class="grow">${a}</div>${b}</div>`

function home(state){
  const {baby,name,records,date,role,enabled}=state
  const age=ages(baby.birthday,baby.earlyDays,date)
  const dateText=new Date(date+'T00:00Z').toLocaleDateString('zh-CN',{month:'long',day:'numeric',weekday:'long',timeZone:'UTC'})
  const tiles=types.filter(t=>enabled.includes(t.id)).map(t=>btn('add:'+t.id,`<span class="symbol" style="background:${t.color}"><img alt="" src="${assets[t.id]}"></span>${t.label}`,'tile')).join('')
  const tasks=(state.space.tasks||[]).filter(t=>!t.done&&(t.pin||t.date<=date))
  const f=state.space.food
  const meal=f&&require('./food').catalog(f).find(r=>f.plan[date+'_0']===r.id)
  return `<div class="row"><span class="muted">${dateText}</span>${btn('family',esc(name)+' · 切换身份  ›','chip')}</div>
  <div class="hero" data-act="profile" aria-label="宝宝档案" role="button" tabindex="0">
    <img class="scene" alt="" src="${assets.morning}">
    <div class="info"><div class="name-row"><span class="title">${esc(baby.name)}</span><span class="profile-link">宝宝档案 ›</span></div><div class="small">矫正月龄</div><div class="number">${age.corrected}</div><div class="actual">实际月龄　${age.actual}</div></div>
  </div>
  ${baby.note?'<div class="note" data-act="profile"><span class="em">照护提醒　</span>'+esc(baby.note)+'</div>':''}
  <div class="panel">${line('今日安排',btn('growth','成长与交接 ›'))}
  ${tasks.slice(0,2).map(t=>'<div class="muted">'+esc(t.clock+' '+t.title+' · '+t.owner)+'</div>').join('')}
  <div class="actions">${btn('eat',meal&&!require('./food').reason(meal,f,state)?'早餐 · '+esc(meal.title):'本周食谱','')}${btn('play','今日陪伴','')}${btn('music','家庭音乐','')}</div></div>
  <div class="section">记一笔 ${btn('family',role==='admin'?'记录开关  ›':'查看身份  ›')}</div>
  ${role==='viewer'?'<div class="panel muted">当前身份只能查看记录。</div>':tiles?'<div class="grid">'+tiles+'</div>':'请在家庭页开启快捷入口'}
  <div class="section">今日记录<span class="muted">共 ${records.length} 条</span></div>
  <div class="panel">${records.map((r,i)=>`<div class="line record"><span class="stamp">${r.stamp}</span><div class="grow"><div class="em">${types.find(t=>t.id===r.kind).label} · ${esc(r.by)}</div><div class="copy">${esc(r.value)}</div></div>${r.canUndo?btn('undo:'+i,'撤回'):''}</div>`).join('')||'<div class="empty muted">今天还没有记录</div>'}</div>`
}
function family(state){
  return `<div class="title">${esc(state.name)}的家庭</div>
  <div class="intro">本机演示 · 仅用虚拟资料，未连接微信云端。</div>
  <div class="panel">${line(esc(state.baby.name),btn('profile','宝宝档案  ›'))}</div>
  <div class="panel">${line('成长记录与报告',btn('growth','成长与交接 ›'))}</div>
  <div class="section">切换演示身份</div>
  <div class="panel">${state.members.map(m=>line(esc(m.name)+'<div class="muted">'+roles[m.role]+'</div>',m.id===state.me?'<span class="chip">当前身份</span>':btn('switch:'+m.id,'切换  ›'))).join('')}</div>
  <div class="section">记录开关</div>
  <div class="panel switches">${types.map(t=>line(t.label,`<input aria-label="${t.label}" type="checkbox" data-kind="${t.id}" ${state.enabled.includes(t.id)?'checked':''} ${state.role==='admin'?'':'disabled'}>`)).join('')}</div>
  <div class="muted">只有管理员能调整入口，关闭后保留原记录。</div>`
}
function profile(state,returnTo){
  const b=state.baby
  return `<div class="row"><div class="title">宝宝档案</div>${btn(returnTo,'返回')}</div>
  <div class="agebox" id="ages">实际 ${ages(b.birthday,b.earlyDays,state.date).actual}　·　矫正 ${ages(b.birthday,b.earlyDays,state.date).corrected}</div>
  <form id="baby"><fieldset class="panel" ${state.role==='admin'?'':'disabled'}>
    <label>宝宝昵称<input name="name" class="box" maxlength="20" value="${esc(b.name)}" required></label>
    <label>出生日期<input name="birthday" type="date" class="box" max="${state.date}" value="${b.birthday}" required></label>
    <label>提前出生天数（足月填 0）<input name="earlyDays" type="number" class="box" value="${b.earlyDays}" min="0" max="180" required></label>
    <label>照护备忘<textarea class="box" maxlength="300" name="note">${esc(b.note)}</textarea></label>
    ${state.role==='admin'?'<button class="primary">保存档案</button>':'仅管理员可修改'}
  </fieldset></form>`
}
return {home,family,profile,btn}
}
