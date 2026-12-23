// 普通转发始终用固定封面和首页，避免把当前页面截图或家庭信息发给收件人。
function onShareAppMessage(event){
  const imageUrl='/assets/nap005.jpg'
  const code=this.data.invite
  if(event?.from==='button'&&event.target?.dataset?.share==='invite'&&
     this.data.s?.role==='admin'&&this.data.s.status==='ready'&&/^[A-F0-9]{16}$/.test(code)){
    return {title:'邀请你加入早安呀家庭',path:'/pages/family/index?code='+code,imageUrl}
  }
  return {title:'早安呀~ 一家人，一起记录宝宝的每一天',path:'/pages/home/index',imageUrl}
}
module.exports={onShareAppMessage}
