// Only a coarse grid is used for weather. Never persist the supplied coordinates.
const cache=new Map()
exports.main=async ({lat,lng})=>{
 if(!Number.isFinite(lat)||!Number.isFinite(lng)||Math.abs(lat)>90||Math.abs(lng)>180)return {error:'位置无效'}
 const latitude=lat.toFixed(1),longitude=lng.toFixed(1),id=latitude+','+longitude
 const old=cache.get(id)
 if(old&&old.until>Date.now())return old.info
 try{
   const query=new URLSearchParams({latitude,longitude,current:'temperature_2m,weather_code',timezone:'Asia/Shanghai'})
   const r=await fetch('https://api.open-meteo.com/v1/forecast?'+query,{signal:AbortSignal.timeout(7500)})
   if(!r.ok)throw Error('weather')
   const {current}=await r.json()
   if(!current||!Number.isFinite(current.temperature_2m)||!Number.isInteger(current.weather_code)||!current.time)throw Error('format')
   const info={temp:Math.round(current.temperature_2m),code:current.weather_code,at:current.time}
   if(cache.size>=128)cache.delete(cache.keys().next().value)
   cache.set(id,{until:Date.now()+600000,info})
   return info
 }catch(e){return {error:'天气暂时不可用'}}
}
