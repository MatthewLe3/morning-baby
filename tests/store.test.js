const test=require('node:test')
const assert=require('node:assert/strict')

function load(){
  delete require.cache[require.resolve('../miniprogram/utils/store')]
  return require('../miniprogram/utils/store')
}

test('真实 AppID 走云函数，初始化只执行一次',async()=>{
  let inits=0
  const calls=[]
  global.wx={
    getAccountInfoSync:()=>({miniProgram:{appId:'wx-real-appid'}}),
    cloud:{
      init(options){inits++;assert.equal(options.env,'morning-baby-d2gxs9pun5e0db88b')},
      async callFunction(request){calls.push(request);return {result:{ok:true,data:{status:'new'}}}}
    }
  }
  const store=load()
  assert.equal(store.demo,false)
  store.init()
  store.init()
  assert.equal(inits,1)
  assert.deepEqual(await store.send(),{status:'new'})
  assert.equal(calls.length,1)
  assert.equal(calls[0].name,'family')
  assert.equal(calls[0].data.op,'read')
  delete global.wx
})

test('游客 AppID 走本机演示，不访问云函数',async()=>{
  global.wx={
    getAccountInfoSync:()=>({miniProgram:{appId:'touristappid'}}),
    getStorageSync(){return null},
    setStorageSync(){},
    cloud:{init(){throw Error('游客模式不应初始化云服务')}}
  }
  const store=load()
  assert.equal(store.demo,true)
  const state=await store.send()
  assert.equal(state.status,'ready')
  assert.equal(state.role,'admin')
  delete global.wx
})

test('云端业务失败时暴露错误，不回退到演示数据',async()=>{
  global.wx={
    getAccountInfoSync:()=>({miniProgram:{appId:'wx-real-appid'}}),
    cloud:{
      init(){},
      async callFunction(){return {result:{ok:false,message:'请等待管理员批准'}}}
    }
  }
  const store=load()
  await assert.rejects(store.send(),/请等待管理员批准/)
  assert.deepEqual(store.getState(),{status:'error'})
  delete global.wx
})

test('云函数未部署与网络异常给出不同提示',async()=>{
  let failure={errCode:-505005,errMsg:'FUNCTIONS_NOT_FOUND'}
  global.wx={
    getAccountInfoSync:()=>({miniProgram:{appId:'wx-real-appid'}}),
    cloud:{init(){},async callFunction(){throw failure}}
  }
  const store=load()
  await assert.rejects(store.send(),/家庭服务正在准备中/)
  failure={errCode:-1,errMsg:'request:fail timeout'}
  await assert.rejects(store.send(),/检查网络后重试/)
  delete global.wx
})
