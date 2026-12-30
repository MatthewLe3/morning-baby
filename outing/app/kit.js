const T=require('./travel'),calendar=require('./calendar'),guide=require('./guide')
const storage='outing.kit.v1'
function kid(){return {baby:{birth:'',due:'',premature:false},guide:guide.defaults(),routine:T.defaults(),visited:[],games:[],selected:true}}
function load(){
 const blank={children:[kid()],active:0,wishes:[],likes:[],plan:T.draft(),plans:[],extras:[]}
 try{return {...blank,...(wx.getStorageSync(storage)||{})}}catch(e){return blank}
}
function save(k){wx.setStorageSync(storage,k)}
function ageBand(b){
 if(!b.birth||b.premature&&!b.due)return 0
 const start=b.premature?b.due:b.birth,t=calendar.today()
 const m=(Number(t.slice(0,4))-Number(start.slice(0,4)))*12+Number(t.slice(5,7))-Number(start.slice(5,7))-(t.slice(8)<start.slice(8)?1:0)
 return [6,12,18,24,Infinity].findIndex(v=>m<v)+1
}
const {games,filters}=require('./catalog')
function passport(c){
 const dates=[...new Set([...c.guide.days,...(c.challenges||[]),...c.games.map(g=>g.date),...c.visited.map(g=>g.date)])].sort().reverse()
 let streak=0
 for(let i=0;i<dates.length;i++){
  const diff=(Date.parse(calendar.today())-Date.parse(dates[i]))/86400000
  if(diff!==i)break
  streak++
 }
 const cities=new Set(c.visited.map(p=>p.city).filter(Boolean)).size
 const month=c.visited.filter(p=>p.date.startsWith(calendar.today().slice(0,7))).length
 const kinds=T.kinds.map((name,i)=>[name+'初见',c.visited.filter(p=>p.kind===i).length,1])
 const count=new Set(c.games.map(g=>g.id)).size
 const awards=[['公园观察员',c.visited.filter(p=>p.kind===0).length,3],['动物朋友',c.visited.filter(p=>[1,2,4].includes(p.kind)).length,2],['城市旅人',cities,2],['玩法达人',new Set(c.games.map(g=>games[g.id].values[3])).size,5],['每日相伴',streak,7]]
 awards.push(...kinds,['向海出发',c.visited.filter(p=>/海滩|海岸|沙滩|海滨|海边/.test(p.name)).length,1],['公园探险家',kinds[0][1],5],['小小博物家',kinds[7][1],3],['小小阅读家',c.games.filter(g=>games[g.id].values[2]===3).length,10],['三城漫游',cities,3],['周末旅行家',c.visited.filter(a=>[0,6].includes(new Date(a.date).getUTCDay())).length,5])
 for(const n of [1,5,10,30,60,100])awards.push([n+' 种新玩法',count,n],[n+' 天相伴',dates.length,n])
 const art=['park','zoo','trail','bear','book','park','sea','zoo','book','farm','bear','cafe','museum']
 const tones=['#c2e8cc','#ffe39e','#badfeb','#f6c6b7','#e9cee5','#dce5a5']
 const list=awards.map(([title,n,goal],i)=>({title,n,goal,serial:String(i+1).padStart(2,'0'),tone:tones[i%tones.length],art:art[i%art.length],done:n>=goal,left:Math.max(0,goal-n)}))
 return {month,cities,streak,total:c.visited.length,unlocked:list.filter(a=>a.done).length,next:list.filter(a=>!a.done).sort((a,b)=>a.left-b.left)[0]||null,awards:list}
}
module.exports={load,save,kid,filters,games,ageBand,passport,storage}
