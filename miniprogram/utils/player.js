function createPlayer(driver){
 let queue=[],i=-1,timer,progress=0,duration=0,mode=0,until=0,playing=false
 let notify=()=>{},ended=false,context='',generation=0
 const player=driver.audio()
 function signal(){notify(status())}
 function status(){return {active:queue[i]||null,playing,mode,until,progress,duration,context}}
 function stash(){
   if(queue[i])driver.remember('resume-'+context,{id:queue[i].id,seconds:progress,mode})
 }
 async function choose(index,start=0){
   if(!queue.length)return
   const current=++generation
   i=(index+queue.length)%queue.length
   ended=false
   progress=start;duration=0
   const url=await driver.url(queue[i])
   if(current!==generation)return
   player.load(url,start)
   await player.play()
   playing=true;stash();signal()
 }
 function next(step=1){
   let idx=i+step
   if(mode===3&&queue.length>1)idx=i+1+Math.floor(Math.random()*(queue.length-1))
   return choose(idx)
 }
 function pause(){player.pause();playing=false;stash();signal()}
 function reset(){generation++;pause();queue=[];i=-1;progress=0;duration=0;clearTimeout(timer);until=0;signal()}
 player.listen({
   time(t,d){progress=Number.isFinite(t)?t:0;duration=Number.isFinite(d)?d:0;if(Math.floor(progress)%5===0)stash();signal()},
   pause(){playing=false;signal()},play(){playing=true;signal()},
   error(){playing=false;driver.toast('未能播放，请核对文件格式和访问权限');signal()},
   end(){
     if(!queue.length)return
     progress=0
     if(until===-1&&i===queue.length-1||mode===0&&i===queue.length-1){
       playing=false;ended=true;until=0;clearTimeout(timer);stash();signal();return
     }
     const move=until===-1?choose(i+1):mode===1?choose(i):next()
     move.catch(()=>driver.toast('下一首无法播放'))
   }
 })
 return {status,reset,pause,next,choose,queue:()=>queue.slice(),
   attach(fn){notify=fn;signal()},
   async play(items,index,key,restore=false){
     const last=driver.recall('resume-'+key)
     queue=items;context=key
     const found=restore&&last?items.findIndex(x=>x.id===last.id):-1
     if(found>=0)mode=last.mode
     await choose(found>=0?found:index,found>=0?last.seconds:0)
   },
   async toggle(){if(playing)pause();else if(ended)await choose(0);else if(queue[i])await player.play()},
   seek(n){player.seek(n);progress=n;stash();signal()},
   mode(n){mode=n;stash();signal()},
   timer(n){clearTimeout(timer);until=n>0?Date.now()+n*60000:n
     if(n>0)timer=setTimeout(()=>{until=0;pause()},n*60000)
     signal()}
 }
}
module.exports=createPlayer
