const common=require('../../utils/page')
const {types}=require('../../utils/model')
const base=common()
Page({
  ...base,
  data:{...base.data,editor:null,value:''},
  start(e){
    if(this.data.s.role==='viewer')return
    const editor=types.find(t=>t.id===e.currentTarget.dataset.kind)
    this.draftId=Date.now().toString(36)+'-'+Math.random().toString(36).slice(2)
    this.setData({editor,value:''})
  },
  input(e){this.setData({value:e.detail.value})},
  close(){if(!this.data.busy)this.setData({editor:null,value:''})},
  async save(){
    const {editor,value}=this.data
    if(!editor||!value.trim())return
    if(await this.action('add',{kind:editor.id,value,id:this.draftId}))this.close()
  },
  undo(e){
    const r=this.data.records[e.currentTarget.dataset.index]
    if(!r||!r.canUndo)return
    wx.showModal({title:'撤回这条记录？',content:r.label+' · '+r.value,confirmText:'撤回',
      success:res=>{if(res.confirm)this.action('undo',{id:r.id,author:r.author})}})
  }
})
