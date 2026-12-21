const fs=require('node:fs')
const path=require('node:path')
for(const part of ['model','age']){
  fs.copyFileSync(path.join(__dirname,'miniprogram/utils',part+'.js'),path.join(__dirname,'cloudfunctions/family',part+'.js'))
}
