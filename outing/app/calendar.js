const {ages}=require('./age')
const key='outing.calendar.v1'
const day=86400000
function today(){
 return new Date(Date.now()+8*3600000).toISOString().slice(0,10)
}
function shift(iso,n){
 return new Date(Date.parse(iso+'T00:00:00Z')+n*day).toISOString().slice(0,10)
}
const firstWeek=20
const gestation=[Array.from({length:37-firstWeek},(_,i)=>(firstWeek+i)+' 周'),Array.from({length:7},(_,i)=>i+' 天')]
function offset(b){
 return (Date.parse(b.due)-Date.parse(b.birth))/day
}
function calculate(b,now=today()){
 const dateLabel=Number(now.slice(5,7))+'月'+Number(now.slice(8))+'日 · 周'+'日一二三四五六'[new Date(now+'T00:00:00Z').getUTCDay()]
 const intro={gestation,selection:[32-firstWeek,0],gestationLabel:"请选择",dateLabel,today:now,minDue:b.birth?shift(b.birth,1):now,maxDue:b.birth?shift(b.birth,180):now,actual:'',corrected:'',lead:'',caption:'设置宝宝月龄',anchor:now}
 if(!b.birth)return intro
 const actual=ages(b.birth,0,now).actual
 if(!b.premature)return {...intro,actual,caption:'实际月龄 '+actual,anchor:b.birth}
 if(!b.due)return {...intro,actual,caption:'请选择出生时孕周'}
 ages(b.due,0,b.due)
 const early=offset(b)
 if(early<=0||early>180)throw Error('请检查出生时孕周')
 const total=280-early
 const weeks=Math.floor(total/7),days=total%7
 const selection=weeks>=firstWeek&&weeks<37?[weeks-firstWeek,days]:intro.selection
 const gestationLabel=weeks+' 周 + '+days+' 天'
 const corrected=ages(b.birth,early,now).corrected
 return {...intro,selection,gestationLabel,actual,corrected,lead:'提前 '+early+' 天',anchor:b.due,
  caption:now<b.due?'距纠正月龄起算日'+corrected:'纠正月龄 '+corrected}
}
function load(){
 try{const b=wx.getStorageSync(key);if(b&&b.birth){calculate(b);return b}}catch(e){}
 return {birth:'',due:'',premature:false}
}
function change(s,a,value){
 let b={...s.baby}
 if(a==='birth'){
   const early=b.due?offset(b):0
   b.birth=value
   if(early)b.due=shift(value,early)
 }
 if(a==='premature'){b.premature=!b.premature;b.due=''}
 if(a==='gestation'){
   if(!b.birth||!b.premature||!Array.isArray(value)||value.length!==2)return
   const [weekIndex,days]=value.map(Number)
   if(!Number.isInteger(weekIndex)||!Number.isInteger(days)||!gestation[0][weekIndex]||!gestation[1][days])return
   // Store the calculated reference date in the existing date field for older clients.
   b.due=shift(b.birth,280-((firstWeek+weekIndex)*7+days))
 }
 if(a==='clearDates')b={birth:'',due:'',premature:false}
 try{
   calculate(b)
   if(b.birth)wx.setStorageSync(key,b)
   else wx.removeStorageSync(key)
   s.baby=b
 }catch(e){wx.showToast({title:e.message||'日期无法保存',icon:'none'})}
}
module.exports={today,calculate,load,change,key}
