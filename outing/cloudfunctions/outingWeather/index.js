// Only a coarse grid is used for weather. Never persist the supplied coordinates.
const cache=new Map()
exports.main=async ({lat,lng})=>{
 if(!Number.isFinite(lat)||!Number.isFinite(lng)||Math.abs(lat)>90||Math.abs(lng)>180)return {error:'位置无效'}
 const latitude=lat.toFixed(1),longitude=lng.toFixed(1),id=latitude+','+longitude
 const old=cache.get(id)
 if(old&&old.until>Date.now())return old.info
 try{
   const query=new URLSearchParams({latitude,longitude,current:'temperature_2m,weather_code',timezone:'Asia/Shanghai',forecast_days:7,hourly:'temperature_2m,apparent_temperature,precipitation_probability,weather_code,wind_speed_10m,uv_index',daily:'weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max,sunrise,sunset'})
   const r=await fetch('https://api.open-meteo.com/v1/forecast?'+query,{signal:AbortSignal.timeout(7500)})
   if(!r.ok)throw Error('weather')
   const {current,hourly:h,daily:d}=await r.json()
   if(!current||!Number.isFinite(current.temperature_2m)||!Number.isInteger(current.weather_code)||!current.time)throw Error('format')
   const info={temp:Math.round(current.temperature_2m),code:current.weather_code,at:current.time}
   const round=n=>Number.isFinite(n)?Math.round(n):null
   info.hours=h.time.map((at,i)=>({at,temp:round(h.temperature_2m[i]),feel:round(h.apparent_temperature[i]),rain:round(h.precipitation_probability[i]),wind:round(h.wind_speed_10m[i]),uv:round(h.uv_index[i]),code:h.weather_code[i]})).filter(x=>x.at>=current.time.slice(0,13)+':00').slice(0,24)
   info.days=d.time.map((date,i)=>({date,low:round(d.temperature_2m_min[i]),high:round(d.temperature_2m_max[i]),rain:round(d.precipitation_probability_max[i]),code:d.weather_code[i],rise:d.sunrise[i].slice(11,16),set:d.sunset[i].slice(11,16)}))
   if(cache.size>=128)cache.delete(cache.keys().next().value)
   cache.set(id,{until:Date.now()+600000,info})
   return info
 }catch(e){return {error:'天气暂时不可用'}}
}
