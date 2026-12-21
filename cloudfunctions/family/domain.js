const {randomBytes}=require('crypto')
const model=require('./model')
const {check,clean,day}=model
const key=()=>randomBytes(12).toString('hex')

// All reads and writes in one operation use the same CloudBase transaction.
async function run(io,uid,cmd,now=Date.now()){
  check(!!uid,'请用微信打开')
  const get=(table,id)=>io.get('morning_'+table,id)
  const put=(table,id,data)=>io.put('morning_'+table,id,data)
  const op=cmd.op
  let u=await get('users',uid)
  if(!u||!u.family){
    if(op==='read')return {status:'new'}
    const name=clean(cmd.name,12)
    const id=key()
    if(op==='create'){
      const family=key()
      const f=model.create(id,name)
      f.pending=[]
      f.accounts={[id]:uid}
      await put('families',family,f)
      await put('users',uid,{family,id})
      return model.view(f,[],id,now)
    }
    check(op==='join'&&typeof cmd.code==='string'&&/^[A-F0-9]{16}$/.test(cmd.code),'请检查邀请码')
    const invite=await get('invites',cmd.code)
    check(invite&&!invite.used&&invite.expires>now,'邀请码无效或已过期')
    const family=invite.family
    const f=await get('families',family)
    check(f&&f.pending.length+f.members.length<16,'家庭人数已满')
    f.pending.push({id,name})
    f.accounts[id]=uid
    f.version++
    await put('users',uid,{family,id})
    await put('families',family,f)
    await put('invites',cmd.code,{used:true})
    return {status:'pending'}
  }
  const f=await get('families',u.family)
  check(f&&f.accounts[u.id]===uid,'请重新加入家庭')
  if(f.pending.some(p=>p.id===u.id)){
    if(op==='cancel'){
      f.pending=f.pending.filter(p=>p.id!==u.id)
      delete f.accounts[u.id]
      f.version++
      await put('families',u.family,f)
      await put('users',uid,{family:null})
      return {status:'new'}
    }
    check(op==='read','请等待管理员批准')
    return {status:'pending'}
  }
  const who=model.member(f,u.id)
  const admin=who.role==='admin'
  const daily=u.family+'-'+day(now)
  const records=(await get('days',daily)||{}).records||[]
  let code
  if(op==='invite'){
    check(admin,'仅管理员可邀请')
    code=randomBytes(8).toString('hex').toUpperCase()
    await put('invites',code,{family:u.family,expires:now+900000})
  }else if(op==='manage'){
    check(admin&&f.version===cmd.version,'需要管理员权限或刷新家庭信息')
    const pending=f.pending.find(p=>p.id===cmd.target)
    if(pending){
      check(['carer','viewer','remove'].includes(cmd.role),'无效角色')
      f.pending=f.pending.filter(p=>p!==pending)
      if(cmd.role!=='remove') f.members.push({...pending,role:cmd.role})
      f.version++
    }else model.update(f,records,u.id,cmd,now)
    if(cmd.role==='remove'){
      await put('users',f.accounts[cmd.target],{family:null})
      delete f.accounts[cmd.target]
    }
    await put('families',u.family,f)
  }else if(op!=='read'){
    model.update(f,records,u.id,cmd,now)
    if(op==='add'||op==='undo')await put('days',daily,{records})
    else await put('families',u.family,f)
  }
  const result=model.view(f,records,u.id,now)
  if(admin)result.pending=f.pending
  if(code)result.code=code
  return result
}
module.exports={run}
