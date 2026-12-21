function browserIO(){
  const esc=v=>String(v).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;')
  const cache=new Map()
  const audio=new Audio()
  let player=null,toastTimer
  const dialog=document.createElement('dialog')
  document.body.appendChild(dialog)
  const msg=document.createElement('div')
  msg.className='pop'
  document.body.appendChild(msg)
  function toast(text){
    msg.textContent=text;msg.hidden=false;clearTimeout(toastTimer)
    toastTimer=setTimeout(()=>{msg.hidden=true},3600)
  }
  msg.hidden=true
  function ask(title,fields){
    return new Promise(resolve=>{
      dialog.innerHTML='<form method="dialog"><h2>'+esc(title)+'</h2>'+fields.map(([key,label,value,type])=>{
        const content=esc(value)
        const field=Array.isArray(type)?'<select name="'+key+'">'+type.map(v=>'<option '+(v===value?'selected':'')+'>'+esc(v)+'</option>').join('')+'</select>':
          type==='textarea'?'<textarea name="'+key+'" maxlength="500">'+content+'</textarea>':
          '<input maxlength="140" type="'+(type==='decimal'?'number':type||'text')+'" step="any" name="'+key+'" value="'+content+'">'
        return '<label>'+esc(label)+field+'</label>'
      }).join('')+'<footer><button type="button">取消</button><button class="solid">确定</button></footer></form>'
      dialog.querySelector('button').onclick=()=>dialog.close()
      dialog.querySelector('form').onsubmit=e=>{
        e.preventDefault()
        const values=Object.fromEntries(new FormData(e.target))
        for(const k in values)values[k]=values[k].trim()
        resolve(values);dialog.close()
      }
      dialog.onclose=()=>resolve(null)
      dialog.showModal()
    })
  }
  function pick(type){
    return new Promise(resolve=>{
      const el=document.createElement('input')
      el.type='file'
      el.accept=type==='backup'?'.json':type+'/*'
      el.oncancel=()=>resolve(null)
      el.onchange=()=>{
        const data=el.files[0]
        if(!data)return resolve(null)
        if(type!=='backup'&&!data.type.startsWith(type+'/')){toast('请选择对应格式的文件');return resolve(null)}
        resolve({data,name:data.name,size:data.size,type})
      }
      el.click()
    })
  }
  async function file(key,value){
    const db=await new Promise((resolve,reject)=>{
      const req=indexedDB.open('morning-media',1)
      req.onupgradeneeded=()=>req.result.createObjectStore('data')
      req.onsuccess=()=>resolve(req.result)
      req.onerror=()=>reject(Error('浏览器无法打开本地媒体库'))
    })
    return new Promise((resolve,reject)=>{
      const tx=db.transaction('data',value?'readwrite':'readonly')
      const store=tx.objectStore('data')
      const op=value?store.put(value,key):store.get(key)
      tx.oncomplete=()=>{db.close();resolve(op.result)}
      tx.onabort=()=>{db.close();reject(Error('媒体读取或保存失败，请检查空间'))}
    })
  }
  async function url(asset){
    if(!cache.has(asset.ref)){
      const blob=[0,1].includes(asset.sample)?new Blob([require('./melody').wav(asset.sample)],{type:'audio/wav'}):await file(asset.ref)
      if(!blob)throw Error('此设备找不到媒体原件')
      cache.set(asset.ref,URL.createObjectURL(blob))
    }
    return cache.get(asset.ref)
  }
  function download(name,blob){
    const a=document.createElement('a');a.download=name;a.href=URL.createObjectURL(blob);a.click()
    setTimeout(()=>URL.revokeObjectURL(a.href),60000)
  }
  function clock(n){return Math.floor(n/60)+':'+String(Math.floor(n%60)).padStart(2,'0')}
  function progress(st){
    const slot=document.querySelector('#now-playing')
    if(!slot)return
    slot.querySelector('strong').textContent=st.active?st.active.title:'选一首喜欢的声音'
    slot.querySelector('output').textContent=(st.playing?'播放中':'暂停')+' · '+clock(st.progress)+' / '+clock(st.duration)
    const range=slot.querySelector('input')
    if(range&&range!==document.activeElement){range.max=st.duration||1;range.value=st.progress}
  }
  const io={
    toast,ask,pick,confirm:async text=>confirm(text),
    persist:async f=>{
      if(temporary)throw Error('保存媒体需要开启本机存储')
      const ref=Date.now().toString(36)+Math.random().toString(36).slice(2)
      await file(ref,f.data)
      return {ref,type:f.type,size:f.size}
    },
    url,
    async show(asset){
      const src=await url(asset)
      dialog.innerHTML=(asset.type==='image'?'<img alt="照片">':'<video controls playsinline></video>')+'<button>关闭</button>'
      const el=dialog.firstChild
      el.src=src
      dialog.onclose=()=>{if(el.pause)el.pause();dialog.innerHTML=''}
      dialog.querySelector('button').onclick=()=>dialog.close()
      dialog.showModal()
    },
    async record(){
      if(!navigator.mediaDevices||!window.MediaRecorder)throw Error('此浏览器不能录音，可导入录制好的文件')
      const stream=await navigator.mediaDevices.getUserMedia({audio:true})
      return new Promise((resolve,reject)=>{
        const media=new MediaRecorder(stream)
        const parts=[]
        const finish=()=>stream.getTracks().forEach(x=>x.stop())
        let discard=false
        media.ondataavailable=e=>parts.push(e.data)
        media.onstop=()=>{
          finish()
          const data=new Blob(parts,{type:media.mimeType})
          resolve(discard?null:{data,name:'家人录音',size:data.size,type:'audio'})
        }
        media.onerror=e=>{finish();reject(e.error)}
        media.start()
        dialog.innerHTML='<h2>正在录音</h2><p>最长 3 分钟</p><button class="solid">结束录音</button><button>取消</button>'
        const timer=setTimeout(()=>dialog.close('ok'),180000)
        dialog.returnValue=''
        dialog.querySelector('.solid').onclick=()=>dialog.close('ok')
        dialog.lastChild.onclick=()=>dialog.close('cancel')
        dialog.onclose=()=>{clearTimeout(timer);discard=dialog.returnValue!=='ok';if(media.state!=='inactive')media.stop();else finish()}
        dialog.showModal()
      })
    },
    backup(){download('早安呀-演示备份.json',new Blob([require('./backup').backup(wx)],{type:'application/json'}))},
    async restore(){const f=await pick('backup');if(f)require('./backup').restore(wx,await f.data.text())},
    report(title,text){
      const lines=text.split('\n').flatMap(x=>x.match(/.{1,22}/gu)||[''])
      const c=document.createElement('canvas');c.width=880;c.height=240+lines.length*62
      const g=c.getContext('2d');g.fillStyle='#fff5e3';g.fillRect(0,0,c.width,c.height)
      g.fillStyle='#a3411e';g.font='bold 44px sans-serif';g.fillText(title,46,85,790)
      g.fillStyle='#48342a';g.font='32px sans-serif';lines.forEach((l,i)=>g.fillText(l,46,173+62*i,790))
      c.toBlob(blob=>download('成长报告.png',blob))
    },
    recall:k=>wx.getStorageSync(k),remember:(k,v)=>wx.setStorageSync(k,v),
    audio:()=>({
      load(src,t){audio.src=src;audio.currentTime=t},play:()=>audio.play(),pause:()=>audio.pause(),seek:t=>audio.currentTime=t,
      listen(fn){audio.ontimeupdate=()=>fn.time(audio.currentTime,audio.duration);audio.onended=fn.end;audio.onpause=fn.pause;audio.onplay=fn.play;audio.onerror=fn.error}
    }),
    player(){
      if(!player){player=require('./player')(io);player.attach(progress)}
      return player
    },
    display(lines,large){
      const y=window.scrollY
      app.classList.toggle('large',large)
      app.innerHTML=lines.map((r,i)=>'<section class="unit '+r.style+'">'+(r.media&&r.media.type==='image'?'<img class="photo" alt="" data-image="'+i+'">':'')+
        (r.style==='player'?'<div id="now-playing"><strong></strong><output></output><input aria-label="进度" type="range" min="0" value="0"></div>':r.title?'<strong>'+esc(r.title)+'</strong>':'')+
        (r.body?'<p>'+esc(r.body)+'</p>':'')+
        (r.actions.length?'<div class="actions">'+r.actions.map(a=>'<button type="button" data-hub="'+a.id+'" class="'+(a.active?'solid':'')+'">'+esc(a.label)+'</button>').join('')+'</div>':'')+'</section>').join('')
      for(const img of app.querySelectorAll('[data-image]'))url(lines[+img.dataset.image].media).then(src=>img.src=src).catch(()=>img.alt='本机无原件')
      const range=document.querySelector('#now-playing input')
      if(range){range.onchange=()=>io.player().seek(+range.value);progress(io.player().status())}
      window.scrollTo(0,y)
    }
  }
  return io
}
