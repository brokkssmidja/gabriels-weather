(function(){
// Shared hour scrubber for the temperature and wind charts.
// Both graphs use LPAxis.x(t), so one snapped hour paints the same viewBox X on each.
const W=()=>window.LPAxis?LPAxis.W:400;
function range(){return window.LPAxis.range();}
function xOfTime(t){const rg=range();return LPAxis.x(t,rg);}
function localHourStart(ms){return window.LPHour.localHourStart(ms);}
function nextHourStart(h){return window.LPHour.nextHourStart(h);}
function xAtFor(t,kind,rg){
 const end=nextHourStart(t);
 let a=Math.max(t,rg.t0),b=Math.min(end,rg.t1);
 if(kind==='measured')b=Math.min(b,rg.now);else a=Math.max(a,rg.now);
 if(!(b-a>=1000))return kind==='measured'?Math.max(rg.t0,rg.now-6e4):Math.min(rg.t1,rg.now+6e4);
 return (a+b)/2;
}
function hours(){
 const rg=range(),nowH=localHourStart(rg.now),out=[],seen=new Set();
 let t=localHourStart(rg.t0);
 for(let n=0;n<400&&t<rg.t1&&!seen.has(t);n++){
  seen.add(t);const end=nextHourStart(t);if(!(end>t))break;
  const isNow=t===nowH;
  if(end<=rg.now){out.push({key:'measured:'+t,t,kind:'measured',now:false,xAt:xAtFor(t,'measured',rg)});t=end;continue;}
  if(isNow){
   out.push({key:'measured:'+t,t,kind:'measured',now:true,xAt:xAtFor(t,'measured',rg)});
   out.push({key:'forecast:'+t,t,kind:'forecast',now:true,xAt:xAtFor(t,'forecast',rg)});
   t=end;continue;
  }
  if(end>rg.now)out.push({key:'forecast:'+t,t,kind:'forecast',now:isNow,xAt:xAtFor(t,'forecast',rg)});
  t=end;
 }
 return out;
}
function hourAt(vx){
 const rg=range(),rows=hours();if(!rows.length)return null;
 const future=vx>=xOfTime(rg.now);
 let pool=rows.filter(r=>future?r.kind==='forecast':r.kind==='measured');
 if(!pool.length)pool=rows;
 let best=pool[0],bd=1e9;
 pool.forEach(r=>{const d=Math.abs(xOfTime(r.xAt)-vx);if(d<bd){bd=d;best=r;}});
 return best;
}
function xOf(hour){return hour?xOfTime(hour.xAt):null;}
function cross(vbH){
 return `<g class="wcross" visibility="hidden" pointer-events="none" aria-hidden="true"><line x1="0" x2="0" y1="0" y2="${vbH}" stroke="#041825" stroke-width="5.5" vector-effect="non-scaling-stroke"/><line x1="0" x2="0" y1="0" y2="${vbH}" stroke="#fff" stroke-width="2.4" vector-effect="non-scaling-stroke"/></g>`;
}
function roots(){return [document.getElementById('chart'),document.getElementById('wchart')].filter(Boolean);}
function paintCross(root,hour){
 const gs=root?[...root.querySelectorAll('.wcross')]:[];
 gs.forEach(g=>{
  if(!hour){g.setAttribute('visibility','hidden');return;}
  g.setAttribute('transform','translate('+xOf(hour).toFixed(1)+',0)');
  g.setAttribute('visibility','visible');
 });
}
let current=null,touchUntil=0;
function show(hour){
 if(!hour){hide();return;}
 current=hour;
 roots().forEach(root=>paintCross(root,hour));
 window.paintTempInspect&&paintTempInspect(hour);
 window.paintWindHour&&paintWindHour(hour);
}
function hide(){
 current=null;
 roots().forEach(root=>{
  paintCross(root,null);
  const read=root.querySelector('.wread');
  if(read){read.hidden=true;read.replaceChildren();}
 });
 window.paintTempInspect&&paintTempInspect(null);
 window.paintWindHour&&paintWindHour(null);
}
function restore(){if(current)show(current);else hide();}
function showAt(e,root){
 const plot=e&&e.target&&e.target.closest&&e.target.closest('.wplot');
 const svg=(plot&&plot.querySelector('svg'))||(root&&root.querySelector('svg'));
 if(!svg||!window.LPAxis)return;
 const rect=svg.getBoundingClientRect();if(rect.width<20)return;
 const hour=hourAt((e.clientX-rect.left)/rect.width*W());
 if(hour)show(hour);
}
function onPlot(el){return !!(el&&el.closest&&(el.closest('#chart .wplot')||el.closest('#wchart .wplot')));}
function bindRoot(root){
 if(!root||root.dataset.scrub)return;root.dataset.scrub='1';
 let lock=null,sx=0,sy=0,pid=null,on=false;
 const plotOf=()=>root.querySelector('.wplot');
 root.addEventListener('pointerdown',e=>{
  if(!e.target.closest||!e.target.closest('.wplot'))return;
  if(e.pointerType==='mouse'&&e.button!==0)return;
  lock=null;on=true;sx=e.clientX;sy=e.clientY;pid=e.pointerId;
  if(e.pointerType!=='mouse')touchUntil=Date.now()+900;
  if(e.pointerType==='mouse'&&Date.now()>touchUntil)showAt(e,root);
 });
 root.addEventListener('pointerover',e=>{
  if(e.pointerType!=='mouse'||Date.now()<touchUntil)return;
  if(e.target.closest&&e.target.closest('.wplot'))showAt(e,root);
 });
 root.addEventListener('pointermove',e=>{
  if(e.pointerType==='mouse'){
   if(Date.now()<touchUntil)return;
   if(e.target.closest&&e.target.closest('.wplot'))showAt(e,root);
   return;
  }
  if(!on||e.pointerId!==pid)return;
  const dx=e.clientX-sx,dy=e.clientY-sy;
  if(!lock){
   if(dx*dx+dy*dy<100)return;
   lock=Math.abs(dx)>Math.abs(dy)?'x':'y';
   if(lock==='y'){on=false;return;}
   const plot=plotOf();if(plot&&plot.setPointerCapture)plot.setPointerCapture(e.pointerId);
  }
  if(lock==='x'){e.preventDefault();showAt(e,root);}
 },{passive:false});
 root.addEventListener('pointerup',e=>{
  if(e.pointerType==='mouse'||!on||e.pointerId!==pid){on=false;return;}
  const dx=e.clientX-sx,dy=e.clientY-sy;
  if(lock==='x'||dx*dx+dy*dy<100){touchUntil=Date.now()+900;showAt(e,root);}
  on=false;lock=null;
 });
 root.addEventListener('pointercancel',()=>{on=false;lock=null;});
 root.addEventListener('pointerout',e=>{
  if(e.pointerType!=='mouse'||Date.now()<touchUntil)return;
  const plot=plotOf();if(!plot)return;
  if(e.relatedTarget&&plot.contains(e.relatedTarget))return;
  hide();
 });
}
function bind(){
 bindRoot(document.getElementById('chart'));
 bindRoot(document.getElementById('wchart'));
}
document.addEventListener('pointerdown',e=>{if(!onPlot(e.target))hide();});
window.LPScrub={hours,hourAt,xOf,cross,show,hide,restore,current:()=>current,bind};
bind();
})();
