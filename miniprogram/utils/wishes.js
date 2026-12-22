const {check,clean}=require('./model')
// 100 件可选小事：只是灵感清单，不设强制进度、连续打卡或排名；家庭可自由添加、跳过或更换。
const WISH_IDEAS=[
 '一起看一次日出','一起看一次日落','光脚踩一踩草地','听一场雨','踩一次水坑','捡一片落叶','去一次公园野餐','吹一次泡泡','放一次风筝','堆一个雪人',
 '种一盆小植物','浇一次花','一起看星星','听一次虫鸣','追一只蝴蝶','看一次彩虹','在树下乘凉','去一次动物园','喂一次小动物（安全距离）','看一次鱼缸',
 '一起读同一本绘本十遍','去一次图书馆','编一个只有我们懂的故事','一起唱一首儿歌','录一段家庭合唱','听一首摇篮曲入睡','一起敲一次锅碗节奏','听一场家庭音乐会','学一种动物叫','跟着音乐跳舞',
 '拍一张全家福','拍一组宝宝笑脸','录一段宝宝的笑声','和宝宝一起照镜子','做一次鬼脸','躲一次猫猫','一起爬过纸箱隧道','搭一次积木高塔','一起推倒积木','串一串大珠子',
 '玩一次橡皮泥','用手指画画','一起贴贴纸','折一只纸飞机','一起拓印树叶','用海绵画一次画','撕一次彩纸','一起串一串 pasta（大孔）','做一次沙画','捏一个小团子',
 '一起揉面团','做一次小饼干','包一次小饺子','剥一次香蕉','一起洗一次菜','摆一次碗筷','擦一次小桌子','收拾一次玩具','送一次垃圾袋（抱着宝宝）','给植物浇一次水',
 '去一次菜市场','逛一次超市','坐一次购物车','看一次公交车','坐一次摇摇马','坐一次旋转木马','拍一次泡泡照','去一次海边或河边','坐一次小火车','去一次农场',
 '给爷爷奶奶打一次电话','给外公外婆发一张照片','和爸爸/妈妈之外的家人玩一次','和表兄弟姐妹见一次面','认识一个新朋友','分享一次玩具','和邻居打一次招呼','说一次谢谢','说一次对不起','拥抱十次',
 '给宝宝洗一次澡','一起洗一次脚','穿一次同款袜子','戴一顶帽子拍照','围一条围巾出门','穿一次小雨靴','一起整理小衣柜','量一次身高','称一次体重','记录一次头围',
 '第一次翻身时拍照','第一次独坐时鼓掌','第一次爬行时录像','第一次扶站时牵手','第一次走路时拥抱','第一次叫爸爸妈妈时录音','第一次自己拿勺时记录','第一次翻书时陪着','第一次指认五官时游戏','第一次说“爱你”时回应'
]
function fresh(){return []}
function ideasUsed(list){return new Set((list||[]).map(x=>x.title))}
function remainingIdeas(list){const used=ideasUsed(list);return WISH_IDEAS.filter(x=>!used.has(x))}
function add(list,item){
  check(Array.isArray(list)&&list.length<100,'清单已满 100 件，可先完成、跳过或移除其中一件')
  const title=clean(item.title,40)
  list.unshift({id:item.id,title,note:clean(item.note||'',120,true),createdBy:item.by||'',createdByName:item.byName||'',owners:[],done:'',doneBy:[],story:'',skipped:false,createdAt:item.at||Date.now()})
  return list[0]
}
function claim(item,who){
  check(who&&who.id&&who.role!=='viewer','当前为只读成员')
  check(!item.done,'已经完成了，可先撤销完成再调整认领')
  item.owners=Array.isArray(item.owners)?item.owners:[]
  if(item.owners.includes(who.id))item.owners=item.owners.filter(x=>x!==who.id)
  else{check(item.owners.length<6,'认领的人已满，可先取消一位');item.owners.push(who.id)}
  return item
}
function complete(item,who,date){
  check(who&&who.id&&who.role!=='viewer','当前为只读成员')
  check(!item.done,'这件事已经完成')
  item.done=date
  const owners=Array.isArray(item.owners)&&item.owners.length?item.owners:[who.id]
  item.doneBy=owners.includes(who.id)?owners:[...owners,who.id]
  item.skipped=false
  return item
}
function reopen(item){
  item.done='';item.doneBy=[]
  return item
}
function skip(item){
  check(!item.done,'已完成的不能跳过，可先撤销完成')
  item.skipped=!item.skipped
  return item
}
function story(item,text,by,photo){
  item.story=clean(text||'',300,true)
  if(photo!==undefined)item.photo=photo||undefined
  item.storyBy=by||''
  return item
}
module.exports={WISH_IDEAS,fresh,ideasUsed,remainingIdeas,add,claim,complete,reopen,skip,story}
