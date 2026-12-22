const {check,clean,clock,day}=require('./model')
// 每个宝宝各自记录「当前照护人 / 接手时间 / 待确认交接」。交接需指定成员确认，也只接受成员 ID。
function ensure(f,starter,now){
  if(!f.care||typeof f.care!=='object'||Array.isArray(f.care))f.care={}
  const children=Array.isArray(f.children)?f.children:[]
  for(const c of children){
    const s=f.care[c.id]
    if(!s||typeof s!=='object'){
      f.care[c.id]={caregiver:starter||'',since:starter?(now||Date.now()):0,pending:null}
    }else{
      if(typeof s.caregiver!=='string')s.caregiver=''
      if(!Number.isFinite(s.since))s.since=0
      if(s.pending&&typeof s.pending!=='object')s.pending=null
      if(!Array.isArray(s.history))s.history=[]
    }
  }
  return f.care
}
function when(time,now){
  if(!time)return ''
  const d=day(time),t=day(now)
  if(d===t)return '今天 '+clock(time)
  const diff=Math.round((Date.parse(t+'T00:00:00Z')-Date.parse(d+'T00:00:00Z'))/86400000)
  return (diff===1?'昨天':d.slice(5).replace('-','月')+'日')+' '+clock(time)
}
function view(f,childId,uid,now,records,tasks){
  const states=ensure(f)
  const st=states[childId]||{caregiver:'',since:0,pending:null}
  const who=f.members.find(m=>m.id===uid)
  const write=!!who&&who.role!=='viewer'
  const admin=!!who&&who.role==='admin'
  const find=id=>f.members.find(m=>m.id===id)
  const cg=st.caregiver?find(st.caregiver):null
  let p=st.pending&&find(st.pending.from)&&(!st.pending.to||find(st.pending.to))?st.pending:null
  const pending=p?{
    id:p.id||'',from:{id:p.from,name:find(p.from).name},fromId:p.from,
    to:p.to?{id:p.to,name:find(p.to).name}:null,toId:p.to||'',
    at:p.at,atText:when(p.at,now),note:p.note||'',
    canAccept:write&&(p.to?p.to===uid:p.from!==uid),
    canCancel:admin||p.from===uid
  }:null
  const since=st.since||0
  let slip=null
  if(Array.isArray(records)){
    const after=r=>r&&!r.hidden&&(r.time||0)>=since&&(r.time||0)<=now
    const pick=(kinds,n)=>records.filter(r=>after(r)&&kinds.includes(r.kind))
      .sort((a,b)=>(b.time||0)-(a.time||0)).slice(0,n)
      .map(r=>({time:clock(r.time),day:day(r.time),kind:r.kind,by:r.by||'',value:r.value||''}))
    slip={
      sinceText:since?when(since,now):'',
      food:pick(['milk','meal'],8),sleep:pick(['sleep'],6),messages:pick(['message'],6),
      undone:(Array.isArray(tasks)?tasks:[]).filter(t=>t&&!t.done)
        .sort((a,b)=>String(a.date+a.clock).localeCompare(String(b.date+b.clock))).slice(0,8)
        .map(t=>({title:t.title,date:t.date||'',clock:t.clock||'',owner:t.owner||''}))
    }
  }
  return {
    caregiver:cg?{id:cg.id,name:cg.name,role:cg.role}:null,
    since,sinceText:since?when(since,now):'',
    pending,
    canClaim:write&&!st.caregiver&&!pending,
    canStart:write&&!!st.caregiver&&st.caregiver===uid&&!pending,
    canHandoff:write,
    slip
  }
}
function apply(f,uid,cmd,now,who){
  const states=ensure(f)
  const childId=cmd.child||(Array.isArray(f.children)&&f.children[0]&&f.children[0].id)
  const st=states[childId]
  check(st,'请先刷新当前宝宝')
  who=who||f.members.find(m=>m.id===uid)
  check(who,'还没有家庭访问权限')
  check(cmd.version===f.version,'家庭资料已变化，请刷新后再试')
  const action=cmd.action
  if(action==='start'){
    check(who.role!=='viewer','当前为只读成员')
    check(!st.pending,'已有一条待确认的交接，请先完成或取消')
    check(!st.caregiver||st.caregiver===uid,'只有当前照护人可发起交接')
    check(typeof cmd.id==='string'&&/^[a-z0-9-]{8,60}$/.test(cmd.id),'请重试')
    let to=''
    if(cmd.to){
      const target=f.members.find(m=>m.id===cmd.to)
      check(target&&target.role!=='viewer','请选择可接手的家人')
      check(target.id!==uid,'请选择另一位家人')
      to=target.id
    }
    st.pending={id:cmd.id,from:uid,to,at:now,note:clean(cmd.note,80,true)}
  }else if(action==='cancel'){
    check(st.pending,'没有待确认的交接')
    check(who.role==='admin'||st.pending.from===uid,'仅发起人或管理员可取消交接')
    st.pending=null
  }else if(action==='accept'){
    check(who.role!=='viewer','当前为只读成员')
    const p=st.pending
    check(p,'没有待确认的交接')
    if(p.to)check(p.to===uid,'请由被指定的家人确认')
    else check(p.from!==uid,'请由其他家人接手')
    const from=p.from
    st.caregiver=uid;st.since=now;st.pending=null
    st.history=[{from,to:uid,at:p.at,accepted:now,note:p.note||''},...(st.history||[])].slice(0,10)
  }else if(action==='claim'){
    check(who.role!=='viewer','当前为只读成员')
    check(!st.caregiver&&!st.pending,'当前已有照护人或待确认交接')
    st.caregiver=uid;st.since=now
    st.history=[{from:'',to:uid,at:now,accepted:now,note:''},...(st.history||[])].slice(0,10)
  }else check(false,'未知操作')
  f.version++
  return st
}
// 成员被移出或降为只读时清理相关照护状态，避免交接悬空。
function remove(f,targetId){
  const states=ensure(f)
  for(const id of Object.keys(states)){
    const st=states[id]
    if(!st)continue
    if(st.caregiver===targetId){st.caregiver='';st.since=0}
    if(st.pending&&(st.pending.from===targetId||st.pending.to===targetId))st.pending=null
  }
}
module.exports={ensure,view,apply,remove,when}
