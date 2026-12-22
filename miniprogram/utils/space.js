const {check,clean}=require('./model')
const {ages}=require('./age')
function ensure(f){
  if(!f.children){
    f.children=[{id:'first',baby:f.baby,space:{}}]
    f.selected={}
  }
  if(!f.selected||typeof f.selected!=='object')f.selected={}
}
function child(f,id){
  ensure(f)
  return f.children.find(c=>c.id===f.selected[id])||f.children[0]
}
function namespace(f,id,date){
  const c=child(f,id)
  return c.id==='first'?date:c.id+'-'+date
}
function snapshot(f,id,result){
  const c=child(f,id)
  result.baby=c.baby
  result.child=c.id
  result.children=f.children.map(k=>({id:k.id,name:k.baby.name}))
  result.space=c.space
  return result
}
function applyProfile(c,baby){
  if(c.baby.birthday!==baby.birthday||c.baby.earlyDays!==baby.earlyDays){
    if(c.space.food)c.space.food.ready=false
  }
  c.baby=baby
}
function safe(obj,depth=0){
  check(depth<12,'数据层级过多')
  if(obj&&typeof obj==='object'){
    for(const k of Object.keys(obj)){
      check(!['prototype','__proto__','constructor'].includes(k)&&k.length<=150,'数据字段无效')
      safe(obj[k],depth+1)
    }
  }
}
const isObj=v=>!!v&&typeof v==='object'&&!Array.isArray(v)
const isStrArr=v=>Array.isArray(v)&&v.every(x=>typeof x==='string')
const isAsset=(v,type)=>isObj(v)&&v.type===type&&typeof v.ref==='string'&&v.ref.length>0&&v.ref.length<=500&&Number.isSafeInteger(v.size)&&v.size>=0&&v.size<=20*1048576
function validateMedia(v){
  check(Array.isArray(v)&&v.every(m=>isObj(m)&&['video','image'].includes(m.type)&&Number.isSafeInteger(m.size)&&m.size>=0&&m.size<=20*1048576&&typeof m.ref==='string'&&m.ref.length>0&&m.ref.length<=500),'单个文件上限为20MB')
  return v
}
function validateMusic(v){
  check(isObj(v)&&Array.isArray(v.items)&&isStrArr(v.lists)&&isStrArr(v.fav),'无效资料')
  check(v.lists.length<=100&&v.fav.length<=500,'无效资料')
  check(v.items.length<=500,'无效资料')
  for(const item of v.items){
    check(isObj(item)&&typeof item.id==='string'&&item.id&&typeof item.title==='string'&&typeof item.ref==='string'&&item.ref&&item.type==='audio'&&['zh','en'].includes(item.lang)&&isStrArr(item.tags),'无效资料')
    if(item.sample===undefined)check(Number.isSafeInteger(item.size)&&item.size>0&&item.size<=20*1048576,'单个文件上限为20MB')
    if(item.cover!==undefined)check(isAsset(item.cover,'image'),'无效资料')
    if(item.book!==undefined)check(typeof item.book==='string'&&item.book.length<=60,'无效资料')
    if(item.bedtime!==undefined)check(typeof item.bedtime==='boolean','无效资料')
  }
}
function validateCare(v){
  check(isObj(v),'无效资料')
  // done/custom 保存对象；liked/owned/hidden 保存条目 ID 字符串（修复此前字符串数组无法通过校验的问题）。
  for(const k of ['done','custom'])check(Array.isArray(v[k])&&v[k].every(isObj),'无效资料')
  for(const k of ['liked','owned','hidden'])check(isStrArr(v[k]),'无效资料')
  check(isObj(v.notes)&&isObj(v.skills)&&isObj(v.swaps),'无效资料')
  check(Number.isInteger(v.count)&&v.count>=1&&v.count<=5&&['zh','en'].includes(v.lang),'无效资料')
  if(v.stash!==undefined)check(isStrArr(v.stash)&&v.stash.length<=200,'无效资料')
  if(v.off!==undefined)check(isStrArr(v.off)&&v.off.every(x=>['game','book','toy','audio','outdoor'].includes(x)),'无效资料')
  if(v.minutes!==undefined)check([5,10,20].includes(v.minutes),'无效资料')
  for(const note of Object.values(v.notes)){
    check(isObj(note),'无效资料')
    if(note.photo!==undefined)check(isAsset(note.photo,'image'),'无效资料')
    if(note.place!==undefined)check(typeof note.place==='string'&&note.place.length<=40,'无效资料')
    if(note.cleanAt!==undefined)check(typeof note.cleanAt==='string'&&note.cleanAt.length<=10,'无效资料')
  }
  for(const sk of Object.values(v.skills)){
    check(isObj(sk),'无效资料')
    if(sk.state!==undefined)check(['try','mastered'].includes(sk.state),'无效资料')
    if(sk.liked!==undefined)check([0,1,2].includes(sk.liked),'无效资料')
  }
}
function validateTasks(v){
  check(Array.isArray(v)&&v.every(t=>isObj(t)&&typeof t.title==='string'&&t.title.trim()&&t.title.length<=200),'无效资料')
  check(v.length<=300,'无效资料')
  for(const t of v){
    if(t.seen!==undefined)check(isStrArr(t.seen),'无效资料')
    if(t.done!==undefined&&typeof t.done!=='string')check(false,'无效资料')
  }
}
function validateLogs(v){
  check(Array.isArray(v)&&v.length<=300&&v.every(x=>isObj(x)&&typeof x.kind==='string'&&x.kind.length<=20&&typeof x.text==='string'&&x.text.length<=1000),'无效资料')
}
function validatePrefs(v){
  check(isObj(v),'无效资料')
  if(v.large!==undefined)check(typeof v.large==='boolean','无效资料')
  if(v.keepCorrected!==undefined)check(typeof v.keepCorrected==='boolean','无效资料')
  if(v.cap!==undefined)check(Number.isInteger(v.cap)&&v.cap>=1&&v.cap<=500,'无效资料')
  if(v.hide!==undefined)check(isStrArr(v.hide)&&v.hide.length<=100,'无效资料')
}
function validateFood(v){
  check(isObj(v),'无效资料')
  check(typeof v.ready==='boolean'&&Number.isInteger(v.texture)&&v.texture>=0&&v.texture<=2,'无效资料')
  check(isObj(v.tried)&&Object.keys(v.tried).length<=500&&Object.values(v.tried).every(x=>typeof x==='string'&&x.length<=20),'无效资料')
  check(Array.isArray(v.custom)&&v.custom.length<=100&&v.custom.every(x=>isObj(x)&&typeof x.title==='string'&&x.title.length<=40&&Array.isArray(x.parts)&&x.parts.length>0&&x.parts.length<=12&&x.parts.every(y=>typeof y==='string'&&y.length<=10)&&Array.isArray(x.grams)&&x.grams.length===x.parts.length&&x.grams.every(y=>typeof y==='number'&&y>0&&y<10000)),'无效资料')
  check(isStrArr(v.favorites)&&isStrArr(v.locked)&&isStrArr(v.bought)&&isStrArr(v.extra),'无效资料')
  check(isObj(v.plan)&&Object.values(v.plan).every(x=>typeof x==='string'),'无效资料')
  check(isObj(v.stock)&&Array.isArray(v.history)&&v.history.every(isObj),'无效资料')
  check(Number.isInteger(v.mode)&&v.mode>=0&&v.mode<=2&&Number.isInteger(v.count)&&v.count>=1&&v.count<=5,'无效资料')
  check(typeof v.limit==='number'&&v.limit>0&&v.limit<=300&&typeof v.prefer==='string'&&typeof v.avoid==='string','无效资料')
  if(v.deductions!==undefined)check(Array.isArray(v.deductions)&&v.deductions.length<=200&&v.deductions.every(d=>isObj(d)&&typeof d.id==='string'&&typeof d.recipeId==='string'&&Array.isArray(d.items)),'无效资料')
}
// 单项资料上限：家庭文档本身限制 235000 字符，这里提前给出可读提示，避免写到一半失败。
const CAPS={food:150000,care:90000,music:120000,tasks:60000,logs:60000,prefs:8000,media:60000,events:60000,recycle:60000,sleep:120000,firsts:60000,calendar:60000,wishes:80000}
function validateSleep(v){
  check(isObj(v),'无效资料')
  const ok=s=>isObj(s)&&typeof s.id==='string'&&s.id.length<=80&&Number.isFinite(s.start)&&(s.end===undefined||(Number.isFinite(s.end)&&s.end>=s.start))
  if(v.active!==null&&v.active!==undefined)check(ok(v.active)&&v.active.end===undefined&&(v.active.wakes===undefined||Array.isArray(v.active.wakes)),'无效资料')
  check(Array.isArray(v.sessions)&&v.sessions.length<=500&&v.sessions.every(ok),'无效资料')
}
function validateFirsts(v){
  check(Array.isArray(v)&&v.length<=100,'无效资料')
  for(const x of v){
    check(isObj(x)&&typeof x.id==='string'&&x.id.length<=60&&typeof x.title==='string'&&x.title.trim()&&x.title.length<=40&&typeof x.date==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(x.date),'无效资料')
    if(x.note!==undefined)check(typeof x.note==='string'&&x.note.length<=200,'无效资料')
    if(x.media!==undefined)check(isObj(x.media)&&['image','video'].includes(x.media.type)&&isAsset(x.media,x.media.type),'无效资料')
  }
}
function validateWishes(v){
  check(Array.isArray(v)&&v.length<=100,'无效资料')
  for(const w of v){
    check(isObj(w)&&typeof w.id==='string'&&w.id.length<=60&&typeof w.title==='string'&&w.title.trim()&&w.title.length<=40,'无效资料')
    if(w.note!==undefined)check(typeof w.note==='string'&&w.note.length<=120,'无效资料')
    if(w.owners!==undefined)check(isStrArr(w.owners)&&w.owners.length<=6,'无效资料')
    if(w.done!==undefined)check(typeof w.done==='string'&&(w.done===''||/^\d{4}-\d{2}-\d{2}$/.test(w.done)),'无效资料')
    if(w.doneBy!==undefined)check(isStrArr(w.doneBy)&&w.doneBy.length<=6,'无效资料')
    if(w.story!==undefined)check(typeof w.story==='string'&&w.story.length<=300,'无效资料')
    if(w.photo!==undefined)check(isObj(w.photo)&&w.photo.type==='image'&&isAsset(w.photo,'image'),'无效资料')
    if(w.skipped!==undefined)check(typeof w.skipped==='boolean','无效资料')
  }
}
function validateCalendar(v){
  check(isObj(v)&&isObj(v.covers)&&Array.isArray(v.trash)&&v.trash.length<=100,'无效资料')
  for(const [d,a] of Object.entries(v.covers)){
    check(/^\d{4}-\d{2}-\d{2}$/.test(d)&&isObj(a)&&a.type==='image'&&isAsset(a,'image'),'无效资料')
  }
  for(const t of v.trash)check(isObj(t)&&typeof t.date==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(t.date)&&isObj(t.cover)&&t.cover.type==='image'&&isAsset(t.cover,'image'),'无效资料')
}
function validateSpaceValue(key,v,c,f){
  check(JSON.stringify(v).length<=(CAPS[key]||60000),'该项资料较多，请先导出备份并整理')
  if(key==='media'){
    validateMedia(v)
    check(v.filter(m=>m.type==='video').reduce((a,m)=>a+m.size,0)<=((c.space.prefs||{}).cap||500)*1048576,'宝宝视频空间已满')
    const size=f.children.reduce((n,k)=>n+(k===c?v:k.space.media||[]).filter(m=>m.type==='video').reduce((a,m)=>a+m.size,0),0)
    check(size<=500*1048576,'视频空间已满')
  }else if(key==='music')validateMusic(v)
  else if(key==='care')validateCare(v)
  else if(key==='tasks')validateTasks(v)
  else if(key==='logs')validateLogs(v)
  else if(key==='prefs')validatePrefs(v)
  else if(key==='food')validateFood(v)
  else if(key==='sleep')validateSleep(v)
  else if(key==='firsts')validateFirsts(v)
  else if(key==='calendar')validateCalendar(v)
  else if(key==='wishes')validateWishes(v)
}
function change(f,id,cmd,date){
  const who=f.members.find(m=>m.id===id)
  const c=child(f,id)
  check(cmd&&typeof cmd==='object'&&who&&cmd.version===f.version&&cmd.child===c.id,'家庭资料已变化，请刷新')
  if(cmd.op==='selectChild'){
    check(f.children.some(x=>x.id===cmd.target),'未找到宝宝')
    f.selected[id]=cmd.target
  }else if(cmd.op==='newChild'){
    check(who.role==='admin'&&f.children.length<8,'仅管理员可新增，最多八位宝宝')
    check(cmd.baby&&isObj(cmd.baby),'请检查填写内容和长度')
    const {birthday,earlyDays,name}=cmd.baby
    ages(birthday,earlyDays,date)
    const next='kid'+f.children.length
    f.children.push({id:next,baby:{birthday,earlyDays,name:clean(name,20),note:clean(cmd.baby.note,300,true)},space:{}})
    f.selected[id]=next
  }else{
    check(who.role!=='viewer','仅供查看')
    const keys=['food','care','music','events','tasks','media','logs','prefs','recycle','sleep','firsts','calendar','wishes']
    check(keys.includes(cmd.key),'未知资料')
    const v=cmd.value
    check(v&&typeof v==='object','无效资料')
    safe(v)
    if(cmd.key==='prefs')check(who.role==='admin','仅管理员可修改家庭设置')
    if(cmd.key==='food'){
      // 关键进食设置仍仅管理员可改；照护成员可排餐、记餐、登记新限制与扣库存，但不能解除已有疑似过敏/禁用或改进食准备与质地。
      const old=c.space.food||{}
      if(who.role!=='admin'){
        check((v.ready===true)===(old.ready===true),'仅管理员可修改进食准备确认')
        check((v.texture||0)===(old.texture||0),'仅管理员可修改可接受质地')
        check(String(v.avoid||'')===String(old.avoid||''),'仅管理员可修改额外禁用食材')
        const oldTried=old.tried||{},newTried=v.tried||{}
        for(const name of Object.keys(oldTried)){
          if(['疑似过敏','禁用'].includes(oldTried[name])&&newTried[name]!==oldTried[name])check(false,'仅管理员可解除疑似过敏或禁用食材')
        }
      }
    }
    validateSpaceValue(cmd.key,v,c,f)
    c.space[cmd.key]=v
    check(JSON.stringify(f.children).length<235000,'资料较多，请先导出备份并整理')
  }
  f.version++
}
module.exports={child,namespace,snapshot,change,applyProfile}
