const {check,clean}=require('./model')
const {ages}=require('./age')
function ensure(f){
  if(!f.children){
    f.children=[{id:'first',baby:f.baby,space:{}}]
    f.selected={}
  }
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
function change(f,id,cmd,date){
  const who=f.members.find(m=>m.id===id)
  const c=child(f,id)
  check(who&&cmd.version===f.version&&cmd.child===c.id,'家庭资料已变化，请刷新')
  if(cmd.op==='selectChild'){
    check(f.children.some(x=>x.id===cmd.target),'未找到宝宝')
    f.selected[id]=cmd.target
  }else if(cmd.op==='newChild'){
    check(who.role==='admin'&&f.children.length<8,'仅管理员可新增，最多八位宝宝')
    const {birthday,earlyDays,name}=cmd.baby
    ages(birthday,earlyDays,date)
    const next='kid'+f.children.length
    f.children.push({id:next,baby:{birthday,earlyDays,name:clean(name,20),note:''},space:{}})
    f.selected[id]=next
  }else{
    check(who.role!=='viewer','仅供查看')
    const keys=['food','care','music','events','tasks','media','logs','prefs','recycle']
    check(keys.includes(cmd.key),'未知资料')
    const v=cmd.value
    check(v&&typeof v==='object','无效资料')
    safe(v)
    if(cmd.key==='prefs'||cmd.key==='food')check(who.role==='admin','仅管理员可修改家庭设置或食谱')
    if(cmd.key==='media'){
      check(Array.isArray(v)&&v.every(m=>['video','image'].includes(m.type)&&Number.isSafeInteger(m.size)&&m.size>=0&&m.size<=20*1048576),'单个文件上限为20MB')
      check(v.filter(m=>m.type==='video').reduce((a,m)=>a+m.size,0)<=((c.space.prefs||{}).cap||500)*1048576,'宝宝视频空间已满')
      const size=f.children.reduce((n,k)=>n+(k===c?v:k.space.media||[]).filter(m=>m.type==='video').reduce((a,m)=>a+m.size,0),0)
      check(size<=500*1048576,'视频空间已满')
    }
    c.space[cmd.key]=v
    check(JSON.stringify(f.children).length<235000,'资料较多，请先导出备份并整理')
  }
  f.version++
}
module.exports={child,namespace,snapshot,change,applyProfile}
