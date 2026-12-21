const {randomBytes}=require('crypto')
const model=require('./model')
const space=require('./space')
const {check,clean,day}=model
const key=()=>randomBytes(12).toString('hex')
function mediaRefs(space){
  return (space.media||[]).concat((space.music?.items||[]).flatMap(t=>t.cover?[t,t.cover]:[t]),Object.values(space.care?.notes||{}).map(x=>x.photo).filter(Boolean))
}
function validateAsset(asset,family){
  const prefix='/morning/'+family+'/'
  check(asset&&typeof asset.ref==='string'&&asset.ref.startsWith('cloud://'),'文件标识无效')
  const path=asset.ref.slice(8).split('/').slice(1).join('/')
  check(('/'+path).startsWith(prefix)&&/^[a-f0-9]{24}\.[a-z0-9]{1,8}$/i.test(path.split('/').pop())&&path.split('/').length===3,'文件不属于当前家庭')
  return path
}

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
      return space.snapshot(f,id,model.view(f,[],id,now))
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
  const current=space.child(f,u.id)
  if(op==='mediaUrl'){
    check(mediaRefs(current.space).some(v=>v.ref===cmd.ref),'媒体未加入家庭')
    validateAsset(cmd,u.family)
    return {ref:cmd.ref}
  }
  if(op==='reserve'){
    check(who.role!=='viewer'&&cmd.child===current.id,'需要照护权限')
    check(['audio','video','image'].includes(cmd.type)&&/^[a-z0-9]{1,8}$/i.test(cmd.ext),'文件类型无效')
    const path='morning/'+u.family+'/'+key()+'.'+cmd.ext
    await put('assets',u.id,{path,child:current.id,type:cmd.type,expires:now+900000})
    return {path}
  }
  if(op==='verify'){
    const pending=await get('assets',u.id)
    check(who.role!=='viewer'&&pending&&pending.expires>now&&pending.child===current.id&&pending.path===validateAsset(cmd,u.family),'上传许可失效')
    if(!io.verifiedSize)return {path:pending.path}
    check(io.verifiedSize<=20971520,'文件超过上限')
    await put('assets',u.id,{child:current.id,type:pending.type,ref:cmd.ref,size:io.verifiedSize,expires:now+900000})
    return {size:io.verifiedSize}
  }
  if(cmd.op!=='read'&&cmd.child)check(cmd.child===current.id,'请先刷新当前宝宝')
  f.baby=current.baby
  const daily=u.family+'-'+space.namespace(f,u.id,day(now))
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
  }else if(['newChild','selectChild','saveSpace'].includes(op)){
    if(op==='saveSpace'&&['media','music','care'].includes(cmd.key)){
      const before=mediaRefs(current.space)
      const after=mediaRefs({[cmd.key]:cmd.value})
      const pending=await get('assets',u.id)
      const matches=(x,y)=>x&&x.ref===y.ref&&x.size===y.size&&x.type===y.type
      for(const asset of after){
        validateAsset(asset,u.family)
        check(before.some(x=>matches(x,asset))||(pending&&pending.child===current.id&&pending.expires>now&&matches(pending,asset)),'媒体无有效上传许可')
      }
      if(!admin)check(mediaRefs({[cmd.key]:current.space[cmd.key]}).every(old=>after.some(x=>matches(old,x))),'仅管理员可移出媒体')
    }
    space.change(f,u.id,cmd,day(now))
    await put('families',u.family,f)
  }else if(op!=='read'){
    model.update(f,records,u.id,cmd,now)
    if(op==='baby')space.applyProfile(current,f.baby)
    if(op==='add'||op==='undo'){
      await put('days',daily,{records})
      const historyKey=u.family+'-'+current.id+'-summary'
      const summary=(await get('days',historyKey))||{}
      summary[day(now)]=records.filter(r=>!r.hidden).map(r=>({time:r.time,kind:r.kind,by:r.by,value:r.value}))
      for(const k of Object.keys(summary).sort().slice(0,-32))delete summary[k]
      while(JSON.stringify(summary).length>100000&&Object.keys(summary).length>1)delete summary[Object.keys(summary).sort()[0]]
      await put('days',historyKey,summary)
    }
    else await put('families',u.family,f)
  }
  const result=model.view(f,['newChild','selectChild'].includes(op)?[]:records,u.id,now)
  if(cmd.history){
    const summary=(await get('days',u.family+'-'+space.child(f,u.id).id+'-summary'))||{}
    result.history=Object.keys(summary).filter(k=>k!==day(now)).flatMap(k=>summary[k])
  }
  if(admin)result.pending=f.pending
  if(code)result.code=code
  return space.snapshot(f,u.id,result)
}
module.exports={run}
