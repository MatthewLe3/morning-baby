const model=require('./model')
const space=require('./space')
const {day:today}=model
const KEY='morning.demo.v1'
// 真实 AppID 使用云端家庭；游客 AppID 或 Node/浏览器环境使用本机演示。
// 云端异常时只提示错误，绝不回退到演示数据。
const CLOUD_ENV='morning-baby-d2gxs9pun5e0db88b'
function cloudEnabled(){
  if(!CLOUD_ENV||typeof wx==='undefined')return false
  try{
    const info=typeof wx.getAccountInfoSync==='function'?wx.getAccountInfoSync():null
    const appid=info&&info.miniProgram&&info.miniProgram.appId
    return !!appid&&appid!=='touristappid'
  }catch(e){return false}
}
const ENV=cloudEnabled()?CLOUD_ENV:''
let state={status:'loading'}
const demo=!ENV
let initialized=false
function init(){
  if(demo||initialized||typeof wx==='undefined'||!wx.cloud)return
  wx.cloud.init({env:ENV,traceUser:false})
  initialized=true
}
function seed(now){
  const family=model.create('a','妈妈')
  family.members.push({id:'b',name:'爸爸',role:'carer'},{id:'c',name:'奶奶',role:'viewer'})
  family.baby={name:'小宝',birthday:today(now-402*86400000),earlyDays:42,note:'小宝最近喜欢翻绘本，今天可以一起读一读。'}
  const date=today(now)
  const start=Date.parse(date+'T00:00:00+08:00')
  const days={[date]:[]}
  ;[['milk','160'],['play','一起读了两遍小熊绘本']].forEach(([kind,value],i)=>{
    model.update(family,days[date],i?'b':'a',{op:'add',id:'sample-00'+i,kind,value},Math.max(start,now-(2-i)*3600000))
  })
  return {family,days,id:'a'}
}
function local(cmd) {
  const now=Date.now(), date=today(now)
  const data=wx.getStorageSync(KEY)||seed(now)
  // 仅给最初的虚拟档案补一份样例，不覆盖后来建立的宝宝或手工清空的计划。
  const current=space.child(data.family,data.id)
  if(current.id==='first'&&!current.space.food){
    const F=require('./food')
    const sample=current.baby.name==='小宝'&&current.baby.earlyDays===42&&current.baby.note==='小宝最近喜欢翻绘本，今天可以一起读一读。'
    const f=F.blank(sample)
    const state={date,baby:current.baby}
    if(sample&&F.months(state)>=6)F.generate(f,state,F.monday(date))
    current.space.food=f
  }
  const group=()=>space.namespace(data.family,data.id,date)
  if(!data.days[group()])data.days[group()]=[]
  const records=data.days[group()]
  if(cmd.op==='switch'){
    model.member(data.family,cmd.target)
    data.id=cmd.target
  }else if(['saveSpace','newChild','selectChild'].includes(cmd.op)){
    space.change(data.family,data.id,cmd,date)
  }else if(cmd.op!=='read'){
    model.check(cmd.op!=='manage','演示模式请直接切换身份')
    const c=space.child(data.family,data.id)
    data.family.baby=c.baby
    model.update(data.family,records,data.id,cmd,now)
    if(cmd.op==='baby')space.applyProfile(c,data.family.baby)
  }
  wx.setStorageSync(KEY,data)
  const result=model.view(data.family,data.days[group()]||[],data.id,now)
  const prefix=group().slice(0,-10)
  result.history=Object.keys(data.days).filter(k=>k.slice(0,-10)===prefix&&k!==group()).sort().slice(-31)
    .reduce((a,k)=>a.concat(data.days[k].filter(r=>!r.hidden)),[])
  return space.snapshot(data.family,data.id,result)
}
function callFailure(e){
  const text=(e&&(e.errMsg||e.message))||''
  return /FUNCTIONS_NOT_FOUND|-505005|FunctionName parameter could not be found/i.test(text)?
    '家庭服务正在准备中，请稍后重试':'暂时无法连接家庭服务，请检查网络后重试'
}
async function request(data){
  if(typeof wx==='undefined'||!wx.cloud){
    throw new Error('当前微信版本不支持云服务，请升级微信后重试')
  }
  try{init()}
  catch(e){throw new Error('云服务初始化失败，请稍后重试')}
  let res
  try{
    res=await wx.cloud.callFunction({name:'family',data})
  }catch(e){
    console.warn('family',e&&e.errCode)
    throw new Error(callFailure(e))
  }
  if(!res||!res.result||!res.result.ok){
    throw new Error((res&&res.result&&res.result.message)||'连接失败，请刷新')
  }
  if(!res.result.data||typeof res.result.data!=='object'){
    throw new Error('家庭服务返回异常，请稍后重试')
  }
  return res.result.data
}
let queue=Promise.resolve()
function send(op='read',data={}){
  const cmd={version:state.version,child:state.child,...data,op}
  const work=async()=>{
    if(demo){
      state=local(cmd)
      return state
    }
    try{
      const next=await request(cmd)
      if(typeof next.status!=='string')throw new Error('家庭服务返回异常，请稍后重试')
      state=next
      return state
    }catch(e){
      state={status:'error'}
      throw e
    }
  }
  const next=queue.then(work)
  queue=next.catch(()=>{})
  return next
}
// 供媒体上传/读取等非家庭快照操作使用：复用同一初始化与错误映射，不改写页面状态。
async function callCloud(op,data={}){
  if(demo)throw new Error('演示模式不连接云端')
  return request({...data,op})
}
function getState(){return state}
function add(kind,value,id){return send('add',{kind,value,id})}
function saveBaby(baby){return send('baby',{baby})}
module.exports={init,getState,send,callCloud,saveBaby,add,demo,today}
