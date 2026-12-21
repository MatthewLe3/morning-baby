const store=require('./store'), {types,roles}=require('./model'), {ages}=require('./age')
const app=document.querySelector('#app'),editor=document.querySelector('#editor')
const io=browserIO()
const feature=require('./hub')(io)
const {home,family,profile,btn}=require('./views')({assets,types,roles,ages})
let current='home',state,returnTo='home'
function recalc(){
  const form=document.querySelector('#baby')
  if(!form)return
  const d=new FormData(form)
  try{
    const a=ages(d.get('birthday')||state.baby.birthday,form.elements.earlyDays.valueAsNumber,store.today())
    document.querySelector('#ages').textContent='实际 '+a.actual+'　·　矫正 '+a.corrected
  }catch{document.querySelector('#ages').textContent='请检查日期和提前天数'}
}
async function render(page=current){
  const changed=page!==current
  state=await store.send()
  if(page!==current)window.scrollTo(0,0)
  current=page
  editor.innerHTML=''
  app.classList.toggle('large',!!state.space.prefs?.large)
  if(['eat','play','music','growth'].includes(page)){
    document.querySelector('.pop').hidden=true
    if(changed)app.innerHTML=''
    await feature.open(page,changed)
  }else app.innerHTML=({home,family,profile})[page](state,returnTo)
  document.querySelector('main').classList.add('ready')
  document.querySelectorAll('nav button').forEach(b=>b.classList.toggle('active',b.dataset.act===page))
  recalc()
}
document.addEventListener('input',recalc)
document.addEventListener('change',async e=>{
  const kind=e.target.dataset.kind
  if(kind){await store.send('toggle',{kind,on:e.target.checked});await render()}
})
document.addEventListener('keydown',e=>{
  if(e.key==='Escape')editor.innerHTML=''
  if(e.key==='Enter'&&e.target.classList.contains('hero'))e.target.click()
})
document.addEventListener('click',async e=>{
  const hubAction=e.target.closest('[data-hub]')
  if(hubAction){
    const top=hubAction.closest('.tabs')
    await feature.hit(+hubAction.dataset.hub)
    if(top)window.scrollTo(0,0)
    return
  }
  const el=e.target.closest('[data-act]')
  if(!el)return
  const [action,id]=el.dataset.act.split(':')
  if(action==='close'){editor.innerHTML='';return}
  if(action==='profile'&&current!=='profile')returnTo=current
  if(['profile','home','family','eat','play','music','growth'].includes(action))return render(action)
  if(action==='switch'){io.player().reset();await store.send('switch',{target:id});return render('home')}
  if(action==='undo'&&confirm('撤回这条记录？')){
    const r=state.records[id]
    await store.send('undo',{id:r.id,author:r.author})
    return render()
  }
  if(action==='add'){
    const t=types.find(t=>t.id===id)
    editor.innerHTML=`<div class="shade"><form class="sheet" id="add" data-kind="${id}"><div class="row"><span class="title">记录${t.label}</span>${btn('close','取消')}</div>
    <input class="box" name="value" placeholder="${t.hint}" maxlength="${id==='milk'?4:140}" required>
    <button class="primary">保存记录</button></form></div>`
    editor.querySelector('input').focus()
  }
})
document.addEventListener('submit',async e=>{
  if(e.target.id!=='baby'&&e.target.id!=='add')return
  e.preventDefault()
  const f=e.target,d=Object.fromEntries(new FormData(f))
  const submit=f.querySelector('.primary')
  if(submit.disabled)return
  submit.disabled=true
  try{
    if(f.id==='baby'){await store.saveBaby({...d,earlyDays:Number(d.earlyDays)});return render(returnTo)}
    await store.add(f.dataset.kind,d.value,Date.now().toString(36)+'-demo')
    await render()
  }catch(err){alert(err.message);submit.disabled=false}
})
render().catch(()=>{fallback();return render()}).catch(()=>notice('交互加载失败，请查看下方的静态样例。'))
