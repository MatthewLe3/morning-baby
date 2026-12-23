const store=require('./store'), {types,roles}=require('./model'), {ages}=require('./age'), pageUtil=require('./page')
const app=document.querySelector('#app'), editor=document.querySelector('#editor')
const io=browserIO()
const feature=require('./hub')(io)
const assetSrc=p=>{
 const k=String(p||'').replace(/^\/assets\//,'')
 return assets[k]||assets[k.replace(/\.[a-z0-9]+$/i,'')]||assets[k.split('/').pop()]||''
}
const views=require('./views')({assets,types,roles,ages,describe:pageUtil.describe,asset:assetSrc})
const nav=document.querySelector('#tabbar')
const tabbar=require('./tabbar')
let current='home',state,returnTo='home'
const esc=v=>String(v==null?'':v).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;')
function drawNav(){
 if(!nav)return
 nav.innerHTML=tabbar.TABS.map((t,i)=>{
  if(t.key==='home')return `<button type="button" class="item center" data-nav="${t.key}"><span class="sun dim"><img class="sun-icon" alt="" src="${assetSrc('tab/sun-off.svg')}"></span><span class="label">${t.label}</span></button>`
  return `<button type="button" class="item" data-nav="${t.key}"><span class="indicator"></span><img class="icon" alt="" src="${assetSrc('tab/'+t.key+'.svg')}"><span class="label">${t.label}</span></button>`
 }).join('')
}
function paintNav(active){
 if(!nav)return
 nav.querySelectorAll('[data-nav]').forEach(b=>{
  const key=b.dataset.nav,on=key===active
  b.classList.toggle('on',on)
  if(key==='home'){const s=b.querySelector('.sun');s.className='sun '+(on?'live':'dim');b.querySelector('img').src=assetSrc('tab/'+(on?'sun-on':'sun-off')+'.svg')}
  else b.querySelector('img').src=assetSrc('tab/'+key+(on?'-on':'')+'.svg')
 })
 const out=nav.querySelector('[data-nav="'+active+'"]')
 if(out&&active==='home')out.setAttribute('aria-label','今天，回到首页')
}
function acts(list,small){
 if(!Array.isArray(list)||!list.length)return ''
 return `<div class="actions">${list.filter(Boolean).map(a=>`<button type="button" class="act ${small?'small':''} ${a.active?'on':''} ${esc(a.kind||'')}" data-hub="${a.id}">${esc(a.label)}</button>`).join('')}</div>`
}
function renderLines(lines,large){
 return lines.map((r,i)=>{
   const style=r.style||r.type||'card'
   if(style==='page-head')return `<div class="page-head"><div class="page-title">${esc(r.title)}</div></div>`
   if(style==='recipe-tools')return `<div class="cook-tools">
    <div class="cook-line"><span class="cook-count">${esc(r.title)}</span>${r.create?'<button class="cook-new" data-hub="'+r.create.id+'">＋ 自建菜谱</button>':''}</div>
    <div class="cook-search"><button class="cook-search-button" data-hub="${r.find.id}"><span class="cook-glass"></span><span class="grow">${esc(r.body)}</span></button>${r.clear?'<button class="cook-clear" data-hub="'+r.clear.id+'">清除</button>':''}</div>
    <div class="cook-filters">${r.filters.map(a=>`<button class="cook-filter ${a.active?'on':''}" data-hub="${a.id}">${esc(a.label)}</button>`).join('')}</div></div>`
   if(style==='recipe')return `<div class="cook-row">
    <button class="cook-detail" data-hub="${r.view.id}"><div class="cook-name">${esc(r.title)} <span class="cook-next">›</span></div>
    <div class="cook-meta">${esc(r.minutes)} 分钟 · ${esc(r.body)}</div>${r.why?'<div class="cook-warn">'+esc(r.why)+'</div>':''}</button>
    ${r.favorite?`<button class="cook-heart" data-hub="${r.favorite.id}" aria-label="${esc(r.favorite.label)}"><img class="heart-icon" alt="" src="${assetSrc(r.star?'heart-on.svg':'heart.svg')}"></button>`:''}
    <button class="${r.add?'cook-add':r.review?'cook-add review':'cook-view'}" data-hub="${(r.add||r.review||r.view).id}">${esc((r.add||r.review||r.view).label)}</button></div>`
   if(style==='tabs'||style==='tabs sub')return `<div class="tabs-row ${style==='tabs sub'?'sub':''}"><div class="tabs-inner">${r.actions.map(a=>`<button type="button" class="tab-item ${a.active?'on':''}" data-hub="${a.id}" data-tabs="1">${esc(a.label)}</button>`).join('')}</div></div>`
   if(style==='weekbar')return `<div class="week-card"><div class="week-head"><div class="week-range">${esc(r.title)}</div><div class="week-nav">${r.actions.map(a=>`<button type="button" class="act small ${a.active?'on':''}" data-hub="${a.id}">${esc(a.label)}</button>`).join('')}</div></div>${r.body?`<div class="week-sub">${esc(r.body)}</div>`:''}<div class="week-scroll"><div class="week-days">${r.days.map(d=>`<button type="button" class="week-day ${d.active?'on':''}" data-hub="${d.act.id}" data-tabs="1"><span class="wd">${esc(d.week)}</span><span class="wn">${esc(d.num)}</span>${d.isToday?'<span class="today-dot"></span>':''}</button>`).join('')}</div></div></div>`
   if(style==='nextmeal')return `<div class="nextmeal-card"><div class="nm-text"><div class="nm-badge">${esc(r.badge)}</div><div class="nm-title">${esc(r.title)}</div>${r.locked?'<div class="nm-sub">已锁定</div>':''}<div class="nm-actions">${r.actions.map((a,j)=>`<button type="button" class="act ${j===0?'on':''}" data-hub="${a.id}">${esc(a.label)}</button>`).join('')}</div></div><img class="nm-art" alt="" src="${assetSrc(r.art)}"></div>`
   if(style==='meal')return `<div class="meal-row ${r.warn?'warn':''} ${r.status==='下一餐'?'current':''}"><div class="meal-time">${esc(r.time)}</div><div class="meal-rail"><div class="meal-dot ${r.status==='已记录'?'done':r.status==='下一餐'?'next':''}"></div></div><div class="meal-main"><div class="meal-line" data-hub="${r.expand.id}"><div class="meal-title">${esc(r.slot)} · ${esc(r.name)}${r.locked?'（锁）':''}</div><div class="meal-status ${r.status==='已记录'?'done':r.status==='下一餐'?'next':r.warn?'warn':''}">${esc(r.status)}</div></div>${r.open||r.warn?`<div class="meal-sub">${esc(r.body)}</div>`:''}${r.open?acts(r.actions):''}</div></div>`
   if(style==='theme')return `<div class="theme-card"><img class="theme-art" alt="" src="${assetSrc(r.art)}"><div class="theme-text"><div class="theme-badge">${esc(r.badge)}</div><div class="theme-title">${esc(r.title)}</div><div class="theme-body">${esc(r.body)}</div>${r.steps?`<div class="theme-steps">${esc(r.steps)}</div>`:''}<div class="theme-actions">${r.actions.map((a,j)=>`<button type="button" class="act ${(a.active||j===0)?'on':''}" data-hub="${a.id}">${esc(a.label)}</button>`).join('')}</div></div></div>`
   if(style==='theme-item')return `<div class="theme-item"><img class="topic-symbol ${esc(r.kind)}" alt="" src="${assetSrc('topic-'+r.kind+'.svg')}"><div class="ti-main"><div class="ti-title">${esc(r.prefix)}${esc(r.title)}</div><div class="ti-sub">${esc(['book','audio'].includes(r.kind)?r.caption:r.body)}</div></div>${r.actions.map(a=>`<button class="ti-act" aria-label="${esc(a.label)}" data-hub="${a.id}">›</button>`).join('')}</div>`
   if(style==='duration')return `<div class="duration-card"><div class="sec-title">${esc(r.title)}</div><div class="duration-opts">${r.actions.map(a=>`<button type="button" class="dur-pill ${a.active?'on':''}" data-hub="${a.id}">${esc(a.label)}</button>`).join('')}</div></div>`
   if(style==='player'){
     const cover=r.media&&r.media.type==='image'?`<img class="cover-img" data-media="${i}" alt="">`:`<img class="cover-img" alt="" src="${assetSrc(r.defaultCover||'za005-moon.svg')}">`
     const ctrl=r.active?`<div class="player-controls"><button type="button" class="p-side" data-hub="${r.modeAct.id}">${esc(r.compactMode)}</button><button type="button" class="p-btn" data-hub="${r.prevAct.id}"><img alt="上一首" src="${assetSrc('player/prev.svg')}"></button><button type="button" class="p-play" data-hub="${r.playAct.id}"><img alt="${r.playing?'暂停':'播放'}" src="${assetSrc('player/'+(r.playing?'pause':'play')+'.svg')}"></button><button type="button" class="p-btn" data-hub="${r.nextAct.id}"><img alt="下一首" src="${assetSrc('player/next.svg')}"></button><button type="button" class="p-side" data-hub="${r.timerAct.id}">${esc(r.timerLabel==='未开启'?'定时':r.timerLabel)}</button></div>`:''
     const prog=r.active?`<div class="player-progress"><input type="range" min="0" max="${r.length}" value="${r.position}" style="--played:${100*r.position/r.length}%" data-seek="${i}" aria-label="播放进度"><div class="times"><span>${esc(r.displayTime)}</span><span>${esc(r.total.padStart(5,'0'))}</span></div></div>`:''
     return `<div class="player-card"><div class="cover-wrap">${cover}</div><div class="player-title">${esc(r.title)}</div><div class="player-sub">${esc(r.subtitle)}</div>${prog}${ctrl}</div>`
   }
   if(style==='idle')return `<div class="idle-player">${r.body?'<div class="muted">'+esc(r.body)+'</div>':''}${acts(r.actions)}</div>`
   if(style==='queue')return `<div class="queue-row"><span class="q-num">${esc(r.num)}</span><button class="grow q-play" data-hub="${r.actions[0].id}"><span class="q-title">${esc(r.title)}</span>${r.expanded?'<span class="q-sub">'+esc(r.sub)+'</span>':''}</button><span class="queue-time">${esc(r.time)}</span><button class="queue-more" data-hub="${r.details.id}" aria-label="更多">···</button></div>`
   if(style==='track')return `<div class="track-row"><div class="track-cover"><img ${r.media&&r.media.type==='image'?`data-media="${i}" alt=""`:`src="${assetSrc('za005-moon.svg')}" alt=""`}></div><div class="track-main"><div class="track-title">${esc(r.title)}</div><div class="track-sub">${esc(r.body)}</div>${acts(r.actions,true)}</div></div>`
   if(style==='notice')return `<div class="notice ${r.tone==='warn'?'warn':''}"><div class="notice-title">${esc(r.title)}</div>${r.body?`<div class="notice-body">${esc(r.body)}</div>`:''}${acts(r.actions)}</div>`
   if(style==='empty')return `<div class="empty-state"><div class="empty-title">${esc(r.title)}</div>${r.body?`<div class="empty-body">${esc(r.body)}</div>`:''}${r.actions.length?`<div class="empty-actions">${r.actions.map(a=>`<button type="button" class="act ${a.active?'on':''}" data-hub="${a.id}">${esc(a.label)}</button>`).join('')}</div>`:''}</div>`
   if(style==='sectionhead'||style==='heading')return `<div class="section-head"><div class="grow"><div class="sec-title">${esc(r.title)}</div>${r.body?`<div class="sec-sub">${esc(r.body)}</div>`:''}</div>${r.actions.length?`<div class="sec-actions">${r.actions.map(a=>`<button type="button" class="act small ${a.active?'on':''}" data-hub="${a.id}">${esc(a.label)}</button>`).join('')}</div>`:''}</div>`
   if(style==='toolbar')return `<div class="toolbar"><div class="toolbar-main">${r.title?`<div class="toolbar-title">${esc(r.title)}</div>`:''}${r.body?`<div class="toolbar-body">${esc(r.body)}</div>`:''}</div>${acts(r.actions,true)}</div>`
   if(style==='note'||style==='detail')return `<div class="text-block ${style}">${r.title?`<div class="text-title">${esc(r.title)}</div>`:''}${r.body?`<div class="text-body">${esc(r.body)}</div>`:''}${acts(r.actions)}</div>`
   return `<div class="list-row ${esc(r.style||'')}"><div class="grow">${r.title?`<div class="row-title">${esc(r.title)}</div>`:''}${r.body?`<div class="row-body">${esc(r.body)}</div>`:''}${acts(r.actions)}</div></div>`
 }).join('')
}
function hydrateMedia(lines){
 for(const img of app.querySelectorAll('[data-media]')){
   const i=+img.dataset.media
   const media=lines[i]&&lines[i].media
   if(media&&media.type==='image')io.url(media).then(src=>img.src=src).catch(()=>{img.src=assetSrc('za005-moon.svg')})
 }
 for(const inp of app.querySelectorAll('[data-seek]')){
   inp.oninput=()=>{const i=+inp.dataset.seek;io.player().seek(+inp.value);const st=io.player().status();const pct=st.duration?Math.round(st.progress/st.duration*100):0;inp.style.setProperty('--pct',pct+'%')}
 }
}
async function render(page=current,group){
 const changed=page!==current||group
 state=await store.send()
 if(page!==current&&!group)window.scrollTo(0,0)
 current=page
 editor.innerHTML=''
 const large=state&&state.me?require('./ui').largeFor(state.me,state.space?.prefs||{}):!!state?.space?.prefs?.large
 if(['eat','play','music','growth'].includes(page)){
  document.querySelector('main').classList.toggle('large',false)
  app.className='wrap feat'+(current==='growth'?'':' root-page')+(large?' big':'')
  await feature.open(page,changed||!!group,group?{group}:undefined)
 }else{
  document.querySelector('main').classList.toggle('large',large)
  app.className='wrap '+(page==='home'?'home':page==='family'?'family':page==='members'?'members':'profile')+(large?' big':'')
  app.innerHTML=page==='home'?views.home(state):page==='family'?views.family(state):page==='members'?views.members(state):views.profile(state,returnTo)
  if(!document.querySelector('#app .page'))document.documentElement.classList.toggle('big',large)
 }
 document.querySelector('main').classList.add('ready')
 paintNav(['home','eat','play','music','family'].includes(page)?page:'')
 app.classList.toggle('big',!!large)
}
function authGuard(){if(!state||state.status!=='ready')return false;return true}
function renderMoreSheet(){
 if(!authGuard()||state.role==='viewer')return
 editor.innerHTML='<div class="shade" data-close-shade><div class="sheet-wrap">'+views.moreSheet(pageUtil.describe(state))+'</div></div>'
 const d=state
 editor.querySelectorAll('[data-close]').forEach(el=>el.onclick=()=>{editor.innerHTML=''})
 editor.querySelector('[data-close-shade]').addEventListener('click',e=>{if(e.target.matches('[data-close-shade]'))editor.innerHTML=''})
 editor.querySelectorAll('[data-more]').forEach(el=>el.onclick=()=>{
  const key=el.dataset.more
  editor.innerHTML=''
  if(key.startsWith('type:'))openAdd(key.slice(5))
  else if(key==='settings')render('growth','display')
  else if(key==='first')render('growth','records')
 })
}
function openAdd(kind){
 const t=types.find(x=>x.id===kind);if(!t)return
 const now=Date.now(),{day,clock}=require('./model')
 const field=kind==='milk'?'<input class="record-field milk-field" inputmode="numeric" maxlength="4" name="value" required placeholder="'+esc(t.hint)+'">':'<textarea class="record-field" name="value" required maxlength="140" placeholder="'+esc(t.hint)+'"></textarea>'
 editor.innerHTML=`<div class="shade record-shade" data-close-shade><form id="add" class="sheet-wrap record-panel" data-kind="${kind}">
  <div class="record-head"><button type="button" class="record-cancel" data-close>取消</button><span class="record-title">记录${kind==='play'?'陪伴':t.label}</span><button class="record-save">保存</button></div>
  <div class="record-body">${field}<div class="record-when">
   <input class="record-pick" aria-label="发生日期" type="date" name="date" value="${day(now)}" max="${day(now)}" required>
   <input class="record-pick" aria-label="发生时间" type="time" name="time" value="${clock(now)}" required>
  </div></div></form></div>`
 editor.querySelector('.record-field').onkeydown=e=>{if(e.key==='Enter'&&!e.shiftKey&&!e.isComposing){e.preventDefault();e.target.form.requestSubmit()}}
 editor.querySelector('[data-close]').onclick=()=>{editor.innerHTML=''}
 editor.querySelector('[data-close-shade]').addEventListener('click',e=>{if(e.target.matches('[data-close-shade]'))editor.innerHTML=''})
 editor.querySelector('#add [name=value]').focus()
}
function openSimpleSheet(html){
 editor.innerHTML='<div class="shade" data-close-shade><div class="sheet-wrap">'+html+'</div></div>'
 editor.querySelectorAll('[data-close]').forEach(el=>el.onclick=()=>{editor.innerHTML=''})
 editor.querySelector('[data-close-shade]').addEventListener('click',e=>{if(e.target.matches('[data-close-shade]'))editor.innerHTML=''})
}
document.addEventListener('click',async e=>{
 const hubEl=e.target.closest('[data-hub]')
 if(hubEl){
  const top=hubEl.closest('.tabs-row,.week-days,.cook-detail,.cook-view')
  await feature.hit(+hubEl.dataset.hub)
  if(top)window.scrollTo(0,0)
  return
 }
 const navBtn=e.target.closest('[data-nav]')
 if(navBtn){if(navBtn.dataset.nav===current&&navBtn.dataset.nav==='home'){window.scrollTo(0,0);return}return render(navBtn.dataset.nav)}
 const el=e.target.closest('[data-act]')
 if(el){
  const [action,id]=el.dataset.act.split(':')
  if(action==='close'){editor.innerHTML='';return}
  if(action==='profile'&&current!=='profile')returnTo=current
  if(action==='more'){renderMoreSheet();return}
  if(action==='add'){openAdd(id);return}
  if(action==='profile'||action==='family'||action==='home'||action==='members')return render(action)
  if(action==='group'){return render('growth',id)}
  if(action==='growth'){return render('growth','records')}
  if(action==='switch'){io.player().reset();await store.send('switch',{target:id});return render('home')}
  if(action==='child'){try{await store.send('selectChild',{target:id});return render('family')}catch(err){return}}
  if(action==='sleep'){
   try{
    const sleep=require('./sleep'),me=state.me,who={id:me,name:state.name,role:state.role}
    const cur=state.space.sleep||sleep.fresh(),v=JSON.parse(JSON.stringify(cur));sleep.ensure(v)
    if(v.active)sleep.wake(v,who,Date.now());else sleep.start(v,who,Date.now())
    await store.send('saveSpace',{key:'sleep',value:v})
    return render('home')
   }catch(err){return}
  }
  if(action==='undo'&&confirm('撤回这条记录？')){
   const r=pageUtil.describe(state).timeline[+id]
   if(r){await store.send('undo',{id:r.id,author:r.author});await render()}
   return
  }
  if(action==='tasks'){openSimpleSheet(`<div class="sheet"><div class="handle"></div><div class="sheet-head"><span class="sheet-title">全部安排</span><span class="link" data-close>关闭</span></div>${pageUtil.describe(state).upcoming.map(t=>`<div class="task-row"><span class="task-when">${esc(t.when)}</span><div class="grow"><span class="em">${esc(t.title)}</span><div class="muted">${esc(t.owner)}</div></div></div>`).join('')||'<div class="muted">暂无待办安排</div>'}</div>`);return}
  if(action==='timeline'){
   const d=pageUtil.describe(state)
   openSimpleSheet(`<div class="sheet"><div class="sheet-head"><span class="sheet-title">${esc(d.dateLabel)}</span><button data-close>关闭</button></div>${d.timeline.map((r,i)=>`<div class="tl-row"><span class="tl-time">${esc(r.stamp)}</span><div class="grow">${esc(r.label)} · ${esc(r.value)}<div class="muted">${esc(r.by)}</div></div>${r.canUndo?'<button class="tl-act" data-act="undo:'+i+'">撤回</button>':''}</div>`).join('')||'今天还没有记录'}</div>`)
   return
  }
  if(action==='sleepmenu')return render('growth','records')
  if(action==='handoff')return
 }
})
document.addEventListener('submit',async e=>{
 if(e.target.id!=='baby'&&e.target.id!=='add')return
 e.preventDefault()
 const f=e.target,d=Object.fromEntries(new FormData(f))
 const submit=f.querySelector('.primary,.record-save')
 if(submit.disabled)return
 submit.disabled=true
 try{
  if(f.id==='baby'){await store.saveBaby({...d,earlyDays:Number(d.earlyDays)});editor.innerHTML='';return render(returnTo)}
  const kind=f.dataset.kind
  const at=require('./records').timeOf(d.date,d.time)
  const result=await require('./sync').record(io,store.send,{uid:state.me,child:state.child},'add',{kind,value:d.value,at,id:Date.now().toString(36)+'-demo'})
  if(!result.ok){submit.disabled=false;io.toast(result.message);return}
  editor.innerHTML=''
  await render()
  io.toast('已保存记录')
 }catch(err){alert(err.message);submit.disabled=false}
})
function browserIO(){
 const cache=new Map()
 const audio=new Audio()
 let player=null,toastTimer
 const dl=document.createElement('div');dl.className='pop';document.body.appendChild(dl);dl.hidden=true
 const dialog=document.createElement('dialog');document.body.appendChild(dialog)
 function toast(text){dl.textContent=text;dl.hidden=false;clearTimeout(toastTimer);toastTimer=setTimeout(()=>{dl.hidden=true},3600)}
 function ask(title,fields){
   return new Promise(resolve=>{
     dialog.innerHTML='<form method="dialog"><h2>'+esc(title)+'</h2>'+fields.map(([key,label,value,type])=>{
       const content=esc(value)
       const field=Array.isArray(type)?'<select name="'+key+'">'+type.map(v=>'<option '+(v===value?'selected':'')+'>'+esc(v)+'</option>').join('')+'</select>':
         type==='textarea'?'<textarea name="'+key+'" maxlength="500">'+content+'</textarea>':
         '<input maxlength="140" type="'+(type==='decimal'?'number':type||'text')+'" step="any" name="'+key+'" value="'+content+'">'
       return '<label>'+esc(label)+field+'</label>'
     }).join('')+'<footer><button type="button">取消</button><button class="solid">确定</button></footer></form>'
     dialog.querySelector('button').onclick=()=>{dialog.onclose=null;dialog.close();resolve(null)}
     dialog.querySelector('form').onsubmit=e=>{e.preventDefault();const values=Object.fromEntries(new FormData(e.target));for(const k in values)values[k]=values[k].trim();dialog.onclose=null;dialog.close();resolve(values)}
     dialog.onclose=()=>resolve(null)
     dialog.showModal()
   })
 }
 function pick(type){
   return new Promise(resolve=>{
     const el=document.createElement('input');el.type='file';el.accept=type==='backup'?'.json':type+'/*'
     el.onchange=()=>{const data=el.files[0];if(!data)return resolve(null);if(type!=='backup'&&!data.type.startsWith(type+'/')){toast('请选择对应格式的文件');return resolve(null)}resolve({data,name:data.name,size:data.size,type})}
     el.oncancel=()=>resolve(null);el.click()
   })
 }
 function file(key,value){
   return new Promise((resolve,reject)=>{
     const req=indexedDB.open('morning-media-preview',1);req.onupgradeneeded=()=>req.result.createObjectStore('data');req.onerror=()=>reject(Error('浏览器无法打开本地媒体库'))
     req.onsuccess=()=>{const db=req.result;const tx=db.transaction('data',value?'readwrite':'readonly');const store=tx.objectStore('data');const op=value?store.put(value,key):store.get(key);tx.oncomplete=()=>{db.close();resolve(op.result)};tx.onabort=()=>{db.close();reject(Error('媒体读取或保存失败'))}}
   })
 }
 async function url(asset){
   const track=require('./publicAudio').find(asset)
   if(track)return assets[track.file]
   if(!cache.has(asset.ref)){
     const blob=[0,1].includes(asset.sample)?new Blob([require('./melody').wav(asset.sample)],{type:'audio/wav'}):await file(asset.ref)
     if(!blob)throw Error('此设备找不到媒体原件')
     cache.set(asset.ref,URL.createObjectURL(blob))
   }
   return cache.get(asset.ref)
 }
 function download(name,blob){const a=document.createElement('a');a.download=name;a.href=URL.createObjectURL(blob);a.click();setTimeout(()=>URL.revokeObjectURL(a.href),60000)}
 return {
  toast,ask,pick,confirm:async text=>confirm(text),
  persist:async f=>{const ref=Date.now().toString(36)+Math.random().toString(36).slice(2);await file(ref,new Blob([await f.data.arrayBuffer()],{type:f.type||'application/octet-stream'}));return {ref,type:f.type,size:f.size}},
  url,show:async()=>{},record:async()=>{toast('离线演示仅支持导入文件');return null},
  backup(){download('早安呀-演示备份.json',new Blob([require('./backup').backup(wx)],{type:'application/json'}))},
  restore:async()=>{},
  report:async()=>{},
  recall:k=>wx.getStorageSync(k),remember:(k,v)=>wx.setStorageSync(k,v),
  audio:()=>({load(src,t){audio.src=src;audio.currentTime=t},play:()=>audio.play().catch(()=>{}),pause:()=>audio.pause(),seek:t=>audio.currentTime=t,listen(fn){audio.ontimeupdate=()=>fn.time(audio.currentTime,audio.duration);audio.onended=fn.end;audio.onpause=fn.pause;audio.onplay=fn.play;audio.onerror=fn.error}}),
  player(){if(!player){player=require('./player')(io);player.attach(()=>setTimeout(()=>{if(current==='music')feature.refresh()},0))}return player},
  display(lines,large){
   const wasLibrary=!!app.querySelector('.cook-tools')
   app.className='wrap feat'+(current==='growth'?'':' root-page')+(large?' big':'')
   app.innerHTML=renderLines(lines,large)
   if(wasLibrary!==!!app.querySelector('.cook-tools'))window.scrollTo(0,0)
   hydrateMedia(lines)
  },
  exportFile:async()=>({ok:true,local:true,saved:true}),
  readText:async()=>'',
  async judge(message){
   const result=await ask(message,[['choice','如何记录','同一次',['同一次','另一次']]])
   return result?(result.choice==='同一次'?'same':'separate'):''
  },
  async chooseValue(existing,current){
   const result=await ask('两次奶量不同',[['choice','以哪次为准','已有 '+existing,['已有 '+existing,'本次 '+current]]])
   return result?(result.choice.startsWith('已有')?'match':'new'):''
  }
 }
}
drawNav()
render().catch(err=>{console.error(err);document.querySelector('main').classList.add('ready');app.innerHTML='<div class="alert">离线演示加载失败：'+esc(err&&err.message||err)+'</div>'})
