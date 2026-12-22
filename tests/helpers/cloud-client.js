// 测试辅助：直接用真实 cloudfunctions/family/index.js 的 main 与真实 store 客户端，仅替换数据库事务。
const Module=require('node:module')
const path=require('node:path')
function makeDocsDb(){
  const docs=new Map()
  let tail=Promise.resolve()
  function tx(){
    return {
      collection(name){
        return {
          doc(id){
            const key=name+id
            return {
              async get(){return {data:docs.has(key)?{payload:structuredClone(docs.get(key))}:null}},
              async set({data}){docs.set(key,structuredClone(data.payload));return {updated:1}}
            }
          },
          where(query){
            return {limit(){return {async get(){const key=name+query._id;return {data:docs.has(key)?[{payload:structuredClone(docs.get(key))}]:[]}}}}}
          }
        }
      }
    }
  }
  const database={runTransaction(cb){
    const next=tail.then(()=>cb(tx()))
    tail=next.catch(()=>{})
    return next
  }}
  return {docs,database}
}
function loadHandler(uid,envId,database){
  const original=Module._load
  const fake={DYNAMIC_CURRENT_ENV:Symbol('env'),init(){},getWXContext:()=>({OPENID:uid,ENV:envId||'test-env'}),database:()=>database}
  let handler
  try{
    Module._load=function(request){if(request==='wx-server-sdk')return fake;return original.apply(this,arguments)}
    const file=path.join(__dirname,'..','..','cloudfunctions','family','index.js')
    delete require.cache[require.resolve(file)]
    handler=require(file).main
  }finally{Module._load=original}
  return handler
}
function makeStoreForMain(uids){
  const {docs,database}=makeDocsDb()
  const clients={}
  const stores={}
  for(const uid of uids){
    const handler=loadHandler(uid,'test-env',database)
    const wx={
      getAccountInfoSync:()=>({miniProgram:{appId:'wx-real-appid'}}),
      getStorageSync(){throw Error('云端模式不应读取演示存储')},
      setStorageSync(){throw Error('云端模式不应写入演示存储')},
      cloud:{init(){},async callFunction({name,data}){if(name!=='family')throw Error('unexpected function');return {result:await handler(data)}}}
    }
    const storePath=path.join(__dirname,'..','..','miniprogram','utils','store.js')
    delete require.cache[require.resolve(storePath)]
    global.wx=wx
    const store=require(storePath)
    stores[uid]=store
    clients[uid]={
      wx,store,
      activate(){global.wx=wx;return wx},
      send(op='read',data={}){global.wx=wx;return store.send(op,data)},
      state(){return store.getState()}
    }
  }
  return {docs,database,clients,stores,cleanup(){delete global.wx}}
}
function makeMainEnv(uids){
  const {docs,database}=makeDocsDb()
  const handlers={}
  for(const uid of uids)handlers[uid]=loadHandler(uid,'test-env',database)
  return {docs,call(uid,event){return handlers[uid](event)}}
}
module.exports={makeDocsDb,loadHandler,makeStoreForMain,makeMainEnv}
