const store=require('./store')
const ui=require('./ui')
const syncHelp=require('./sync')
const outbox=require('./outbox')
const {day,check,types}=require('./model')
const food=require('./food')
const kitchen=require('./kitchen')
const play=require('./play')
const growth=require('./growth')
const music=require('./music')
const clone=v=>JSON.parse(JSON.stringify(v))
const names={eat:'吃饭',play:'陪伴',music:'音乐',growth:'成长与交接'}
function hub(io){
  let callbacks=[],busy=false
  const h={io,q:{},section:'eat',s:null,lines:[],demo:store.demo}
  function button(label,fn,active=false,kind=''){
    if(!fn)return null
    const id=callbacks.push(fn)-1
    return {label,id,active,kind}
  }
  function row(title='',body='',actions=[],style='card',media=''){
    h.lines.push({title:String(title),body:String(body),actions:actions.filter(Boolean),style,media})
  }
  // 新版页面组件：在保留 title/body/actions 可点击结构的同时，附带布局所需的只读数据。
  function block(type,data={}){
    const item={...data,type,style:data.style||type,title:String(data.title||''),body:String(data.body||''),actions:(data.actions||[]).filter(Boolean),media:data.media||''}
    h.lines.push(item)
    return item
  }
  const tabs=(field,labels,init=0)=>{
    if(h.q[field]===undefined)h.q[field]=init
    row('','',labels.map((label,i)=>button(label,()=>{
      if(field==='tab'){h.q.filter=0;h.q.detail='';h.q.rotation=false;h.q.slot='';h.q.recipe=''}
      h.q[field]=i;h.q.page=0;h.q.search=''
    },h.q[field]===i)),'tabs')
    return h.q[field]
  }
  function pages(items,size=10){
    const count=Math.max(1,Math.ceil(items.length/size))
    const p=h.q.page=Math.min(count-1,Math.max(h.q.page||0,0))
    if(!items.length)row('没有符合条件的内容','试试其他关键词或筛选条件。')
    if(count>1)row('','',[p>0&&button('上一页',()=>{h.q.page--}),button((p+1)+' / '+count+' 页',()=>{h.q.page=0}),p<count-1&&button('下一页',()=>{h.q.page++})],'tabs')
    return items.slice(p*size,p*size+size)
  }
  function search(){
    row(h.q.search?'筛选 · '+h.q.search:'','',[button('搜索',async()=>{
      const d=await io.ask('输入关键词',[['word','关键词',h.q.search||'']])
      if(d){h.q.search=d.word;h.q.page=0}
    }),h.q.search&&button('清除',()=>{h.q.search='';h.q.page=0})],'tabs')
    return (h.q.search||'').toLowerCase()
  }
  const save=async(key,value)=>{
    check(h.write||['food','care','media','music','prefs'].includes(key),'当前身份仅可查看')
    const s=await store.send('saveSpace',{child:h.s.child,version:h.s.version,key,value:clone(value),history:h.section==='growth'})
    h.s=s
    return s
  }
  const read=(key,def)=>clone(h.s.space[key]||def)
  const log=async(kind,text,date=h.s.date)=>{
    const logs=read('logs',[])
    logs.unshift({kind,text,day:date,by:h.s.name,time:Date.now()})
    await save('logs',logs)
  }
  Object.assign(h,{button,row,block,tabs,pages,search,save,read,log,
    uid:()=>Date.now().toString(36)+Math.random().toString(36).slice(2,6),
    toggle:(arr,id)=>arr.includes(id)?arr.filter(x=>x!==id):[...arr,id],
    remind:()=>io.toast('已保存'),
    // 统一记录入口：菜谱用餐、活动打卡等与首页记录共用一次写入、相似判定与待同步。
    async addRecord(kind,value,extra={}){
      check(h.write,'当前身份仅可查看')
      const {label,done,plan,at,id,...rest}=extra
      const data={...rest,kind,value,id:id||('rec-'+Date.now().toString(36)+'-'+Math.random().toString(36).slice(2,8))}
      if(at!==undefined)data.at=at
      if(plan)data.plan=plan
      const scopeLabel=label||((types.find(t=>t.id===kind)||{label:'记录'}).label+'记录')
      const res=await syncHelp.record(io,store.send,{uid:h.s.me,child:h.s.child,label:scopeLabel},'add',data)
      if(res.state)h.s=res.state
      if(res.ok){if(done)io.toast(done);return {ok:true,state:res.state,saved:res.saved}}
      io.toast(res.message)
      return {ok:false,cancel:!!res.cancel,queued:!!res.queued}
    },
    async undoRecord(id,date){
      try{const next=await store.send('undo',{id,date,author:h.s.me});h.s=next;return true}catch(e){return false}
    },
    syncUi(){
      const items=outbox.list()
      if(!items.length)return
      row('记录同步',items.map(x=>x.label+' · '+x.statusText+(x.error?' · '+x.error:'')).join('\n'),[
        button('重试同步',async()=>{
          const res=await syncHelp.flush(store.send,io)
          if(res.state){h.s=res.state;return}
          if(res.error)io.toast(res.error)
        }),
        ...items.filter(x=>x.status==='conflict'&&x.similar).slice(0,1).flatMap(x=>[
          button('补充同一次',async()=>{const r=await syncHelp.resolve(x.key,'same',store.send,io);if(r.state){h.s=r.state}else io.toast(r.message)}),
          button('这是另一次',async()=>{const r=await syncHelp.resolve(x.key,'separate',store.send,io);if(r.state){h.s=r.state}else io.toast(r.message)})
        ])
      ])
    }})
  function view(s){
    h.s=s;h.lines=[];callbacks=[]
    if(s.status!=='ready'){
      row('请先在家庭页完成加入','等管理员批准后即可查看。')
    }else{
      h.admin=s.role==='admin';h.write=s.role!=='viewer'
      h.age=food.months(s)
      h.prefs=read('prefs',{})
      const title=h.section==='growth'?(growth.groupTitle?growth.groupTitle(h):'成长与记录'):({eat:'吃饭',play:'陪伴',music:'听听'})[h.section]
      block('page-head',{title,sub:(h.demo?'演示 · ':'')+s.baby.name+' · '+s.name+' · '+require('./model').roles[s.role]})
      ;({eat:kitchen,play,growth,music})[h.section](h)
      h.syncUi()
    }
    io.display(h.lines,ui.largeFor(s.me,h.prefs))
  }
  async function open(section,reset=true,options){
    if(reset||section!==h.section){h.q={};h.section=section}
    let s=await store.send('read',{history:true})
    if(s.status!=='ready'||(h.s&&(h.s.me!==s.me||h.s.child!==s.child)))h.q={}
    if(options&&typeof options.group==='string'&&section==='growth')h.q.group=options.group
    const entry=options&&options.entry
    if(entry&&s.status==='ready'&&entry.me===s.me&&entry.child===s.child)h.q=entry.query
    if(!entry&&reset&&s.status==='ready'&&section==='eat'){
      const f=s.space.food||food.blank(false)
      const start=food.monday(s.date)
      const empty=!Object.keys(f.plan).some(k=>k>=start&&k.slice(0,10)<=food.offset(start,6))
      if(empty&&f.ready&&f.mode===0){
        try{food.generate(f,s,start);s=await store.send('saveSpace',{key:'food',value:f})}
        catch(e){io.toast(e.message||'请核对辅食设置')}
      }
    }
    view(s)
  }
  async function hit(id){
    if(busy||!callbacks[id])return
    busy=true
    const before={...h.q}
    try{
      await callbacks[id]()
      if(h.s.status==='ready'&&io.route&&await io.route(h.section,before,h.q,h.s)){
        h.q=before
        return
      }
      if(h.s.status==='ready')view(h.s)
    }
    catch(e){
      h.q=before
      io.toast(e.message||'操作未完成，请重试')
      try{view(await store.send())}catch{io.display([{title:'无法刷新，请重新进入',style:'card',actions:[]}])}
    }finally{busy=false}
  }
  return {hit,open,refresh:()=>{if(h.s&&!busy)view(h.s)}}
}
module.exports=hub
