/* Life > Prayer > Qibla: a dial that turns with the phone, plus a check with the sun that needs no compass at all */
import {esc,today,dm,t12,pad} from "./util.js";
import {db,setCfg} from "./store.js";
import {btn,toast} from "./ui.js";
import {ZONES} from "./prayer.js";
import {norm,qibla,km,declination,sun,overhead,point,watch,canAsk} from "./compass.js";
const KEY="miyPlanner.here",NEAR=5,FAR=8;
/* the place stays on this device: it is not part of the planner's data, so it is neither synced nor in backups */
export const here=()=>{try{const h=JSON.parse(localStorage.getItem(KEY)||"null");return h&&Number.isFinite(h.lat)&&Number.isFinite(h.lng)?h:null}catch(e){return null}};
const zone=()=>ZONES[db.S.cfg.salah.zone]?db.S.cfg.salah.zone:"SGR01",spot=()=>{const h=here(),Z=ZONES[zone()];return h?[h.lat,h.lng]:[Z[1],Z[2]]};
/* abroad: another time zone and no location from today */
const away=()=>{const h=here();return new Date().getTimezoneOffset()!==-480&&!(h&&h.on===today())};
const first=z=>ZONES[z][0].split(",")[0];
/* the zone whose main town is clearly closer than the one in use */
export function nearer(lat,lng,z){let b=null;for(const k in ZONES){const d=km(lat,lng,ZONES[k][1],ZONES[k][2]);if(!b||d<b[1])b=[k,d]}const now=km(lat,lng,ZONES[z][1],ZONES[z][2]);return b[0]!==z&&b[1]<120&&now>b[1]+40?b[0]:""}
const clock=d=>t12(pad(d.getHours())+":"+pad(d.getMinutes())),turn=(o)=>`${Math.round(Math.abs(o))}° to the ${o<0?"left":"right"}`;
/* what to do with the sun right now */
export function sunGuide(at,lat,lng){const q=qibla(lat,lng),s=sun(at,lat,lng),find=ok=>{for(let m=5;m<1440;m+=5){const d=new Date(+at+m*6e4);if(ok(sun(d,lat,lng)))return d}return null},good=x=>x.el>=6&&x.el<=70;
  let head,text;
  if(!good(s)){const n=find(good);head=s.el<6?"The sun is too low to use now":"The sun is too high to use now";text=n?`Try again from ${clock(n)}.`:"Use the compass today."}
  else{const o=norm(q-s.az),b=norm(o+180);if(Math.abs(o)<=3){head="The sun is over the qibla now";text="Face the sun and you face the qibla."}else if(Math.abs(b)<=3){head="Your shadow points to the qibla now";text="Turn your back to the sun and follow your shadow."}
    else{head=Math.abs(o)<=100?`Face the sun, then turn ${turn(o)}`:`Stand with your back to the sun, then turn ${turn(b)}`;text=Math.abs(o)<=100?"A quarter turn is 90°. Do not look straight at the sun.":"Your shadow lies in front of you. A quarter turn is 90°."}}
  let hit="";const d0=new Date(at);d0.setHours(0,0,0,0);for(let m=0;m<1440&&!hit;m+=2){const d=new Date(+d0+m*6e4);if(d<=at)continue;const x=sun(d,lat,lng);if(!good(x))continue;if(Math.abs(norm(q-x.az))<=.7)hit=`Later today, at ${clock(d)}, the sun is exactly over the qibla.`;else if(Math.abs(norm(q+180-x.az))<=.7)hit=`Later today, at ${clock(d)}, your shadow points exactly to the qibla.`}
  const oh=overhead(at).find(d=>sun(d,lat,lng).el>4);
  return {s,ok:good(s),head,text,hit,oh}}
