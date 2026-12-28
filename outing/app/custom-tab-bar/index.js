Component({
 data:{tabs:require('../navigation'),tab:0},
 methods:{
   act(e){
     const pages=getCurrentPages()
     const page=pages[pages.length-1]
     if(page&&page.act)page.act({currentTarget:{dataset:{a:'tab',n:e.currentTarget.dataset.n}}})
   }
 }
})
