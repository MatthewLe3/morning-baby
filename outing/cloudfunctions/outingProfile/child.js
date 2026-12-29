function valid(v){if(!v)throw Error('invalid')}
function date(s){
 valid(typeof s==='string'&&/^\d{4}-\d\d-\d\d$/.test(s)&&new Date(s).toISOString().slice(0,10)===s)
 return s
}
const today=()=>new Date(Date.now()+28800000).toISOString().slice(0,10)
function validate(raw){
 const {baby:b,guide:g}=raw
 const now=today()
 valid(typeof b.premature==='boolean'&&typeof b.birth==='string'&&typeof b.due==='string')
 if(b.birth)valid(date(b.birth)<=now)
 if(b.premature)valid(b.birth)
 if(b.due)valid(b.premature&&date(b.due)>b.birth&&Date.parse(b.due)-Date.parse(b.birth)<=180*86400000)
 valid(typeof g.name==='string'&&g.name.length<=8&&!/[\x00-\x1f]/.test(g.name))
 const guide={name:g.name}
 for(const [key,max] of Object.entries({alias:10,face:4,move:5,love:5,nap:11,stay:4})){
   valid(Number.isInteger(g[key])&&g[key]>=0&&g[key]<=max)
   guide[key]=g[key]
 }
 valid(Array.isArray(g.days)&&g.days.length<=10000)
 guide.days=[...new Set(g.days.map(date))].sort()
 valid(guide.days.every(day=>day<=now))
 const stats=progress(guide.days,now)
 return {baby:{birth:b.birth,due:b.due,premature:b.premature},guide,stats}
}
function progress(days,now){
 let best=0,run=0,last=-Infinity
 for(const day of days){
   const n=Date.parse(day)/86400000
   run=n===last+1?run+1:1
   best=Math.max(best,run);last=n
 }
 const streak=Date.parse(now)/86400000-last<=1?run:0
 return {asOf:now,total:days.length,streak,best,badges:[1,3,7,14,30].filter(n=>best>=n)}
}
module.exports={validate,progress}
