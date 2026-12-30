const {validate}=require('./child')
const {randomBytes}=require('crypto')
const collections=['outing_users','outing_favorites','outing_trips','outing_preferences']
function check(ok){if(!ok)throw new RangeError('invalid')}
function num(n,max){check(Number.isInteger(n)&&n>=0&&n<=max);return n}
function str(v,max){check(typeof v==='string'&&v.length<=max);return v}
function unique(list,max,normalize,key=x=>x){
 check(Array.isArray(list)&&list.length<=max)
 const out=list.map(x=>normalize(x))
 check(new Set(out.map(key)).size===out.length)
 return out
}
function place(b){
 check(b&&b.name&&Number.isFinite(b.lat)&&Math.abs(b.lat)<=90&&Number.isFinite(b.lng)&&Math.abs(b.lng)<=180)
 return {name:str(b.name,100),city:str(b.city,80),address:str(b.address,300),lat:b.lat,lng:b.lng}
}
function trip(t){
 check(t)
 if(t.venue)return {venue:place(t.venue),kind:num(t.kind,7),travel:num(t.travel,720),start:num(t.start,4)}
 return {area:num(t.area,2),dest:num(t.dest,5),start:num(t.start,4)}
}
function normalize(data){
 check(data&&data.prefs)
 const p=data.prefs
 return {
   favorites:unique(data.favorites,6,x=>num(x,5)),
   bookmarks:unique(data.bookmarks,150,place,b=>JSON.stringify([b.lat,b.lng,b.name])),
   liked:unique(data.liked,5,x=>num(x,4)),
   trips:unique(data.trips,90,trip,JSON.stringify),
   prefs:{months:num(p.months,60),mode:num(p.mode,3),duration:num(p.duration,3),
     budget:num(p.budget,3),stage:num(p.stage,3),facility:num(p.facility,3),interest:num(p.interest,8)}
 }
}
function empty(){
 return {favorites:[],bookmarks:[],liked:[],trips:[],prefs:{months:12,mode:0,duration:0,budget:0,stage:0,facility:0,interest:0}}
}
// All four documents share the same server-derived owner and transaction.
async function run(tx,owner,event){
 if(!owner)return {error:'请在微信中使用'}
 if(!event||!['read','save','delete','childRead','childSave','childDelete','kitRead','kitSave','kitDelete','kitClearChildren'].includes(event.op))return {error:'操作无效'}
 const ref=i=>tx.collection(collections[i]).doc(owner)
 async function read(i){
   try{
     const r=await ref(i).get()
     return r.data?r.data.payload:null
   }catch(e){
     if(Number(e.errCode||e.code)===-501001&&/^(document|collection)\.get:fail.*Document not found/i.test(e.message||e.errMsg||''))return null
     throw e
   }
 }
 const user=await read(0)
 const version=user?user.version:''
 if(event.op.startsWith('kit')){
   const account=require('crypto').createHash('sha256').update(owner).digest('hex')
   const current=user&&user.kit,rev=current?current.rev:''
   if(event.op==='kitRead')return {data:{account,rev,record:current?JSON.parse(current.json):null}}
   if(event.rev!==rev||event.account!==account)return {error:'探索资料已更新，请重新同步'}
   if(event.op==='kitDelete'){
     if(current){const {kit,...rest}=user;await ref(0).set({data:{payload:rest}})}
     return {data:{account,rev:''}}
   }
   let record
   if(event.op==='kitClearChildren'){
     if(!current)return {data:{account,rev:''}}
     record=JSON.parse(current.json)
     const {children,active,...other}=record
     record=other
   }else{
     try{record=require('./kit').verify(event.record)}catch(e){return {error:'请检查探索资料格式或容量'}}
   }
   const kit={rev:randomBytes(16).toString('hex'),json:JSON.stringify(record)}
   const root=user||{version:randomBytes(16).toString('hex')}
   if(!user){
     const d=empty()
     for(const [i,payload] of [[1,{favorites:[],bookmarks:[],liked:[]}],[2,{trips:[]}],[3,d.prefs]])
       await ref(i).set({data:{payload}})
   }
   await ref(0).set({data:{payload:{...root,kit}}})
   return {data:{account,rev:kit.rev,createdVersion:user?'':root.version}}
 }
 if(event.op==='childRead'||event.op==='childSave'||event.op==='childDelete'){
   const current=user&&user.child
   const rev=current?current.rev:''
   const account=require('crypto').createHash('sha256').update(owner).digest('hex')
   if(event.op==='childRead')return {data:{account,rev,record:current?validate(current.record):null}}
   if(event.rev!==rev||event.account!==account)return {error:'档案已更新，请重新同步'}
   if(event.op==='childDelete'){
     if(current){
       const {child,...rest}=user
       await ref(0).set({data:{payload:rest}})
     }
     return {data:{rev:'',account,record:null}}
   }
   let record
   try{record=validate(event.record)}catch(e){return {error:'请核对宝宝档案和挑战日期'}}
   const child={rev:randomBytes(16).toString('hex'),record}
   const root=user||{version:randomBytes(16).toString('hex')}
   if(!user){
     const d=empty()
     for(const [i,payload] of [[1,{favorites:[],bookmarks:[],liked:[]}],[2,{trips:[]}],[3,d.prefs]])
       await ref(i).set({data:{payload}})
   }
   await ref(0).set({data:{payload:{...root,child}}})
   return {data:{account,...child,createdVersion:user?'':root.version}}
 }
 if(event.op==='read'){
   if(!user)return {version,data:empty()}
   const favorites=await read(1),plans=await read(2),prefs=await read(3)
   if(!favorites||!plans||!prefs)throw Error('incomplete')
   return {version,data:normalize({...favorites,trips:plans.trips,prefs})}
 }
 if(event.version!==version)return {error:'数据已更新，请到“我的”刷新后重试'}
 if(event.op==='delete'){
   if(user)for(let i=3;i>=0;i--)await ref(i).remove()
   return {version:'',data:empty()}
 }
 let clean
 try{clean=normalize(event.data)}catch(e){return {error:'内容格式有误或收藏已满'}}
 const {favorites,bookmarks,liked,trips,prefs}=clean
 const next=randomBytes(16).toString('hex')
 const values=[{...user,version:next},{favorites,bookmarks,liked},{trips},prefs]
 for(let i=0;i<values.length;i++)await ref(i).set({data:{payload:values[i]}})
 return {version:next,data:clean}
}
module.exports={run,normalize,empty,collections}
