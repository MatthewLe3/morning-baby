// Two short original waltzes, synthesized locally as mono PCM.
const tunes=[
 {name:'窗边第一缕光',step:0.46,notes:[64,67,72,76,74,71,69,72,76,79,76,72,67,69,74,77,74,71,72,67,64,60,null,null],bass:[48,43,45,40,41,43,48,48]},
 {name:'月亮的小纸船',step:0.62,notes:[69,72,76,74,72,67,65,69,72,71,67,64,62,65,69,67,64,62,60,64,67,60,null,null],bass:[45,40,41,40,38,43,48,48]}
]
function wav(index){
 const {step,notes,bass}=tunes[index]
 const hz=16000,n=Math.ceil((notes.length*step+1.4)*hz)
 const samples=new Float32Array(n)
 function voice(pitch,start,gain,decay){
   if(pitch==null)return
   const omega=2*Math.PI*440*Math.pow(2,(pitch-69)/12)
   const begin=Math.round(start*hz)
   for(let j=0;j<3*hz&&begin+j<n;j++){
     const t=j/hz
     const env=(1-Math.exp(-t*48))*Math.exp(-t*decay)*Math.min(1,3-t)
     samples[begin+j]+=gain*env*(Math.sin(t*omega)+0.17*Math.sin(2.001*t*omega)*Math.exp(-t*3)+0.05*Math.sin(3*t*omega))
   }
 }
 notes.forEach((p,i)=>voice(p,i*step,0.18,2.7))
 bass.forEach((p,i)=>{voice(p,i*step*3,0.09,1.9);voice(p+7,i*step*3+step,0.05,2.3)})
 const out=new ArrayBuffer(44+2*n),v=new DataView(out)
 const str=(i,s)=>{for(let j=0;j<s.length;j++)v.setUint8(i+j,s.charCodeAt(j))}
 str(0,'RIFF');str(8,'WAVEfmt ');str(36,'data')
 for(const [i,num] of [[4,n*2+36],[16,16],[24,hz],[28,2*hz],[40,n*2]])v.setUint32(i,num,true)
 for(const [i,num] of [[20,1],[22,1],[32,2],[34,16]])v.setUint16(i,num,true)
 samples.forEach((x,i)=>v.setInt16(44+2*i,x*Math.min(1,(n-i)/hz)*32767,true))
 return out
}
const tracks=tunes.map((t,i)=>({id:'tune'+i,ref:'sample-'+i,sample:i,type:'audio',title:t.name,lang:'zh',tags:[i?'晚安':'起床']}))
module.exports={wav,tracks}
