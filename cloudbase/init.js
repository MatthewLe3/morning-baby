#!/usr/bin/env node
'use strict'

const fs=require('node:fs')
const path=require('node:path')

const DIR=__dirname
const ROOT=path.join(DIR,'..')
const FILES={
  collections:'collections.json',
  databaseRules:'database.rules.json',
  storageRules:'storage.rules.json',
  indexes:'indexes.json'
}

function readJson(file){
  const full=path.join(DIR,file)
  let raw
  try{raw=fs.readFileSync(full,'utf8')}
  catch(e){throw new Error(`无法读取 ${file}: ${e.message}`)}
  try{return JSON.parse(raw)}
  catch(e){throw new Error(`${file} 不是有效 JSON: ${e.message}`)}
}
function canonical(value){
  if(Array.isArray(value))return '['+value.map(canonical).join(',')+']'
  if(value&&typeof value==='object')return '{'+Object.keys(value).sort().map(k=>JSON.stringify(k)+':'+canonical(value[k])).join(',')+'}'
  return JSON.stringify(value)
}
function loadConfig(){
  const collections=readJson(FILES.collections)
  const databaseRules=readJson(FILES.databaseRules)
  const storageRules=readJson(FILES.storageRules)
  const indexes=readJson(FILES.indexes)
  if(!Array.isArray(collections)||!collections.length)throw new Error('collections.json 必须是非空数组')
  const names=collections.map(item=>item&&item.name)
  if(new Set(names).size!==names.length||names.some(name=>typeof name!=='string'||!/^[a-z][a-z0-9_]{2,63}$/.test(name))){
    throw new Error('collections.json 包含无效或重复的集合名')
  }
  for(const name of names){
    const rule=databaseRules[name]
    if(!rule||rule.read!==false||rule.write!==false){
      throw new Error(`集合 ${name} 必须配置客户端只读拒绝规则 { read: false, write: false }`)
    }
    const list=indexes[name]
    if(!Array.isArray(list))throw new Error(`indexes.json 缺少集合 ${name} 的索引配置`)
    const seen=new Set()
    for(const index of list){
      if(!index||typeof index.IndexName!=='string'||!index.IndexName||seen.has(index.IndexName))throw new Error(`${name} 存在无效或重复的索引名`)
      seen.add(index.IndexName)
      const schema=index.MgoKeySchema
      if(!schema||typeof schema.MgoIsUnique!=='boolean'||!Array.isArray(schema.MgoIndexKeys)||!schema.MgoIndexKeys.length){
        throw new Error(`索引 ${index.IndexName} 缺少 MgoKeySchema`)
      }
      for(const key of schema.MgoIndexKeys){
        if(!key||typeof key.Name!=='string'||!['1','-1','2d','2dsphere'].includes(String(key.Direction))){
          throw new Error(`索引 ${index.IndexName} 的字段配置无效`)
        }
      }
    }
  }
  for(const name of Object.keys(databaseRules)){
    if(!names.includes(name))throw new Error(`database.rules.json 含有未声明的集合 ${name}`)
  }
  for(const name of Object.keys(indexes)){
    if(!names.includes(name))throw new Error(`indexes.json 含有未声明的集合 ${name}`)
  }
  if(storageRules.read!==false||typeof storageRules.write!=='string'||!storageRules.write){
    throw new Error('storage.rules.json 必须禁止客户端直接读取并仅允许受限写入')
  }
  return {collections,names,databaseRules,storageRules,indexes}
}

function prepareStatus(){
  const parts=['model','age','space']
  const stale=[]
  for(const part of parts){
    const source=path.join(ROOT,'miniprogram/utils',part+'.js')
    const dest=path.join(ROOT,'cloudfunctions/family',part+'.js')
    if(!fs.existsSync(dest)||!fs.readFileSync(source).equals(fs.readFileSync(dest)))stale.push(part+'.js')
  }
  return stale
}

function isPostgresEnv(info){
  if(!info||typeof info!=='object')return false
  const mode=String(info.RuntimeMode||'').toLowerCase()
  if(mode==='postgresql'||mode==='pg')return true
  const backends=info.RuntimeBackends
  return !!(backends&&typeof backends==='object'&&(backends.postgresql===true||backends.nosql===false))
}

function buildPlan(config){
  const plan=['适用环境: 仅传统文档型（NoSQL）环境；PostgreSQL 模式环境请勿执行本脚本（执行时会检测并拒绝），PG 模式初始化步骤见 docs/数据与验收.md']
  for(const name of config.names){
    plan.push(`集合 ${name}: 不存在则创建，已存在则保留`)
    const indexes=config.indexes[name]||[]
    if(!indexes.length)plan.push(`  索引: 仅使用默认 _id 索引`)
    for(const index of indexes)plan.push(`  索引 ${index.IndexName}: 不存在则创建，已存在则跳过`)
    plan.push(`  权限: 客户端 read=false, write=false（仅云函数服务端访问）`)
  }
  plan.push('云存储: read=false，write 仅允许已登录创建者写入 morning/<24位家庭标识>/<24位随机文件名>.<扩展名>')
  plan.push('安全约束: 只创建缺失集合与索引并覆盖为上述规则，不删除集合、索引、文档或文件')
  return plan
}

