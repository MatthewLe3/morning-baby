const fs=require('node:fs')
const path=require('node:path')
const root=path.join(__dirname,'..','miniprogram')
const read=file=>fs.readFileSync(path.join(root,file),'utf8')
const assets=Object.fromEntries(fs.readdirSync(path.join(root,'assets'),{withFileTypes:true}).filter(d=>d.isFile()).map(d=>[d.name.split('.')[0],'data:image/svg+xml;base64,'+Buffer.from(read('assets/'+d.name)).toString('base64')]))
const styles=['app.wxss','pages/home/index.wxss'].map(read).join('\n')
  .replace(/(\d+)rpx/g,(_,n)=>'calc(var(--unit) * '+n+')').replace('.symbol image','.symbol img')
const modules=['age','model','space','records','care','sleep','stats','config','ui','outbox','sync','fullbackup','calendar','wishes','trends','memories','food','books','toys','kitchen','play','growth','melody','music','player','backup','hub','views','tabbar'].map(name=>
  "modules['./"+name+"']=(()=>{const module={};\n"+read((name==='views'?'../preview/':'utils/')+name+'.js')+"\nreturn module.exports})();").join('\n')
const model=require('../miniprogram/utils/model')
const {ages}=require('../miniprogram/utils/age')
const views=require('./views')({assets,ages,...model})
const sampleTime=Date.parse('2026-06-01T12:00:00+08:00')
const f=model.create('a','妈妈')
f.baby={name:'小宝',birthday:'2025-04-25',earlyDays:42,note:'今天一起读一读小熊绘本。'}
f.members.push({name:'爸爸',id:'b',role:'carer'},{name:'奶奶',id:'c',role:'viewer'})
const items=[]
model.update(f,items,'a',{op:'add',id:'sample-01',kind:'milk',value:'160'},sampleTime)
const state=model.view(f,items,'a',sampleTime)
state.space={}
const sample=['今日','宝宝档案','家庭与记录开关'].map((title,i)=>
  '<details class="sample" '+(i?'':'open')+'><summary>'+title+'</summary><div inert>'+
  [views.home,views.profile,views.family][i](state,'home')+'</div></details>').join('')
const res=read('../preview/base.html').replace('/*style*/',()=>styles)
  .replace('<!--sample-->',()=>sample)
  .replace('/*code*/',()=>'const assets='+JSON.stringify(assets)+';\n'+modules+'\n'+read('../preview/browser.js')+'\n'+read('../preview/ui.js'))
fs.writeFileSync(path.join(__dirname,'..','早安呀-离线演示.html'),res.replace(/[ \t]+$/gm,''))
