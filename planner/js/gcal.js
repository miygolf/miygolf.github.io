/* Google Calendar, read only: the "secret address in iCal format" of a calendar, the same link the coach portal and NGShot use.
   The link is cfg.gcal and syncs with the account. The events stay on this device (miyPlanner.gcal); neither goes into a backup file.
   The browser may not read Google's address itself, so the function portal-calendar (portal/supabase/portal-calendar.ts) does it for people who are signed in. */
import {addDays,iso,pad,today} from "./util.js";
import {db,save,loaded} from "./store.js";
import {Y,googleEvents} from "./sync.js";
const KEY="miyPlanner.gcal",EVERY=6e5;
export const RIGHT=/^https:\/\/calendar\.google\.com\/calendar\/ical\/[^/?#\s]+\/(private-[A-Za-z0-9]+|public)\/basic\.ics$/;
/* what was read last: ev = [{t:title,s,e:from and to (days without a time when all),all,p:place,f:1 when marked free}] */
export const G={url:"",at:0,ev:[],err:""};
let busy=false,tried=0,days=null,on=()=>{};
export const onRead=f=>{on=f};
export const reading=()=>busy;
export function load(){days=null;Object.assign(G,{url:"",at:0,ev:[],err:""});try{const v=JSON.parse(localStorage.getItem(KEY)||"null");if(v&&Array.isArray(v.ev))Object.assign(G,v)}catch(e){}}
const keep=()=>{days=null;try{G.url?localStorage.setItem(KEY,JSON.stringify(G)):localStorage.removeItem(KEY)}catch(e){}};
export const link=()=>db.demo?"":(db.S.cfg.gcal||{}).url||"";
const mine=()=>!!link()&&G.url===link();
const hm=d=>pad(d.getHours())+":"+pad(d.getMinutes());
/* the events cut into days, {day:[{id,title,time,end,place,free}]}; no time = all day */
function cut(){if(!mine())return {};if(days)return days;const o={},add=(d,v,time="",end="")=>(o[d]=o[d]||[]).push({id:v.s+"|"+v.t,title:v.t,time,end,place:v.p||"",free:!!v.f});
  for(const v of G.ev){if(v.all){for(let d=v.s,n=0;d<v.e&&n<62;d=addDays(d,1),n++)add(d,v);continue}
    const a=new Date(v.s),b=new Date(v.e),first=iso(a),last=b>a?iso(new Date(b-1)):first;
    for(let d=first,n=0;d<=last&&n<62;d=addDays(d,1),n++){const s=d===first?hm(a):"00:00",e=d===iso(b)?hm(b):"24:00";s==="00:00"&&e==="24:00"?add(d,v):add(d,v,s,e)}}
  return days=o}
export const googleOn=d=>cut()[d]||[];
export const find=id=>mine()?G.ev.find(v=>v.s+"|"+v.t===id):null;
export const words=()=>mine()?G.ev.flatMap(v=>v.p?[v.t,v.p]:[v.t]):[];
const last=v=>v.all?addDays(v.e,-1):iso(new Date(v.e));
export const coming=()=>mine()?G.ev.filter(v=>last(v)>=today()).length:0;
/* for the search: one line for each title, the next time it happens or else the last one */
export function search(q){if(!mine())return [];const m=new Map(),t=today();for(const v of G.ev){if(!(v.t+" "+(v.p||"")).toLowerCase().includes(q))continue;const o=m.get(v.t);if(!o||last(o)<t)m.set(v.t,v)}
  return [...m.values()].map(v=>({id:v.s+"|"+v.t,title:v.t,date:v.all?v.s:iso(new Date(v.s))}))}
/* reads the calendar; without force at most every ten minutes. Returns true when it was read. */
export async function read(force){if(db.demo)return false;const url=link();if(!url){if(G.url){Object.assign(G,{url:"",at:0,ev:[],err:""});keep();on(true)}return false}
  if(!Y.ses||Y.out||busy||!navigator.onLine)return false;
  if(!force&&G.url===url&&Date.now()-Math.max(G.at,tried)<EVERY)return false;
  busy=true;tried=Date.now();on(false);let ev=null,err="";
  try{ev=await googleEvents(url)}catch(e){err=e.said||"Could not reach the calendar reader. Check your internet and try again."}
  busy=false;if(!Y.ses||db.demo){on(false);return false}if(url!==link())return read(true);
  const was=JSON.stringify([G.url,G.ev]);Object.assign(G,ev?{url,at:Date.now(),ev,err:""}:{url,at:G.url===url?G.at:0,ev:G.url===url?G.ev:[],err});keep();
  on(was!==JSON.stringify([G.url,G.ev]));return !!ev}
/* at is never 0 after a choice, so that a phone that only lost the setting is told apart from one that was disconnected (sync.js) */
export function setLink(url){db.S.cfg.gcal={url,at:Date.now()};save();return read(true)}
/* a backup holds no link: bringing one back leaves the connection as it is */
loaded.push(was=>{db.S.cfg.gcal=was.cfg.gcal});
