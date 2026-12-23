// 只读取随版本发布的公共曲目。家庭上传的 ref 不参与本地路径拼接。
const tracks=[{
  id:'public-sleep-water-v1',ref:'public:sleep-water-v1',type:'audio',
  title:'新生儿哄睡白噪音 · 嘘声与羊水声',duration:110,tags:['白噪音','晚安'],
  file:'sleep-water.mp3'
}]
function find(asset){
  return tracks.find(a=>a.id===asset.id&&a.ref===asset.ref)
}
module.exports={tracks,find}
