/* reminders: prayer times, timed events and what is due today, as phone notifications. Signed in, the server sends them, also with the planner closed (push.js). Without an account they show while the planner is open. */
import {today,nowT,addDays} from "./util.js";
import {tr} from "./lang.js";
import {db} from "./store.js";
import * as P from "./prayer.js";
import {dayItems} from "./calendar.js";
import {duesOn} from "./money.js";
import * as Push from "./push.js";
const KEY="miyPlanner.notify",SENT="miyPlanner.notified";
export const PRAYERS=["fajr","dhuhr","asr","maghrib","isha"];
const DEF={pray:false,prayers:PRAYERS,events:false,due:false,lead:10};
const toM=t=>+t.slice(0,2)*60+ +t.slice(3);
export const cfg=()=>{try{return {...DEF,...JSON.parse(localStorage.getItem(KEY)||"null")}}catch(e){return {...DEF}}};
export const setNote=patch=>{try{localStorage.setItem(KEY,JSON.stringify({...cfg(),...patch}))}catch(e){}};
export const supported=()=>"Notification" in window;
export const perm=()=>supported()?Notification.permission:"unsupported";
/* a notification is sent once: its key is kept for the day only */
function sent(){try{const v=JSON.parse(localStorage.getItem(SENT)||"null");if(v&&v.day===today())return v}catch(e){}return {day:today(),k:[]}}
/* everything a day brings, as {k, at, lead, now, soon, body, go, end}: at and lead in minutes; now and soon are the two titles; it is old news from end on */
export function dayPlan(t,c,S=db.S){const out=[],lead=Math.max(0,+c.lead||0),add=(k,at,name,now,body,go)=>out.push({k,at,lead,now,soon:n=>`${name} in ${n} min`,body,go,end:at+30});
  if(c.pray){const pt=P.times(t,S.cfg.salah.zone);
    for(const [k,name] of P.PR)if(k!=="syuruk"&&(c.prayers||PRAYERS).includes(k)&&pt[k])add(`p|${t}|${k}`,toM(pt[k]),name,name+" time",`${name} at ${pt[k]}${pt.est?" (estimate)":""}. Tap to open your prayer times.`,"#/life/prayer")}
  /* Google Calendar reminds of its own events */
  if(c.events)for(const x of dayItems(t,{noReads:true}))if(x.time&&x.t!=="hol"&&x.t!=="gcal"&&!x.done)add(`e|${t}|${x.id||x.title}|${x.time}`,toM(x.time),x.title,x.title,[x.time,x.sub].filter(Boolean).join(" · "),"#/home");
  if(c.due){const xs=[...duesOn(t).filter(x=>!x.done).map(x=>x.title),...S.tasks.filter(x=>!x.done&&x.due===t).map(x=>x.title)];
    if(xs.length)out.push({k:`d|${t}`,at:540,lead:0,now:`${xs.length} due today`,body:xs.slice(0,4).join(", ")+(xs.length>4?" and more":""),go:"#/home",end:1440})}
  return out}
/* what should be shown at this time, as {k, title, body, go}. A reminder counts as due from its lead time until 30 minutes after the time itself, so opening the planner late does not send old news. */
export function due(now=nowT(),t=today(),c=cfg(),S=db.S){const n=toM(now);
  return dayPlan(t,c,S).filter(x=>n>=x.at-x.lead&&n<x.end).map(x=>({k:x.k,title:n>=x.at?x.now:x.soon(x.at-n),body:x.body,go:x.go}))}
/* the next days for the server, which sends each one at its minute (js/push.js). The last one asks to open the planner, because after it there are none left. */
export const DAYS=30;
export function ahead(c,say=s=>s,S=db.S,from=today()){const out=[],when=(t,m)=>{const [y,o,d]=t.split("-").map(Number);return new Date(y,o-1,d,0,m).toISOString()};
  if(!(c.pray||c.events||c.due))return out;
  for(let i=0;i<DAYS;i++){const t=addDays(from,i);for(const x of dayPlan(t,c,S))out.push({k:x.k,at:when(t,x.at-x.lead),title:say(x.lead?x.soon(x.lead):x.now),body:say(x.body),go:x.go})}
  out.sort((a,b)=>a.at<b.at?-1:1);const o=out.slice(0,990);
  o.push({k:"z|"+from,at:when(addDays(from,DAYS),540),title:say("Your reminders have ended"),body:say("Open the planner once to get the next 30 days."),go:"#/home"});return o}
/* shows through the service worker (works on Android and desktop); a plain notification is the fallback */
export async function show(n){const T=tr(n.title),o={body:tr(n.body),tag:n.k,icon:"icons/nusa-192.png",badge:"icons/nusa-badge.png",data:{go:n.go||"#/home"}};
  try{const reg=await navigator.serviceWorker.getRegistration();if(reg&&reg.showNotification){await reg.showNotification(T,o);return true}}catch(e){}
  try{new Notification(T,o);return true}catch(e){return false}}
/* called once a minute while the planner is open, and on each start */
export function check(){const c=cfg();if(!(c.pray||c.events||c.due)||perm()!=="granted"||db.demo||Push.live()&&navigator.onLine)return;
  const s=sent();let any=false;
  for(const n of due(nowT(),today(),c)){if(s.k.includes(n.k))continue;s.k.push(n.k);any=true;show(n)}
  if(any){s.k=s.k.slice(-300);try{localStorage.setItem(SENT,JSON.stringify(s))}catch(e){}}
}
/* a switch in Settings; asks the browser for permission the first time, which must come from a tap */
export async function turn(key){const on=!cfg()[key];setNote({[key]:on});
  if(on&&perm()==="default"){try{await Notification.requestPermission()}catch(e){}}
  if(perm()==="granted"||!on)await Push.connect();
  check();Push.plan(true);return perm()}
/* the switch may have been turned on before there was an account */
export const wanted=()=>{const c=cfg();return !!(c.pray||c.events||c.due)&&perm()==="granted"};
/* the test button is always there, so it says what is still missing: no (cannot show any), denied, ask (not answered), choose (every reminder is off). When it is sent: far (by the server), near (by this device only), fail */
export async function test(){if(!supported())return "no";
  if(perm()==="default"){try{await Notification.requestPermission()}catch(e){}}
  if(perm()!=="granted")return perm()==="denied"?"denied":"ask";
  if(!wanted())return "choose";
  if(!Push.live()&&await Push.connect())Push.plan(true);
  if(Push.live()&&!db.demo&&navigator.onLine){try{if(await Push.test())return "far"}catch(e){}}
  return await show({k:"test",title:"Nusa Planner",body:"Reminders are working on this device.",go:"#/settings"})?"near":"fail"}
