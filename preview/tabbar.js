// 生成独立的底栏本地预览：早安呀-底栏预览.html
// 只用于查看五栏顺序、选中态、尺寸与安全区；真实页面由微信小程序渲染。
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
const tabs=JSON.stringify(TABS)
function frame(id,width,selected){
  return `<figure class="phone" data-frame="${id}" data-width="${width}" style="--w:${width}px">
  <div class="screen">
    <div class="nav">早安呀~</div>
    <div class="content">
      <div class="hero"><strong>早安的一天</strong><span>底栏预览 · 非真实页面数据</span></div>
      <div class="card"></div><div class="card short"></div>
    </div>
    <nav class="bar" aria-label="主菜单"></nav>
  </div>
  <figcaption>${id==='home'?'首页选中 · 暖橙太阳居中':id==='narrow'?'320 宽窄屏 · 听听选中（不遮挡内容）':'非首页选中 · 太阳变浅、当前栏目高亮'}</figcaption>
</figure>`
}
const html=`<!doctype html>
<html lang="zh-CN">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>早安呀~ · 居中底栏本地预览</title>
<style>
*{box-sizing:border-box}
body{margin:0;background:#f3ebde;color:#49332A;font:15px/1.6 system-ui,'Microsoft YaHei',sans-serif}
header{padding:26px 28px 6px}
h1{margin:0;font-size:24px}
header p{margin:8px 0 0;color:#80665A;font-size:13px}
.stage{display:flex;flex-wrap:wrap;gap:26px;padding:24px 28px 44px;align-items:flex-start}
figure{margin:0}
figcaption{margin-top:12px;font-size:13px;color:#80665A;text-align:center}
.phone{background:#3b2a20;border-radius:38px;padding:10px;box-shadow:0 18px 40px #5d3b1f2e}
.screen{position:relative;width:var(--w);height:640px;border-radius:30px;overflow:hidden;background:#FFF9EF}
.nav{height:52px;display:flex;align-items:center;justify-content:center;font-weight:600;color:#49332A}
.content{padding:6px 14px 0}
.hero{background:linear-gradient(125deg,#ffebc7,#ffdda1);border-radius:20px;padding:18px;display:flex;flex-direction:column;gap:4px}
.hero strong{font-size:19px}
.hero span{font-size:12px;color:#8a5a35}
.card{height:76px;border-radius:16px;background:#fffefd;border:1px solid #f0e2d4;margin-top:12px}
.card.short{height:120px}
/* 底栏：与 custom-tab-bar/index.wxss 同一组尺寸（375 视口 1rpx = 0.5px） */
.bar{position:absolute;left:10px;right:10px;bottom:calc(6px + env(safe-area-inset-bottom));height:74px;padding:0 4px;
  background:#FFFAF2;border-radius:24px;box-shadow:0 4px 14px rgba(110,62,24,.14),0 0 0 1px rgba(244,232,216,.9);
  display:flex;align-items:stretch}
.screen.tall .bar{height:84px}
.item{position:relative;flex:1;min-width:0;min-height:44px;display:flex;flex-direction:column;align-items:center;justify-content:center;
  padding-top:3px;border:0;background:none;font:inherit;color:inherit;cursor:pointer}
.item:active{opacity:.72}
.pill{width:46px;height:28px;border-radius:14px;display:flex;align-items:center;justify-content:center;transition:background-color .18s}
.icon{width:22px;height:22px;display:block}
.item.on .pill{background:#FFE7CB}
.label{margin-top:2px;font-size:13px;line-height:1.15;color:#80665A;white-space:nowrap}
.item.on .label{color:#9E431D;font-weight:700}
.center{justify-content:flex-end;padding:0 0 6px}
.center .label{margin-top:0}
.sun{position:absolute;top:-19px;left:50%;margin-left:-31px;width:54px;height:54px;border-radius:50%;border:4px solid #FFFAF2;
  display:flex;align-items:center;justify-content:center;background:#FFECD6;box-shadow:0 3px 8px rgba(158,67,29,.16);transition:background-color .18s}
.sun.live{background:#FFB565}
.sun-icon{width:34px;height:34px;display:block}
.tools{margin-top:10px;display:flex;gap:6px;justify-content:center;flex-wrap:wrap}
.tools button{border:0;border-radius:12px;background:#fbefde;color:#7b401f;padding:6px 10px;font:13px inherit;cursor:pointer}
.tools button.on{background:#9E431D;color:#fff}
.toast{position:fixed;left:50%;bottom:28px;transform:translateX(-50%);background:#523c30;color:#fff;border-radius:14px;padding:9px 16px;font-size:13px;opacity:0;transition:opacity .2s;pointer-events:none}
.toast.show{opacity:1}
</style>
<header>
  <h1>早安呀~ · 居中底栏预览</h1>
  <p>五栏顺序：吃饭 / 陪伴 / 今天 / 听听 / 我家。点击各手机底栏可切换选中态；「今天」重复点击仅回顶部。参考 375 宽：高 74、左右留白 10、圆角 24、中心圆 54、外圈 4、上浮超底栏 19。</p>
</header>
<main class="stage">
  ${frame('home',375,2)}
  ${frame('other',375,1)}
  ${frame('narrow',320,3)}
</main>
<div class="toast" id="toast" role="status"></div>
<script>
const TABS=${tabs}
const ICONS=${JSON.stringify(icons)}
document.querySelectorAll('.phone').forEach(phone=>{
  const bar=phone.querySelector('.bar')
  let selected=Number(phone.dataset.frame==='home'?2:phone.dataset.frame==='narrow'?3:1)
  const draw=()=>{
    bar.innerHTML=''
    TABS.forEach((tab,index)=>{
      const b=document.createElement('button')
      b.className='item'+(tab.key==='home'?' center':'')+(selected===index?' on':'')
      b.type='button'
      b.setAttribute('aria-label',tab.label)
      if(tab.key==='home'){
        b.innerHTML='<span class="sun '+(selected===index?'live':'dim')+'"><img class="sun-icon" alt="" src="'+ICONS[selected===index?'sun-on':'sun-off']+'"></span><span class="label">'+tab.label+'</span>'
      }else{
        b.innerHTML='<span class="pill"><img class="icon" alt="" src="'+ICONS[tab.key+(selected===index?'-on':'')+'"]"></span><span class="label">'+tab.label+'</span>'
      }
      b.addEventListener('click',()=>{
        if(selected===index){
          if(tab.key==='home'){
            phone.querySelector('.screen').scrollTop=0
            showToast('再次点击「今天」：回到顶部，不重置输入、播放和计时')
          }
          return
        }
        selected=index;draw()
      })
      bar.appendChild(b)
    })
    phone.querySelectorAll('.tools button').forEach(btn=>btn.classList.toggle('on',Number(btn.dataset.index)===selected))
  }
  if(phone.dataset.frame==='other'){
    const tools=document.createElement('div')
    tools.className='tools'
    ;[0,1,3,4].forEach(i=>{
      const btn=document.createElement('button')
      btn.type='button';btn.dataset.index=i;btn.textContent=TABS[i].label
      btn.addEventListener('click',()=>{selected=i;draw()})
      tools.appendChild(btn)
    })
    phone.appendChild(tools)
  }
  draw()
})
let timer
function showToast(text){
  const el=document.getElementById('toast')
  el.textContent=text;el.classList.add('show')
  clearTimeout(timer);timer=setTimeout(()=>el.classList.remove('show'),2200)
}
</script>
</html>
`
fs.writeFileSync(path.join(root,'早安呀-底栏预览.html'),html.replace(/[ \t]+$/gm,''))
console.log('built 早安呀-底栏预览.html')
