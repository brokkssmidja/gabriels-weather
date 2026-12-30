(function(){
const DEF={lat:44.4174,lon:-74.1787},TTL=30*60*1000,KEY='gbw-fc13';
const $=id=>document.getElementById(id);
const esc=s=>String(s).replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
function icon(s,night){s=(s||'').toLowerCase();
 if(/thunder/.test(s))return'⛈️';if(/snow|flurr|sleet|ice/.test(s))return'🌨️';
 if(/rain|shower|drizzle/.test(s))return/chance|slight|scattered|isolated/.test(s)?'🌦️':'🌧️';
 if(/fog|haze|mist/.test(s))return'🌫️';if(/wind|breez/.test(s)&&!/cloud/.test(s))return'💨';
 if(/mostly cloudy|cloudy|overcast/.test(s))return/partly|mostly sunny|mostly clear/.test(s)?'⛅':'☁️';
 if(/partly/.test(s))return night?'☁️':'⛅';return night?'🌙':'☀️';}
async function j(u){const r=await fetch(u,{headers:{Accept:'application/geo+json'}});if(!r.ok)throw new Error(r.status+' '+u.split('/').slice(-2).join('/'));return r.json();}
function dur(s){const m=/P(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?)?/.exec(s)||[];return((+m[1]||0)*24+(+m[2]||0)+(+m[3]||0)/60)*36e5;}
function gridHours(g,k){const o={};(g?.properties?.[k]?.values||[]).forEach(v=>{const[a,b]=v.validTime.split('/'),t0=Date.parse(a),n=Math.max(1,Math.round(dur(b)/36e5));
 for(let q=0;q<n;q++)o[t0+q*36e5]=v.value;});return o;}
function toInches(v,uom){if(v==null||!isFinite(+v))return 0;return /(?:^|:)in(?:ch)?$|\bin\b/.test(uom)&&!/mm/.test(uom)?+v:+v/25.4;}
function gridAmt(g,k){
 const uom=String(g?.properties?.[k]?.uom||'wmoUnit:mm');
 return (g?.properties?.[k]?.values||[]).map(v=>{
  const [a,b]=String(v.validTime||'').split('/'),t0=Date.parse(a),ms=dur(b);
  return {t0,t1:t0+ms,inches:toInches(v.value,uom)};
 }).filter(x=>isFinite(x.t0)&&x.t1>x.t0);
}
function accum(list,start,end){
 let s=0;(list||[]).forEach(v=>{
  const o0=Math.max(start,v.t0),o1=Math.min(end,v.t1);
  if(o1>o0)s+=v.inches*(o1-o0)/(v.t1-v.t0);
 });
 return s;
}
function hydrateAmt(fc){
 if(!fc)return fc;
 (fc.daily||[]).forEach(p=>{
  const a=Date.parse(p.startTime),b=Date.parse(p.endTime);
  p.qpfIn=accum(fc.qpf,a,b);p.snowIn=accum(fc.snow,a,b);p.iceIn=accum(fc.ice,a,b);
 });
 return fc;
}
window.wxPrecip=function(fc,start,end){
 fc=fc||lastFc;if(!fc)return {rain:0,snow:0,ice:0};
 return {rain:accum(fc.qpf,start,end),snow:accum(fc.snow,start,end),ice:accum(fc.ice,start,end)};
};
function fmtRain(n){return (n<0.995?n.toFixed(2):n.toFixed(1))+'"';}
function fmtSnow(n){return n.toFixed(1)+'"';}
// Rain leftover after snow: snow-dominant blocks use that block's snowfall/QPF
// ratio so leftover rain clamps to 0. Mixed blocks (ratio under 10:1) convert
// snow at the typical 10:1 so leftover liquid still shows as rain.
function splitRainSnow(qpfIn,snowIn){
 const qpf=Math.max(0,+qpfIn||0),snow=Math.max(0,+snowIn||0);
 if(snow<0.05)return {rain:qpf,snow:0,ratio:null};
 const ratio=qpf>1e-6?snow/qpf:10;
 const conv=Math.max(ratio,10);
 const rain=Math.max(0,qpf-snow/conv);
 return {rain:rain<1e-6?0:rain,snow,ratio};
}
function precipBlocks(fc,start,end){
 const qpf=fc&&fc.qpf||[],snow=fc&&fc.snow||[],seen=new Map();
 qpf.concat(snow).forEach(b=>{
  if(!b||!(b.t1>start&&b.t0<end))return;
  seen.set(b.t0+':'+b.t1,{t0:b.t0,t1:b.t1});
 });
 return [...seen.values()].sort((a,b)=>a.t0-b.t0).map(b=>{
  const q=accum(qpf,b.t0,b.t1),s=accum(snow,b.t0,b.t1),sp=splitRainSnow(q,s);
  return {t0:b.t0,t1:b.t1,qpf:q,rain:sp.rain,snow:sp.snow,ratio:sp.ratio};
 });
}
function precipSplitTotals(fc,start,end){
 let rain=0,snow=0;
 precipBlocks(fc,start,end).forEach(b=>{
  const o0=Math.max(start,b.t0),o1=Math.min(end,b.t1);
  if(!(o1>o0)||!(b.t1>b.t0))return;
  const f=(o1-o0)/(b.t1-b.t0);
  rain+=b.rain*f;snow+=b.snow*f;
 });
 return {rain,snow};
}
function totalsWindow(rg){
 if(rg.mode==='48h')return {start:rg.now,end:rg.now+24*36e5,label:'Next 24 h'};
 return {start:rg.now,end:rg.t1,label:'Next 8 days'};
}
function totalsText(label,tot){
 const bits=[];
 if(tot.rain>=0.01)bits.push(fmtRain(tot.rain)+' rain');
 if(tot.snow>=0.1)bits.push(fmtSnow(tot.snow)+' snow');
 return bits.length?label+': '+bits.join(' · '):'';
}
function niceRainMax(v){
 v=Math.max(0.25,+v||0);
 if(v<=0.25)return 0.25;if(v<=0.5)return 0.5;if(v<=1)return 1;
 return Math.ceil(v*2)/2;
}
function niceSnowMax(v){
 v=Math.max(2,+v||0);
 if(v<=2)return 2;if(v<=4)return 4;if(v<=6)return 6;if(v<=8)return 8;if(v<=12)return 12;
 return Math.ceil(v/4)*4;
}
window.wxSplitPrecip=splitRainSnow;
window.wxPrecipBlocks=precipBlocks;
window.wxPrecipSplitTotals=precipSplitTotals;
window.wxPrecipTotalsText=totalsText;
// Probability label for one hour: mix, snow, or rain.
function precipKind(p){
 p=p||{};
 const snow=Math.max(0,+p.snow||0),rain=Math.max(0,+p.rain||0);
 const temp=p.temp==null||p.temp===''||!isFinite(+p.temp)?null:+p.temp;
 const s=String(p.shortForecast||'').toLowerCase();
 const mixTxt=/sleet|freezing rain|wintry mix|rain and snow|snow and rain/.test(s);
 const snowTxt=/snow|flurr|blizzard/.test(s);
 const liquidOnly=/rain|shower|drizzle|thunder/.test(s)&&!snowTxt&&!mixTxt&&!/ice/.test(s);
 if((snow>0&&rain>0)||mixTxt)return 'mix';
 if(snow>0||snowTxt||(temp!=null&&temp<=32&&!liquidOnly))return 'snow';
 return 'rain';
}
window.wxPrecipKind=precipKind;
const SNOW_TZ='America/New_York',SNOW_H=36e5,SNOW_DAY=864e5;
const etHour=t=>+new Date(t).toLocaleString('en-US',{timeZone:SNOW_TZ,hour:'numeric',hour12:false})%24;
const etWd=(t,len)=>new Date(t).toLocaleString('en-US',{timeZone:SNOW_TZ,weekday:len||'short'});
const etDateKey=t=>new Date(t).toLocaleString('en-CA',{timeZone:SNOW_TZ,year:'numeric',month:'2-digit',day:'2-digit'});
function etDayStart(t){
 let x=Math.floor(t/SNOW_H)*SNOW_H;
 const key=etDateKey(t);
 while(etDateKey(x-SNOW_H)===key)x-=SNOW_H;
 while(etHour(x)!==0)x-=SNOW_H;
 return x;
}
function snowClk(t){
 const h=etHour(t);
 if(h===0)return 'midnight';
 if(h===12)return 'noon';
 return (h%12)+(h<12?'a':'p');
}
function snowPeriodLabel(t,edge){
 const tt=edge==='end'?t-1:t,h=etHour(tt),wd=etWd(tt);
 if(h>=18)return wd+' night';
 if(h<6)return etWd(tt-12*SNOW_H)+' night';
 if(h<12)return wd+' morning';
 return wd;
}
function snowWindowLabel(t0,t1){
 const a=snowPeriodLabel(t0,'start'),b=snowPeriodLabel(t1,'end');
 return a===b?a:a+' – '+b;
}
function fmtSnowBig(n){
 const r=Math.round((+n||0)*10)/10;
 return (Math.abs(r-Math.round(r))<0.05?String(Math.round(r)):r.toFixed(1))+'"';
}
function snowHourly(fc,start,end){
 const out=[];
 for(let t=Math.floor(start/SNOW_H)*SNOW_H;t<end;t+=SNOW_H){
  const a=Math.max(t,start),b=Math.min(t+SNOW_H,end);
  if(b>a)out.push({t:a,t1:b,snow:precipSplitTotals(fc,a,b).snow,rain:precipSplitTotals(fc,a,b).rain});
 }
 return out;
}
function snowStorms(fc,now,end){
 const hrs=snowHourly(fc,now,end),storms=[];
 let cur=null,gapSnow=0,gapMs=0;
 const close=()=>{if(cur&&cur.snow>=0.1)storms.push(cur);cur=null;gapSnow=0;gapMs=0;};
 hrs.forEach(h=>{
  if(h.snow>=0.01){
   if(cur&&gapMs>=12*SNOW_H&&gapSnow<0.1)close();
   if(!cur)cur={t0:h.t,t1:h.t1,snow:0};
   cur.snow+=h.snow+gapSnow;cur.t1=h.t1;gapSnow=0;gapMs=0;
  }else if(cur){
   gapSnow+=h.snow;gapMs+=h.t1-h.t;
   if(gapMs>=12*SNOW_H&&gapSnow<0.1)close();
  }
 });
 close();
 return storms;
}
function pickSnowStorms(storms){
 if(!storms||!storms.length)return {primary:null,extra:[]};
 const ranked=storms.slice().sort((a,b)=>b.snow-a.snow||a.t0-b.t0);
 const primary=ranked[0];
 return {primary,extra:storms.filter(s=>s!==primary&&s.snow>=0.5)};
}
function heaviestSnow(fc,t0,t1){
 let best=null;
 for(let t=t0;t<t1;t+=SNOW_H){
  const b=Math.min(t+12*SNOW_H,t1);if(!(b>t))continue;
  const snow=precipSplitTotals(fc,t,b).snow;
  if(!best||snow>best.snow)best={t0:t,t1:b,snow};
 }
 if(!best||best.snow<1.5)return null;
 const hrs=Math.max(1,(best.t1-best.t0)/SNOW_H),rate=best.snow/hrs;
 const rateTxt=rate>=0.95&&rate<1.05?'1':rate.toFixed(1);
 return {text:`heaviest ${etWd(best.t0)} ${snowClk(best.t0)}–${snowClk(best.t1)}, ~${rateTxt}"/hr`,snow:best.snow,rate};
}
function snowBannerModel(fc,now){
 now=now??Date.now();
 const end=now+8*SNOW_DAY;
 const tot=precipSplitTotals(fc,now,end);
 if(tot.snow<2)return null;
 const storms=snowStorms(fc,now,end);
 const picked=pickSnowStorms(storms);
 const primary=picked.primary||{t0:now,t1:end,snow:tot.snow};
 const heavy=heaviestSnow(fc,primary.t0,primary.t1);
 const extra=picked.extra[0]||null;
 return {
  snow:primary.snow,total:tot.snow,window:snowWindowLabel(primary.t0,primary.t1),
  heavy:heavy?heavy.text:'',
  extra:extra?('+ '+fmtSnowBig(extra.snow)+' '+etWd(extra.t0)):'',
  storms,primary
 };
}
function snowCumulative(fc,now,end){
 const pts=[{t:now,snow:0,rain:0}];
 let snow=0,rain=0,last=now;
 precipBlocks(fc,now,end).forEach(b=>{
  const a=Math.max(b.t0,now),e=Math.min(b.t1,end);
  if(!(e>a)||!(b.t1>b.t0))return;
  if(a>last)pts.push({t:a,snow,rain});
  const f=(e-a)/(b.t1-b.t0);
  snow+=b.snow*f;rain+=b.rain*f;
  pts.push({t:e,snow,rain});
  last=e;
 });
 if(last<end)pts.push({t:end,snow,rain});
 return pts;
}
function snowDayTotals(fc,rg){
 const out=[],now=rg.now,t1=rg.t1;
 if(rg.mode==='48h'){
  [[now,Math.min(now+12*SNOW_H,t1)],[now+12*SNOW_H,Math.min(now+24*SNOW_H,t1)]].forEach(([a,b])=>{
   if(!(b>a))return;
   const snow=precipSplitTotals(fc,a,b).snow;
   if(snow<0.5)return;
   out.push({t0:a,t1:b,snow,label:etWd(a)+' '+fmtSnowBig(snow)});
  });
  return out;
 }
 let day=etDayStart(now);
 while(day<t1){
  const next=etDayStart(day+26*SNOW_H);
  const a=Math.max(day,now),b=Math.min(next,t1);
  if(b>a){
   const snow=precipSplitTotals(fc,a,b).snow;
   if(snow>=0.5)out.push({t0:a,t1:b,snow,label:etWd(day)+' '+fmtSnowBig(snow)});
  }
  if(!(next>day))break;
  day=next;
 }
 return out;
}
function snowMetersToInches(m){
 if(m==null||m===''||!isFinite(+m))return null;
 return +m/0.0254;
}
function snowDepthNow(){
 if(window.GBSnowNowIn!=null&&isFinite(+window.GBSnowNowIn)&&+window.GBSnowNowIn>=0)return +window.GBSnowNowIn;
 const obs=window.GBSnowObs||[];
 for(let i=obs.length-1;i>=0;i--)if(obs[i]&&obs[i].inches!=null&&isFinite(obs[i].inches))return obs[i].inches;
 return null;
}
function snowDepthAt(t){
 const obs=window.GBSnowObs||[];
 if(!obs.length)return snowDepthNow();
 const end=window.LPHour?LPHour.nextHourStart(t):t+36e5;
 let last=null,best=null,bd=1e15;
 obs.forEach(o=>{
  if(!o||o.inches==null||!isFinite(o.inches))return;
  if(o.t>=t&&o.t<end)last=o;
  const d=Math.abs(o.t-t);if(d<bd){bd=d;best=o;}
 });
 if(last)return last.inches;
 return best?best.inches:snowDepthNow();
}
function snowStripHead(label,tot,depthIn){
 const depth=arguments.length>=3?depthIn:snowDepthNow();
 if(depth!=null&&isFinite(+depth)&&+depth>=0){
  const bits=['On the ground '+fmtSnow(+depth)];
  const span=String(label||'').replace(/^Next\s+/i,'');
  if(tot.snow>=0.1)bits.push('+'+fmtSnow(tot.snow)+' new in '+span);
  if(tot.rain>=0.01)bits.push(fmtRain(tot.rain)+' rain');
  return bits.join(' · ');
 }
 const bits=[];
 if(tot.snow>=0.1)bits.push(fmtSnow(tot.snow));
 if(tot.rain>=0.01)bits.push(fmtRain(tot.rain)+' rain');
 if(!bits.length)return '';
 if(tot.snow>=0.1)return 'Snow '+label.toLowerCase()+': '+bits.join(' · ');
 return label+': '+bits.join(' · ');
}
window.wxSnowStorms=snowStorms;
window.wxSnowBanner=snowBannerModel;
window.wxSnowCumulative=snowCumulative;
window.wxSnowDayTotals=snowDayTotals;
window.wxSnowStripHead=snowStripHead;
window.wxPickSnowStorms=pickSnowStorms;
window.wxSnowMetersToInches=snowMetersToInches;
window.wxSnowDepthNow=snowDepthNow;
window.wxSnowDepthAt=snowDepthAt;
function amtBit(p){
 const rain=+(p.qpfIn||0),snow=+(p.snowIn||0),ice=+(p.iceIn||0);
 const txt=((p.shortForecast||'')+' '+(p.detailedForecast||'')).toLowerCase();
 const mixed=snow>=0.1&&((/rain|shower|drizzle|thunder/.test(txt)&&/snow|sleet|wintry|ice/.test(txt))||(rain>=0.05&&rain>snow/8+0.04));
 const bits=[];
 if(ice>=0.01)bits.push('🧊 '+ice.toFixed(2)+'"');
 if(snow>=0.1)bits.push('❄️ '+fmtSnow(snow));
 if(rain>=0.01&&(snow<0.1||mixed))bits.push(fmtRain(rain));
 return bits.length?`<div class="amt">${bits.join(' · ')}</div>`:'';
}
const skyHours=g=>gridHours(g,'skyCover');
let lastFc=null;
const WDIR={N:0,NNE:22.5,NE:45,ENE:67.5,E:90,ESE:112.5,SE:135,SSE:157.5,S:180,SSW:202.5,SW:225,WSW:247.5,W:270,WNW:292.5,NW:315,NNW:337.5};
const OPP={N:'S',NNE:'SSW',NE:'SW',ENE:'WSW',E:'W',ESE:'WNW',SE:'NW',SSE:'NNW',S:'N',SSW:'NNE',SW:'NE',WSW:'ENE',W:'E',WNW:'ESE',NW:'SE',NNW:'SSE'};
function windBit(p){
 const dir=String(p.windDirection||'').trim(),raw=String(p.windSpeed||'').trim();
 if(!dir&&!raw)return'';
 const sp=raw.replace(/\s+to\s+/gi,'–'),deg=WDIR[dir];
 const arrow=deg==null?'':`<svg class="darr" viewBox="-8 -8 16 16" aria-hidden="true"><g transform="rotate(${(deg+180)%360})"><path d="M0,-6.2 L3.15,2.8 L0,.9 L-3.15,2.8 Z" fill="#e7eef6"/></g></svg>`;
 const tip=dir?`From ${dir}${OPP[dir]?', blowing toward '+OPP[dir]:''}${raw?', '+raw:''}. Arrow points downwind.`:raw;
 return `<div class="wd" title="${esc(tip)}">${arrow}<span>${esc([dir,sp].filter(Boolean).join(' '))}</span></div>`;
}
async function getFc(){
 const ll=window.STN||DEF,pt=await j(`https://api.weather.gov/points/${ll.lat.toFixed(4)},${ll.lon.toFixed(4)}`);
 const [d,h,g]=await Promise.all([j(pt.properties.forecast),j(pt.properties.forecastHourly),
  pt.properties.forecastGridData?j(pt.properties.forecastGridData).catch(()=>null):Promise.resolve(null)]);
 const sk=skyHours(g),gu=gridHours(g,'windGust'),gk=String(g?.properties?.windGust?.uom||'km_h');
 const ws=gridHours(g,'windSpeed'),wk=String(g?.properties?.windSpeed?.uom||gk);
 const wcU=String(g?.properties?.windChill?.uom||'degC'),wcR=gridHours(g,'windChill');
 const mph=(v,u)=>v==null||!isFinite(+v)?null:/km_h/.test(u)?+v*0.621371:/m_s/.test(u)?+v*2.23694:/kt/.test(u)?+v*1.15078:+v;
 const toMph=v=>mph(v,gk);
 const chillF=v=>v==null||!isFinite(+v)?null:Math.round(/degF/.test(wcU)?+v:+v*9/5+32);
 const hourly=h.properties.periods.slice(0,168).map(p=>{const t=Date.parse(p.startTime),v=sk[t];return Object.assign(p,{sky:v==null?null:v,gust:toMph(gu[t]??null),chill:chillF(wcR[t])});});
 const gtU=String(g?.properties?.temperature?.uom||'degC'),gtR=gridHours(g,'temperature'),gridT={};for(const k in gtR)if(gtR[k]!=null)gridT[k]=Math.round(/degF/.test(gtU)?gtR[k]:gtR[k]*9/5+32);
 const gridW={},gridG={};
 for(const k in ws){const v=mph(ws[k],wk);if(v!=null)gridW[k]=Math.round(v);}
 for(const k in gu){const v=mph(gu[k],gk);if(v!=null)gridG[k]=v;}
 const qpf=gridAmt(g,'quantitativePrecipitation'),snow=gridAmt(g,'snowfallAmount'),ice=gridAmt(g,'iceAccumulation');
 return hydrateAmt({at:Date.now(),daily:d.properties.periods,hourly,gridT,gridW,gridG,qpf,snow,ice,hasSky:!!g&&Object.keys(sk).length>0});}
function part(p,lbl){if(!p)return`<div class="pt"><div class="pl">${lbl}</div><div class="t">—</div></div>`;
 const pp=p.probabilityOfPrecipitation?.value||0;
 return`<div class="pt"><div class="pl">${esc(p.name)}</div><div class="i">${icon(p.shortForecast,!p.isDaytime)}</div>
  <div class="hl${p.isDaytime?'':' lo'}">${p.temperature}°</div><div class="pp">💧 ${pp}%</div>${amtBit(p)}${windBit(p)}<div class="t">${esc(p.shortForecast)}</div></div>`;}
function days(per){
 const out=[];let i=0;
 while(i<per.length){const p=per[i];
  if(p.isDaytime){const n=per[i+1]&&!per[i+1].isDaytime?per[i+1]:null;out.push({day:p,night:n});i+=n?2:1;}
  else{out.push({day:null,night:p});i++;}}
 return out.map((o,k)=>{const m=o.day||o.night,d=new Date(m.startTime);
  const name=k===0?'Today':d.toLocaleString('en-US',{timeZone:'America/New_York',weekday:'short',month:'short',day:'numeric'});
  return`<div class="day"><div class="n">${esc(name)}</div><div class="dn">${part(o.day,'Day')}${part(o.night,'Night')}</div></div>`;}).join('');}
const pill=(x,y,t,fill,fs,anc,fw)=>{const w=String(t).length*fs*0.6+6,h=fs+4,x0=anc==='end'?x-w+3:anc==='start'?x-3:x-w/2;return`<rect x="${x0.toFixed(1)}" y="${(y-fs*0.82-2).toFixed(1)}" width="${w.toFixed(1)}" height="${h}" rx="3.5" fill="#0b3d5c" fill-opacity=".88"/><text x="${x}" y="${y}" fill="${fill}" font-size="${fs}" font-weight="${fw||700}" text-anchor="${anc||'middle'}">${t}</text>`;};
// Forecasts saved while each hour is still ahead. The grid only keeps a few past hours,
// so this is what lets the charts compare an older forecast with the station.
const HKEY='gbw-ph',KEEP=8*24*36e5;
const spdOf=w=>{const m=String(w||'').match(/\d+/g);return m?Math.max(...m.map(Number)):null;};
function forecastHours(fc){
 const by=new Map();
 const put=(t,p)=>{if(!isFinite(+t))return;const o=by.get(+t)||{t:+t};
  ['temp','s','g'].forEach(k=>{if(p[k]!=null&&isFinite(+p[k]))o[k]=+p[k];});by.set(+t,o);};
 const gT=fc.gridT||{},gW=fc.gridW||{},gG=fc.gridG||{};
 new Set([...Object.keys(gT),...Object.keys(gW),...Object.keys(gG)]).forEach(k=>put(+k,{temp:gT[k],s:gW[k],g:gG[k]}));
 (fc.hourly||[]).forEach(h=>put(Date.parse(h.startTime),{temp:h.temperature,s:spdOf(h.windSpeed),g:h.gust}));
 return [...by.values()];
}
function remember(fc){
 const now=Date.now();let hist={};
 try{hist=JSON.parse(localStorage.getItem(HKEY))||{};}catch(e){}
 const out={};
 for(const k in hist){const t=+k;if(t>now-KEEP&&t<now+KEEP)out[k]=hist[k];}
 forecastHours(fc).forEach(h=>{
  if(!(h.t>now)||(h.temp==null&&h.s==null&&h.g==null))return;
  const prev=out[h.t]||{};
  out[h.t]={at:now,temp:h.temp!=null?h.temp:prev.temp??null,s:h.s!=null?h.s:prev.s??null,g:h.g!=null?h.g:prev.g??null};
 });
 try{localStorage.setItem(HKEY,JSON.stringify(out));}catch(e){}
 window.GBPast=out;
 const shown={};
 forecastHours(fc).forEach(h=>{shown[h.t]={temp:h.temp??null,s:h.s??null,g:h.g??null,at:null};});
 for(const k in out){const t=+k,v=out[k],prev=shown[t]||{};
  shown[t]={temp:v.temp!=null?v.temp:prev.temp??null,s:v.s!=null?v.s:prev.s??null,g:v.g!=null?v.g:prev.g??null,at:v.at??null};}
 window.GBShown=shown;
}
window.GBMiss=function(pick,obs,rg,reduce){
 const shown=window.GBShown||{},errs=[];
 Object.keys(shown).forEach(k=>{
  const t=+k;if(!(t>=rg.t0&&t+36e5<=rg.now))return;
  const f=pick(shown[k]);if(f==null||!isFinite(+f))return;
  const samples=[];(obs||[]).forEach(o=>{if(o&&o.t>=t&&o.t<t+36e5)samples.push(o);});
  const m=reduce(samples);if(m==null||!isFinite(m))return;
  errs.push(Math.abs(+f-m));
 });
 if(errs.length<3)return null;
 return Math.round(errs.reduce((a,b)=>a+b,0)/errs.length);
};
function chart(hr){
 const A=window.LPAxis;if(!A||!hr||!hr.length)return'';
 const {W,H,T,B,L,R}=A,rg=A.range(),x=t=>A.x(t,rg),yb=H-B,ph=yb-T;
 const tOf=h=>Date.parse(h.startTime),endOf=h=>h.endTime?Date.parse(h.endTime):tOf(h)+36e5;
 const fhr=hr.filter(h=>{const t=tOf(h);return isFinite(t)&&endOf(h)>rg.now&&t<rg.t1+36e5;});
 const obs=(window.LPTempObs||[]).filter(o=>o&&o.t>=rg.t0-6e4&&o.t<=rg.now+6e4&&o.v!=null&&isFinite(o.v));
 const shown=window.GBShown||{},pastPts=[];
 Object.keys(shown).forEach(k=>{const t=+k,v=shown[k]&&shown[k].temp;if(t>=rg.t0&&t<=rg.now&&v!=null&&isFinite(+v))pastPts.push([t,+v]);});
 pastPts.sort((a,b)=>a[0]-b[0]);
 const ts=fhr.map(h=>h.temperature).filter(v=>v!=null&&isFinite(v)).concat(obs.map(o=>o.v),pastPts.map(p=>p[1]));
 if(!ts.length)return'<div class="nod">No temperature data</div>';
 const mn=Math.min(Math.floor(Math.min(...ts)/5)*5-2,28),mx=Math.max(Math.ceil(Math.max(...ts)/5)*5+2,36);
 const y=t=>T+(mx-t)*ph/(mx-mn),xf=t=>x(Math.max(t,rg.now)),xm=t=>x(Math.min(t,rg.now));
 let s=A.back(rg);
 const step=(mx-mn)>52?10:5;
 for(let t=Math.ceil(mn/step)*step;t<=mx;t+=step)s+=`<line x1="${L}" x2="${W-R}" y1="${y(t)}" y2="${y(t)}" stroke="#ffffff22"/><text x="${L-4}" y="${y(t)+3}" fill="#ffffffaa" font-size="9" text-anchor="end">${t}</text>`;
 s+=A.grid(rg);
 const y32=y(32);
 if(y32>T&&y32<yb)s+=`<rect x="${L}" y="${y32}" width="${W-L-R}" height="${yb-y32}" fill="rgba(127,216,255,0.12)"/>`;
 // cloud, then rain — same stacking as before, forecast hours only
 if(fhr.some(h=>h.sky!=null)){let seg=[];const flush=()=>{
  if(seg.length){const pts=seg.map(h=>`${xf(tOf(h)).toFixed(1)},${(yb-h.sky/100*ph).toFixed(1)}`);
   const x0=+pts[0].split(',')[0],x1=+pts[pts.length-1].split(',')[0];
   if(x1-x0>0.5)s+=`<polygon points="${x0},${yb} ${pts.join(' ')} ${x1},${yb}" fill="rgba(160,140,200,0.25)"/><polyline points="${pts.join(' ')}" fill="none" stroke="#8f78d0" stroke-width="1.5" stroke-dasharray="4 3"/>`;}
  seg=[];};
  fhr.forEach(h=>h.sky==null?flush():seg.push(h));flush();}
 fhr.forEach(h=>{const p=h.probabilityOfPrecipitation?.value||0;if(!p)return;const t=tOf(h),e=endOf(h);if(e<=rg.now||t>=rg.t1)return;
  const x0=xf(t),x1=x(Math.min(e,rg.t1));if(x1-x0<0.4)return;const bh=p/100*ph;
  s+=`<rect x="${x0.toFixed(1)}" y="${(yb-bh).toFixed(1)}" width="${(x1-x0).toFixed(1)}" height="${bh.toFixed(1)}" fill="#2b7bd6"/>`;});
 if(y32>T&&y32<yb)s+=`<line x1="${L}" x2="${W-R}" y1="${y32}" y2="${y32}" stroke="#7fd8ff" stroke-width="1.2" stroke-dasharray="6 3"/>`+pill(Math.min(W-R-36,L+4),y32+11,'32°F','#7fd8ff',9,'start');
 [0,50,100].forEach(p=>s+=`<text x="${W-R+3}" y="${yb-p/100*ph+3}" fill="#ffffff88" font-size="8">${p}%</text>`);
 const fpts=fhr.filter(h=>h.temperature!=null&&isFinite(h.temperature));
 if(fpts.length){
  const pts=fpts.map(h=>`${xf(tOf(h)).toFixed(1)},${y(h.temperature).toFixed(1)}`).join(' ');
  const x0=xf(tOf(fpts[0])),x1=xf(tOf(fpts[fpts.length-1]));
  s+=`<polygon points="${x0},${yb} ${pts} ${x1},${yb}" fill="url(#tgf)"/><polyline points="${pts}" fill="none" stroke="#ffd166" stroke-width="2.2" stroke-linejoin="round" stroke-linecap="round"/>`;
  const vals=fpts.map(h=>h.temperature),iM=vals.indexOf(Math.max(...vals)),im=vals.indexOf(Math.min(...vals));
  const fSegs=[];for(let i=1;i<fpts.length;i++)fSegs.push([xf(tOf(fpts[i-1])),y(fpts[i-1].temperature),xf(tOf(fpts[i])),y(fpts[i].temperature)]);
  [[iM,-11],[im,16]].forEach(([i,dy])=>{const h=fpts[i],xx=xf(tOf(h)),lab=h.temperature+'°';
   let yy=y(h.temperature)+dy;if(yy>yb-4)yy=yb-4;if(yy<T+10)yy=T+10;
   const anc=xx>W-R-18?'end':xx<L+18?'start':'middle';
   const tw=lab.length*6.2,th=12,x0=anc==='end'?xx-tw:anc==='start'?xx:xx-tw/2;
   if(window.lineHitsRect&&lineHitsRect(fSegs,x0,yy-th+2,tw,th,1))yy=y(h.temperature)-dy;
   if(yy>yb-4)yy=yb-4;if(yy<T+10)yy=T+10;
   s+=`<text x="${xx.toFixed(1)}" y="${yy.toFixed(1)}" fill="#ffd166" font-size="10" font-weight="700" text-anchor="${anc}">${lab}</text>`;});
 }
 if(pastPts.length){
  const pts=pastPts.map(p=>[x(p[0]),y(p[1])]);
  if(fpts.length){const xx=xf(tOf(fpts[0])),yy=y(fpts[0].temperature),last=pts[pts.length-1];
   if(!last||Math.hypot(last[0]-xx,last[1]-yy)>0.6)pts.push([xx,yy]);}
  if(pts.length>1)s+=`<polyline points="${pts.map(p=>p[0].toFixed(1)+','+p[1].toFixed(1)).join(' ')}" fill="none" stroke="#ffd166" stroke-width="2.2" stroke-linejoin="round" stroke-linecap="round"/>`;
 }
 if(obs.length>1){
  const pts=obs.map(o=>`${xm(o.t).toFixed(1)},${y(o.v).toFixed(1)}`).join(' ');
  const x0=xm(obs[0].t),x1=xm(obs[obs.length-1].t);
  s+=`<polygon points="${x0},${yb} ${pts} ${x1},${yb}" fill="url(#tgm)"/>`;
  s+=`<polyline points="${pts}" fill="none" stroke="#083044" stroke-width="4.2" stroke-linejoin="round" stroke-opacity=".75"/>`;
  s+=`<polyline points="${pts}" fill="none" stroke="#5ff2ff" stroke-width="2.15" stroke-linejoin="round" stroke-linecap="round"/>`;
  const lo=obs[obs.length-1],xx=xm(lo.t),yy=y(lo.v);
  s+=`<circle cx="${xx.toFixed(1)}" cy="${yy.toFixed(1)}" r="2.8" fill="#5ff2ff" stroke="#083044" stroke-width="1"/>`;
  const tSegs=[];
  const pushSegs=pts=>{for(let i=1;i<pts.length;i++)tSegs.push([pts[i-1][0],pts[i-1][1],pts[i][0],pts[i][1]]);};
  pushSegs(obs.map(o=>[xm(o.t),y(o.v)]));
  pushSegs(fpts.map(h=>[xf(tOf(h)),y(h.temperature)]));
  pushSegs(pastPts.map(p=>[x(p[0]),y(p[1])]));
  pushSegs(fhr.filter(h=>h.sky!=null).map(h=>[xf(tOf(h)),yb-h.sky/100*ph]));
  const lab=Math.round(lo.v)+'°',fs=9,anc='end';
  const bw=lab.length*fs*0.6+6,bh=fs+4;
  let lx=xx-8,ly=yy-14,best=1e9;
  if(window.lineHitsRect){
   for(let top=T+1;top<=yb-bh-1;top+=4){
    for(let x0=L+1;x0<=W-R-bw-1;x0+=4){
     if(xx>=x0-3&&xx<=x0+bw+3&&yy>=top-3&&yy<=top+bh+3)continue;
     const n=lineHitsRect(tSegs,x0,top,bw,bh,2);
     const sc=(n?1e6+n*20:0)+Math.hypot(x0+bw/2-xx,top+bh/2-yy);
     if(sc<best){best=sc;lx=x0+bw-3;ly=top+fs*0.82+2;}
    }
   }
  }
  s+=pill(lx,ly,lab,'#5ff2ff',fs,anc);
 }
 s+=A.front(rg);
 const aria='Temperature, precip and cloud on a shared clock from 24 hours ago through the NWS forecast. Cyan is measured at Gabriels, gold is the forecast for both past and upcoming hours, and the dashed line is now.';
 const cross=window.LPScrub?LPScrub.cross(H):`<g class="wcross" visibility="hidden" pointer-events="none" aria-hidden="true"><line x1="0" x2="0" y1="0" y2="${H}" stroke="#041825" stroke-width="5.5" vector-effect="non-scaling-stroke"/><line x1="0" x2="0" y1="0" y2="${H}" stroke="#fff" stroke-width="2.4" vector-effect="non-scaling-stroke"/></g>`;
 return `<svg class="axis" viewBox="0 0 ${W} ${H}" preserveAspectRatio="xMinYMin meet" role="img" aria-label="${aria}"><defs><linearGradient id="tgf" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ffd16655"/><stop offset="1" stop-color="#ffd16600"/></linearGradient><linearGradient id="tgm" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#5ff2ff40"/><stop offset="1" stop-color="#5ff2ff00"/></linearGradient></defs>${s}${cross}</svg>`;}
function legend(fc){const obs=(window.LPTempObs||[]).length;
 return `<div class="lg">${obs?'<span><i class="ob"></i>Measured °F</span>':''}<span><i class="tp"></i>Forecast °F</span><span><i class="fz"></i>Freezing</span><span><i class="rn"></i>Precip %</span>${fc.hasSky?'<span><i class="cd"></i>Cloud %</span>':''}</div>`;}
function accTemp(){
 const A=window.LPAxis;if(!A||!window.GBMiss)return '';
 const n=GBMiss(h=>h.temp,window.LPTempObs||[],A.range(),samples=>{
  const xs=samples.map(o=>o.v).filter(v=>v!=null&&isFinite(v));
  if(xs.length<3)return null;return xs.reduce((a,b)=>a+b,0)/xs.length;});
 return n==null?'':`<p class="acc">Avg miss ${n}°F</p>`;
}
function forecastPeriod(t){
 const hr=(lastFc&&lastFc.hourly)||[];
 return hr.find(h=>Date.parse(h.startTime)===t)||hr.find(h=>{
  const a=Date.parse(h.startTime);return isFinite(a)&&window.LPHour&&LPHour.localHourStart(a)===t;
 })||null;
}
function forecastHourTemp(t){
 const h=forecastPeriod(t);
 if(h&&h.temperature!=null&&isFinite(h.temperature))return +h.temperature;
 const g=lastFc&&lastFc.gridT&&lastFc.gridT[t];
 return g!=null&&isFinite(+g)?+g:null;
}
function measuredHourTemp(t){
 const end=window.LPHour?LPHour.nextHourStart(t):t+36e5;
 const xs=(window.LPTempObs||[]).filter(o=>o&&o.t>=t&&o.t<end&&o.v!=null&&isFinite(o.v));
 if(xs.length)return xs.reduce((a,o)=>a+o.v,0)/xs.length;
 const saved=window.GBShown&&window.GBShown[t];
 if(saved&&saved.temp!=null&&isFinite(+saved.temp))return +saved.temp;
 return forecastHourTemp(t);
}
function paintTempInspect(hour){
 const root=$('chart');if(!root)return;
 const read=root.querySelector('.wread');if(!read)return;
 if(!hour){read.hidden=true;read.replaceChildren();return;}
 read.hidden=false;
 read.classList.toggle('meas',hour.kind==='measured');
 const kind=(hour.now?'now · ':'')+(hour.kind==='measured'?'measured':'forecast');
 const temp=hour.kind==='measured'?measuredHourTemp(hour.t):forecastHourTemp(hour.t);
 const tstr=temp==null||!isFinite(temp)?'—':Math.round(temp)+'°';
 const time=window.LPHour?LPHour.hourText(hour.t):'';
 let extra='';
 if(hour.kind==='forecast'){
  const h=forecastPeriod(hour.t);
  const pop=h&&h.probabilityOfPrecipitation&&h.probabilityOfPrecipitation.value;
  const sky=h&&h.sky;
  const end=window.LPHour?LPHour.nextHourStart(hour.t):hour.t+36e5;
  const amt=window.wxPrecip?wxPrecip(lastFc,hour.t,end):null;
  const sp=amt?splitRainSnow(amt.rain,amt.snow):{rain:0,snow:0};
  const precip=precipKind({snow:sp.snow,rain:sp.rain,temp:h&&h.temperature!=null?h.temperature:temp,shortForecast:h&&h.shortForecast});
  const bits=[];
  if(pop!=null&&isFinite(+pop))bits.push(`<span>${precip} ${Math.round(+pop)}%</span>`);
  if(sky!=null&&isFinite(+sky))bits.push(`<span>cloud ${Math.round(+sky)}%</span>`);
  if(amt){
   const now=window.LPAxis?LPAxis.range().now:Date.now();
   const soFar=precipSplitTotals(lastFc,now,end);
   const depth=snowDepthNow();
   if(sp.snow>=0.05){
    if(depth!=null)bits.push(`<span>${fmtSnow(sp.snow)} new this hour · ~${fmtSnow(depth+soFar.snow)} on ground</span>`);
    else bits.push(`<span>❄️ ${fmtSnow(sp.snow)} this hour · ${fmtSnow(soFar.snow)} so far</span>`);
   }else if(depth!=null)bits.push(`<span>~${fmtSnow(depth+soFar.snow)} on ground</span>`);
   if(sp.rain>=0.01)bits.push(`<span>${fmtRain(sp.rain)} rain this hour · ${fmtRain(soFar.rain)} so far</span>`);
   if(amt.ice>=0.01)bits.push(`<span>🧊 ${amt.ice.toFixed(2)}"</span>`);
  }
  extra=bits.join('');
 }else{
  const depth=snowDepthAt(hour.t);
  if(depth!=null)extra=`<span>${fmtSnow(depth)} on ground</span>`;
 }
 read.innerHTML=`<b>${time}</b><span class="${hour.kind==='measured'?'k km':'k'}">${kind}</span><span>${tstr}</span>${extra}`;
}
window.paintTempInspect=paintTempInspect;
function amtStrip(fc){
 const A=window.LPAxis;if(!A||!fc)return '';
 const rg=A.range(),win=totalsWindow(rg);
 const vis=precipBlocks(fc,rg.t0,rg.t1).filter(b=>b.t1>rg.now&&(b.rain>=0.005||b.snow>=0.05));
 const tot=precipSplitTotals(fc,win.start,win.end);
 const weekSnow=precipSplitTotals(fc,rg.now,rg.now+8*SNOW_DAY).snow;
 const depthNow=snowDepthNow();
 const hasDepth=depthNow!=null&&isFinite(depthNow);
 const storm=weekSnow>=2||tot.snow>=2||(hasDepth&&depthNow>=2);
 const head=snowStripHead(win.label,tot);
 if(!vis.length&&tot.rain<0.01&&tot.snow<0.1&&!(hasDepth&&depthNow>=0.05))return '<div class="amtstrip" id="snowchart"><p class="amtnone">No rain or snow forecast</p></div>';
 const days=snowDayTotals(fc,rg);
 const {W,L,R}=A,x=t=>A.x(t,rg),xn=x(rg.now);
 const dayLabs=[];
 days.forEach(d=>{
  const mid=x((d.t0+d.t1)/2);
  if(mid<L+8||mid>W-R-8)return;
  const w=d.label.length*5.5;let row=0;
  while(dayLabs.some(p=>p.row===row&&Math.abs(p.mid-mid)<(p.w+w)/2+4))row++;
  dayLabs.push({mid,w,row,label:d.label});
 });
 const dayRows=dayLabs.length?Math.max(...dayLabs.map(p=>p.row))+1:0;
 const T=storm?18:14,B=dayRows?10+dayRows*12:8;
 const H=(storm?156:78)+(dayRows>1?(dayRows-1)*12:0)+(!storm&&dayRows?14:0),yb=H-B,ph=yb-T;
 const cumNew=snowCumulative(fc,rg.now,rg.t1);
 const base=hasDepth?depthNow:0;
 const cum=cumNew.map(p=>({t:p.t,snow:p.snow+base,rain:p.rain}));
 const cumSnow=cum.length?cum[cum.length-1].snow:base,cumRain=cum.length?cum[cum.length-1].rain:0;
 const newSnow=cumNew.length?cumNew[cumNew.length-1].snow:0;
 const pastSnow=(window.GBSnowObs||[]).filter(o=>o&&o.t>=rg.t0-6e4&&o.t<=rg.now+6e4&&o.inches!=null&&isFinite(o.inches));
 const rainMax=niceRainMax(Math.max(cumRain,0,...vis.map(b=>b.rain)));
 const barSnowMax=niceSnowMax(Math.max(newSnow,0,...vis.map(b=>b.snow)));
 const snowMax=hasDepth?niceSnowMax(Math.max(cumSnow,depthNow,0,...pastSnow.map(o=>o.inches))):barSnowMax;
 const yR=v=>yb-Math.max(0,v)/rainMax*ph,yS=v=>yb-Math.max(0,v)/snowMax*ph,yBar=v=>yb-Math.max(0,v)/barSnowMax*ph;
 let s=`<rect class="plotbox" x="${L}" y="${T}" width="${W-L-R}" height="${ph}" fill="none"/>`;
 s+=`<rect class="pastshade" x="${L}" y="${T}" width="${Math.max(0,xn-L).toFixed(1)}" height="${ph}" fill="rgba(255,255,255,0.10)"/>`;
 s+=`<text x="${L-4}" y="${T+3}" fill="#7eb6ea" font-size="8" text-anchor="end">${rainMax}"</text>`;
 s+=`<text x="${L-4}" y="${yb+3}" fill="#7eb6ea" font-size="8" text-anchor="end">0</text>`;
 s+=`<text x="${W-R+3}" y="${T+3}" fill="#e8f4ff" font-size="${storm?10:8}" font-weight="${storm?700:400}">${snowMax}"</text>`;
 s+=`<text x="${W-R+3}" y="${yb+3}" fill="#e8f4ff" font-size="8">0</text>`;
 const drawCum=(key,yFn,stroke,fill)=>{
  if(cum.length<2)return;
  const last=cum[cum.length-1];
  if((key==='snow'?last.snow:last.rain)<(key==='snow'?(hasDepth?0.05:0.1):0.01))return;
  const line=cum.map(p=>`${x(p.t).toFixed(1)},${yFn(p[key]).toFixed(1)}`);
  const x0=x(cum[0].t),x1=x(last.t);
  s+=`<polygon points="${x0.toFixed(1)},${yb} ${line.join(' ')} ${x1.toFixed(1)},${yb}" fill="${fill}"/>`;
  s+=`<polyline class="${key==='snow'?'snowcum':'raincum'}" points="${line.join(' ')}" fill="none" stroke="${stroke}" stroke-width="${key==='snow'?(storm?2.6:2):1.8}" stroke-linejoin="round" stroke-linecap="round"/>`;
  if(key==='snow'&&last.snow>=(hasDepth?0.05:0.1)){
   const lab=fmtSnowBig(last.snow),fs=storm?16:12,xx=Math.min(W-R-2,x1+2),yy=Math.max(T+fs,yFn(last.snow)-4);
   const anc=xx>W-R-28?'end':'start';
   s+=`<text class="snowcumlab" x="${(anc==='end'?W-R-1:Math.min(xx,W-R-lab.length*fs*0.55)).toFixed(1)}" y="${yy.toFixed(1)}" fill="#fff" font-size="${fs}" font-weight="800" text-anchor="${anc}">${lab}</text>`;
  }
 };
 drawCum('rain',yR,'#7eb6ea','rgba(43,123,214,0.18)');
 if(hasDepth){
  const pts=pastSnow.map(o=>[x(Math.min(o.t,rg.now)),yS(o.inches)]);
  if(!pts.length)pts.push([x(rg.t0),yS(depthNow)],[xn,yS(depthNow)]);
  else{
   if(pts[0][0]>L+0.6)pts.unshift([L,pts[0][1]]);
   const last=pts[pts.length-1];
   if(Math.abs(last[0]-xn)>0.6)pts.push([xn,yS(depthNow)]);
  }
  if(pts.length>1){
   s+=`<polyline class="snowdepth" points="${pts.map(p=>p[0].toFixed(1)+','+p[1].toFixed(1)).join(' ')}" fill="none" stroke="#083044" stroke-width="4" stroke-linejoin="round" stroke-opacity=".7"/>`;
   s+=`<polyline class="snowdepth" points="${pts.map(p=>p[0].toFixed(1)+','+p[1].toFixed(1)).join(' ')}" fill="none" stroke="#5ff2ff" stroke-width="2.1" stroke-linejoin="round" stroke-linecap="round"/>`;
  }
 }
 drawCum('snow',yS,'#ffffff',hasDepth?'rgba(232,244,255,0.14)':'rgba(232,244,255,0.22)');
 vis.forEach(b=>{
  const x0=x(Math.max(b.t0,rg.t0)),x1=x(Math.min(b.t1,rg.t1)),w=x1-x0;
  if(w<0.4)return;
  const both=b.rain>=0.005&&b.snow>=0.05,gap=Math.min(1.1,w*0.1),inner=Math.max(0.6,w-gap);
  const draw=(x,bw,top,fill)=>{const h=Math.max(hasDepth?6:1.4,yb-top);s+=`<rect class="${fill==='#e8f4ff'?'snowbar':''}" x="${x.toFixed(1)}" y="${(yb-h).toFixed(1)}" width="${bw.toFixed(1)}" height="${h.toFixed(1)}" fill="${fill}"/>`;};
  if(both){
   const hw=inner/2;
   draw(x0+gap/2,hw,yR(b.rain),'#2b7bd6');
   draw(x0+gap/2+hw,hw,yBar(b.snow),'#e8f4ff');
  }else if(b.snow>=0.05)draw(x0+gap/2,inner,yBar(b.snow),'#e8f4ff');
  else if(b.rain>=0.005)draw(x0+gap/2,inner,yR(b.rain),'#2b7bd6');
 });
 s+=`<line x1="${L}" x2="${W-R}" y1="${yb}" y2="${yb}" stroke="#ffffff3a" stroke-width="1"/>`;
 s+=`<line class="nowline" x1="${xn.toFixed(1)}" x2="${xn.toFixed(1)}" y1="2" y2="${yb}" stroke="#f4f8ff" stroke-width="1.25" stroke-dasharray="3 2.5"/>`;
 dayLabs.forEach(d=>{
  s+=`<text class="amtday" x="${d.mid.toFixed(1)}" y="${(H-6-d.row*12).toFixed(1)}" fill="#fff" font-size="${storm?10:8.5}" font-weight="700" text-anchor="middle">${d.label}</text>`;
 });
 const aria=hasDepth
  ?'Snow on the ground and forecast rain and snow on the same clock as the temperature chart. Cyan is measured snow depth at Gabriels; the white line is projected depth from current snow plus forecast new snow. White bars are new snow. The dashed line is now.'
  :'Forecast rain and snow amounts on the same clock as the temperature chart. Blue bars are rain in inches of water; white bars are snow in inches of snow depth. The white line is the running snow total. The dashed line is now.';
 const cross=window.LPScrub?LPScrub.cross(H):`<g class="wcross" visibility="hidden" pointer-events="none" aria-hidden="true"><line x1="0" x2="0" y1="0" y2="${H}" stroke="#041825" stroke-width="5.5" vector-effect="non-scaling-stroke"/><line x1="0" x2="0" y1="0" y2="${H}" stroke="#fff" stroke-width="2.4" vector-effect="non-scaling-stroke"/></g>`;
 const hd=head?`<div class="amthd${tot.snow>=0.1||hasDepth?' big':''}">${head}</div>`:'';
 const lg=hasDepth?'Rain, inches of water · Snow on ground':'Rain, inches of water · Snow, inches of snow';
 const how=hasDepth
  ?'<p>Snow depth comes from NWS\'s snow-to-liquid ratio (~10:1 typical).</p><p>New snow settles, so the projected depth is an upper estimate.</p>'
  :'<p>Snow depth comes from NWS\'s snow-to-liquid ratio (~10:1 typical).</p>';
 return `<div class="amtstrip" id="snowchart">${hd}<div class="wplot"><svg class="axis amtaxis" viewBox="0 0 ${W} ${H}" preserveAspectRatio="xMinYMin meet" role="img" aria-label="${aria}">${s}${cross}</svg></div><p class="amtlg">${lg}</p><details class="amthow"><summary>How this works</summary>${how}</details></div>`;
}
function renderSnowBanner(fc){
 const el=$('snowban');if(!el)return;
 let model=null;
 try{model=snowBannerModel(fc||lastFc);}catch(e){model=null;}
 if(!model){el.hidden=true;el.innerHTML='';return;}
 el.hidden=false;
 el.innerHTML=`<span class="n">❄️ ${fmtSnowBig(model.snow)} snow</span><span class="w">${esc(model.window)}</span>${model.heavy?`<span class="h">${esc(model.heavy)}</span>`:''}${model.extra?`<span class="x">${esc(model.extra)}</span>`:''}`;
}
window.renderSnowBanner=renderSnowBanner;
document.addEventListener('click',e=>{
 const b=e.target.closest&&e.target.closest('#snowban');
 if(!b)return;
 const dest=document.getElementById('snowchart')||document.getElementById('chart');
 dest&&dest.scrollIntoView({behavior:'smooth',block:'center'});
});
function drawChart(fc){
 const el=$('chart');if(!el||!fc)return;
 const svg=chart(fc.hourly);
 if(!svg||svg.charAt(0)!=='<'){el.innerHTML=(svg||'')+amtStrip(fc);return;}
 if(svg.indexOf('<svg')!==0){el.innerHTML=svg+legend(fc)+accTemp()+amtStrip(fc);return;}
 el.innerHTML=`<div class="wplot">${svg}</div><div class="wread" hidden aria-live="polite"></div>`+legend(fc)+accTemp()+'<p class="whint">Drag sideways or hover for an hour.</p>'+amtStrip(fc);
 window.LPScrub&&LPScrub.restore();
}
window.redrawForecastChart=function(){if(lastFc){drawChart(lastFc);renderSnowBanner(lastFc);}};
function render(fc,stale){lastFc=hydrateAmt(fc);window.GBFc=lastFc;remember(lastFc);try{window.renderSummary&&renderSummary(lastFc);}catch(e){}
 try{renderSnowBanner(lastFc);}catch(e){}
 window.renderNext12&&renderNext12(lastFc.hourly,lastFc.gridT);
 if(window.LPAxis){if(fc.hourly&&fc.hourly.length)LPAxis.setForecastEnd(Date.parse(fc.hourly[fc.hourly.length-1].startTime));LPAxis.syncNow();}
 window.renderWindFc&&renderWindFc(fc.hourly);
 $('days').innerHTML=days(lastFc.daily);drawChart(lastFc);
 $('ftime').textContent='Forecast updated '+new Date(lastFc.at).toLocaleTimeString('en-US',{timeZone:'America/New_York',hour:'numeric',minute:'2-digit'})+' ET'+(stale?' (saved copy)':'');}
let busy=false;
window.loadForecast=async function(force){
 let c=null;try{c=JSON.parse(localStorage.getItem(KEY));}catch{}
 if(c)render(c,false);if(busy||(!force&&c&&Date.now()-c.at<TTL))return;busy=true;
 try{let fc,err;for(let k=0;k<2&&!fc;k++){try{fc=await getFc();}catch(e){err=e;await new Promise(r=>setTimeout(r,1500));}}
  if(!fc)throw err;localStorage.setItem(KEY,JSON.stringify(fc));render(fc);$('ferr').textContent='';}
 catch(e){$('ferr').textContent='Forecast unavailable ('+e.message+')'+(c?' — showing last saved forecast.':'');if(c)render(c,true);}
 finally{busy=false;}};
setTimeout(()=>loadForecast(),300);setInterval(()=>loadForecast(),TTL);
document.addEventListener('visibilitychange',()=>{if(!document.hidden)loadForecast();});
async function loadSnowObs(){
 try{
  const start=new Date(Date.now()-25*36e5).toISOString().replace('Z','');
  const r=await fetch('https://api.nysmesonet.org/data/dynserv/timeseries2',{method:'POST',headers:{'Content-Type':'application/json'},
   body:JSON.stringify({dataset:'nysm',variables:['snow_depth'],start,end:'latest',stations:['gabr']})});
  if(!r.ok)throw new Error('HTTP '+r.status);
  const j=(await r.json()).response,tm=j.coords.time.data,dv=j.data_vars.snow_depth,sc=dv.attrs?.scale_factor??1;
  const stamp=t=>Date.UTC(+t.slice(0,4),+t.slice(4,6)-1,+t.slice(6,8),+t.slice(9,11),+t.slice(11,13));
  const obs=tm.map((t,i)=>{
   const v=dv.data?.[0]?.[i];if(v==null)return null;
   const inches=snowMetersToInches(v*sc);if(inches==null)return null;
   return {t:stamp(t),inches};
  }).filter(Boolean);
  window.GBSnowObs=obs;
  if(obs.length){window.GBSnowNowIn=obs[obs.length-1].inches;window.GBSnowNowT=obs[obs.length-1].t;}
  window.redrawForecastChart&&redrawForecastChart();
 }catch(e){}
}
window.loadSnowObs=loadSnowObs;
setTimeout(loadSnowObs,200);setInterval(loadSnowObs,5*60*1000);
document.addEventListener('visibilitychange',()=>{if(!document.hidden)loadSnowObs();});
window.fmtPrecip=function(rain,snow,ice){
 const bits=[];
 if(ice>=0.01)bits.push('🧊 '+ice.toFixed(2)+'"');
 if(snow>=0.1)bits.push('❄️ '+fmtSnow(snow)+' snow');
 if(rain>=0.01&&(snow<0.1||rain>snow/8+0.04))bits.push(fmtRain(rain)+' rain');
 return bits.join(' · ');
};
})();