function envValue(...keys){
  for(const key of keys){
    const value=process.env[key]
    if(value)return value
  }
  return ''
}

async function apply(config){
  const envId=envValue('TCB_ENV_ID','CLOUDBASE_ENV_ID')
  const secretId=envValue('TENCENTCLOUD_SECRET_ID','TENCENTCLOUD_SECRETID','TCB_SECRET_ID')
  const secretKey=envValue('TENCENTCLOUD_SECRET_KEY','TENCENTCLOUD_SECRETKEY','TCB_SECRET_KEY')
  if(!envId||!secretId||!secretKey){
    throw new Error('缺少环境变量 TCB_ENV_ID、TENCENTCLOUD_SECRET_ID、TENCENTCLOUD_SECRET_KEY；请只对开发/测试环境执行')
  }
  let manager
  try{
    const mod=require('@cloudbase/manager-node')
    manager=mod.default||mod
  }catch(e){
    throw new Error('未安装 @cloudbase/manager-node，请先在 cloudbase 目录执行 npm install')
  }
  const app=manager.init({secretId,secretKey,envId})
  const call=(Action,Param)=>app.commonService().call({Action,Param:{EnvId:envId,...Param}})

  const {EnvInfo}=await app.env.getEnvInfo()
  if(isPostgresEnv(EnvInfo)){
    const mode=(EnvInfo&&EnvInfo.RuntimeMode)||'未知'
    throw new Error(`目标环境为 PostgreSQL 模式（RuntimeMode=${mode}），本脚本仅适用于传统文档型环境，已中止且未修改任何集合、索引、权限或存储；请按 docs/数据与验收.md 的 PG 模式步骤在控制台/SQL 工作台初始化`)
  }

  for(const name of config.names){
    const created=await app.database.createCollectionIfNotExists(name)
    console.log(`${created&&created.IsCreated?'已创建':'已存在'} 集合 ${name}`)
    const info=await app.database.describeCollection(name)
    const existing=new Set(((info&&info.Indexes)||[]).map(item=>item.Name||item.IndexName).filter(Boolean))
    for(const index of config.indexes[name]||[]){
      if(existing.has(index.IndexName)){
        console.log(`  已存在 索引 ${index.IndexName}`)
        continue
      }
      // 每次只创建一个索引，避免批量失败时难以判断部分成功；同名索引已存在时不会重复调用。
      await app.database.updateCollection(name,{CreateIndexes:[index]})
      console.log(`  已创建 索引 ${index.IndexName}`)
    }
    const rule=config.databaseRules[name]
    await call('ModifySafeRule',{CollectionName:name,AclTag:'CUSTOM',Rule:JSON.stringify(rule)})
    const current=await call('DescribeSafeRule',{CollectionName:name})
    let stored=current&&current.Rule
    if(typeof stored==='string')stored=JSON.parse(stored)
    if(!current||current.AclTag!=='CUSTOM'||canonical(stored)!==canonical(rule)){
      throw new Error(`集合 ${name} 的安全规则回读校验失败`)
    }
    console.log(`  已校验 客户端权限 read=false, write=false`)
  }

  const storages=EnvInfo&&Array.isArray(EnvInfo.Storages)?EnvInfo.Storages:[]
  if(!storages.length)throw new Error('当前环境未开通云存储，无法设置存储安全规则')
  await app.storage.setStorageAcl('CUSTOM',config.storageRules)
  const current=await app.storage.getStorageAcl({withRule:true})
  if(!current||current.acl!=='CUSTOM'||canonical(current.rule)!==canonical(config.storageRules)){
    throw new Error('云存储安全规则回读校验失败')
  }
  console.log('已设置并校验 云存储安全规则（客户端不可直接读取，仅允许受限路径上传）')
}

async function main(){
  const args=process.argv.slice(2)
  const config=loadConfig()
  const stale=prepareStatus()
  if(args.includes('--plan')){
    console.log(`环境: ${envValue('TCB_ENV_ID','CLOUDBASE_ENV_ID')||'(由 TCB_ENV_ID 指定，未设置)'}`)
    for(const line of buildPlan(config))console.log(line)
    if(stale.length)console.log(`提示: 云函数共享模块副本缺失或过期（${stale.join(', ')}），部署前请执行 node prepare-cloud.js`)
    return
  }
  if(args.includes('--help')||args.includes('-h')){
    console.log('用法: node init.js --plan | node init.js')
    console.log('需要环境变量: TCB_ENV_ID、TENCENTCLOUD_SECRET_ID、TENCENTCLOUD_SECRET_KEY（只用于开发/测试环境）')
    return
  }
  if(stale.length)throw new Error(`云函数共享模块副本缺失或过期（${stale.join(', ')}），请先执行 node prepare-cloud.js`)
  await apply(config)
  console.log('初始化完成。')
}

if(require.main===module){
  main().catch(e=>{
    console.error('初始化失败:',e&&e.message?e.message:e)
    process.exitCode=1
  })
}

module.exports={loadConfig,buildPlan,canonical,prepareStatus,isPostgresEnv}
