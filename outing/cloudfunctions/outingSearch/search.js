const facilities=['母婴室','公共厕所','商场','停车场','便利店','餐厅','地铁站']
const keywords=['公园','海洋馆','动物园','儿童图书馆','亲子农场','儿童乐园','亲子餐厅','博物馆']
function distance(a,b){
 const rad=Math.PI/180
 const x=Math.sin((a.lat-b.lat)*rad/2)**2+Math.cos(a.lat*rad)*Math.cos(b.lat*rad)*Math.sin((a.lng-b.lng)*rad/2)**2
 return 12742*Math.asin(Math.min(1,Math.sqrt(x)))
}
function valid(p){
 return p&&Number.isFinite(p.lat)&&Math.abs(p.lat)<=90&&Number.isFinite(p.lng)&&Math.abs(p.lng)<=180
}
const centers=require('./centers.json')
const cache=new Map()
async function search({lat,lng,scope,kind,center=-1,facility},get){
 if(!Number.isInteger(center)||center< -1||center>=centers.length)throw Error('invalid')
 const extra=facility!==undefined
 if(extra&&(!Number.isInteger(facility)||!facilities[facility]||scope!==0))throw Error('invalid')
 const manual=centers[center]
 if(manual){lat=manual[1];lng=manual[2]}
 const point={lat,lng}
 if(!valid(point)||![0,1].includes(scope)||!Number.isInteger(kind)||!keywords[kind])throw Error('invalid')
 const keyword=extra?facilities[facility]:keywords[kind]
 const key=[center,scope,keyword].join('/')
 const cached=manual&&cache.get(key)
 if(cached&&cached.until>Date.now())return cached.value
 const here=manual?{address_component:{city:manual[0]+'市'},ad_info:{}}:(await get('geocoder/v1/',{location:lat+','+lng,get_poi:0})).result
 const city=here.address_component.city||here.address_component.province
 if(!city)throw Error('city')
 let targets=[city]
 if(scope){
   const levels=(await get('district/v1/list',{})).result
   const cities=levels[1].filter(p=>!['11','12','31','50'].includes(String(p.id).slice(0,2))).concat(levels[0].filter(p=>['北京市','上海市','天津市','重庆市'].includes(p.fullname)))
   const choices=cities.filter(p=>String(p.id).endsWith('00')&&valid(p.location)&&p.fullname&&p.fullname!==city&&
     !['市辖区','县'].includes(p.fullname)&&String(p.id).slice(0,4)!==String(here.ad_info.adcode).slice(0,4)&&distance(point,p.location)<=180)
   choices.sort((a,b)=>distance(point,a.location)-distance(point,b.location))
   targets=[...new Set(choices.map(p=>p.fullname))].slice(0,3)
 }
 const results=[],missed=[]
 let quota=false
 for(const target of targets){
   const query={keyword,page_size:20,boundary:scope?'region('+target+',0)':'nearby('+lat+','+lng+',1000,1)'}
   if(!scope)query.orderby='_distance'
   try{
     const res=await get('place/v1/search',query)
     for(const p of res.data||[]){
       if(!p.title||!valid(p.location))continue
       const km=distance(point,p.location)
       const area=(p.ad_info||{}).city||target
       if(scope?(area===city||area!==target||km>180):km>15)continue
       results.push({district:p.ad_info&&p.ad_info.district||'',category:p.category||'',name:p.title,city:area,address:p.address||'地址待确认',km:+km.toFixed(1),lat:p.location.lat,lng:p.location.lng})
     }
   }catch(err){
     if(err.mapCode===111||targets.length===1)throw err
     if(err.mapCode===121){
       if(!results.length)throw err
       quota=true
       missed.push(...targets.slice(targets.indexOf(target)))
       break
     }
     missed.push(target)
   }
 }
 if(targets.length&&targets.length===missed.length)throw Error('places')
 results.sort((a,b)=>a.km-b.km)
 const value={city,targets,missed,quota,results:results.slice(0,60)}
 if(manual&&!missed.length)cache.set(key,{until:Date.now()+300000,value})
 return value
}
module.exports={search,distance}
