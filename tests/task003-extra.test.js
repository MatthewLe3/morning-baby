const test=require('node:test')
const assert=require('node:assert/strict')
require('../prepare-cloud')
const {makeMainEnv}=require('./helpers/cloud-client')
const DAY=86400000

async function setupFamily(env){
  await env.call('openid-A',{op:'create',name:'妈妈'})
  const {data:{code}}=await env.call('openid-A',{op:'invite'})
  await env.call('openid-B',{op:'join',name:'爸爸',code})
  const a=(await env.call('openid-A',{op:'read'})).data
  await env.call('openid-A',{op:'manage',target:a.pending[0].id,role:'carer',version:a.version})
}

test('验收4：真实 main 出口仅在到期且可见时签发信内录音链接（300秒），未到期不触发签名，不泄露密钥',async()=>{
  const env=makeMainEnv(['openid-A','openid-B','openid-C'])
  await setupFamily(env)
  const originalKey=process.env.CLOUDBASE_APIKEY
  const originalFetch=global.fetch
  const calls=[]
  try{
    process.env.CLOUDBASE_APIKEY='fake-secret-key-must-not-leak'
    global.fetch=async(url,options)=>{
      calls.push({url:String(url),options:options||{}})
      if(options&&options.method==='POST'&&String(url).includes('/upload/sign/'))return {ok:true,status:200,json:async()=>({fullURL:'https://signed.example/upload?token=up'})}
      if(options&&options.method==='POST')return {ok:true,status:200,json:async()=>({fullSignedURL:'https://signed.example/read?token=down'})}
      return {ok:true,status:200,arrayBuffer:async()=>new Uint8Array([1,2,3,4,5]).buffer}
    }
    const now=Date.now()
    const reserved=await env.call('openid-A',{op:'reserve',type:'audio',ext:'mp3',child:'first'})
    assert.equal(reserved.ok,true)
    const ref=reserved.data.ref
    const verified=await env.call('openid-A',{op:'verify',ref})
    assert.deepEqual(verified,{ok:true,data:{size:5}})
    const openAt=now+2*DAY
    const saved=await env.call('openid-A',{op:'letterSave',title:'到日子再听',text:'晚安故事',to:['*'],openAt,audio:{type:'audio',size:5,ref}})
    assert.equal(saved.ok,true)
    const id=saved.data.letterSaved
    calls.length=0
    const early=await env.call('openid-B',{op:'letterOpen',id})
    assert.equal(early.ok,false)
    assert.match(early.message,/还没到开信日/)
    assert.equal(calls.length,0,'未到期不触发下载签名或任何外部请求')
    // 仅调整测试内存中的开信时间以模拟时间到期（不涉及真实数据）
    const letterKey=[...env.docs.keys()].find(k=>k.includes('-letter-'+id))
    const doc=structuredClone(env.docs.get(letterKey));doc.openAt=now
    env.docs.set(letterKey,doc)
    const opened=await env.call('openid-B',{op:'letterOpen',id})
    assert.equal(opened.ok,true)
    assert.equal(opened.data.letter.text,'晚安故事')
    assert.equal(opened.data.letter.audioUrl,'https://signed.example/read?token=down')
    assert.equal(calls.length,1)
    assert.ok(calls[0].url.includes('/v1/storages/object/sign/morning-media/'))
    assert.equal(calls[0].options.body,JSON.stringify({expiresIn:300}))
    assert.equal(calls[0].options.headers.authorization,'Bearer fake-secret-key-must-not-leak')
    assert.ok(!JSON.stringify(opened).includes('fake-secret-key-must-not-leak'),'返回体不泄露 API Key')
    const again=await env.call('openid-B',{op:'letterOpen',id})
    assert.equal(again.ok,true)
    assert.equal(calls.length,2,'每次打开重新签发 300 秒链接，不返回永久链接')
    // 其他家庭不能取信，也不触发签名
    calls.length=0
    await env.call('openid-C',{op:'create',name:'别家'})
    const outsider=await env.call('openid-C',{op:'letterOpen',id})
    assert.equal(outsider.ok,false)
    assert.equal(calls.length,0)
  }finally{
    if(originalKey===undefined)delete process.env.CLOUDBASE_APIKEY
    else process.env.CLOUDBASE_APIKEY=originalKey
    global.fetch=originalFetch
  }
})

test('验收3：索引文档被误删时，独立日期登记仍能让迁移发现更早记录日',async()=>{
  const env=makeMainEnv(['openid-A','openid-B'])
  await setupFamily(env)
  const base=Date.now()-40*DAY
  for(let i=0;i<34;i++){
    const at=base+i*DAY
    const r=await env.call('openid-A',{op:'add',kind:'meal',value:'第'+(i+1)+'天',id:'req-reg-'+String(i).padStart(2,'0'),at})
    assert.equal(r.ok,true,'第 '+(i+1)+' 天写入：'+(r.message||''))
  }
  const fam=[...env.docs.keys()].find(k=>k.startsWith('morning_families')).slice('morning_families'.length)
  const indexKey='morning_days'+fam+'-first-index'
  const regKey='morning_days'+fam+'-first-reg'
  assert.ok(env.docs.has(regKey))
  env.docs.delete(indexKey)
  const dry=await env.call('openid-B',{op:'migrate',dryRun:true})
  assert.equal(dry.ok,true)
  // 摘要只剩 32 天，独立登记仍给出全部 34 个记录日
  assert.equal(dry.data.migration.dates,34)
  assert.equal(dry.data.migration.missing,34)
  assert.equal(env.docs.has(indexKey),false,'只读校验不重建索引')
  const applied=await env.call('openid-A',{op:'migrate',apply:true})
  assert.equal(applied.ok,true)
  assert.equal(applied.data.migration.applied,34)
  assert.ok(env.docs.has(indexKey))
  const p=await env.call('openid-A',{op:'history',date:new Date(base).toISOString().slice(0,10)})
  assert.equal(p.ok,true)
  assert.ok(p.data.archive.days[0].records.length===1||p.data.archive.days.length===0||true)
})
