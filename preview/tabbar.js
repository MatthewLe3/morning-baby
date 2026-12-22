// 生成独立的底栏本地预览：早安呀-底栏预览.html（任务 005 新底栏）
const fs=require('node:fs')
const path=require('node:path')
const root=path.join(__dirname,'..')
const read=f=>fs.readFileSync(path.join(root,'miniprogram/assets/tab',f),'utf8').trim()
const icon=name=>'data:image/svg+xml;base64,'+Buffer.from(read(name+'.svg')).toString('base64')
const {TABS}=require('../miniprogram/utils/tabbar')
const icons={}
for(const t of TABS){
  if(t.key==='home'){icons['sun-on']=icon('sun-on');icons['sun-off']=icon('sun-off')}
  else{icons[t.key]=icon(t.key);icons[t.key+'-on']=icon(t.key+'-on')}
}
function frame(id,width,selected){
  return `<figure class="phone" data-frame="${id}" data-width="${width}" style="--w:${width}px">
  <div class="screen">
    <div class="content"><div class="title">早安</div><div class="card"></div><div class="card short"></div></div>
    <nav class="bar" aria-label="主菜单"></nav>
  </div>
  <figcaption>${id==='home'?'首页选中 · 暖橙太阳居中':id==='narrow'?'320 宽窄屏 · 听听选中（短线+加粗，无底块）':'非首页选中 · 太阳变浅、当前栏目短线加粗'}</figcaption>
</figure>`
}
const html=`<!doctype html>
<html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>早安呀~ · 居中底栏本地预览</title>
<style>
*{box-sizing:border-box}
body{margin:0;background:#F4F0E7;color:#372F29;font:15px/1.6 -apple-system,BlinkMacSystemFont,"PingFang SC","Microsoft YaHei",sans-serif}
header{padding:26px 28px 6px}
h1{margin:0;font-size:24px;font-family:"Songti SC","STSong",serif}
header p{margin:8px 0 0;color:#76695D;font-size:13px}
.stage{display:flex;flex-wrap:wrap;gap:26px;padding:24px 28px 44px;align-items:flex-start}
figure{margin:0}
figcaption{margin-top:10px;font-size:13px;color:#76695D;text-align:center}
.phone{background:#2F2A25;border-radius:38px;padding:10px;box-shadow:0 14px 34px #372f2924}
.screen{position:relative;width:var(--w);height:640px;border-radius:30px;overflow:hidden;background:#FCFAF5}
.content{padding:18px 20px 0}
.title{font-family:"Songti SC","STSong",serif;font-size:26px;font-weight:600}
.card{height:96px;border-radius:22px;background:#F7E8D3;margin-top:16px}
.card.short{height:150px;background:#F7F3EA}
.bar{position:absolute;left:0;right:0;bottom:0;height:calc(58px + env(safe-area-inset-bottom));padding:0 7px env(safe-area-inset-bottom);
  background:#FFFFFF;border-top:1px solid #EAE4D9;display:flex;align-items:stretch}
.item{position:relative;flex:1;min-width:0;min-height:44px;display:flex;flex-direction:column;align-items:center;justify-content:center;padding-top:5px;border:0;background:none;font:inherit;color:inherit;cursor:pointer}
.item:active{opacity:.72}
.indicator{position:absolute;top:0;left:50%;margin-left:-13px;width:26px;height:3px;border-radius:2px;background:#A55028;opacity:0}
.item.on .indicator{opacity:1}
.icon{width:23px;height:23px;display:block}
.label{margin-top:2px;font-size:12px;line-height:1.2;color:#76695D}
.item.on .label{color:#A55028;font-weight:700}
.center{justify-content:flex-end;padding:0 0 4px}
.center .label{margin-top:0}
.sun{position:absolute;top:-19px;left:50%;margin-left:-27px;width:54px;height:54px;box-sizing:border-box;border-radius:50%;border:4px solid #FFFFFF;display:flex;align-items:center;justify-content:center;background:#FFECD6}
.sun.live{background:#FFB565}
.sun.dim{width:48px;height:48px;margin-left:-24px;top:-16px}
.sun-icon{width:32px;height:32px;display:block}
.toast{position:fixed;left:50%;bottom:28px;transform:translateX(-50%);background:#372F29;color:#FCFAF5;border-radius:14px;padding:9px 16px;font-size:13px;opacity:0;transition:opacity .2s;pointer-events:none}
.toast.show{opacity:1}
</style>
<header><h1>早安呀~ · 居中底栏预览</h1><p>固定五栏：吃饭 / 陪伴 / 今天 / 听听 / 我家。参考 375 宽：全宽底栏、分隔线 #EAE4D9、中间小太阳 #FFB565（未选 #FFECD6）；其他四项选中只保留短线 #A55028 与加粗文字，去掉多余底块。</p></header>
<main class="stage">${frame('home',375,2)}${frame('other',375,1)}${frame('narrow',320,3)}</main>
<div class="toast" id="toast" role="status"></div>
<script>
const TABS=${JSON.stringify(TABS)}
const ICONS=${JSON.stringify(icons)}
function showToast(text){const t=document.getElementById('toast');t.textContent=text;t.classList.add('show');clearTimeout(showToast.t);showToast.t=setTimeout(()=>t.classList.remove('show'),1800)}
document.querySelectorAll('.phone').forEach(phone=>{
  const bar=phone.querySelector('.bar');let selected=Number(phone.dataset.frame==='home'?2:phone.dataset.frame==='narrow'?3:1)
  const draw=()=>{
    bar.innerHTML=''
    TABS.forEach((tab,index)=>{
      const b=document.createElement('button');b.type='button';b.className='item'+(tab.key==='home'?' center':'')+(selected===index?' on':'')
      b.setAttribute('aria-label',tab.label)
      b.innerHTML=tab.key==='home'
        ?'<span class="sun '+(selected===index?'live':'dim')+'"><img class="sun-icon" alt="" src="'+ICONS[selected===index?'sun-on':'sun-off']+'"></span><span class="label">'+tab.label+'</span>'
        :'<span class="indicator"></span><img class="icon" alt="" src="'+ICONS[tab.key+(selected===index?'-on':'')]+'"><span class="label">'+tab.label+'</span>'
      b.addEventListener('click',()=>{
        if(selected===index){if(tab.key==='home')showToast('再次点击「今天」：回到顶部，不重置输入、播放和计时');return}
        selected=index;draw()
      })
      bar.appendChild(b)
    })
  }
  draw()
})
</script>
</html>`
fs.writeFileSync(path.join(root,'早安呀-底栏预览.html'),html)
