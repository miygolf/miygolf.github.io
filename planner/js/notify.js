/* reminders: prayer times, timed events and what is due today, as phone notifications. They show while the planner is open (and in the background on phones that allow it). Calendar alarms (ics.js) still work with the app closed. */
import {today,nowT} from "./util.js";
import {tr} from "./lang.js";
import {db} from "./store.js";
import * as P from "./prayer.js";
import {dayItems} from "./calendar.js";
import {duesOn} from "./money.js";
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
/* what should be sent at this time, as {k, title, body}. A reminder counts as due from its lead time until 30 minutes after the time itself, so opening the planner late does not send old news. */
export function due(now=nowT(),t=today(),c=cfg(),S=db.S){
  const out=[],n=toM(now),lead=Math.max(0,+c.lead||0);
  if(c.pray){const pt=P.times(t,S.cfg.salah.zone);
    for(const [k,name] of P.PR){if(k==="syuruk"||!c.prayers.includes(k)||!pt[k])continue;const at=toM(pt[k]);
      if(n>=at-lead&&n<at+30)out.push({k:`p|${t}|${k}`,title:n>=at?`${name} time`:`${name} in ${at-n} min`,body:`${name} at ${pt[k]}${pt.est?" (estimate)":""}. Tap to open your prayer times.`,go:"#/life/prayer"})}}
  if(c.events)for(const x of dayItems(t,{noReads:true})){if(!x.time||x.t==="hol"||x.done)continue;const at=toM(x.time);
    if(n>=at-lead&&n<at+30)out.push({k:`e|${t}|${x.id||x.title}|${x.time}`,title:n>=at?x.title:`${x.title} in ${at-n} min`,body:[x.time,x.sub].filter(Boolean).join(" · "),go:"#/home"})}
  if(c.due&&n>=540){const xs=[...duesOn(t).filter(x=>!x.done).map(x=>x.title),...S.tasks.filter(x=>!x.done&&x.due===t).map(x=>x.title)];
    if(xs.length)out.push({k:`d|${t}`,title:`${xs.length} due today`,body:xs.slice(0,4).join(", ")+(xs.length>4?" and more":""),go:"#/home"})}
  return out;
}
/* shows through the service worker (works on Android and desktop); a plain notification is the fallback */
export async function show(n){const T=tr(n.title),o={body:tr(n.body),tag:n.k,icon:"icons/nusa-192.png",badge:"icons/nusa-192.png",data:{go:n.go||"#/home"}};
  try{const reg=await navigator.serviceWorker.getRegistration();if(reg&&reg.showNotification){await reg.showNotification(T,o);return true}}catch(e){}
  try{new Notification(T,o);return true}catch(e){return false}}
/* called once a minute while the planner is open, and on each start */
export function check(){const c=cfg();if(!(c.pray||c.events||c.due)||perm()!=="granted"||db.demo)return;
  const s=sent();let any=false;
  for(const n of due(nowT(),today(),c)){if(s.k.includes(n.k))continue;s.k.push(n.k);any=true;show(n)}
  if(any){s.k=s.k.slice(-300);try{localStorage.setItem(SENT,JSON.stringify(s))}catch(e){}}
}
/* a switch in Settings; asks the browser for permission the first time, which must come from a tap */
export async function turn(key){const on=!cfg()[key];setNote({[key]:on});
  if(on&&perm()==="default"){try{await Notification.requestPermission()}catch(e){}}
  check();return perm()}
export async function test(){if(perm()!=="granted")return false;return show({k:"test",title:"Nusa Planner",body:"Reminders are working on this device.",go:"#/settings"})}
