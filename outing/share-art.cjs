const {chromium}=require('playwright')
const fs=require('node:fs')
const art=name=>fs.readFileSync('app/art/'+name+'.svg','utf8')
;(async()=>{
 const browser=await chromium.launch({executablePath:process.env.DEMO_BROWSER||'C:/Program Files/Google/Chrome/Application/chrome.exe'})
 try{
   fs.mkdirSync('app/share',{recursive:true})
   const page=await browser.newPage({viewport:{width:500,height:400},deviceScaleFactor:1.5})
   await page.setContent('<style>body{margin:0;background:#fcfaf3;color:#155d47;text-align:center;font:22px "Microsoft YaHei"}svg{display:block;width:100%}b{display:block;font-size:38px;margin:17px auto 8px}span{letter-spacing:4px}</style>'+art('park')+'<b>早安呀</b><span>亲子出游 · 日常陪玩</span>')
   await page.screenshot({path:'app/share/card.png'})
   await page.setViewportSize({width:200,height:200})
   await page.setContent('<style>body{margin:0;background:#fff0c8}svg{width:100%}</style>'+art('sun'))
   await page.screenshot({path:'app/share/icon.png'})
 }finally{await browser.close()}
})()
