const {ages}=require('./age')
const key='outing.calendar.v1'
const day=86400000
function today(){
 return new Date(Date.now()+8*3600000).toISOString().slice(0,10)
}
function shift(iso,n){
 return new Date(Date.parse(iso+'T00:00:00Z')+n*day).toISOString().slice(0,10)
}
function calculate(b,now=today()){
 const dateLabel=Number(now.slice(5,7))+'月'+Number(now.slice(8))+'日 · 周'+'日一二三四五六'[new Date(now+'T00:00:00Z').getUTCDay()]
 const intro={dateLabel,today:now,minDue:b.birth?shift(b.birth,1):now,maxDue:b.birth?shift(b.birth,180):now,actual:'',corrected:'',lead:'',caption:'设置宝宝月龄',anchor:now}
 if(!b.birth)return intro
 const actual=ages(b.birth,0,now).actual
 if(!b.premature)return {...intro,actual,caption:'实际月龄 '+actual,anchor:b.birth}
 if(!b.due)return {...intro,actual,caption:'请补充预产期'}
 ages(b.due,0,b.due)
 const early=(Date.parse(b.due)-Date.parse(b.birth))/day
 if(early<=0||early>180)throw Error('请选择出生日期之后的预产期')
 const corrected=ages(b.birth,early,now).corrected
 return {...intro,actual,corrected,lead:'提前 '+early+' 天',anchor:b.due,
  caption:now<b.due?'距预产期 '+corrected:'纠正月龄 '+corrected}
}
function load(){
 try{const b=wx.getStorageSync(key);if(b&&b.birth){calculate(b);return b}}catch(e){}
 return {birth:'',due:'',premature:false}
}
function change(s,a,value){
 let b={...s.baby}
 if(a==='birth'){
   b.birth=value
   if(b.due&&(b.due<=b.birth||b.due>shift(b.birth,180)))b.due=''
 }
 if(a==='premature'){b.premature=!b.premature;b.due=''}
 if(a==='due')b.due=value
 if(a==='clearDates')b={birth:'',due:'',premature:false}
 try{
   calculate(b)
   if(b.birth)wx.setStorageSync(key,b)
   else wx.removeStorageSync(key)
   s.baby=b
 }catch(e){wx.showToast({title:e.message||'日期无法保存',icon:'none'})}
}
module.exports={today,calculate,load,change,key}
