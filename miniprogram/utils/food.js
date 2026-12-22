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
  return {ready:demo,texture:0,tried,custom:[],favorites:[],plan:{},locked:[],stock:{},bought:[],extra:[],history:[],deductions:[],mode:0,count:3,limit:40,prefer:'',avoid:''}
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
  check(pool.length,(()=>{const d=diagnose(f,s);return '没有合适组合：'+(d.why.length?d.why.join('；'):'已确认的食材在时限内无法搭配，可放宽最长制作时间或补充已尝试食材')+'（不放宽安全限制）'})())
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

// 备料与替换等细节由同一份食材标识推导；仅作家庭备餐参考，不替代个体评估。
const GROUPS=[grains,veg,meat]
function detail(recipe,f){
  const ban=split(f.avoid).concat(Object.keys(f.tried).filter(x=>['疑似过敏','禁用'].includes(f.tried[x])))
  const swaps={}
  for(const part of recipe.parts){
    const group=GROUPS.find(g=>g.includes(part))||[]
    swaps[part]=group.filter(x=>x!==part&&F_OK(x)).slice(0,3)
  }
  function F_OK(x){
    if(ban.some(b=>x.includes(b)||b.includes(x)||(allergies(x)&&[allergies(x),b].includes(allergies(x)))))return false
    return ['已尝试','喜欢'].includes(f.tried[x])
  }
  const checks=recipe.parts.map((x,i)=>x+' '+recipe.grams[i]+' g'+(allergies(x)?'（含'+allergies(x)+'，核对配料表）':'（家长核对来源与新鲜度）')).concat([textures[f.texture]+'：按家长确认的进食能力调整'])
  const prep=recipe.parts.map((x,i)=>x+' '+recipe.grams[i]+' g，去骨去皮去籽、彻底清洗，现做现吃').join('；')
  return {prep,swaps,checks,texture:textures[f.texture]||textures[0]}
}
function stockNow(f,s){
  const usable={},expired=[],soon=[]
  for(const [name,v] of Object.entries(f.stock||{})){
    if(!v||!(v.grams>0))continue
    if(!v.expires||v.expires>=s.date){
      usable[name]=v
      if(v.expires&&v.expires<=offset(s.date,3))soon.push(name)
    }else expired.push(name)
  }
  return {usable,expired,soon}
}
// 从现有可用库存勾选食材：先列现在能做的菜，再列只缺 1–2 样食材的菜；过期库存永不当作可用量。
function cookable(f,s,only){
  const {usable,expired}=stockNow(f,s)
  const pick=Array.isArray(only)&&only.length?new Set(only):null
  const can=[],lack=[]
  for(const r of catalog(f)){
    if(reason(r,f,s))continue
    if(pick&&!r.parts.some(p=>pick.has(p)))continue
    const missing=[]
    r.parts.forEach((p,i)=>{const need=r.grams[i],have=usable[p]?usable[p].grams:0;if(have<need)missing.push({name:p,need,have})})
    if(!missing.length){
      const dates=r.parts.map(p=>usable[p].expires||'9999-12-31')
      can.push({recipe:r,expires:dates.sort()[0]})
    }else if(missing.length<=2)lack.push({recipe:r,missing})
  }
  can.sort((a,b)=>a.expires.localeCompare(b.expires)||a.recipe.minutes-b.recipe.minutes)
  lack.sort((a,b)=>a.missing.length-b.missing.length||a.recipe.minutes-b.recipe.minutes)
  return {can,lack,expired,usable}
}
// 吃完扣减：同一扣减号重复提交不重复扣；撤回时把当时扣掉的克数加回当前库存（若已重新登记则累加）。
// 扣减标识由实际用餐事件的组号稳定推导：同一餐重复点击或换人确认只扣一次，真正第二顿（另一次/新记录）才有新标识。
function deductKey(groupId){
  const text=String(groupId||'')
  let h1=5381,h2=52711
  for(let i=0;i<text.length;i++){h1=((h1*33)^text.charCodeAt(i))>>>0;h2=((h2*31)+text.charCodeAt(i)*7)>>>0}
  return 'dd-'+h1.toString(16).padStart(8,'0')+h2.toString(16).padStart(8,'0')
}
function deduct(f,s,cmd,who){
  check(who&&who.role!=='viewer','当前为只读成员')
  check(typeof cmd.id==='string'&&/^[a-z0-9-]{8,60}$/.test(cmd.id),'请重试')
  f.deductions=Array.isArray(f.deductions)?f.deductions:[]
  const old=f.deductions.find(d=>d.id===cmd.id)
  if(old)return {duplicate:true,deduction:old}
  const r=catalog(f).find(x=>x.id===cmd.recipeId)
  check(r,'没有找到这道菜')
  check(!reason(r,f,s),reason(r,f,s)||'这道菜当前暂停')
  const date=typeof cmd.date==='string'&&cmd.date>=s.date?cmd.date:s.date
  const changes=[]
  r.parts.forEach((name,i)=>{
    const need=r.grams[i],st=f.stock[name]
    const before=st&&st.grams>0&&(!st.expires||st.expires>=date)?st.grams:0
    if(before<=0)return
    const after=Math.max(0,before-need)
    st.grams=after
    changes.push({name,need,used:before-after,before,after,expires:st.expires||''})
  })
  const deduction={id:cmd.id,date,recipeId:r.id,title:r.title,items:changes,by:who.id||'',byName:who.name||'',at:cmd.at||Date.now(),undone:false}
  f.deductions.unshift(deduction)
  if(f.deductions.length>200)f.deductions.length=200
  return {duplicate:false,deduction}
}
function undoDeduct(f,id,who,now){
  check(who&&who.role!=='viewer','当前为只读成员')
  f.deductions=Array.isArray(f.deductions)?f.deductions:[]
  const d=f.deductions.find(x=>x.id===id)
  check(d,'没有找到这次扣减')
  check(!d.undone,'这次扣减已撤回')
  check(who.role==='admin'||d.by===who.id,'只能撤回自己的扣减')
  for(const item of d.items){
    const st=f.stock[item.name]
    if(st&&Number.isFinite(st.grams))st.grams=st.grams+item.used
    else f.stock[item.name]={grams:item.before,expires:item.expires||''}
  }
  d.undone=true;d.undoneBy=who.name||'';d.undoneAt=now||Date.now()
  return d
}
function conflicts(f,s,start){
  const out=[]
  for(let d=0;d<7;d++)for(let j=0;j<f.count;j++){
    const key=offset(start,d)+'_'+j
    const r=list.find(x=>x.id===f.plan[key])||(f.custom||[]).find(x=>x.id===f.plan[key])
    if(!r)continue
    const why=reason(r,f,s)
    if(why)out.push({key,date:offset(start,d),slot:j,title:r.title,reason:why,locked:f.locked.includes(key)})
  }
  return out
}
function copyNext(f,s,start){
  let count=0,skipped=0
  for(let n=0;n<7;n++)for(let j=0;j<f.count;j++){
    const k=offset(start,n)+'_'+j,d=offset(start,n+7)+'_'+j
    const r=catalog(f).find(x=>x.id===f.plan[k])
    if(!r||f.locked.includes(d)||reason(r,f,s)||f.locked.includes(k)&&reason(r,f,s)){skipped++;continue}
    if(f.locked.includes(d)){skipped++;continue}
    f.plan[d]=f.plan[k];count++
  }
  return {count,skipped}
}
function diagnose(f,s){
  const why=[]
  if(!f.ready)why.push('尚未由家长确认已开始辅食及可接受质地')
  if(months(s)<6)why.push('参考月龄不足 6 个月')
  if(months(s)<0)why.push('宝宝档案缺少出生日期')
  const total=catalog(f).length
  const ok=catalog(f).filter(r=>!reason(r,f,s))
  if(total&&!ok.length)why.push('当前没有已确认可食用的食材组合（请到食材页核对已尝试/疑似过敏/禁用）')
  const inTime=ok.filter(r=>r.minutes<=f.limit)
  if(ok.length&&!inTime.length)why.push('合格菜谱都超过当前最长制作时间 '+f.limit+' 分钟')
  return {why,total,eligible:ok.length}
}
module.exports={foods,slots,statuses,textures,detail,stockNow,cookable,deductKey,deduct,undoDeduct,conflicts,copyNext,diagnose,months,offset,monday,list,blank,split,reason,catalog,generate,shopping,allergies,nextMeal,SLOT_TIMES}
