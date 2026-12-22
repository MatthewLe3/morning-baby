const F=require('./food')
const records=require('./records')
const {check,clock}=require('./model')
module.exports=h=>{
 const {q,s,io,row,button:b,tabs,save,read,admin,toggle,uid}=h
 const f=read('food',F.blank(false))
 const edit=(title,fn,active)=>admin&&b(title,fn,active)
 const commit=async()=>{await save('food',f)}
 const recipes=F.catalog(f)
 const get=id=>recipes.find(x=>x.id===id)
 const start=q.week||F.monday(s.date)
 const warn='仅供家长排餐参考。先确认进食准备和食材，遵循随访医嘱。全程坐直看护，避免硬、圆、黏和带刺食物。'
 const pages=['一周食谱','菜谱','食材','采购','冰箱','偏好']
 const tab=tabs('tab',pages)
 function show(id){q.recipe=id;q.tab=1}
 function fail(){q.recipe='';q.slot='';q.page=0}
 // 菜谱记用餐与首页辅食写入同一条实际记录，计划餐次通过 plan.key 关联；报告不再重复计数。
 function rate(r,key){
   return h.write&&b('记用餐',async()=>{
     const a=await io.ask('记录用餐',[['value','实吃量、喜好与反应',''],['date','发生日期',key?key.slice(0,10):s.date,'date'],['clock','发生时间',clock(Date.now()),'time']])
     if(!a)return
     const at=records.timeOf(a.date,a.clock)
     check(Number.isFinite(at)&&a.value&&a.value.trim(),'请核对日期、时间和内容')
     await h.addRecord('meal',a.value,{at,label:'辅食记录',done:'已记入成长记录',
       plan:key?{key,date:key.slice(0,10),slot:Number(key.slice(-1))||0,recipeId:r.id,title:r.title}:undefined})
   })
 }
 function week(){
   row(start+' 至 '+F.offset(start,6),f.ready?'只推荐已确认的食材 · '+F.textures[f.texture]+' · '+['自动','自定','混合'][f.mode]:'请到偏好确认辅食准备，再到食材页标记已尝试。',[
     b('上周',()=>{q.week=F.offset(start,-7)}),b('本周',()=>{q.week=F.monday(s.date)}),b('下周',()=>{q.week=F.offset(start,7)}),
     f.mode!==1&&edit('生成本周',async()=>{F.generate(f,s,start,Date.now()%997);await commit();io.toast('已生成，锁定餐次保留')},true),
     edit('复制到下周',async()=>{
       if(!await io.confirm('覆盖下周未锁定的对应餐次？'))return
       let count=0
       for(let n=0;n<7;n++)for(let j=0;j<f.count;j++){
         const k=F.offset(start,n)+'_'+j,d=F.offset(start,n+7)+'_'+j
         if(!f.locked.includes(d)&&!F.reason(get(f.plan[k]),f,s)){f.plan[d]=f.plan[k];count++}
       }
       check(count,'没有可复制的餐次')
       await commit();q.week=F.offset(start,7)
     })])
   if(!admin)row('共享周计划','管理员可修改安排，照护者可记用餐。'+(h.demo?'可在家庭页切换到妈妈（管理员）。':''))
   if(!Object.keys(f.plan).some(k=>k>=start&&k.slice(0,10)<=F.offset(start,6)))row('本周还没有安排',warn,[edit('先看偏好',()=>q.tab=5),edit('选食材',()=>q.tab=2)])
   const current=s.date>=start&&s.date<=F.offset(start,6)?Math.round((Date.parse(s.date)-Date.parse(start))/86400000):0
   const d=tabs('weekday',Array.from('一二三四五六日'),current)
   const date=F.offset(start,d)
   row(date+'　周'+'一二三四五六日'[d],date===s.date?'今天':'',[],'heading')
   for(let j=0;j<f.count;j++){
     const k=date+'_'+j,r=get(f.plan[k]),lock=f.locked.includes(k),reason=F.reason(r,f,s)
     const linked=s.records.some(x=>x.kind==='meal'&&x.plan&&x.plan.key===k)
     row(F.slots[j]+'　'+(r?r.title:'待安排')+(lock?' · 已锁':'')+(linked?' · 已记实际用餐':''),
       reason||r.parts.join('、')+' · '+r.minutes+' 分钟',[
       r&&b('做法',()=>{q.slot='';show(r.id)}),r&&!reason&&rate(r,k),
       !lock&&edit('选菜',()=>{fail();q.slot=k;q.tab=1;q.only=true;q.search=''}),
       !lock&&f.mode!==1&&edit('换一道',async()=>{F.generate(f,s,start,Date.now()%997,k);await commit()}),
       r&&edit(lock?'解锁':'锁定',async()=>{f.locked=toggle(f.locked,k);await commit()}),
       r&&!lock&&edit('清空',async()=>{delete f.plan[k];await commit()})])
   }
   row('全周一览',Array.from('一二三四五六日',(n,d)=>'周'+n+'　'+F.slots.slice(0,f.count).map((_,j)=>{
     const r=get(f.plan[F.offset(start,d)+'_'+j])
     return !r?'—':F.reason(r,f,s)?'需核对':r.title
   }).join(' / ')).join('\n'))
 }
 if(tab===0){week();return}
 if(tab===1){
   const selected=get(q.recipe)
   const assign=r=>q.slot&&edit('放入该餐',async()=>{
     check(!F.reason(r,f,s)&&!f.locked.includes(q.slot),'该餐已锁定或食材受限')
     f.plan[q.slot]=r.id;await commit();fail();q.tab=0
   },true)
   const fav=r=>edit(f.favorites.includes(r.id)?'取消收藏':'收藏',async()=>{f.favorites=toggle(f.favorites,r.id);await commit()})
   if(selected){
     const r=selected,why=F.reason(r,f,s)
     row(r.title,why||F.textures[f.texture]+' · '+r.minutes+' 分钟',[b('返回菜谱',()=>{q.recipe=''}),fav(r),!why&&assign(r),!why&&rate(r)])
     row('备料参考 · 非进食定量',r.parts.map((x,i)=>x+' '+r.grams[i]+' g'+(F.allergies(x)?' · 含'+F.allergies(x):'')).join('\n'))
     row('做法',r.steps+'\n'+['按家长确认的质地处理成均匀细泥，检查无硬块。','充分压软并切碎，检查无长纤维或硬块。','只保留可以轻松压烂的小颗粒，按咀嚼能力调整。'][f.texture]+'\n'+warn)
     row('出餐前核对','备料重量仅用于估算采购。检查配料表和交叉接触风险，现做现吃，吃剩的部分不再留用。自建菜谱须由家长审核。')
     return
   }
   if(q.slot)row('正在选菜 · '+q.slot.slice(0,10)+' '+F.slots[Number(q.slot.slice(-1))],'仅可选用当前符合条件的组合。',[b('取消选菜',()=>{fail();q.tab=0})])
   row('家庭菜谱 · '+recipes.length+' 道','内置为食材搭配模板，按已确认质地加工。自建菜谱请完整填写所有配料，包括辅料。',[
    edit('自建菜谱',async()=>{
      const a=await io.ask('自建菜谱',[['title','菜名',''],['parts','食材，用空格分开',''],['grams','对应克数，用空格分开',''],['minutes','分钟','30','number'],['steps','制作步骤','','textarea']])
      if(!a)return
      const parts=F.split(a.parts),grams=F.split(a.grams).map(Number)
      check(a.title&&a.steps&&+a.minutes>0&&parts.length>0&&parts.every(x=>F.foods.includes(x))&&grams.length===parts.length&&grams.every(x=>x>0&&x<10000),'须使用食材库名称并逐项填写克数')
      check(!/蜂蜜|整粒坚果|整颗坚果|生鸡蛋/.test(a.title+a.steps),'请核对安全性，不能加入该食材或做法')
      check(await io.confirm('已核对全部配料、过敏原和制作步骤，并确认适合宝宝当前进食能力？'),'未添加菜谱')
      f.custom.unshift({...a,parts,grams,minutes:+a.minutes,id:uid()});await commit();q.only=false;q.fav=false;q.search='';q.page=0
    }),b('仅收藏',()=>{q.fav=!q.fav;q.page=0},q.fav),b('可安排',()=>{q.only=!q.only;q.page=0},q.only)])
   const term=h.search()
   const arr=recipes.filter(r=>(!q.fav||f.favorites.includes(r.id))&&(!(q.only||q.slot)||!F.reason(r,f,s))&&(r.title+r.parts.join(' ')).includes(term))
   for(const r of h.pages(arr))row(r.title,F.reason(r,f,s)||r.parts.join(' · '),[b('查看做法',()=>show(r.id)),fav(r),assign(r)])
   return
 }
 if(tab===2){
   row('食材档案 · '+F.foods.length+' 项','登记项不代表适合当前月龄。疑似或确诊过敏先暂停并咨询专业人员。档案备注不参与自动识别，请逐项标记禁忌。',[b(q.flag?'全部食材':'只看已标记',()=>{q.flag=!q.flag;q.page=0})])
   const word=h.search()
   for(const name of h.pages(F.foods.filter(n=>n.includes(word)&&(!q.flag||f.tried[n])))){
     const status=f.tried[name]||'未尝试'
     const hist=f.history.filter(x=>x.name===name)
     row(name+' · '+status,hist.length?'首次记录 '+hist[hist.length-1].date+' · '+hist.length+' 条\n'+hist.slice(0,3).map(x=>x.date+' '+x.note).join('\n'):'',[
       edit('更新状态',async()=>{
        const a=await io.ask(name,[['status','状态',status,F.statuses],['note','试吃反应或备注','']])
        if(!a)return
        if(['疑似过敏','禁用'].includes(status)&&!['疑似过敏','禁用'].includes(a.status)&&!await io.confirm('解除限制前请确认已获专业指导。继续吗？'))return
        f.tried[name]=a.status;f.history.unshift({name,status:a.status,date:s.date,note:a.note,by:s.name});await commit()
       }),edit('禁用',async()=>{f.tried[name]='禁用';await commit()})])
   }
   return
 }
 if(tab===3){
   const items=F.shopping(f,s,start).map(([n,g])=>n+' · '+g+' g').concat(f.extra)
   row('采购清单 · '+start,'合并可用餐次，扣除足够覆盖本周的库存。过敏冲突的餐次不计入。',[
     edit('加一项',async()=>{const d=await io.ask('采购',[['name','物品和数量','']]);if(d&&d.name){f.extra.push(d.name);await commit()}})])
   if(!items.length)row('暂时无需采购','可先生成周食谱或手动添加。')
   for(const name of items){const k=start+name,on=f.bought.includes(k);row((on?'✓ ':'')+name,'',[edit(on?'取消购买':'买到了',async()=>{f.bought=toggle(f.bought,k);await commit()},on)])}
   return
 }
 if(tab===4){
   async function stock(n=''){
    const old=f.stock[n]||{}
    const d=await io.ask('登记库存',[['name','食材名',n],['grams','剩余克数',old.grams||'','number'],['expires','到期日期',old.expires||s.date,'date']])
    if(!d)return
    check(F.foods.includes(d.name)&&d.grams!==''&&+d.grams>=0&&+d.grams<100000&&d.expires,'请使用食材库名称，填写数量和日期')
    f.stock[d.name]={grams:+d.grams,expires:d.expires};await commit()
   }
   row('家中食材','标记未来三天内到期的库存。',[edit('添加库存',()=>stock(),true)])
   for(const [n,u] of Object.entries(f.stock))row(n+' · '+u.grams+' g',u.expires+(u.expires<s.date?' 已到期，请勿使用':u.expires<=F.offset(s.date,3)?' 即将到期':''),[edit('修改',()=>stock(n)),b('查菜谱',()=>{fail();q.search=n;q.tab=1})])
   return
 }
 row('辅食设置',warn+'\n'+(f.ready?'家长已确认':'尚未确认')+' · '+F.textures[f.texture]+' · 每日 '+f.count+' 餐\n'+['自动','自定','混合'][f.mode]+'模式 · 最长 '+f.limit+' 分钟\n优先 '+(f.prefer||'不限')+'　避免 '+(f.avoid||'无额外设置'),[
   edit('修改设置',async()=>{
     const modes=['自动','完全自定','混合'],confirm=['暂不安排','已确认可开始']
     const d=await io.ask('家长确认',[['ready','已结合医生建议和进食能力确认',confirm[+f.ready],confirm],['texture','可接受质地',F.textures[f.texture],F.textures],['mode','排餐模式',modes[f.mode],modes],['count','每天餐次',String(f.count),['1','2','3','4','5']],['limit','最长制作时间（分钟）',f.limit,'number'],['prefer','偏好，用空格分开',f.prefer],['avoid','额外禁用，用空格分开',f.avoid]])
     if(!d)return
     check(+d.limit>0&&+d.limit<=300,'请检查烹饪时间')
     Object.assign(f,d,{ready:d.ready===confirm[1],mode:modes.indexOf(d.mode),texture:F.textures.indexOf(d.texture),limit:+d.limit,count:+d.count})
     await commit()
   },true)])
 row('推荐规则','自动模式将在首次打开未安排的本周时生成，混合模式可手动生成并锁定。食材登记需逐项核对，遇到禁用冲突时不自动放宽条件。仅作为备餐灵感，不代替个体营养评估。')
}
