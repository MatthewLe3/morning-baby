// Build the offline sample from the same WXML, styles and page logic as WeChat.
const fs=require('fs'),path=require('path')
const read=p=>fs.readFileSync(path.join(__dirname,p),'utf8')
const css=(read('app/app.wxss')+read('app/custom-tab-bar/index.wxss')).replace(/^page/,'body').replace(/(\d+)rpx/g,(_,n)=>n/2+'px').replace(/image/g,'img').replace(/switch view/g,'switch div')
const art=Object.fromEntries(fs.readdirSync(path.join(__dirname,'app/art')).map(file=>[file,'data:image/svg+xml;base64,'+Buffer.from(read('app/art/'+file)).toString('base64')]))
const html=(read('app/pages/body.wxml')+read('app/custom-tab-bar/index.wxml')).replace(/<(\/?)view/g,'<$1div').replace(/<(\/?)text/g,'<$1span').replace(/<image/g,'<img').replace(/ src=/g,' data-src=')
function launch(){
 const app=document.querySelector('main')
 const val=(expr,data)=>Function(...Object.keys(data),'return ('+expr+')')(...Object.values(data))
 function fill(root,d){
   if(root.nodeType===3){root.textContent=interpolate(root.textContent,d);return}
   if(root.nodeType!==1)return
   if(root.hasAttribute('wx:for')){
     const list=d[root.getAttribute('wx:for').slice(2,-2)]
     root.removeAttribute('wx:for')
     for(const [index,item] of list.entries()){const copy=root.cloneNode(true);root.before(copy);fill(copy,{...d,item,index})}
     root.remove();return
   }
   for(const a of [...root.attributes]){
     const v=interpolate(a.value,d)
     if(a.name==='hidden')root.hidden=v==='true'
     else if(a.name==='data-src')root.src=art[v.split('/').pop()]
     else root.setAttribute(a.name,v)
   }
   for(const child of [...root.childNodes])fill(child,d)
   if(root.tagName==='PICKER'){
     const select=document.createElement('select')
     if(root.getAttribute('mode')==='multiSelector'){
       const [weeks,days]=d.age.gestation
       for(const week of weeks)for(const day of days)select.add(new Option(week+' + '+day))
       select.selectedIndex=d.age.selection[0]*7+d.age.selection[1]
       select.onchange=()=>page.act({currentTarget:root,detail:{value:[Math.floor(select.selectedIndex/7),select.selectedIndex%7]}})
       root.append(select);return
     }
     if(root.getAttribute('mode')==='date'){
       const input=document.createElement('input')
       input.type='date';input.value=root.getAttribute('value')
       input.min=root.getAttribute('start')||'1970-01-01';input.max=root.getAttribute('end')
       input.onchange=()=>{if(input.value)page.act({currentTarget:root,detail:{value:input.value}})}
       root.append(input);return
     }
     for(const label of root.getAttribute('range').split(','))select.add(new Option(label,label))
     select.selectedIndex=+root.getAttribute('value')
     select.onchange=()=>page.act({currentTarget:root,detail:{value:select.selectedIndex}})
     root.append(select)
   }
   if(root.hasAttribute('bindblur'))root.onblur=()=>{if(root.value!==root.getAttribute('value'))page.act({currentTarget:root,detail:{value:root.value}})}
   if(root.hasAttribute('bindconfirm'))root.onkeydown=e=>{if(e.key==='Enter')page.act({currentTarget:root,detail:{value:root.value}})}
   if(root.hasAttribute('bindtap'))root.onclick=()=>page.act({currentTarget:root})
 }
 function interpolate(s,d){return s.replace(/{{(.*?)}}/g,(_,x)=>val(x,d))}
 function draw(){const y=scrollY;app.innerHTML=html;fill(app,page.data);scrollTo(0,y)}
 page.setData=d=>{page.data=d;draw()}
 page.onLoad();draw()
}
fs.writeFileSync(path.join(__dirname,'review/早安呀-遛娃初版.html'),`<!doctype html><html lang="zh"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>早安呀 · 亲子探索</title><style>${css}
html{background:#e9eee8}body{max-width:430px;margin:auto;min-height:100vh}img{object-fit:cover}.tabs{max-width:430px;margin:auto}div{box-sizing:border-box}picker{display:block;position:relative}select,input[type=date]{position:absolute;inset:0;width:100%;opacity:0;cursor:pointer}[bindtap]{cursor:pointer;user-select:none}[bindtap]:active{transform:scale(.98)}@media(max-width:360px){.foot{padding:10px}.foot .go{padding:7px}.small{font-size:11px}}</style><main></main><script>
const html=${JSON.stringify(html)},art=${JSON.stringify(art)},wx={offlinePreview:true,cloud:{async callFunction({name,data}){
 if(name!=='outingWeather')return {result:{error:'网页仅预览地图交互，请在微信小程序中查询地点。'}}
 const url='https://api.open-meteo.com/v1/forecast?latitude='+data.lat+'&longitude='+data.lng+'&current=temperature_2m,weather_code&timezone=Asia%2FShanghai'
 const r=await fetch(url,{signal:AbortSignal.timeout(8000)})
 const {current:c}=await r.json()
 return {result:{temp:Math.round(c.temperature_2m),code:c.weather_code,at:c.time}}
}},removeStorageSync:k=>localStorage.removeItem(k),showModal:o=>o.success({confirm:confirm(o.content)}),getStorageSync:k=>JSON.parse(localStorage.getItem(k)),setStorageSync:(k,v)=>localStorage.setItem(k,JSON.stringify(v)),showToast:o=>alert(o.title),pageScrollTo:()=>scrollTo(0,0)}
let page;function Page(p){page=p}
const module={}
const ageModule={},calendarModule={}
;(function(module){
${read("app/age.js")}
})(ageModule)
;(function(module,require){
${read("app/calendar.js")}
})(calendarModule,()=>ageModule.exports)
const exploreModule={};(function(module){
${read("app/explore.js")}
})(exploreModule)
const profileModule={};(function(module){
${read("app/profile.js")}
})(profileModule)
const guideModule={};(function(module){
${read("app/guide.js")}
})(guideModule)
const childModule={}
const require=k=>k==="./companion"?childModule.exports:k==="./guide"?guideModule.exports:k==='./calendar'?calendarModule.exports:k==='./explore'?exploreModule.exports:k==="./profile"?profileModule.exports:${JSON.stringify(require('./app/navigation'))}
;(function(module,require){
${read('app/companion.js')}
})(childModule,require)
${read('app/controller.js')}
module.exports(0)
;${launch.toString()}
launch()
</script></html>`)
