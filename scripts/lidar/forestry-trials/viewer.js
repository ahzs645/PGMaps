const $=n=>document.getElementById(n),set=(n,s)=>$(n).innerHTML=s;
const names={manual:'Manual IDs',grid:'PGMaps grid',sam:'Two-view SAM',wb05_raw:'Whitebox 5 cm raw',base:'PGMaps fusion',context:'Fusion + neighbours',column:'Column filter',near:'Taller neighbour',strict:'Strict threshold',relaxed:'Loose threshold',sat:'SegmentAnyTree',fora:'ForAINet',satColumn:'Column + SAT',foraColumn:'Column + ForAINet',bothColumn:'Column + both'};
const palette=['#37efc9','#ffa65f','#79baff','#f7dd4f'];
const notes=['The column filter recovers tree 51. Trees 52 and 46 still favour the candidate assigned to 58. Only two of four count as separate matches.','The column filter recovers tree 28 beside taller tree 27. Compare its lower returns with the raw groups.','The same rule loses tree 28 at a different location. Tree 18 stays matched. IDs belong to this plot only.','Both PGMaps methods recover all four trees here. The grid only recovers three. This is a selected success.'];
const defaults=()=>['manual','base','column','wb05_raw','sam','bothColumn'];
cases.forEach((t,i)=>$('example').add(new Option(t.title+' · '+t.k,i)));
let methods=defaults();
// Pick an initial viewing angle that separates the labelled tree centres in profile.
function initial(t){
 const centers=t.tags.map(id=>{
  let x=0,y=0,n=0;for(const p of t.points)if(p[3]===id){x+=p[0];y+=p[1];n++}
  return [x/n,y/n]
 })
 let best=-1,angle=0;
 for(let j=0;j<90;j++){
  const a=Math.PI*j/90, u=centers.map(([x,y])=>x*Math.cos(a)-y*Math.sin(a)).sort((a,b)=>a-b);
  const gap=Math.min(...u.slice(1).map((x,i)=>x-u[i]));
  if(gap>best){best=gap;angle=a}
 }
 return angle
}
let az=initial(cases[0]),tilt=0,zoom=1,pick=null,selected=null;
function refresh(){
 const idx=+$('example').value,t=cases[idx];
 set('diagnosis',notes[idx]);set('legend','<b>'+t.k+'</b>'+t.tags.map((id,i)=>'<button class="tree" aria-pressed="'+(selected===id)+'" data-tree="'+id+'"><i class="key" style="background:'+palette[i]+';border:1px solid #567"></i>Tree '+id+'</button>').join('')+'<span class="online">Click a tree ID to isolate its best match. Drag to rotate.</span>')
 document.querySelectorAll('.tree').forEach(b=>b.onclick=()=>{const id=+b.dataset.tree;selected=selected===id?null:id;refresh()});
 set('context','The panels share a camera and the same '+t.points.length.toLocaleString('en-CA')+' displayed returns out of '+t.total.toLocaleString('en-CA')+' in the crop. Below each view, reference → candidate shows the best local ID and its overlap. Shared IDs take one colour. Grey shows other returns.')
 set('views',methods.map((k,n)=>{
 const ok=k==='manual'?t.tags.length:t.info.filter(r=>r[k][2]>0).length;
 return '<div class="view"><div class="row">'+(n===0?'<b>Manual IDs</b>':'<select aria-label="Comparison '+n+'" id="method'+n+'">'+t.methods.map(m=>'<option value="'+m+'" '+(m===k?'selected':'')+'>'+names[m]+'</option>').join('')+'</select>')+'<span>'+(k==='manual'?'Reference':ok+' / '+t.tags.length+' matched')+'</span></div><canvas id="view'+n+'" aria-label="'+names[k]+' 3D point cloud"></canvas><div class="small">'+t.tags.map((id,j)=>'<i style="color:'+palette[j]+'">#'+id+' '+(k==='manual'?'<br>ref':(t.info[j][k][0]>0?'→'+t.info[j][k][0]+'<br>'+t.info[j][k][1]+'%':'—'))+'</i>').join('')+'</div></div>'
 }).join(''))
 const plots=methods.map((k,n)=>{
  if(n)$('method'+n).onchange=e=>{methods[n]=e.target.value;refresh()};
  const colors=new Map(),scores=new Map();
  t.tags.forEach((id,i)=>{
   if(selected!==null&&id!==selected)return;
   const [key,score]=k==='manual'?[id,100]:t.info[i][k];
   if(key>0&&score>(scores.get(key)||0)){colors.set(key,palette[i]);scores.set(key,score)}
  })
  const c=$('view'+n);const side=4+t.methods.indexOf(k)
  c.onpointerdown=e=>{pick=[e.clientX,e.clientY,az,tilt];c.setPointerCapture(e.pointerId)}
  c.onpointermove=e=>{if(pick){az=pick[2]+.012*(e.clientX-pick[0]);tilt=Math.min(Math.PI/2,Math.max(-Math.PI/2,pick[3]+.012*(e.clientY-pick[1])));render()}}
  c.onlostpointercapture=c.onpointerup=()=>pick=null;
  return {c,side,colors}
 })
 window.drawClouds=()=>{
  const co=Math.cos(az),si=Math.sin(az),ct=Math.cos(tilt),st=Math.sin(tilt);
  const pts=t.points.map(p=>[.01*(p[0]*co-p[1]*si),(.01*p[2]-t.view/2)*ct-(p[0]*si+p[1]*co)*.01*st,p])
  for(let {c,side,colors}of plots){
   const ratio=2,w=c.clientWidth*ratio,h=c.clientHeight*ratio;
   if(w!==c.width||h!==c.height){c.width=w;c.height=h}
   const ctx=c.getContext('2d'),split=w>=560;
   ctx.clearRect(0,0,w,h);
   function project(plan,left,width){
    const mid=left+width/2,ph=h-48;
    const maxHeight=Math.max(8.5,t.view*Math.abs(ct)+7*Math.abs(st));
    const span=plan?((+t.view<9)?8.5:6.8):maxHeight;
    const scale=zoom*.95*Math.min(ph/span,width/8.6);
    const size=Math.max(2.6,Math.min(4.3,scale*.08));
    ctx.save();ctx.beginPath();ctx.rect(left,40,width,ph);ctx.clip();
    for(let pass=0;pass<=1;pass++){
     if(!pass&&($('solo').checked||selected!==null))continue;
     for(let [x,y,p]of pts){
      const color=colors.get(p[side]);if((color?1:0)!==pass)continue;
      const s=pass?size:1.9;
      ctx.fillStyle=color||(plan?'#92b6ac24':'#87a9a642');ctx.fillRect(mid+(plan?p[0]/100:x)*scale,42+ph/2-(plan?p[1]/100:y)*scale,s,s)
     }
    }
    ctx.restore();ctx.fillStyle='#bedad3';ctx.font='22px Arial';
    ctx.fillText(plan?'Overhead':tilt>1.5?'Rotated plan':'Profile · '+Math.round(t.view)+' m',left+9,26);
    if(!plan&&zoom<=1.35){ctx.fillRect(left+8,h-13,2*scale,3);ctx.fillText('2 m',left+8,h-22)}
   }
   if(split){
    const divider=Math.floor(w*.51);project(false,0,divider);project(true,divider+1,w-divider-1);
    ctx.fillStyle='#43605d';ctx.fillRect(divider,10,1,h-20)
   }else project(false,0,w)
  }
 }
 render()
}
let token=0;
function render(){cancelAnimationFrame(token);token=requestAnimationFrame(drawClouds)}
$('example').onchange=()=>{az=initial(cases[+$('example').value]);selected=null;tilt=0;zoom=1;$('zoom').value=1;methods=defaults();refresh()}
$('preset').onclick=()=>{selected=null;methods=defaults();refresh()};$('front').onclick=()=>{az=0;tilt=0;render()};$('above').onclick=()=>{tilt=Math.PI/2;render()};$('spin').onclick=()=>{az+=Math.PI/2;render()};$('solo').onchange=render;$('zoom').oninput=()=>{zoom=+$('zoom').value;render()};window.onresize=render;
refresh()
