const test=require('node:test')
const assert=require('node:assert/strict')
const fs=require('node:fs')
const path=require('node:path')
const cfg=require('./project.config.json')
const root=path.resolve(__dirname,cfg.miniprogramRoot)
const app=require('./app/app.json')
test('独立微信包完整包含五个分栏、页面模板及自定义底栏',()=>{
 assert.equal(app.tabBar.list.length,5)
 assert.deepEqual(new Set(app.pages),new Set([...app.tabBar.list.map(t=>t.pagePath),'pages/tools']))
 for(const route of [...app.pages,'custom-tab-bar/index']){
   for(const ext of ['js','json','wxml'])assert.ok(fs.existsSync(path.join(root,route+'.'+ext)),route)
 }
 for(const {art} of require('./app/navigation'))for(const suffix of ['','-on'])assert.ok(fs.existsSync(path.join(root,'art',art+suffix+'.svg')))
})
test('客户端依赖都在小程序根目录内，关联云函数入口完整',()=>{
 for(const name of fs.readdirSync(root,{recursive:true})){
   if(!name.endsWith('.js'))continue
   const src=fs.readFileSync(path.join(root,name),'utf8')
   for(const [,id] of src.matchAll(/require\(['"]([^'"]+)['"]\)/g)){
     const file=require.resolve(path.resolve(root,path.dirname(name),id))
     assert.ok(file.startsWith(root+path.sep),file)
   }
   assert.doesNotMatch(src,/QQMAP_SK|CLOUDBASE_APIKEY/)
 }
 for(const name of ['outingProfile','outingWeather','outingSearch']){
   const dir=path.join(__dirname,cfg.cloudfunctionRoot,name)
   assert.ok(fs.existsSync(path.join(dir,'index.js')))
   JSON.parse(fs.readFileSync(path.join(dir,'package.json'),'utf8'))
 }
})