const sunHtml=()=>{const g=sunGuide(new Date(),...spot());return `<h2>Check with the sun</h2><p class="qs">${g.head}</p><p class="soft sm">${g.text}${g.hit?" "+g.hit:""}</p>${g.oh?`<p class="soft sm" style="margin-top:8px">Best check of the year: ${dm(iso(g.oh))} ${g.oh.getFullYear()}, ${clock(g.oh)}. The sun is then right above the Kaaba, so facing the sun is facing the qibla.</p>`:""}`};
const iso=d=>`${d.getFullYear()}-${pad(d.getMonth()+1)}-${pad(d.getDate())}`;
const at=(a,r)=>[150+r*Math.sin(a*Math.PI/180),150-r*Math.cos(a*Math.PI/180)].map(x=>x.toFixed(1)).join(" ");
function dial(q){let t="";for(let a=0;a<360;a+=10)t+=`<path d="M${at(a,a%30?122:117)}L${at(a,128)}" stroke="var(--${a%90?"in":"soft"})" stroke-width="${a%30?1.5:2.5}"/>`;
  for(const [a,l] of [[0,"N"],[90,"E"],[180,"S"],[270,"W"]])t+=`<g transform="rotate(${a} 150 150)"><text x="150" y="52" text-anchor="middle" font-size="${a?16:20}" font-weight="700" fill="var(--${a?"soft":"clay"})">${l}</text></g>`;
  return `<svg viewBox="0 0 300 300" aria-hidden="true"><path id="qpt" d="M150 1l11 17h-22Z" fill="var(--gold)" stroke="var(--ink)" stroke-width="1"/><g id="qr"><circle cx="150" cy="150" r="130" fill="var(--sunk)" stroke="var(--gold)" stroke-width="3"/>${t}<g transform="rotate(${q} 150 150)"><path d="M150 84V60" stroke="var(--moss)" stroke-width="7" stroke-linecap="round"/><rect x="129" y="17" width="42" height="42" rx="5" fill="#15171b" stroke="var(--card)" stroke-width="3"/><path d="M131 29h38" stroke="#afb1b5" stroke-width="5"/><path d="M154 43h8v14h-8Z" fill="#afb1b5"/></g><g id="qsun"></g></g></svg>`}
