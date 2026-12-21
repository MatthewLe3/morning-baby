const {check}=require('./model')
const {ages}=require('./age')
const {day}=require('./model')
const KEY='morning.demo.v1'
function backup(wx){return JSON.stringify({version:1,data:wx.getStorageSync(KEY)})}
function restore(wx,raw){
  check(raw.length<=2000000,'备份文件过大')
  const {version,data}=JSON.parse(raw)
  const f=data&&data.family
  check(version===1&&f&&Array.isArray(f.members)&&f.members.length===3&&data.days&&f.children&&f.children.length,'请选择本机演示备份')
  check(['a','b','c'].every((id,i)=>f.members[i].id===id&&f.members[i].role===['admin','carer','viewer'][i]),'成员资料无效')
  for(const c of f.children){
    check(typeof c.baby.name==='string'&&typeof c.baby.note==='string'&&c.space&&typeof c.space==='object','无效档案')
    ages(c.baby.birthday,c.baby.earlyDays,day())
  }
  check(Object.values(data.days).every(list=>Array.isArray(list)&&list.every(r=>Number.isFinite(r.time)&&require('./model').types.some(t=>t.id===r.kind))),'日记录格式错误')
  const previous=wx.getStorageSync(KEY)
  wx.setStorageSync(KEY+'.previous',previous)
  wx.setStorageSync(KEY,data)
}
module.exports={backup,restore}
