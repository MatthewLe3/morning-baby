const {chromium}=require('playwright')
const {pathToFileURL}=require('url')
;(async()=>{
 const browser=await chromium.launch({executablePath:process.env.DEMO_BROWSER||'C:/Program Files/Google/Chrome/Application/chrome.exe',headless:true})
 try{
 const p=await browser.newPage({viewport:{width:390,height:844}})
 p.setDefaultTimeout(2500)
 p.on('pageerror',e=>console.log(e.message))
 await p.goto(pathToFileURL('review/早安呀-遛娃初版.html').href)
 const shot=name=>p.screenshot({path:'review/'+name+'.png'})
 const tap=t=>p.getByText(t,{exact:true}).filter({visible:true}).first().click()
 await shot('首页')
 await tap('周边城市');await shot('周边城市')
 await tap('定位查找 · 周边城市游');await p.getByText('离线样版无法定位',{exact:false}).waitFor()
 await tap('返回示例');await tap('附近游');await shot('附近')
 await tap('帮我选一个 ›');await shot('详情');await tap('用这里安排半天');await shot('行程')
 await tap('查看出门清单');await tap('陪玩');await tap('再抽一个玩法');await shot('陪玩')
 await tap('今天');await p.locator('select').first().selectOption({index:1});await tap('雨天去读绘本')
 }finally{await browser.close()}
})()

