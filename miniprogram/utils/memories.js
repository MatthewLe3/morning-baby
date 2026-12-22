// 一年前的今天：只匹配真实存在的公历日期；2 月 29 日只在去年也为闰年时出现，不映射到 2 月 28 日。
function isLeap(y){return y%4===0&&(y%100!==0||y%400===0)}
const pad=n=>String(n).padStart(2,'0')
function pastDate(date,years=1){
  if(typeof date!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(date))return null
  const [y,m,d]=date.split('-').map(Number)
  const ty=y-years
  if(ty<1900)return null
  if(m===2&&d===29&&!isLeap(ty))return null
  const target=ty+'-'+pad(m)+'-'+pad(d)
  const when=new Date(Date.UTC(ty,m-1,d))
  return when.getUTCFullYear()===ty&&when.getUTCMonth()===m-1&&when.getUTCDate()===d?target:null
}
function key(date,id){return date+'|'+id}
// 只展示未被隐藏的真实往年记录；空白或全部隐藏时返回空数组，由界面决定不渲染模块。
function visible(records,date,hidden){
  return (records||[]).filter(r=>r&&!r.hidden&&!((hidden||[]).includes(key(date,r.id)))).slice(0,3)
}
module.exports={pastDate,visible,key,isLeap}
