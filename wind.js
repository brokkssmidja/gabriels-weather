(function(){
const $=id=>document.getElementById(id);
const DIRS={N:0,NNE:22.5,NE:45,ENE:67.5,E:90,ESE:112.5,SE:135,SSE:157.5,S:180,SSW:202.5,SW:225,WSW:247.5,W:270,WNW:292.5,NW:315,NNW:337.5};
const TZ='America/New_York',HOUR=36e5,DAY=864e5;
const ok=v=>v!=null&&isFinite(v);
const BANDS=[{lo:30,hi:45,name:'Watch',lbl:'30–45 mph · 13–20 m/s',fill:'rgba(255,214,102,0.10)',c:'#ffd166'},
 {lo:45,hi:58,name:'Advisory',lbl:'45–58 mph · 20–26 m/s',fill:'rgba(255,159,67,0.14)',c:'#ff9f43'},
 {lo:58,hi:1e4,name:'Warning',lbl:'58+ mph · 26+ m/s',fill:'rgba(255,90,90,0.15)',c:'#ff6b6b'}];
const gcol=g=>g>=58?'#ff6b6b':g>=45?'#ff9f43':g>=30?'#ffd166':'#f78fb3';
const hhOf=t=>+new Date(t).toLocaleString('en-US',{timeZone:TZ,hour:'numeric',hour12:false})%24;
const wdOf=t=>new Date(t).toLocaleString('en-US',{timeZone:TZ,weekday:'short'});
const clk=hh=>(hh%12||12)+(hh<12?'a':'p');
const when=t=>new Date(t).toLocaleString('en-US',{timeZone:TZ,weekday:'short',hour:'numeric',minute:'2-digit'});
const CARD16=['N','NNE','NE','ENE','E','ESE','SE','SSE','S','SSW','SW','WSW','W','WNW','NW','NNW'];
const fromName=d=>CARD16[Math.round((((d%360)+360)%360)/22.5)%16];
const DR=34;
// Hourly circular mean so 5-minute direction noise does not paint a new arrow every sample.
function hourDirs(pts,t0,t1){
 const buckets=new Map();
 pts.forEach(p=>{
  if(!ok(p.d)||p.t<t0||p.t>t1)return;
  const h=Math.floor(p.t/HOUR)*HOUR;
  let b=buckets.get(h);
  if(!b){b={sx:0,sy:0,n:0,s:0,ns:0,g:null};buckets.set(h,b);}
  const rad=p.d*Math.PI/180;
  b.sx+=Math.sin(rad);b.sy+=Math.cos(rad);b.n++;
  if(ok(p.s)){b.s+=p.s;b.ns++;}
  if(ok(p.g)&&(b.g==null||p.g>b.g))b.g=p.g;
 });
 const out=[];
 buckets.forEach((b,h)=>{
  if(!b.n)return;
  let d=Math.atan2(b.sx,b.sy)*180/Math.PI;if(d<0)d+=360;
  out.push({t:h+HOUR/2,d,s:b.ns?b.s/b.ns:null,g:b.g});
 });
 out.sort((a,c)=>a.t-c.t);
 return out;
}
// Arrows point downwind. The letter under each arrow is the direction the wind comes from.
function dirRibbon(obs,fc,rg,x){
 // Chips are ~14px wide, so arrows stay at least minGap apart. A letter is drawn only when it clears the previous one.
 const minGap=18,maxGap=rg.mode==='week'?36:50;
 const xm=t=>x(Math.min(t,rg.now)),xf=t=>x(Math.max(t,rg.now));
 const raw=hourDirs(obs,rg.t0,rg.now).map(p=>({p,xx:xm(p.t)}))
  .concat((fc||[]).filter(p=>ok(p.d)&&p.t>=rg.now-HOUR&&p.t<=rg.t1+HOUR).map(p=>({p,xx:xf(p.t)})));
 raw.sort((a,b)=>a.xx-b.xx||a.p.t-b.p.t);
 const kept=[];
 raw.forEach(it=>{
  if(it.xx<L+10||it.xx>W-R-10)return;
  if(!kept.length){kept.push(it);return;}
  const prev=kept[kept.length-1],gap=it.xx-prev.xx;
  if(gap<minGap)return;
  if(fromName(it.p.d)!==fromName(prev.p.d)||gap>=maxGap)kept.push(it);
 });
 if(!kept.length)return '';
 const xn=x(rg.now);
 let s=`<rect x="0" y="${H}" width="${W}" height="${DR}" fill="rgba(255,255,255,0.04)"/>`;
 s+=`<text x="2" y="${H+27}" fill="#ffffff99" font-size="7.5" font-weight="600" text-anchor="start">from</text>`;
 s+=`<line x1="${xn.toFixed(1)}" x2="${xn.toFixed(1)}" y1="${H}" y2="${H+DR-1}" stroke="#f4f8ff" stroke-width="1.15" stroke-dasharray="3 2.5"/>`;
 let lastLabX=-1e9;
 kept.forEach(it=>{
  const name=fromName(it.p.d),to=fromName(it.p.d+180),rot=((it.p.d+180)%360+360)%360;
  const spd=ok(it.p.g)?it.p.g:ok(it.p.s)?it.p.s:0;
  const col=spd>=58?'#ff6b6b':spd>=45?'#ff9f43':spd>=30?'#ffd166':'#f4f8ff';
  const whenTxt=new Date(it.p.t).toLocaleString('en-US',{timeZone:TZ,weekday:'short',hour:'numeric'});
  s+=`<g transform="translate(${it.xx.toFixed(1)},${H+12})"><title>From ${name}, blowing toward ${to} · ${whenTxt}. Arrow points downwind.</title><circle r="6.6" fill="#0b3d5c"/><g transform="rotate(${rot.toFixed(0)})"><path d="M0,-5.6 L3.05,2.9 L0,1.05 L-3.05,2.9 Z" fill="${col}"/></g></g>`;
  const labGap=name.length>=3?22:16;
  if(it.xx-lastLabX>=labGap){
   const anc=it.xx<L+16?'start':it.xx>W-R-16?'end':'middle';
   s+=`<text x="${it.xx.toFixed(1)}" y="${H+28}" fill="${col}" font-size="8" font-weight="700" text-anchor="${anc}">${name}</text>`;
   lastLabX=it.xx;
  }
 });
 return s;
}

// Shared time axis for the temperature chart. In 8-day mode the wind chart uses it too.
// Week view is piecewise: the last 24 h (PAST of the width) is stretched
// about 3× versus the following forecast days, so a phone can still show
// the measured trace and the week on one line. 48 h view is linear.
// The wind chart's 2-day view is its own linear window: 12 h back and 36 h ahead,
// the same split as the Lake Placid and Whiteface charts.
// Fixed gutters, wide enough for the widest tick ("100" on the left, "100%" on the right)
// so both charts share one plot box. Time maps to the same viewBox x, and the SVGs
// are the same CSS width, so "now" lines up when the wind chart is on 8 days.
const W=400,H=196,T=16,B=40,L=38,R=46,PAST=0.38,W2P=12,W2F=36;
let mode='week',wmode='week',fcEnd=0,synced=0;
try{const s=localStorage.getItem('gbw-span');if(s==='48h'||s==='week')mode=s;}catch(e){}
try{const s=localStorage.getItem('gbw-wspan');if(s==='2d'||s==='week')wmode=s;}catch(e){}
function syncNow(){synced=Math.floor(Date.now()/60000)*60000;return synced;}
function setForecastEnd(t){if(t>0&&isFinite(t)){fcEnd=t;syncChrome();}}
function range(){
 const now=synced||syncNow();
 if(mode==='48h')return{t0:now-24*HOUR,t1:now+24*HOUR,now,mode};
 const t1=fcEnd>now+36*HOUR?fcEnd:now+7*DAY;
 return{t0:now-24*HOUR,t1,now,mode};
}
function windRange(){
 const now=synced||syncNow();
 if(wmode==='2d')return{t0:now-W2P*HOUR,t1:now+W2F*HOUR,now,mode:'2d'};
 const t1=fcEnd>now+36*HOUR?fcEnd:now+7*DAY;
 return{t0:now-24*HOUR,t1,now,mode:'week'};
}
function stretch(rg){
 rg=rg||range();if(rg.mode!=='week')return 1;
 const pastH=(rg.now-rg.t0)/HOUR,futH=(rg.t1-rg.now)/HOUR,linear=pastH/(pastH+futH);
 return linear>0?PAST/linear:1;
}
function xOf(t,rg){
 const plot=W-L-R;
 if(rg.mode==='48h'||rg.mode==='2d'){const u=(t-rg.t0)/(rg.t1-rg.t0||1);return L+Math.min(1,Math.max(0,u))*plot;}
 if(t<=rg.now){const u=(t-rg.t0)/(rg.now-rg.t0||1);return L+Math.min(1,Math.max(0,u))*plot*PAST;}
 const u=(t-rg.now)/(rg.t1-rg.now||1);return L+plot*PAST+Math.min(1,Math.max(0,u))*plot*(1-PAST);
}
function pill(x,y,t,fill,fs){
 const w=String(t).length*fs*0.62+8,h=fs+5,top=Math.max(1,y-fs*0.82-2);
 let x0=x-w/2;x0=Math.max(1,Math.min(x0,W-w-1));
 return `<rect x="${x0.toFixed(1)}" y="${top.toFixed(1)}" width="${w.toFixed(1)}" height="${h}" rx="3.5" fill="#0b3d5c" fill-opacity=".92"/><text x="${(x0+w/2).toFixed(1)}" y="${(top+fs+0.6).toFixed(1)}" fill="${fill}" font-size="${fs}" font-weight="700" text-anchor="middle">${t}</text>`;
}
function ticks(rg){
 const out=[];let t=Math.ceil(rg.t0/HOUR)*HOUR;
 for(;t<=rg.t1+1000;t+=HOUR)out.push({t,hh:hhOf(t)});
 return out;
}
function back(rg){
 const xn=xOf(rg.now,rg),yb=H-B;
 return `<rect class="plotbox" x="${L}" y="${T}" width="${W-L-R}" height="${yb-T}" fill="none"/>`+
  `<line class="plotL" x1="${L}" x2="${L}" y1="0" y2="${H}" stroke="#fff" stroke-opacity="0" stroke-width="1"/>`+
  `<line class="plotR" x1="${W-R}" x2="${W-R}" y1="0" y2="${H}" stroke="#fff" stroke-opacity="0" stroke-width="1"/>`+
  `<rect class="pastshade" x="${L}" y="${T}" width="${(xn-L).toFixed(1)}" height="${yb-T}" fill="rgba(255,255,255,0.10)"/>`;
}
function grid(rg){
 const yb=H-B,xn=xOf(rg.now,rg);let s='';
 ticks(rg).forEach(tk=>{
  const xx=xOf(tk.t,rg);if(xx<L-1||xx>W-R+1||Math.abs(xx-xn)<3)return;
  const midnight=tk.hh===0,show=rg.mode==='2d'?tk.hh%3===0:rg.mode==='48h'?tk.hh%6===0:tk.t<rg.now?tk.hh%6===0:midnight||tk.hh===12;
  if(!show)return;
  const six=rg.mode==='2d'&&tk.hh%6===0;
  s+=`<line x1="${xx.toFixed(1)}" x2="${xx.toFixed(1)}" y1="${T}" y2="${yb}" stroke="${midnight?'#ffffff55':six?'#ffffff38':'#ffffff1c'}" ${midnight?'stroke-dasharray="2 3"':''}/>`;
 });
 return s;
}
function front(rg){
 const yb=H-B,xn=xOf(rg.now,rg);let s='';
 s+=`<line x1="${L}" x2="${xn.toFixed(1)}" y1="${yb}" y2="${yb}" stroke="#9fd3ff" stroke-width="2.2"/>`;
 s+=`<line x1="${xn.toFixed(1)}" x2="${W-R}" y1="${yb}" y2="${yb}" stroke="#ffffff3a" stroke-width="1"/>`;
 s+=`<line class="nowline" x1="${xn.toFixed(1)}" x2="${xn.toFixed(1)}" y1="2" y2="${yb}" stroke="#f4f8ff" stroke-width="1.25" stroke-dasharray="3 2.5"/>`;
 s+=pill(xn,11,'now','#fff',8);
 // scale factor sits in the empty tick slot under "now", not on the data
 if(rg.mode==='week')s+=pill(xn,yb+14,Math.round(stretch(rg))+'×','#fff',8);
 // time labels — skip any that would collide, and anything sitting on "now"
 let last=-1e9;
 const labs=[],gap=rg.mode==='2d'?16:26,near=rg.mode==='2d'?0:18,edge=rg.mode==='2d'?8:14;
 ticks(rg).forEach(tk=>{
  const inPast=tk.t<rg.now-HOUR/2;
  let text=null;
  if(rg.mode==='2d'){if(tk.hh%3===0)text=tk.hh===0?wdOf(tk.t):clk(tk.hh);}
  else if(rg.mode==='48h'){if(tk.hh%6===0)text=tk.hh===0?wdOf(tk.t):clk(tk.hh);}
  else if(inPast){if(tk.hh%6===0)text=tk.hh===0?wdOf(tk.t):clk(tk.hh);}
  else if(tk.hh===0)text=wdOf(tk.t);
  if(!text)return;
  const xx=xOf(tk.t,rg);
  if(xx<L+edge||xx>W-R-edge||Math.abs(xx-xn)<near||xx-last<gap)return;
  last=xx;labs.push({xx,text,strong:tk.hh===0||(rg.mode==='2d'&&tk.hh%6===0)});
 });
 // left edge: name the start of the axis when the first tick is inset
 if(!labs.length||labs[0].xx-L>36){
  const hh=hhOf(rg.t0);
  labs.unshift({xx:L+2,text:hh===0?wdOf(rg.t0):clk(hh),strong:false,edge:true});
 }
 labs.forEach(lb=>{
  const anc=lb.edge?'start':lb.xx>W-R-20?'end':'middle';
  s+=`<text x="${lb.xx.toFixed(1)}" y="${yb+13}" fill="${lb.strong?'#fff':'#ffffffaa'}" font-size="9" font-weight="${lb.strong?700:500}" text-anchor="${anc}">${lb.text}</text>`;
 });
 const pc=L+(xn-L)/2,fc=xn+(W-R-xn)/2;
 s+=`<text x="${pc.toFixed(1)}" y="${H-8}" fill="#9fd3ff" font-size="8.5" font-weight="600" text-anchor="middle">measured</text>`;
 s+=`<text x="${fc.toFixed(1)}" y="${H-8}" fill="#ffffffc4" font-size="8.5" font-weight="600" text-anchor="middle">forecast</text>`;
 return s;
}
window.LPAxis={W,H,T,B,L,R,get mode(){return mode;},syncNow,setForecastEnd,range,x:xOf,back,grid,front,stretch,pill};

function syncChrome(){
 document.querySelectorAll('#spant button').forEach(b=>{
  const on=b.dataset.span===mode;b.classList.toggle('on',on);b.setAttribute('aria-pressed',on?'true':'false');
 });
 const note=$('scalenote');if(!note)return;
 if(mode==='48h')note.textContent='Close-up, one even scale: 24 hours ago through 24 hours ahead. The dashed line is now.';
 else if(wmode==='2d')note.textContent='Shaded 24 h is stretched about '+Math.round(stretch())+'×; the dashed line is now.';
 else note.textContent='Same clock on both graphs. Shaded 24 h is stretched about '+Math.round(stretch())+'×; the dashed line is now.';
}
function syncWind(){
 document.querySelectorAll('#wspant button').forEach(b=>{
  const on=b.dataset.wspan===wmode;b.classList.toggle('on',on);b.setAttribute('aria-pressed',on?'true':'false');
 });
}
function setWindMode(m){
 if((m!=='2d'&&m!=='week')||m===wmode)return;
 wmode=m;try{localStorage.setItem('gbw-wspan',wmode);}catch(e){}
 syncNow();syncWind();syncChrome();
 pinHour=true;
 drawWind();
}
function setMode(m){
 if(m!=='48h'&&m!=='week')return;
 mode=m;try{localStorage.setItem('gbw-span',mode);}catch(e){}
 syncNow();syncChrome();
 pinHour=true;
 window.redrawForecastChart&&window.redrawForecastChart();
 drawWind();
 window.renderNext12&&window.renderNext12();
}

let obsPts=null,fcPts=null,obsError='';
let hourCache=null,hourOpen=false,pinHour=false,inspectKey=null,touchUntil=0;
const hourFmt=new Intl.DateTimeFormat('en-US',{timeZone:TZ,hourCycle:'h23',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit'});
function localParts(ms){const g={};hourFmt.formatToParts(new Date(ms)).forEach(p=>{if(p.type!=='literal')g[p.type]=+p.value;});return g;}
function localHourStart(ms){
 const p=localParts(ms);
 if(p.hour===24)return localHourStart(ms-HOUR)+HOUR;
 const asUTC=Date.UTC(p.year,p.month-1,p.day,p.hour,p.minute,p.second);
 return Date.UTC(p.year,p.month-1,p.day,p.hour,0,0)-(asUTC-ms);
}
function nextHourStart(h){const a=localHourStart(h+HOUR);if(a>h)return a;const b=localHourStart(h+2*HOUR);return b>h?b:h+HOUR;}
// NWS wind chill, same gate as the feels-like card: at or below 50°F and above 3 mph.
function windChill(tf,mph){
 if(!ok(tf)||!ok(mph)||tf>50||mph<=3)return null;
 const v=mph**0.16;
 return Math.round(35.74+0.6215*tf-35.75*v+0.4275*tf*v);
}
// One local hour of 5-minute samples: mean speed, max gust, speed-weighted vector-mean direction.
function measuredMap(rg){
 const map=new Map();
 (obsPts||[]).forEach(p=>{
  if(p.t<rg.t0-HOUR||p.t>rg.now+6e4)return;
  const h=localHourStart(p.t);let b=map.get(h);
  if(!b){b={sx:0,sy:0,sw:0,nd:0,ss:0,ns:0,g:null,st:0,nt:0};map.set(h,b);}
  if(ok(p.d)){const rad=p.d*Math.PI/180,w=ok(p.s)&&p.s>0?p.s:1;b.sx+=Math.sin(rad)*w;b.sy+=Math.cos(rad)*w;b.sw+=w;b.nd++;}
  if(ok(p.s)){b.ss+=p.s;b.ns++;}
  if(ok(p.g)&&(b.g==null||p.g>b.g))b.g=p.g;
  if(ok(p.tf)){b.st+=p.tf;b.nt++;}
 });
 const out=new Map();
 map.forEach((b,h)=>{
  if(!b.ns&&!b.nd&&b.g==null)return;
  let d=null;
  if(b.nd&&b.sw>0&&Math.hypot(b.sx,b.sy)>=0.15*b.sw){d=Math.atan2(b.sx,b.sy)*180/Math.PI;if(d<0)d+=360;}
  const s=b.ns?b.ss/b.ns:null;
  out.set(h,{s,g:b.g,d,chill:windChill(b.nt?b.st/b.nt:null,s)});
 });
 return out;
}
function forecastMap(rg){
 const map=new Map();
 (fcPts||[]).forEach(p=>{if(!isFinite(p.t)||p.t>rg.t1+HOUR)return;const h=localHourStart(p.t);if(!map.has(h))map.set(h,p);});
 return map;
}
function xAtFor(t,kind,rg){
 const end=nextHourStart(t);
 let a=Math.max(t,rg.t0),b=Math.min(end,rg.t1);
 if(kind==='measured')b=Math.min(b,rg.now);else a=Math.max(a,rg.now);
 if(!(b-a>=1000))return kind==='measured'?Math.max(rg.t0,rg.now-6e4):Math.min(rg.t1,rg.now+6e4);
 return (a+b)/2;
}
function makeRow(t,kind,now,src,rg){
 const chill=kind==='measured'?src.chill??null:src.c??null;
 return {key:kind+':'+t,t,kind,now:!!now,s:src.s??null,g:src.g??null,d:ok(src.d)?src.d:null,chill:ok(chill)?chill:null,xAt:xAtFor(t,kind,rg)};
}
function hasWind(o){return !!o&&(ok(o.s)||ok(o.g)||ok(o.d));}
function buildHours(){
 const rg=windRange(),nowH=localHourStart(rg.now),mb=measuredMap(rg),fb=forecastMap(rg),rows=[];
 const seen=new Set();let t=localHourStart(rg.t0);
 for(let n=0;n<400&&t<rg.t1&&!seen.has(t);n++){
  seen.add(t);const end=nextHourStart(t);if(!(end>t))break;
  const isNow=t===nowH;
  if(end<=rg.now){const m=mb.get(t);if(hasWind(m))rows.push(makeRow(t,'measured',false,m,rg));t=end;continue;}
  // One row per clock hour. The in-progress hour is the measured row when samples exist.
  if(isNow&&hasWind(mb.get(t))){rows.push(makeRow(t,'measured',true,mb.get(t),rg));t=end;continue;}
  const f=fb.get(t);
  if(hasWind(f)&&end>rg.now)rows.push(makeRow(t,'forecast',isNow,f,rg));
  t=end;
 }
 return rows;
}
function hours(){if(!hourCache)hourCache=buildHours();return hourCache;}
function hourText(t){return wdOf(t)+' '+clk(hhOf(t));}
function ntxt(v){if(!ok(v))return '—';const n=Math.round(v);return n<0?'−'+Math.abs(n):String(n);}
function ctxt(v){const s=ntxt(v);return s==='—'?'—':s+'°';}
function arrow(deg){
 const rot=((deg+180)%360+360)%360,name=fromName(deg),to=fromName(deg+180);
 return `<svg class="darr" viewBox="-8 -8 16 16" aria-hidden="true"><g transform="rotate(${rot.toFixed(0)})"><title>From ${name}, toward ${to}</title><path d="M0,-6.2 L3.15,2.8 L0,.9 L-3.15,2.8 Z" fill="currentColor"/></g></svg>`;
}
function gustCls(g){if(!ok(g))return '';const n=Math.round(g);return n>=58?' g3':n>=45?' g2':n>=30?' g1':'';}
function paintInspect(row){
 inspectKey=row.key;
 const root=$('wchart');if(!root)return;
 const g=root.querySelector('.wcross'),read=root.querySelector('.wread');if(!g||!read)return;
 const xx=xOf(row.xAt,windRange());
 g.setAttribute('transform','translate('+xx.toFixed(1)+',0)');
 g.setAttribute('visibility','visible');
 read.hidden=false;
 read.classList.toggle('meas',row.kind==='measured');
 const kind=(row.now?'now · ':'')+(row.kind==='measured'?'measured':'forecast');
 const dir=row.d==null?'':`<span class="wd">${arrow(row.d)}<span>${fromName(row.d)}</span></span>`;
 const chill=ok(row.chill)?`<span>${ctxt(row.chill)}</span>`:'';
 const spd=ok(row.s)?Math.round(row.s)+' mph':'—';
 const saved=window.GBShown&&window.GBShown[row.t];
 const fcst=row.kind==='measured'&&saved&&ok(saved.s)?`<span class="kf">fcst ${Math.round(saved.s)}${ok(saved.g)?' · g'+Math.round(saved.g):''}</span>`:'';
 read.innerHTML=`<b>${hourText(row.t)}</b><span class="${row.kind==='measured'?'k km':'k'}">${kind}</span><span>${spd}</span><span>gust ${ntxt(row.g)}</span>${dir}${chill}${fcst}`;
}
function hideInspect(){
 inspectKey=null;
 const root=$('wchart');if(!root)return;
 const g=root.querySelector('.wcross'),read=root.querySelector('.wread');
 if(g)g.setAttribute('visibility','hidden');
 if(read){read.hidden=true;read.replaceChildren();}
}
function snapHour(vx){
 const rg=windRange(),rows=hours();if(!rows.length)return null;
 const future=vx>=xOf(rg.now,rg);
 let pool=rows.filter(r=>future?r.kind==='forecast':r.kind==='measured');
 if(!pool.length)pool=rows;
 let best=pool[0],bd=1e9;
 pool.forEach(r=>{const d=Math.abs(xOf(r.xAt,rg)-vx);if(d<bd){bd=d;best=r;}});
 return best;
}
function showAt(e){
 const svg=$('wchart')&&$('wchart').querySelector('svg');if(!svg)return;
 const rect=svg.getBoundingClientRect();if(rect.width<20)return;
 const row=snapHour((e.clientX-rect.left)/rect.width*W);
 if(row)paintInspect(row);
}
function scrollNow(){
 const sc=$('whour'),row=sc&&sc.querySelector('tr.now');if(!row)return;
 const delta=row.getBoundingClientRect().top-sc.getBoundingClientRect().top;
 sc.scrollTo({top:Math.max(0,sc.scrollTop+delta-sc.clientHeight/2+row.getBoundingClientRect().height/2),behavior:'smooth'});
}
function revealTable(){
 const sc=$('whour');if(!sc||sc.hidden)return;
 if(sc.getBoundingClientRect().top>innerHeight-120){
  const btn=$('whourtog');if(btn)window.scrollBy({top:btn.getBoundingClientRect().top-8,behavior:'smooth'});
 }
}
function renderHourTable(reveal){
 const p=$('whour');if(!p||!hourOpen)return;
 const prev=p.scrollTop,rows=hours();
 const body=rows.map(r=>{
  const cls=[r.kind==='measured'&&!r.now?'meas':'',r.now?'now':''].filter(Boolean).join(' ');
  const dir=r.d==null?'—':`<span class="wd">${arrow(r.d)}<span>${fromName(r.d)}</span></span>`;
  const time=r.now?'Now '+clk(hhOf(r.t)):hourText(r.t);
  return `<tr class="${cls}"${r.now?' aria-current="time"':''}><td>${time}</td><td class="n">${ntxt(r.s)}</td><td class="n${gustCls(r.g)}">${ntxt(r.g)}</td><td>${dir}</td><td class="n">${ctxt(r.chill)}</td></tr>`;
 }).join('');
 p.innerHTML=`<table aria-label="Hourly wind"><colgroup><col style="width:26%"><col style="width:15%"><col style="width:15%"><col style="width:26%"><col style="width:18%"></colgroup><thead><tr><th scope="col">Time</th><th scope="col">mph</th><th scope="col">Gust</th><th scope="col">Dir</th><th scope="col">Chill</th></tr></thead><tbody>${body||'<tr><td colspan="5">—</td></tr>'}</tbody></table>`;
 if(pinHour){pinHour=false;requestAnimationFrame(()=>{scrollNow();if(reveal)revealTable();});}
 else p.scrollTop=prev;
}
function ensureHourUI(){
 if($('whourtog'))return;
 const card=$('wchart').parentElement,b=document.createElement('button'),p=document.createElement('div');
 b.type='button';b.id='whourtog';b.className='whourtog';b.textContent='Hourly wind';
 b.setAttribute('aria-expanded','false');b.setAttribute('aria-controls','whour');
 p.id='whour';p.className='whour';p.hidden=true;
 card.appendChild(b);card.appendChild(p);
 b.addEventListener('click',()=>{
  hourOpen=!hourOpen;
  b.setAttribute('aria-expanded',hourOpen?'true':'false');
  p.hidden=!hourOpen;
  if(hourOpen){pinHour=true;renderHourTable(true);}
 });
}
function bindInspect(){
 const root=$('wchart');if(!root||root.dataset.on)return;root.dataset.on='1';
 let lock=null,sx=0,sy=0,pid=null,on=false;
 const plotOf=()=>root.querySelector('.wplot');
 root.addEventListener('pointerdown',e=>{
  if(!e.target.closest||!e.target.closest('.wplot'))return;
  if(e.pointerType==='mouse'&&e.button!==0)return;
  lock=null;on=true;sx=e.clientX;sy=e.clientY;pid=e.pointerId;
  if(e.pointerType!=='mouse')touchUntil=Date.now()+900;
  if(e.pointerType==='mouse'&&Date.now()>touchUntil)showAt(e);
 });
 root.addEventListener('pointerover',e=>{
  if(e.pointerType!=='mouse'||Date.now()<touchUntil)return;
  if(e.target.closest&&e.target.closest('.wplot'))showAt(e);
 });
 root.addEventListener('pointermove',e=>{
  if(e.pointerType==='mouse'){
   if(Date.now()<touchUntil)return;
   if(e.target.closest&&e.target.closest('.wplot'))showAt(e);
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
  if(lock==='x'){e.preventDefault();showAt(e);}
 },{passive:false});
 root.addEventListener('pointerup',e=>{
  if(e.pointerType==='mouse'||!on||e.pointerId!==pid){on=false;return;}
  const dx=e.clientX-sx,dy=e.clientY-sy;
  if(lock==='x'||dx*dx+dy*dy<100){touchUntil=Date.now()+900;showAt(e);}
  on=false;lock=null;
 });
 root.addEventListener('pointercancel',()=>{on=false;lock=null;});
 root.addEventListener('pointerout',e=>{
  if(e.pointerType!=='mouse'||Date.now()<touchUntil)return;
  const plot=plotOf();if(!plot)return;
  if(e.relatedTarget&&plot.contains(e.relatedTarget))return;
  hideInspect();
 });
 document.addEventListener('pointerdown',e=>{
  if(!e.target.closest||!e.target.closest('#wchart .wplot'))hideInspect();
 });
}
function fcTrace(rg){
 const shown=window.GBShown||{},out=[];
 Object.keys(shown).forEach(k=>{
  const t=+k,v=shown[k];
  if(!v||t<rg.t0-HOUR||t>rg.t1+HOUR)return;
  if(!ok(v.s)&&!ok(v.g))return;
  out.push({t,s:ok(v.s)?+v.s:null,g:ok(v.g)?+v.g:null});
 });
 out.sort((a,b)=>a.t-b.t);
 return out;
}
function windAcc(rg){
 if(!window.GBMiss)return '';
 const mean=samples=>{const xs=samples.map(o=>o.s).filter(ok);if(xs.length<3)return null;return xs.reduce((a,b)=>a+b,0)/xs.length;};
 const peak=samples=>{const xs=samples.map(o=>o.g).filter(ok);return xs.length?Math.max(...xs):null;};
 const ms=GBMiss(h=>h.s,obsPts||[],rg,mean),mg=GBMiss(h=>h.g,obsPts||[],rg,peak);
 if(ms==null&&mg==null)return '';
 const bits=[];if(ms!=null)bits.push(ms+' mph');if(mg!=null)bits.push('gusts '+mg+' mph');
 return `<p class="acc">Avg miss ${bits.join(' · ')}</p>`;
}
function windNotes(){
 const el=$('werr');if(!el)return;const parts=[];
 if(obsError)parts.push(obsError);
 if(fcPts&&fcPts.length&&!fcPts.some(p=>ok(p.g)))parts.push('Gust forecast unavailable; showing sustained speed only.');
 el.textContent=parts.join(' ');
}
function boxesOverlap(a,b){return a.x0<b.x0+b.w+4&&a.x0+a.w+4>b.x0&&a.top<b.top+b.h+3&&a.top+a.h+3>b.top;}
function segsCross(ax,ay,bx,by,cx,cy,dx,dy){
 const d1=(dx-cx)*(ay-cy)-(dy-cy)*(ax-cx),d2=(dx-cx)*(by-cy)-(dy-cy)*(bx-cx);
 const d3=(bx-ax)*(cy-ay)-(by-ay)*(cx-ax),d4=(bx-ax)*(dy-ay)-(by-ay)*(dx-ax);
 return ((d1>0&&d2<0)||(d1<0&&d2>0))&&((d3>0&&d4<0)||(d3<0&&d4>0));
}
// How many plotted segments cut this rectangle. Shared with the other charts.
function lineHitsRect(segs,x,y,w,h,pad){
 pad=pad||0;const x0=x-pad,y0=y-pad,x1=x+w+pad,y1=y+h+pad;let n=0;
 for(let i=0;i<segs.length;i++){
  const s=segs[i],ax=s[0],ay=s[1],bx=s[2],by=s[3];
  const minx=ax<bx?ax:bx,maxx=ax>bx?ax:bx,miny=ay<by?ay:by,maxy=ay>by?ay:by;
  if(maxx<x0||minx>x1||maxy<y0||miny>y1)continue;
  const inn=(px,py)=>px>=x0&&px<=x1&&py>=y0&&py<=y1;
  if(inn(ax,ay)||inn(bx,by)||segsCross(ax,ay,bx,by,x0,y0,x1,y0)||segsCross(ax,ay,bx,by,x1,y0,x1,y1)||segsCross(ax,ay,bx,by,x1,y1,x0,y1)||segsCross(ax,ay,bx,by,x0,y1,x0,y0)){if(++n>12)return n;}
 }
 return n;
}
window.lineHitsRect=lineHitsRect;
function drawWind(){
 hourCache=null;
 const el=$('wchart');if(!el)return;
 if(!obsPts&&!fcPts){if(obsError)el.innerHTML='<div class="nod">No wind data available</div>';return;}
 const rg=windRange(),x=t=>xOf(t,rg),yb=H-B;
 const obs=(obsPts||[]).filter(p=>p.t>=rg.t0-HOUR&&p.t<=rg.now+6e4);
 const fc=(fcPts||[]).filter(p=>p.t>=rg.now-HOUR&&p.t<=rg.t1+HOUR);
 const trace=fcTrace(rg);
 const all=obs.concat(fc,trace);
 if(!all.some(p=>ok(p.s)||ok(p.g))){el.innerHTML='<div class="nod">No wind data available</div>';windNotes();return;}
 const mxv=Math.max(0,...all.map(p=>Math.max(ok(p.s)?p.s:0,ok(p.g)?p.g:0)));
 const mx=Math.max(50,Math.ceil((mxv+4)/10)*10);
 const y=v=>T+(mx-v)*(yb-T)/mx;
 let s=back(rg);
 const step=mx>60?20:10;
 for(let v=0;v<=mx;v+=step)s+=`<line x1="${L}" x2="${W-R}" y1="${y(v)}" y2="${y(v)}" stroke="#ffffff22"/><text x="${L-4}" y="${y(v)+3}" fill="#ffffffaa" font-size="9" text-anchor="end">${v}</text><text x="${W-R+3}" y="${y(v)+3}" fill="#ffffff77" font-size="8">${Math.round(v*0.44704)}</text>`;
 s+=`<text x="${L-4}" y="11" fill="#ffffffaa" font-size="8" text-anchor="end">mph</text><text x="${W-R+3}" y="11" fill="#ffffff77" font-size="8">m/s</text>`;
 s+=grid(rg);
 let pkObs=null,pkFc=null;
 obs.forEach(p=>{if(p.t>=rg.t0&&ok(p.g)&&(!pkObs||p.g>pkObs.g))pkObs=p;});
 fc.forEach(p=>{if(p.t<=rg.t1&&ok(p.g)&&(!pkFc||p.g>pkFc.g))pkFc=p;});
 const xm=t=>x(Math.min(t,rg.now)),xf=t=>x(Math.max(t,rg.now));
 // band names stacked in the top-right corner, clear of the trace and of peak pills
 let bandN=0;
 BANDS.forEach(b=>{const top=Math.min(b.hi,mx);if(b.lo>=mx)return;
  s+=`<rect x="${L}" y="${y(top)}" width="${W-L-R}" height="${y(b.lo)-y(top)}" fill="${b.fill}"/>`;
  bandN++;
 });
 const bandZone={x0:W-R-138,top:T,w:138,h:12+bandN*11};
 const poly=(pts,xfn,key,attrs)=>{let seg=[],out='';const fl=()=>{if(seg.length>1)out+=`<polyline points="${seg.join(' ')}" fill="none" ${attrs}/>`;seg=[];};
  pts.forEach(p=>{if(!ok(p[key]))fl();else seg.push(`${xfn(p.t).toFixed(1)},${y(p[key]).toFixed(1)}`);});fl();return out;};
 // measured gust, solid, colored by speed
 for(let i=1;i<obs.length;i++){const p=obs[i-1],q=obs[i];if(!ok(p.g)||!ok(q.g))continue;
  s+=`<line x1="${xm(p.t).toFixed(1)}" y1="${y(p.g).toFixed(1)}" x2="${xm(q.t).toFixed(1)}" y2="${y(q.g).toFixed(1)}" stroke="${gcol(Math.max(p.g,q.g))}" stroke-width="1.5" stroke-linecap="round"/>`;}
 s+=poly(obs,xm,'s','stroke="#6ee7b7" stroke-width="2.05" stroke-linejoin="round" stroke-linecap="round"');
 // Past forecast, dashed like the future, with a dark edge so it stays visible on the solid measured line.
 const past=trace.filter(p=>p.t<=rg.now);
 if(past.length){const last=past[past.length-1];if(last.t>rg.now-HOUR&&last.t<rg.now)past.push({t:rg.now,s:last.s,g:last.g});}
 const edge=(pts,xfn,key)=>poly(pts,xfn,key,'stroke="#041825" stroke-width="4.1" stroke-opacity=".9" stroke-linejoin="round" stroke-linecap="round"');
 let run=[],col=null;
 const flushPast=()=>{if(run.length>1){const pts=run.join(' ');s+=`<polyline points="${pts}" fill="none" stroke="#041825" stroke-width="4" stroke-opacity=".9" stroke-linejoin="round" stroke-linecap="round"/><polyline points="${pts}" fill="none" stroke="${col}" stroke-width="1.55" stroke-dasharray="5 3" stroke-linejoin="round" stroke-linecap="round"/>`;}run=[];};
 past.forEach(p=>{if(!ok(p.g)){flushPast();col=null;return;}const c=gcol(p.g),pt=`${x(p.t).toFixed(1)},${y(p.g).toFixed(1)}`;
  if(c!==col){if(run.length){run.push(pt);flushPast();}col=c;run=[pt];}else run.push(pt);});flushPast();
 s+=edge(past,x,'s')+poly(past,x,'s','stroke="#6ee7b7" stroke-width="1.8" stroke-dasharray="5 3.5" stroke-linejoin="round" stroke-linecap="round"');
 // forecast gust as color runs so the dash pattern can show across hours
 run=[];col=null;const flush=()=>{if(run.length>1)s+=`<polyline points="${run.join(' ')}" fill="none" stroke="${col}" stroke-width="1.55" stroke-opacity=".9" stroke-dasharray="5 3" stroke-linejoin="round" stroke-linecap="round"/>`;run=[];};
 fc.forEach(p=>{if(!ok(p.g)){flush();col=null;return;}const c=gcol(p.g),pt=`${xf(p.t).toFixed(1)},${y(p.g).toFixed(1)}`;
  if(c!==col){if(run.length){run.push(pt);flush();}col=c;run=[pt];}else run.push(pt);});flush();
 s+=poly(fc,xf,'s','stroke="#6ee7b7" stroke-width="1.8" stroke-opacity=".8" stroke-dasharray="5 3.5" stroke-linejoin="round" stroke-linecap="round"');
 const xn=x(rg.now);
 // band labels, then the shared axis, then peak pills on top
 let ly=T+11;
 for(let i=BANDS.length-1;i>=0;i--){const b=BANDS[i];if(b.lo>=mx)continue;
  s+=`<text x="${W-R-3}" y="${ly}" fill="${b.c}" font-size="8" font-weight="600" text-anchor="end">${b.name} ${b.lbl}</text>`;
  ly+=11;}
 s+=front(rg);
 function segsOf(pts,xfn,key){const o=[];let p=null;pts.forEach(q=>{if(!ok(q[key])){p=null;return;}const pt=[xfn(q.t),y(q[key])];if(p)o.push([p[0],p[1],pt[0],pt[1]]);p=pt;});return o;}
 const lineSegs=segsOf(obs,xm,'g').concat(segsOf(obs,xm,'s'),segsOf(past,x,'g'),segsOf(past,x,'s'),segsOf(fc,xf,'g'),segsOf(fc,xf,'s'));
 const placed=[{x0:xn-16,top:1,w:32,h:16}];
 function addPeak(p,kind,xfn){if(!p)return;
  const mph=Math.round(p.g),ms=Math.round(p.g*0.44704);
  const hm=new Date(p.t).toLocaleString('en-US',{timeZone:TZ,hour:'numeric',minute:'2-digit'});
  const wd=new Date(p.t).toLocaleString('en-US',{timeZone:TZ,weekday:'short'});
  const mt=/(\d+):(\d+)\s*(AM|PM)/i.exec(hm),shortT=mt?wd+' '+mt[1]+':'+mt[2]+mt[3][0].toLowerCase():wd;
  const tag=kind==='measured'?'meas':'fcst',clock=shortT.replace(/^\S+\s/,'');
  const variants=[
   [`Peak ${mph} mph (${ms} m/s)`,`${when(p.t)} · ${kind}`],
   [`Peak ${mph} mph`,`${clock} ${tag}`],
   [`${tag==='fcst'?'Fcst':'Meas'} ${mph} · ${clock}`]
  ];
  const px=xfn(p.t),py=y(p.g);
  function measure(lines){const fs=8,lh=fs+4,w=Math.max(...lines.map(t=>t.length))*fs*0.54+14,h=lines.length*lh+4;return {lines,fs,lh,w,h};}
  function search(dim){
   const {w,h}=dim;let best=null,bestS=1e18,side=null,sideS=1e18;const xHi=W-R-2-w;if(xHi<L+2)return null;
   for(let top=T+2;top<=yb-h-2;top+=3){
    for(let x0=L+2;x0<=xHi;x0+=3){
     const box={x0,top,w,h};
     if(px>=x0-5&&px<=x0+w+5&&py>=top-5&&py<=top+h+5)continue;
     if(placed.some(b=>boxesOverlap(b,box)))continue;
     if(bandN&&boxesOverlap(box,bandZone))continue;
     const hits=lineHitsRect(lineSegs,x0,top,w,h,2.5);
     const cx=x0+w/2,cy=top+h/2,same=kind==='measured'?cx<=xn+6:cx>=xn-6;
     const score=(hits?100000+hits*40:0)+Math.hypot(cx-px,cy-(py-6-h/2))+(cy>py?8:0);
     if(score<bestS){bestS=score;best={x0,top,hits,score};}
     if(same&&score<sideS){sideS=score;side={x0,top,hits,score};}
    }
   }
   return {any:best,side};
  }
  let dim=null,spot=null;
  for(const lines of variants){
   const d=measure(lines),spt=search(d);if(!spt)continue;
   const pick=spt.side&&spt.side.hits===0?spt.side:null;
   if(pick){dim=d;spot=pick;break;}
  }
  if(!spot){
   for(const lines of variants){
    const d=measure(lines),spt=search(d);if(!spt||!spt.any)continue;
    if(!spot||spt.any.hits<spot.hits){dim=d;spot=spt.any;}
    if(spt.any.hits===0)break;
   }
  }
  if(!spot||!dim)return;
  const {x0,top}=spot,{lines,fs,lh,w,h}=dim,col=gcol(p.g);
  s+=`<circle cx="${px.toFixed(1)}" cy="${py.toFixed(1)}" r="3.3" fill="#0b3d5c" stroke="${col}" stroke-width="1.6"/>`;
  s+=`<rect x="${x0.toFixed(1)}" y="${top.toFixed(1)}" width="${w.toFixed(1)}" height="${h}" rx="3.5" fill="#0b3d5c" fill-opacity=".93"/>`;
  lines.forEach((t,i)=>{s+=`<text x="${(x0+w/2).toFixed(1)}" y="${(top+fs+2+i*lh).toFixed(1)}" fill="${col}" font-size="${fs}" font-weight="700" text-anchor="middle">${t}</text>`;});
  placed.push({x0,top,w,h});
 }
 addPeak(pkObs,'measured',xm);
 addPeak(pkFc,'forecast',xf);
 const ribbon=dirRibbon(obs,fc,rg,x);
 const win=rg.mode==='2d'?'Wind from 12 hours ago through 36 hours ahead.':'Wind on a shared clock from 24 hours ago to the end of the forecast.';
 const aria=win+' Solid lines are GABR measurements left of now; dashed lines are the NWS forecast, including hours already past. Arrows point downwind and the letter under each one is where the wind comes from.'
  +(pkObs?` Measured peak ${Math.round(pkObs.g)} mph.`:'')+(pkFc?` Forecast peak ${Math.round(pkFc.g)} mph.`:'');
  const vbH=H+(ribbon?DR:0);
  const cross=`<g class="wcross" visibility="hidden" pointer-events="none" aria-hidden="true"><line x1="0" x2="0" y1="0" y2="${vbH}" stroke="#041825" stroke-width="5.5" vector-effect="non-scaling-stroke"/><line x1="0" x2="0" y1="0" y2="${vbH}" stroke="#fff" stroke-width="2.4" vector-effect="non-scaling-stroke"/></g>`;
  el.innerHTML=`<div class="wplot"><svg class="axis" viewBox="0 0 ${W} ${vbH}" preserveAspectRatio="xMinYMin meet" role="img" aria-label="${aria}">${s}${ribbon}${cross}</svg></div><div class="wread" hidden aria-live="polite"></div><div class="lg"><span><i class="ws"></i>Speed</span><span><i class="wg"></i>Gust</span><span><i class="fd"></i>Dashed = forecast</span><span><i class="bw"></i>Watch 30+</span><span><i class="ba"></i>Advisory 45+</span><span><i class="bx"></i>Warning 58+</span><span>Arrow points downwind</span></div>${windAcc(rg)}<p class="whint">Drag sideways or hover for an hour.</p>`;
  ensureHourUI();
  if(hourOpen)renderHourTable(false);
  if(inspectKey){const row=hours().find(r=>r.key===inspectKey);if(row)paintInspect(row);else hideInspect();}
  windNotes();
}
window.redrawWind=drawWind;

const MS=v=>v*2.23694;
async function measured(){
 try{
  const start=new Date(Date.now()-25*HOUR).toISOString().replace('Z','');
  const r=await fetch('https://api.nysmesonet.org/data/dynserv/timeseries2',{method:'POST',headers:{'Content-Type':'application/json'},
   body:JSON.stringify({dataset:'nysm',variables:['wspd_sonic','wmax_sonic','wdir_sonic','tair'],start,end:'latest',stations:['gabr']})});
  if(!r.ok)throw new Error('HTTP '+r.status);
  const j=(await r.json()).response,tm=j.coords.time.data,dv=j.data_vars;
  const get=(k,i)=>{const v=dv[k]?.data?.[0]?.[i];if(v==null)return null;const sc=dv[k].attrs?.scale_factor??1;return v*sc;};
  const stamp=t=>Date.UTC(+t.slice(0,4),+t.slice(4,6)-1,+t.slice(6,8),+t.slice(9,11),+t.slice(11,13));
  obsPts=tm.map((t,i)=>{const sp=get('wspd_sonic',i),g=get('wmax_sonic',i),d=get('wdir_sonic',i),c=get('tair',i);
   return {t:stamp(t),s:sp==null?null:MS(sp),g:g==null?null:MS(g),d,tf:c==null?null:c*9/5+32};});
  // same 2 m tair series the Next 12 chart already uses, over the 24 h this request covers
  window.LPTempObs=tm.map((t,i)=>{const c=get('tair',i);return {t:stamp(t),v:c==null?null:c*9/5+32};}).filter(o=>ok(o.v));
  obsError='';
 }catch(e){obsError='Measured wind unavailable ('+e.message+')';}
 syncNow();drawWind();window.redrawForecastChart&&window.redrawForecastChart();
}
window.loadWindObs=measured;

function badge(pts){const el=$('wbadge');if(!el)return;const now=Date.now()-HOUR;let pk=null;
 pts.forEach(p=>{if(p.t>=now&&p.t<=now+7*DAY&&ok(p.g)&&(!pk||p.g>pk.g))pk=p;});
 if(!pk||pk.g<30){el.className='';el.textContent='';el.hidden=true;return;}
 const mph=Math.round(pk.g),ms=Math.round(pk.g*0.44704),wh=new Date(pk.t).toLocaleString('en-US',{timeZone:TZ,weekday:'short',hour:'numeric'});
 el.hidden=false;if(pk.g>=45){el.className='wb '+(pk.g>=58?'red':'orange');el.textContent=`Wind advisory-level gusts: up to ${mph} mph (${ms} m/s) ${wh}`;}
 else{el.className='wb yellow small';el.textContent=`Gusty: up to ${mph} mph ${wh}`;}}
window.renderWindFc=function(hr){
 fcPts=(hr||[]).map(h=>{const m=String(h.windSpeed||'').match(/\d+/g);const sp=m?Math.max(...m.map(Number)):null;
  return {t:Date.parse(h.startTime),s:sp,g:h.gust??null,d:DIRS[h.windDirection]??null,c:ok(h.chill)?Math.round(+h.chill):null};}).filter(p=>isFinite(p.t));
 if(fcPts.length)setForecastEnd(fcPts[fcPts.length-1].t);
 badge(fcPts);drawWind();
};
document.addEventListener('click',e=>{const b=e.target.closest('#spant button');if(!b)return;setMode(b.dataset.span);});
document.addEventListener('click',e=>{const b=e.target.closest('#wspant button');if(!b)return;setWindMode(b.dataset.wspan);});
bindInspect();
syncChrome();
syncWind();
setTimeout(measured,200);setInterval(measured,5*60*1000);
document.addEventListener('visibilitychange',()=>{if(!document.hidden)measured();});
})();
