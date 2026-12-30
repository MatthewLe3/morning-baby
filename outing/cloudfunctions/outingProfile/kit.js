const {validate}=require('./child')
function check(ok){if(!ok)throw Error('invalid')}
const int=(x,max,min=0)=>check(Number.isInteger(x)&&x>=min&&x<=max)
function keys(o,allowed){check(o&&typeof o==='object'&&!Array.isArray(o)&&Object.keys(o).every(k=>allowed.split(' ').includes(k)))}
function list(a,n,fn){check(Array.isArray(a)&&a.length<=n);a.forEach(v=>fn(v))}
const day=x=>check(typeof x==='string'&&/^\d{4}-\d\d-\d\d$/.test(x)&&new Date(x).toISOString().slice(0,10)===x)
const time=x=>check(typeof x==='string'&&/^([01]\d|2[0-3]):[0-5]\d$/.test(x))
const bool=x=>check(typeof x==='boolean')
function point(a){
 keys(a,'name city address lat lng kind km category district stay date label fee minAge minHeight stroller solo')
 for(const k of ['name','city','address','category','district'])if(k in a)check(typeof a[k]==='string'&&a[k].length<=300)
 check(a.name&&Number.isFinite(a.lat)&&Math.abs(a.lat)<=90&&Number.isFinite(a.lng)&&Math.abs(a.lng)<=180)
 if(a.date)day(a.date)
 for(const [k,max] of Object.entries({kind:7,stay:240,label:7,fee:100000,minAge:216,minHeight:220,stroller:2,solo:2}))if(k in a)int(a[k],max,k==='kind'?-1:0)
 if('km'in a)check(Number.isFinite(a.km)&&a.km>=0)
}
const supplies=a=>list(a,50,x=>int(x,40))
function plan(p){
 keys(p,'stops time span mode adults kids cost packed extra rain solo nap travel rainSet party energy limit backup scene')
 list(p.stops,8,point)
 if(p.backup)list(p.backup,8,point)
 if(p.party)list(p.party,6,bool)
 time(p.time);int(p.span,2);int(p.mode,3);int(p.adults,6,1);int(p.kids,6,1);int(p.travel,720)
 for(const k of ['rain','solo','nap','rainSet'])if(k in p)bool(p[k])
 if('energy'in p)int(p.energy,2)
 if('limit'in p)int(p.limit,720)
 if('scene'in p)int(p.scene,5)
 check(p.cost.length===7);list(p.cost,7,v=>check(typeof v==='string'&&/^\d{0,6}(\.\d{0,2})?$/.test(v)&&v!=='.'))
 supplies(p.packed);supplies(p.extra)
}
function child(c){
 keys(c,'baby guide routine visited games selected height challenges')
 validate(c)
 keys(c.baby,'birth due premature');keys(c.guide,'alias face move love nap stay days name')
 bool(c.selected)
 if('height'in c)int(c.height,220)
 const r=c.routine
 keys(r,'times ride stroller');int(r.ride,6);bool(r.stroller)
 check(r.times.length===6&&r.times[0]&&r.times[5]);list(r.times,6,x=>{if(x!=='')time(x)})
 list(c.visited,1000,point)
 list(c.games,10000,a=>{keys(a,'id date');day(a.date);int(a.id,119)})
 if(c.challenges)list(c.challenges,10000,day)
}
function verify(k){
 check(Buffer.byteLength(JSON.stringify(k))<=450000)
 keys(k,'children active wishes likes plan plans extras settings templates must')
 list(k.children,6,child);int(k.active,k.children.length-1);check(k.children.some(c=>c.selected))
 list(k.wishes,1000,point);list(k.likes,120,v=>int(v,119))
 plan(k.plan);list(k.plans,12,a=>{plan(a);check(a.stops.length)})
 supplies(k.extras)
 if(k.settings)list(k.settings,1000,point)
 if(k.templates)list(k.templates,6,supplies)
 if(k.must)supplies(k.must)
 return k
}
module.exports={verify}
