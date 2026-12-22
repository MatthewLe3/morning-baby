const fs=require('node:fs')
const path=require('node:path')
for(const part of ['model','age','space','records','care']){
  const source=path.join(__dirname,'miniprogram/utils',part+'.js')
  const dest=path.join(__dirname,'cloudfunctions/family',part+'.js')
  if(fs.existsSync(dest)&&fs.readFileSync(source).equals(fs.readFileSync(dest)))continue
  const temp=dest+'.'+process.pid+'.tmp'
  fs.copyFileSync(source,temp)
  fs.renameSync(temp,dest)
}
