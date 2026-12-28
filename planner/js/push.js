/* phone notifications with the planner closed, on Android and on iPhone (Home Screen app). This phone signs up with the push service of its browser and tells the server;
   the reminders of the next 30 days are worked out here and left with the server, which sends each one at its minute. A change on one phone also corrects what waits for the others. */
import {Y,push,pushKey} from "./sync.js";
import {db} from "./store.js";
import {today} from "./util.js";
import {LANG,sayIn,tr} from "./lang.js";
import {cfg,perm,wanted,ahead} from "./notify.js";
import {hasYear} from "./prayer.js";
const KEY="miyPlanner.push";
const get=()=>{try{return JSON.parse(localStorage.getItem(KEY)||"null")||{}}catch(e){return {}}},put=v=>{try{v?localStorage.setItem(KEY,JSON.stringify(v)):localStorage.removeItem(KEY)}catch(e){}};
export const can=()=>"serviceWorker" in navigator&&"PushManager" in window;
/* true when the server sends the reminders of this phone */
export const live=()=>{const v=get();return !!(v.ep&&Y.ses&&v.uid===Y.ses.uid&&perm()==="granted")};
const same=(sub,key)=>{const k=sub.options&&sub.options.applicationServerKey;return !k||btoa(String.fromCharCode(...new Uint8Array(k))).replace(/\+/g,"-").replace(/\//g,"_").replace(/=+$/,"")===key};
const bytes=k=>Uint8Array.from(atob(k.replace(/-/g,"+").replace(/_/g,"/")),c=>c.charCodeAt(0));
let busy=null,timer=null,left=false,must=false;
/* signs this phone up, or tells the server what changed. Asked again once a day, because a phone may get a new address by itself. */
export function connect(){return busy||(busy=(async()=>{if(!can()||!Y.ses||Y.out||db.demo)return false;/* every reminder off, or notifications blocked: the server forgets this phone */if(!wanted()){if(get().ep)await leave();return false}left=false;
  const uid=Y.ses.uid,reg=await navigator.serviceWorker.getRegistration();if(!reg||!reg.active)return live();
  const v=get(),c=cfg(),as=[uid,LANG,today(),JSON.stringify(c)].join("|"),key=v.as===as&&v.key||await pushKey();let sub=await reg.pushManager.getSubscription();
  if(sub&&!same(sub,key)){await sub.unsubscribe();sub=null}
  if(!sub)sub=await reg.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:bytes(key)});
  const j=sub.toJSON();
  if(v.ep!==j.endpoint||v.as!==as){await push("on",{p_endpoint:j.endpoint,p_p256dh:j.keys.p256dh,p_auth:j.keys.auth,p_lang:LANG,p_cfg:c});if(left||!Y.ses||Y.ses.uid!==uid)return false;put({key,ep:j.endpoint,uid,as})}
  return true})().catch(()=>false).finally(()=>{busy=null}))}
/* leaves the next 30 days with the server, for each of my phones in its own language; only when something may have changed */
export function plan(force){clearTimeout(timer);if(!Y.ses||db.demo)return;if(force)must=true;timer=setTimeout(async()=>{try{
  await connect();if(!Y.ses||Y.out||db.demo)return;/* a sync is running: it calls again when it is done */if(Y.busy)return;
  const z=db.S.cfg.salah.zone,y=+today().slice(0,4),v=get(),was=[Y.ses.uid,db.S.savedAt,v.as,today(),z,hasYear(z,y),hasYear(z,y+1)].join("|");if(!must&&v.was===was)return;must=false;
  const uid=Y.ses.uid,mine=await push("mine",{});if(mine.length){const plans=[];for(const d of mine)plans.push({id:d.id,items:ahead(d.cfg,await sayIn(d.lang))});if(!Y.ses||Y.ses.uid!==uid)return;await push("plan",{p_plans:plans})}
  put({...get(),was})}catch(e){must=true;/* offline, or not set up yet: the next sync tries again */}},force===true?300:2500)}
/* false: the server no longer knows this phone, so it signs up once more */
export async function test(){const go=()=>push("test",{p_endpoint:get().ep,p_title:"Nusa Planner",p_body:tr("Reminders reach this phone, also when the planner is closed.")});
  if(await go())return true;put({...get(),as:""});if(!await connect())return false;plan(true);return go()}
/* signing out: nothing about this person may arrive here any more, even if the server cannot be reached now */
export async function leave(){const v=get();clearTimeout(timer);left=true;put(null);if(!v.ep)return;
  const wait=new Promise(ok=>setTimeout(ok,3000));
  await Promise.race([wait,Promise.allSettled([push("off",{p_endpoint:v.ep}),(async()=>{const r=await navigator.serviceWorker.getRegistration(),s=r&&await r.pushManager.getSubscription();if(s)await s.unsubscribe()})()])])}
