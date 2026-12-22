const {ages}=require('./age')
const {check,clock}=require('./model')
const grains=['大米','小米','燕麦片','土豆']
const veg=['南瓜','西兰花','胡萝卜','番茄','冬瓜','山药','西葫芦','菜花','小白菜','红薯']
const meat=['鸡肉','牛肉','猪瘦肉','鸭肉','三文鱼','豆腐']
const more='糙米 玉米 高粱 藜麦 荞麦 黑米 红米 小麦 面粉 面条 馒头 玉米面 大麦 燕麦 玉米糁 米粉 强化铁米粉 胚芽米 紫薯 芋头 莲藕 芹菜 洋葱 白萝卜 青萝卜 菠菜 油麦菜 娃娃菜 大白菜 油菜 生菜 茼蒿 苋菜 空心菜 菜心 芥蓝 甜椒 黄瓜 丝瓜 茄子 秋葵 甜菜根 芦笋 芥菜 豌豆 胡豆 四季豆 毛豆 绿豆 红豆 鹰嘴豆 黄豆 黑豆 扁豆 豆干 豆浆 豆皮 千张 香菇 口蘑 平菇 杏鲍菇 鸡腿菇 海带 紫菜 木耳 银耳 竹笋 茭白 冬笋 苹果 香蕉 梨 牛油果 西瓜 桃子 李子 草莓 车厘子 葡萄 猕猴桃 橙子 橘子 柚子 芒果 木瓜 火龙果 蓝莓 黑莓 树莓 菠萝 哈密瓜 甜瓜 西梅 樱桃 杏 柿子 石榴 百香果 无花果 枇杷 荔枝 龙眼 椰子 桑葚 杨梅 桑果 柠檬 山楂 橄榄油 菜籽油 亚麻籽油 玉米油 葵花籽油 核桃油 芝麻油 芝麻 花生 核桃 杏仁 腰果 榛子 松子 开心果 巴旦木 鸡蛋 蛋黄 蛋白 鹌鹑蛋 鸭蛋 牛奶 酸奶 奶酪 黄油 羊奶 鸡肝 猪肝 羊肉 兔肉 鹅肉 火鸡肉 鳕鱼 鲈鱼 鲳鱼 黄花鱼 沙丁鱼 比目鱼 罗非鱼 虾 蟹 扇贝 蛤蜊 鱿鱼'.split(' ')
const foods=[...new Set(grains.concat(veg,meat,more))]
const slots=['早餐','午餐','晚餐','上午加餐','下午加餐']
const statuses=['未尝试','已尝试','喜欢','暂不喜欢','疑似过敏','禁用']
const textures=['细泥','软碎','软烂小颗粒']
function months(s){
  if(!s.baby.birthday)return -1
  const a=ages(s.baby.birthday,s.baby.earlyDays,s.date)
  const actual=parseInt(a.actual,10)
  if(actual>=24&&!s.space?.prefs?.keepCorrected)return actual
  return parseInt(a.corrected,10)>=0?parseInt(a.corrected,10):-1
}
function offset(date,n){return new Date(Date.parse(date+'T00:00:00Z')+n*86400000).toISOString().slice(0,10)}
function monday(date){return offset(date,-((new Date(date+'T00:00:00Z').getUTCDay()+6)%7))}
const list=[]
grains.forEach((g,i)=>veg.forEach((v,j)=>meat.forEach((m,k)=>{
  const suffix=['粥','小米粥','燕麦糊','土豆泥'][i]
  const protein=k===5?'豆腐':m
  list.push({id:'r'+i+j+k,title:v+protein+suffix,parts:[g,v,m],grams:[i===3?50:15,25,20],minutes:[35,30,25,30][i],
    steps:[i===3?'土豆去皮蒸熟，压成泥。':g+'加水煮至完全软烂。',
      v+'洗净，去硬皮、籽和粗纤维，蒸软压碎。',
      (k===4?'鱼肉彻底煮熟，逐块剔除所有鱼刺，压碎。':k===5?'豆腐充分加热后压碎。':m+'剔除骨、皮、筋，绞碎后煮至中心全熟。'),
      '合并煮透，按已确认的进食能力处理质地。放至温热再喂。'].join('\n')})
})))
function blank(demo){
  const tried={}
  if(demo)grains.slice(0,3).concat(veg.slice(0,7),meat.slice(0,4)).forEach(name=>tried[name]='已尝试')
  return {ready:demo,texture:0,tried,custom:[],favorites:[],plan:{},locked:[],stock:{},bought:[],extra:[],history:[],mode:0,count:3,limit:40,prefer:'',avoid:''}
}
function allergies(name){
  if(/豆腐|豆干|豆浆|豆皮|黄豆|毛豆|千张/.test(name))return '大豆'
  if(/三文鱼|鳕鱼|鲈鱼|鱼/.test(name))return '鱼'
  if(/奶|黄油/.test(name))return '乳'
  if(/鸡蛋|蛋白|蛋黄/.test(name))return '鸡蛋'
  if(/小麦|馒头|面粉|面条/.test(name))return '小麦'
  return ''
}
function split(v){return v.trim().split(/[,，、\s]+/).filter(Boolean)}
function reason(recipe,f,s){
  if(!recipe)return '未安排'
  if(!f.ready||months(s)<6)return '请先确认宝宝已适合辅食，并核对矫正月龄'
  const ban=split(f.avoid).concat(Object.keys(f.tried).filter(x=>['疑似过敏','禁用'].includes(f.tried[x])))
  for(const part of recipe.parts){
    if(!foods.includes(part))return '食材需核对'
    if(/^(花生|核桃|杏仁|腰果|榛子|松子|开心果|巴旦木|葡萄|荔枝|樱桃|龙眼|车厘子|果冻)$/.test(part))return '仅供登记，请另行评估形态与呛噎风险'
    if(ban.some(x=>part.includes(x)||x.includes(part)||(allergies(part)&&[allergies(x),x].includes(allergies(part)))))return '暂停使用 · '+part
    if(!['已尝试','喜欢'].includes(f.tried[part]))return '尚未确认可食用 · '+part
  }
  return ''
}
function catalog(f){return f.custom.concat(list)}
function generate(f,s,start,reseed=0,single=''){
  check(f.mode!==1||single,'完全自定模式请手动选菜')
  const recipes=catalog(f)
  const pool=recipes.filter(r=>!reason(r,f,s)&&r.minutes<=f.limit)
  check(pool.length,'没有合适组合，请核对进食确认、已尝试食材和时长')
  const prefer=split(f.prefer)
  const age=months(s)
  const quality=r=>{
    if(f.custom.includes(r))return 0
    if(age<9||f.texture===0)return r.parts[0]==='土豆'?1:0
    return age>=12&&f.texture===2&&['燕麦片','小米'].includes(r.parts[0])?1:0
  }
  const score=r=>r.parts.reduce((a,k)=>a+(prefer.includes(k)?3:0)+(f.tried[k]==='喜欢'?2:0)+(f.stock[k]&&f.stock[k].grams>0&&(!f.stock[k].expires||f.stock[k].expires>=start)?2:0),Number(f.favorites.includes(r.id)))
  const byId=new Map(recipes.map(x=>[x.id,x]))
  const seen=[]
  const recent=[]
  function remember(id){
    if(!byId.has(id))return
    seen.push(id)
    recent.unshift(byId.get(id).parts)
    if(recent.length>3)recent.pop()
  }
  function overlap(r){
    const [previous=[],earlier=[],third=[]]=recent
    return r.parts.reduce((cost,item)=>cost+(previous.includes(item)?12:0)+(earlier.includes(item)?5:0)+(third.includes(item)?1:0),0)
  }
  let changed=0
  for(let d=0;d<7;d++)for(let j=0;j<f.count;j++){
    const key=offset(start,d)+'_'+j
    if((single&&single!==key)||f.locked.includes(key)){remember(f.plan[key]);continue}
    const idx=(d*19+j*31+reseed*11+Math.floor(Date.parse(start)/604800000)*17)%pool.length
    const ordered=pool.slice(idx).concat(pool.slice(0,idx))
    const ranked=ordered.map((r,i)=>({r,w:score(r)+quality(r)-i*.007-overlap(r)-(seen.includes(r.id)?100:0)-(r.id===f.plan[key]&&pool.length>1?250:0)}))
    ranked.sort((a,b)=>b.w-a.w)
    if(single&&ranked[0].r.id===f.plan[key])throw Error('只有这一道符合条件，请保留当前安排')
    f.plan[key]=ranked[0].r.id
    remember(f.plan[key]);changed++
  }
  check(changed,'请先解锁要更换的餐次')
}
function shopping(f,s,start){
  const total={}
  const library=catalog(f)
  for(let i=0;i<7;i++)for(let j=0;j<f.count;j++){
    const r=library.find(x=>x.id===f.plan[offset(start,i)+'_'+j])
    if(r&&!reason(r,f,s))r.parts.forEach((k,n)=>total[k]=(total[k]||0)+r.grams[n])
  }
  return Object.entries(total).map(([name,n])=>{
    const stock=f.stock[name]
    const use=stock&&(!stock.expires||stock.expires>=offset(start,6))?stock.grams:0
    return [name,Math.max(0,n-use)]
  }).filter(x=>x[1]>0)
}
const SLOT_TIMES=['07:30','12:00','18:30','10:00','15:30']
const SLOTS_BY_TIME=[0,3,1,4,2]
// 下一餐：按当前时刻找今天尚未到点的已安排餐次，否则找明天的第一餐；未就绪或没有有效安排时返回 null。
function nextMeal(s,f,now=Date.now()){
  if(!f||!f.ready||!s.date)return null
  const lib=catalog(f),nowClock=clock(now)
  for(const d of [s.date,offset(s.date,1)]){
    for(const j of SLOTS_BY_TIME){
      if(j>=f.count)continue
      const k=d+'_'+j,r=lib.find(x=>x.id===f.plan[k])
      if(!r||reason(r,f,s))continue
      if(d===s.date&&SLOT_TIMES[j]<nowClock)continue
      return {key:k,date:d,slot:j,time:SLOT_TIMES[j],label:slots[j],title:r.title,today:d===s.date}
    }
  }
  return null
}
module.exports={foods,slots,statuses,textures,months,offset,monday,list,blank,split,reason,catalog,generate,shopping,allergies,nextMeal,SLOT_TIMES}
