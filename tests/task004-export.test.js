const test=require('node:test')
const assert=require('node:assert/strict')

test('任务004-3：wechat.ioFor.exportFile 明确区分本机已生成与已另存成功（取消/失败/写入失败）',async()=>{
  const files=new Map()
  let failWrite=false
  const wx={
    env:{USER_DATA_PATH:'/tmp/morning-test'},
    getFileSystemManager:()=>({writeFileSync:(p,t)=>{if(failWrite)throw Error('磁盘已满');files.set(p,t)}}),
    shareFileMessage:null
  }
  global.wx=wx
  try{
    const {ioFor}=require('../miniprogram/utils/wechat')
    const io=ioFor({setData(){},revision:0})
    // 分享成功：本机已生成且已另存成功
    wx.shareFileMessage=o=>{assert.ok(files.has(o.filePath));assert.equal(files.get(o.filePath),'{"a":1}');o.success({})}
    let res=await io.exportFile('ok.json','{"a":1}')
    assert.equal(res.ok,true);assert.equal(res.local,true);assert.equal(res.saved,true);assert.equal(res.path,'/tmp/morning-test/ok.json')
    // 用户取消分享：文件仍在本机，但未另存成功
    wx.shareFileMessage=o=>o.fail({errMsg:'shareFileMessage:fail cancel'})
    res=await io.exportFile('cancel.json','{"b":2}')
    assert.equal(res.ok,false);assert.equal(res.local,true);assert.equal(res.saved,false);assert.equal(res.cancelled,true)
    assert.ok(files.has('/tmp/morning-test/cancel.json'),'取消分享后本机副本仍存在')
    assert.match(res.message,/本机生成/)
    assert.match(res.message,/尚未另存成功/)
    // 转发失败：本机已生成但未另存成功，且不是取消
    wx.shareFileMessage=o=>o.fail({errMsg:'shareFileMessage:fail system error'})
    res=await io.exportFile('fail.json','{"c":3}')
    assert.equal(res.ok,false);assert.equal(res.local,true);assert.equal(res.saved,false);assert.equal(res.cancelled,false)
    assert.ok(files.has('/tmp/morning-test/fail.json'))
    assert.match(res.message,/转发失败|本机生成/)
    // 写入失败：本机都未生成
    failWrite=true
    res=await io.exportFile('bad.json','x')
    assert.equal(res.ok,false);assert.equal(res.local,false);assert.equal(res.saved,false)
    failWrite=false
    // 微信版本不支持转发：本机已生成但未另存
    wx.shareFileMessage=undefined
    res=await io.exportFile('unsupported.json','{"d":4}')
    assert.equal(res.ok,false);assert.equal(res.local,true);assert.equal(res.saved,false);assert.equal(res.cancelled,false)
    assert.ok(files.has('/tmp/morning-test/unsupported.json'))
  }finally{
    delete global.wx
  }
})
