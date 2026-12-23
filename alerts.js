(function(){
const DEF={lat:44.4174,lon:-74.1787},TTL=30*60*1000,KEY='gbw-al1';
const $=id=>document.getElementById(id);
const TZ='America/New_York';
const esc=s=>String(s).replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
function rank(event){
 const e=String(event||'');
 if(/warning/i.test(e))return 0;
 if(/watch/i.test(e))return 1;
 if(/advisory/i.test(e))return 2;
 if(/statement/i.test(e))return 3;
 return 4;
}
function kind(event){
 const r=rank(event);
 return r===0?'warn':r===1?'watch':'note';
}
function whenEnd(p){
 const t=Date.parse(p.ends||p.expires||'');
 if(!isFinite(t))return '';
 const d=new Date(t);
 const wd=d.toLocaleString('en-US',{timeZone:TZ,weekday:'short'});
 const hr=d.toLocaleString('en-US',{timeZone:TZ,hour:'numeric',hour12:true});
 return 'until '+wd+' '+hr.replace(':00','');
}
function windowOf(p){
 const a=Date.parse(p.onset||p.effective||p.sent||0),b=Date.parse(p.ends||p.expires||0);
 return {a:isFinite(a)?a:0,b:isFinite(b)?b:8.64e15};
}
function overlaps(x,y){return x.a<y.b&&y.a<x.b;}
function keepAlert(p){
 if(!p)return false;
 const st=String(p.status||'Actual'),mt=String(p.messageType||'Alert');
 if(/test|exercise|draft/i.test(st)||/cancel/i.test(mt))return false;
 return !!(p.event||p.headline);
}
function dedupe(list){
 const items=(list||[]).filter(keepAlert).map(p=>({p,w:windowOf(p),sent:Date.parse(p.sent||0)||0,r:rank(p.event)}));
 items.sort((a,b)=>b.sent-a.sent||a.r-b.r);
 const kept=[];
 items.forEach(it=>{
  const ev=String(it.p.event||'').toLowerCase();
  if(kept.some(k=>String(k.p.event||'').toLowerCase()===ev&&overlaps(k.w,it.w)))return;
  kept.push(it);
 });
 kept.sort((a,b)=>a.r-b.r||a.w.a-b.w.a);
 return kept.map(k=>k.p);
}
function line(p){
 const ev=p.event||'Weather alert';
 const until=whenEnd(p);
 return '⚠️ '+ev+(until?' · '+until:'');
}
function render(alerts){
 const el=$('alerts');if(!el)return;
 const list=dedupe(alerts);
 if(!list.length){el.hidden=true;el.innerHTML='';return;}
 el.hidden=false;
 el.innerHTML=list.map(p=>{
  const k=kind(p.event),head=p.headline||p.event||'';
  const desc=String(p.description||'').trim();
  return `<details class="al ${k}"><summary>${esc(line(p))}</summary><div class="alp"><div class="alh">${esc(head)}</div>${desc?`<div class="ald">${esc(desc)}</div>`:''}</div></details>`;
 }).join('');
}
function readCache(){try{return JSON.parse(localStorage.getItem(KEY));}catch(e){return null;}}
let busy=false;
async function loadAlerts(force){
 const c=readCache();
 if(c&&Array.isArray(c.alerts))render(c.alerts);
 if(busy||(!force&&c&&Date.now()-c.at<TTL))return;
 busy=true;
 try{
  const ll=window.STN||DEF;
  const u=`https://api.weather.gov/alerts/active?point=${ll.lat.toFixed(4)},${ll.lon.toFixed(4)}`;
  const r=await fetch(u,{headers:{Accept:'application/geo+json'}});
  if(!r.ok)throw new Error('HTTP '+r.status);
  const j=await r.json();
  const alerts=(j.features||[]).map(f=>f.properties||{}).filter(keepAlert);
  try{localStorage.setItem(KEY,JSON.stringify({at:Date.now(),alerts}));}catch(e){}
  render(alerts);
 }catch(e){
  if(!(c&&Array.isArray(c.alerts)&&c.alerts.length)){const el=$('alerts');if(el){el.hidden=true;el.innerHTML='';}}
 }
 finally{busy=false;}
}
window.loadAlerts=loadAlerts;
setTimeout(()=>loadAlerts(),250);
setInterval(()=>loadAlerts(),TTL);
document.addEventListener('visibilitychange',()=>{if(!document.hidden)loadAlerts();});
})();
