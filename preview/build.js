const fs=require('node:fs')
const path=require('node:path')
const root=path.join(__dirname,'..','miniprogram')
const read=file=>fs.readFileSync(path.join(root,file),'utf8')
const mime={'.mp3':'audio/mpeg','.svg':'image/svg+xml','.jpg':'image/jpeg','.jpeg':'image/jpeg','.png':'image/png','.webp':'image/webp'}
const assets={}
function walk(dir,prefix=''){
  for(const d of fs.readdirSync(path.join(root,'assets',dir),{withFileTypes:true})){
    const rel=(dir?dir+'/':'')+d.name
    if(d.isDirectory())walk(rel,prefix)
    else{
      const ext=path.extname(d.name).toLowerCase()
      if(!mime[ext])continue
      const data='data:'+mime[ext]+';base64,'+fs.readFileSync(path.join(root,'assets',rel)).toString('base64')
      assets[rel]=data
      if(ext==='.mp3')continue
      assets[rel.replace(/\.[^.]+$/,'')]=data
      assets[d.name]=assets[d.name]||data
    }
  }
}
walk('')
const files=['app.wxss','utils/feature.wxss','custom-tab-bar/index.wxss','pages/home/index.wxss','pages/family/index.wxss','pages/members/index.wxss','pages/profile/index.wxss']
const styles=files.map(f=>read(f).replace(/@import[^\n]*\n?/g,'')).join('\n')
  .replace(/(^|\n)page\{/g,'$1body{')
  .replace(/(-?\d+)rpx/g,(_,n)=>'calc(var(--unit) * '+n+')')
  .replace(/ image(?=\s*[{,])/g,' img')
const modules=['age','model','space','records','care','sleep','stats','config','ui','outbox','sync','food','store','books','toys','calendar','trends','wishes','memories','fullbackup','kitchen','play','melody','player','publicAudio','music','backup','growth','hub','tabbar','layout','share','page','views'].map(name=>
  "modules['./"+name+"']=(()=>{const module={};\n"+read((name==='views'?'../preview/':'utils/')+name+'.js')+"\nreturn module.exports})();").join('\n')
const model=require('../miniprogram/utils/model')
const {ages}=require('../miniprogram/utils/age')
const pageUtil=require('../miniprogram/utils/page')
const assetSrc=p=>{const k=String(p||'').replace(/^\/assets\//,'');return assets[k]||assets[k.replace(/\.[a-z0-9]+$/i,'')]||assets[k.split('/').pop()]||''}
const views=require('./views')({assets,ages,...model,describe:pageUtil.describe,asset:assetSrc})
const sampleTime=Date.parse('2026-06-01T12:00:00+08:00')
const f=model.create('a','妈妈')
f.baby={name:'早安',birthday:'2025-04-25',earlyDays:42,note:'今天一起读一读小熊绘本。'}
f.members.push({name:'爸爸',id:'b',role:'carer'},{name:'奶奶',id:'c',role:'viewer'})
const items=[]
model.update(f,items,'a',{op:'add',id:'sample-01',kind:'milk',value:'160'},sampleTime)
const state=model.view(f,items,'a',sampleTime)
state.space={}
state.care={caregiver:{id:'a',name:'妈妈',role:'admin'},since:sampleTime,pending:null,canStart:true,canClaim:false}
const sample=['今天','宝宝档案','我家'].map((title,i)=>
  '<details class="sample" '+(i?'':'open')+'><summary>'+title+'</summary><div inert class="wrap '+(i===0?'home':i===2?'family':'profile')+'">'+
  [views.home,views.profile,views.family][i](state,i===0?'home':'family')+'</div></details>').join('')
const html=read('../preview/base.html').replace('/*style*/',()=>styles)
  .replace('<!--sample-->',()=>sample)
  .replace('/*code*/',()=>'const assets='+JSON.stringify(assets)+';\n'+modules+'\n'+read('../preview/ui.js'))
fs.writeFileSync(path.join(__dirname,'..','早安呀-离线演示.html'),html.replace(/[ \t]+$/gm,''))
