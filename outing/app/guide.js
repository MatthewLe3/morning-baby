const key='outing.guide.v1'
const choices=[
 ['alias','宝宝称呼',['小宝','宝宝','小熊','豆豆','团团','果果','小满','米粒','星星','小橙子','小太阳']],
 ['face','头像',['小熊','小鱼','绘本','农场','公园']],
 ['move','活动方式',['跟着宝宝节奏','抱着看','坐着玩','爬一爬','扶走','自己走']],
 ['love','最感兴趣',['每天换一换','看动物','听故事','玩声音','逛自然','模仿动作']],
 ['nap','希望几点前回家',['不限','11:00','11:30','12:00','12:30','13:00','14:00','16:00','17:00','18:00','19:00','20:00']],
 ['stay','舒适游玩时长',['随场所安排','20 分钟','40 分钟','60 分钟','90 分钟']]
]
const defaults=()=>({name:"",alias:0,face:0,move:0,love:0,nap:0,stay:0,days:[]})
function load(){
 const d=defaults()
 try{
  const v=wx.getStorageSync(key)||{}
  for(const [k,,items] of choices)if(Number.isInteger(v[k])&&items[v[k]])d[k]=v[k]
  if(typeof v.name==="string")d.name=v.name.slice(0,8)
  if(Array.isArray(v.days))d.days=v.days.filter(x=>typeof x==='string').sort().slice(-10000)
 }catch(e){}
 return d
}
const tasks=[
 ['听一听，谁在唱歌','在窗边听一会儿，模仿一声鸟叫，等宝宝回应。','sea',2,2],
 ['找一片会动的叶子','一起看树叶摇摆，用手掌模仿风吹过。','park',2,3],
 ['给小熊说晚安','和宝宝轮流向玩偶挥手，轻声说晚安。','bear',0,4],
 ['绘本里的小客人','翻到有动物的一页，指一指，学它叫一声。','book',1,1],
 ['小手音乐会','拍一下手，停一停，再轻轻拍两下，留时间给宝宝回应。','sea',3,2],
 ['跟着影子走','找墙上的手影，慢慢移动手，让宝宝看它变大变小。','park',0,3],
 ['小勺送回家','示范把大号软勺放进碗里，再递给宝宝试试。','cafe',4,4],
 ['找一只小动物','从绘本里挑一只熟悉的动物，和宝宝一起找它的耳朵。','farm',1,0],
 ['猜猜谁来了','用手偶从左右两边轮流探头，和宝宝打招呼。','bear',0,0],
 ['读给玩偶听','请宝宝选一页，把画面讲给旁边的小熊听。','book',1,1]
]
const checks=['确认水边护栏和遮阴处','提前了解暗场和音量','确认推车路线及动物隔离','确认低龄区及预约要求','确认洗手点，避免直接接触动物','核实低龄分区和陪同规则','确认儿童椅及餐具','确认入馆预约和休息区']
const radii=[[0,1,3,5,10,15],[0,50,80,100,150,180]]
const modes=['综合估算','步行','公交','自驾']
const mins=(km,mode)=>Math.max(5,Math.ceil(km*[2.5,15,4,2][mode]/5)*5+5)
function district(r){
 const part=(r.address||'').replace(/^.{2,5}省/,'').replace(r.city,'').trim()
 const hit=part.match(/^([^街道路镇]{1,8}?[区县市])/)
 return hit?hit[1]:''
}
function present(s,age,results,kinds){
 const b=s.guide
 const fields=choices.map(([key,label,items],id)=>({key,label,items,id,value:items[b[key]],index:b[key]}))
 const day=Date.parse(age.today)/86400000
 const stage=parseInt(age.corrected||age.actual,10)
 const tip=['看宝宝的反应，累了就休息','抱稳宝宝，和他一起看','坐稳后，把道具放到触手可及处','留出干净平坦的爬行空间','扶稳宝宝，在平地慢慢试','让宝宝带路，全程在身边陪同'][b.move]||
 '跟着宝宝的节奏'
 const pool=tasks.filter(t=>(!b.love||t[4]===b.love-1)&&!(t[3]===4&&(stage<6||age.corrected.startsWith('还差'))))
 if(pool.length<2)pool.push(tasks[1])
 const task=pool[(day+s.turnTask)%pool.length]||tasks[0]
 const stamp=b.days.includes(age.today)
 const week=Array.from({length:7},(_,i)=>{
   const date=new Date((day+i-6)*86400000).toISOString().slice(0,10)
   return {date,name:i===6?'今':Number(date.slice(8)),done:b.days.includes(date)}
 })
 const range=radii[s.scope],mode=s.travelMode<0?s.prefs.mode:s.travelMode
 const towns=['全部区域',...new Set(results.map(r=>s.scope?r.city:district(r)).filter(Boolean))]
 const town=towns[s.town]||towns[0]
 const duration=[0,20,40,60,90][b.stay]
 const limits=s.scope?[0,240,360,480]:[0,90,120,180]
 const slots=limits.map((limit,id)=>({id,label:limit===0?'不限':limit===90?'90 分钟':limit/60+' 小时'}))
 const visible=results.filter(r=>(!range[s.radius]||r.km<=range[s.radius])&&(town===towns[0]||town===(s.scope?r.city:district(r)))&&
   (r.city+r.name+r.address).toLowerCase().includes(s.word.toLowerCase())&&(!s.onlySaved||r.marked))
  .map(r=>{
    const travel=mins(r.km,mode)
    const stay=duration||(r.kind===6?50:40)
    const total=travel*2+stay+15
    const length=(total>=60?Math.floor(total/60)+' 小时 ':'')+(total%60?total%60+' 分':'')
    return {...r,travel,stay,total,length,area:district(r),art:['park','sea','zoo','book','farm','bear','cafe','museum'][r.kind],check:checks[r.kind],type:kinds[r.kind]}
  }).filter(r=>!limits[s.slot]||r.total<=limits[s.slot])
 if(s.sort===1)visible.sort((a,b)=>Number(!!b.marked)-Number(!!a.marked)||a.km-b.km)
 if(s.sort===2)visible.sort((a,b)=>a.city.localeCompare(b.city)||a.km-b.km)
 const nap=fields[4].value
 return {slots,fields,nick:b.name||fields[0].value,portrait:['bear','sea','book','farm','park'][b.face],tip,task,stamp,week,
 weekly:week.filter(d=>d.done).length,towns,town,rangeNames:range.map(x=>x?x+' km 内':'不限距离'),visible,
 mode,modes,sortNames:['距离优先','收藏优先','按城市排列'],nap,duration,
 rhythm:age.corrected.startsWith('还差')?'轻声陪伴':!Number.isFinite(stage)?'跟随兴趣':stage<6?'听声音，认面孔':stage<12?'伸手探索':stage<24?'模仿与发现':'一起讲故事'}
}
module.exports={key,choices,defaults,load,present,checks,mins}
