const { ages } = require('./age')
const roles = {admin:'管理员', carer:'照护成员', viewer:'只读成员'}
const types = [
  ['milk','喝奶','奶量（毫升）','#FFE5C8'],
  ['meal','辅食','吃了什么、吃了多少','#FCE0D5'],
  ['sleep','睡眠','睡了多久，睡得怎么样','#E4E6FA'],
  ['diaper','排便','状态和次数','#FAEDC4'],
  ['play','活动','一起玩了什么','#DDEDD9'],
  ['message','留言','给下一位家人的提醒','#F5DFE6']
].map(([id,label,hint,color])=>({id,label,hint,color}))
function day(time=Date.now()) {return new Date(time+28800000).toISOString().slice(0,10)}
function clock(time) {return new Date(time+28800000).toISOString().slice(11,16)}
function check(ok,msg) {
  if (!ok) {
    const error = new Error(msg)
    // 业务校验错误可原样提示；未标记的异常由云函数统一脱敏。
    error.expose = true
    throw error
  }
}
function clean(v,max,optional=false) {
  if(v==null&&optional)return ''
  check(typeof v==='string','请检查填写内容和长度')
  const text=v.trim()
  check(text.length<=max&&(optional||text),'请检查填写内容和长度')
  return text
}
function create(id,name) {
  return {baby:{name:'小宝',birthday:'',earlyDays:0,note:''},version:0,
    members:[{id,name:clean(name,12),role:'admin'}], enabled:types.map(t=>t.id)}
}
function member(f,id) {
  const m=f.members.find(m=>m.id===id)
  check(m,'还没有家庭访问权限')
  return m
}
function update(f,records,uid,cmd,now=Date.now()) {
  const who=member(f,uid)
  const admin=who.role==='admin'
  check(admin||who.role==='carer'||['baby','toggle'].includes(cmd.op),'当前为只读成员')
  if (cmd.op==='add') {
    check(typeof cmd.id==='string'&&/^[a-z0-9-]{8,60}$/.test(cmd.id),'请重试')
    if(records.some(r=>r.id===cmd.id&&r.author===uid))return
    check(types.some(t=>t.id===cmd.kind)&&f.enabled.includes(cmd.kind),'这类记录已关闭')
    let value=clean(cmd.value,140)
    if(cmd.kind==='milk'){
      check(/^[1-9]\d{0,3}$/.test(value),'请填写正整数奶量')
      value+=' ml'
    }
    check(records.length<300,'当天记录已满')
    records.unshift({id:cmd.id,author:uid,by:who.name,kind:cmd.kind,value,time:now})
    return
  }
  if (cmd.op==='undo') {
    check(typeof cmd.id==='string','请重试')
    const r=records.find(x=>x.id===cmd.id&&(cmd.author?x.author===cmd.author:admin))
    check(r&&(admin||r.author===uid),'只能撤回自己的记录')
    r.hidden=true
    return
  }
  check(admin||['baby','toggle'].includes(cmd.op),'仅管理员可操作')
  check(cmd.version===f.version,'家庭信息有更新，请刷新后再试')
  if(cmd.op==='baby'){
    check(cmd.baby&&typeof cmd.baby==='object'&&!Array.isArray(cmd.baby),'请检查填写内容和长度')
    const {name,birthday,earlyDays,note}=cmd.baby
    ages(birthday,earlyDays,day(now))
    f.baby={name:clean(name,20),birthday,earlyDays,note:clean(note,300,true)}
  }else if(cmd.op==='toggle'){
    check(typeof cmd.on==='boolean','参数无效')
    check(types.some(t=>t.id===cmd.kind),'找不到该入口')
    f.enabled=f.enabled.filter(k=>k!==cmd.kind)
    if(cmd.on) f.enabled.push(cmd.kind)
  }else if(cmd.op==='manage'){
    check(typeof cmd.target==='string'&&cmd.target,'角色无效')
    const target=member(f,cmd.target)
    check(target.role!=='admin'&&['carer','viewer','remove'].includes(cmd.role),'角色无效')
    if(cmd.role==='remove') f.members=f.members.filter(m=>m!==target)
    else target.role=cmd.role
  }else check(false,'未知操作')
  f.version++
}
function view(f,records,id,now=Date.now(),date=day(now)){
  const me=member(f,id)
  const visible=records.filter(r=>!r.hidden)
  // 同一实际时刻由发生时间决定先后；无发生时间字段的旧记录沿用创建时间。
  const ordered=visible.map((r,i)=>({r,i})).sort((a,b)=>((b.r.time||0)-(a.r.time||0))||(a.i-b.i)).map(x=>x.r)
  const suspected=require('./records').suspects(ordered)
  return {status:'ready',me:id,role:me.role,name:me.name,baby:f.baby,version:f.version,
    members:f.members,enabled:f.enabled,date,
    records:ordered.map(r=>{
      const edits=Array.isArray(r.edits)?r.edits:[]
      const last=edits[edits.length-1]
      return {...r,stamp:clock(r.time),day:date,
        history:edits,editCount:edits.length,
        editedBy:last?last.byName:'',editedAt:last?clock(last.at):'',
        suspected:suspected.has(r.id),
        canUndo:me.role==='admin'||id===r.author,
        canEdit:me.role==='admin'||id===r.author}
    })}
}
module.exports={types,roles,day,clock,create,member,update,view,clean,check}