export function view(){const z=zone(),h=here(),[lat,lng]=spot(),q=qibla(lat,lng),near=h?nearer(lat,lng,z):"",dist=km(lat,lng),ask=canAsk();
  return `<section class="card qb" id="qb" data-q="${q}" data-dec="${declination(lat,lng)}"><div class="qd">${dial(q)}<div class="qc" aria-hidden="true"><b id="qn">${Math.round(q)}°</b><span id="qw">from north</span></div></div>
   <p class="qt" id="qt" role="status">The qibla is ${Math.round(q)}°, ${point(q)}</p><p class="soft sm" id="qm">${ask?"Tap the button and choose Allow if the phone asks. Then hold it flat in front of you.":"Tap the button, then hold the phone flat in front of you."}</p>
   ${away()?`<p class="note w">Your phone's clock is not on Malaysian time. ${h?`This direction is from the place saved on ${dm(h.on)}.`:`This direction is measured from ${esc(first(z))}.`} If you are travelling, tap “Use my location” below. The prayer times are only for Malaysia.</p>`:""}
   <div class="qa2">${btn("compass","Turn on compass",{c:"p",i:"target"})}</div>
   ${near?`<p class="note w">You seem to be near ${esc(first(near))}, but the prayer times are for ${esc(first(z))}. ${btn("setZone","Change prayer times",{x:near,c:"s"})}</p>`:""}</section>
  <section class="card" id="qsc">${sunHtml()}</section>
  <section class="card"><h2>If the compass looks wrong</h2><ul class="qu"><li>Move away from cars, speakers, metal tables and laptops. Take off a magnetic phone case.</li><li>Move the phone in a figure of eight a few times. This resets its compass.</li><li>With the sun out, the sun mark on the dial must point at the real sun. If it does not, trust the sun.</li></ul>
   <p class="soft sm">${h?`Measured from your own location, saved on this device ${h.on===today()?"today":"on "+dm(h.on)}.`:`Measured from the main town of your prayer zone, ${esc(first(z))}. Inside a zone the direction changes by less than 1°.`} The Kaaba is ${Math.round(dist).toLocaleString("en-MY")} km away. North here is true north; the planner corrects the compass for the difference (${Math.abs(declination(lat,lng)).toFixed(1)}° here).</p><p style="margin-top:10px">${btn("locate",h?"Update my location":"Use my location",{c:"s"})}</p></section>`}
/* ---- live ---- */
let stop=null,quiet=false,refused=false,live=false,rot=0,aligned=false,said=0,lastSay="",min=0,st="",seen=null;
const el=id=>document.getElementById(id);
function say(t,m,now){const e=el("qt");if(!e)return;const n=performance.now();if(t!==lastSay&&(now||n-said>1200)){e.textContent=t;lastSay=t;said=n}if(m!=null&&el("qm")&&el("qm").textContent!==m)el("qm").textContent=m}
function frame(r){const b=el("qb");if(!b){off();return}
  if(!r.none)seen=r;
  if(r.none&&quiet)return;/* listening on our own account: say nothing until something comes */
  if(r.none||r.bad){st=r.none?"none":"bad";b.classList.remove("ok","live");live=false;const q=Math.round(+b.dataset.q);
    if(r.none)say(`The qibla is ${q}°, ${point(q)}`,refused?"The compass was not allowed. Close the planner completely, open it again, tap Turn on compass and choose Allow. Or use the sun check below.":"This device gives no compass direction. Use the sun check below, or set any compass to this number.",true);else say("The compass needs a reset","Move the phone in a figure of eight a few times, away from metal.",true);return}
  quiet=false;if(!live){live=true;st="live";b.classList.add("live");const x=b.querySelector("[data-a=compass]");if(x)x.hidden=true;rot=NaN}
  const h=r.h+ +b.dataset.dec,off_=norm(+b.dataset.q-h);/* turn by the short way, so that passing north never spins the dial round */
  rot=Number.isNaN(rot)?-h:rot+norm(-h-rot);el("qr").style.transform=`rotate(${rot.toFixed(2)}deg)`;
  const wide=r.acc!=null&&r.acc>20,back=Math.abs(off_)>165,was=aligned,close=Math.abs(off_)<=(aligned?FAR:NEAR);aligned=close&&!wide;b.classList.toggle("ok",aligned);if(aligned&&!was&&navigator.vibrate)try{navigator.vibrate([60,40,60])}catch(e){}
  const n=Math.round(Math.abs(off_));el("qn").textContent=aligned?"✓":back?n+"°":(off_<0?"↶ ":"")+n+"°"+(off_>0?" ↷":"");el("qw").textContent=aligned?"qibla":back?"turn around":off_<0?"turn left":"turn right";
  say(aligned?"You are facing the qibla":close?"Close, but the compass is not sure":back?"Turn around":`Turn ${off_<0?"left":"right"}, about ${Math.max(10,Math.round(n/10)*10)}°`,wide?`The compass may be off by ${Math.round(r.acc)}°. Move the phone in a figure of eight.`:"The top of the phone is your direction. Keep the phone away from metal.",aligned!==was)}
function sunMark(){const g=el("qsun");if(!g)return;const s=sun(new Date(),...spot());g.innerHTML=s.el>2&&s.el<78?`<g transform="rotate(${s.az.toFixed(1)} 150 150)"><circle cx="150" cy="78" r="8" fill="#bcbec2" stroke="#626468" stroke-width="2"/><path d="M150 64v-5M150 92v5M136 78h-5M164 78h5M140 68l-4-4M160 68l4-4M140 88l-4 4M160 88l4 4" stroke="#626468" stroke-width="2.5" stroke-linecap="round"/></g>`:""}
/* after every render of the page; the listeners stay on while this tab is open */
export function bind(){sunMark();clearInterval(min);min=setInterval(()=>{if(document.hidden)return;sunMark();const c=el("qsc");if(c){const h=sunHtml();if(c.innerHTML!==h)c.innerHTML=h}},30000);
  live=false;lastSay="";if(stop){const b=el("qb").querySelector("[data-a=compass]");if(b)b.hidden=st==="live";if(st==="none")frame({none:true});else if(seen&&st)frame(seen)}
  else start(true);
  fresh()}
/* the phone is locked or another app is open: no sensor in the background; coming back starts it again */
export function sleep(){if(stop)stop();stop=null;live=false}
export const on=()=>live;
export function off(){if(stop)stop();stop=null;seen=null;live=false;aligned=false;refused=false;st="";clearInterval(min)}
/* on: heard without asking (Android, and iPhones already allowed); the button asks first */
function start(on){if(stop)stop();st="";live=false;quiet=!!on;if(!on&&el("qm"))el("qm").textContent="Looking for the compass…";stop=watch(frame)}
export async function compass(){if(canAsk()){try{refused=await DeviceOrientationEvent.requestPermission()!=="granted"}catch(e){refused=true}if(!el("qb"))return}if(live)return;
  start()}
/* place: asked for only with the button; once allowed it is refreshed quietly when this tab opens */
let asked=0;const keep=p=>{const n={lat:+p.coords.latitude.toFixed(3),lng:+p.coords.longitude.toFixed(3),on:today()};const o=here(),same=o&&o.lat===n.lat&&o.lng===n.lng&&o.on===n.on;try{localStorage.setItem(KEY,JSON.stringify(n))}catch(e){}return !same};
async function fresh(){if(!here()||Date.now()-asked<6e5||!navigator.permissions||!navigator.geolocation)return;asked=Date.now();try{const s=await navigator.permissions.query({name:"geolocation"});if(s.state==="granted")navigator.geolocation.getCurrentPosition(p=>{if(keep(p)&&el("qb"))redraw()},()=>{},{maximumAge:6e5,timeout:15000})}catch(e){}}
let redraw=()=>{};export const onPlace=f=>{redraw=f};
export function locate(){if(!navigator.geolocation){toast("This device cannot give its location");return}toast("Looking for your location…");asked=Date.now();navigator.geolocation.getCurrentPosition(p=>{keep(p);redraw();toast("Measured from where you are now")},e=>toast(e.code===1?"Location is not allowed. The direction from your prayer zone is still right to about 1°.":"No location found. Try again outside or near a window."),{maximumAge:6e4,timeout:15000})}
export const setZone=z=>{setCfg("salah",{zone:z});toast(`Prayer times are now for ${first(z)}`)};
