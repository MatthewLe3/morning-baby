const model=require('./model')
const {day:today}=model
const KEY='morning.demo.v1'
const ENV='' // 留空使用离线演示。启用云端前请先完成云函数准备步骤。
let state={status:'loading'}
const demo=!ENV
function init(){if(!demo) wx.cloud.init({env:ENV,traceUser:false})}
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
  if(!data.days[date])data.days[date]=[]
  const records=data.days[date]
  if(cmd.op==='switch'){
    model.member(data.family,cmd.target)
    data.id=cmd.target
  }else if(cmd.op!=='read'){
    model.check(cmd.op!=='manage','演示模式请直接切换身份')
    model.update(data.family,records,data.id,cmd,now)
  }
  wx.setStorageSync(KEY,data)
  return model.view(data.family,records,data.id,now)
}
let queue=Promise.resolve()
function send(op='read',data={}){
  const cmd={version:state.version,...data,op}
  const work=async()=>{
    if(demo)state=local(cmd)
    else {
      const res=await wx.cloud.callFunction({name:'family',data:cmd})
      if(!res.result||!res.result.ok){
        state={status:'error'}
        throw new Error((res.result&&res.result.message)||'连接失败，请刷新')
      }
      state=res.result.data
    }
    return state
  }
  const next=queue.then(work)
  queue=next.catch(()=>{})
  return next
}
function getState(){return state}
function add(kind,value,id){return send('add',{kind,value,id})}
function saveBaby(baby){return send('baby',{baby})}
module.exports={init,getState,send,saveBaby,add,demo,today}
