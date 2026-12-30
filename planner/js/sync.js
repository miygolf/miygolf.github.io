/* sign in and sync between devices. Same account and table as the coach portal (outsource/supabase_setup.sql); planner rows are named pln_*, so the other apps leave them alone.
   The newest edit of a row wins, on the phone and on the server. Records that two phones edit on the same day (the prayers of a day, budgets, settings) are joined field by field instead; for those m.b keeps the last shared version and m.q the edit that was sent but not yet seen back. */
import {db,LISTS,persist,canon,defCfg,fileGet,filePut,fileKeys,papers} from "./store.js";
import * as Coach from "./coach.js";
import {merge3,copy} from "./merge.js";
import * as Cp from "./couple.js";
const CC=Cp.C,joins=k=>/^(cfg|salah|buds|fbuds)\//.test(k);
const URL_="https://apbtqdqjlilaixybodiv.supabase.co",KEY="sb_publishable_DVmdMyqcQgC6aL-xbwV9yw_xL20yrUg",SES="miyPlannerSes",META="miyPlannerSync",P="pln_";
export const Y={ses:null,uid:"",meta:{},last:"",at:0,state:"",err:"",out:false,full:false,busy:false,again:false,on:()=>{}};
let timer=null;
const hash=t=>{let a=0xdeadbeef,b=0x41c6ce57;for(let i=0;i<t.length;i++){const c=t.charCodeAt(i);a=Math.imul(a^c,2654435761);b=Math.imul(b^c,1597334677)}a=Math.imul(a^a>>>16,2246822507)^Math.imul(b^b>>>13,3266489909);b=Math.imul(b^b>>>16,2246822507)^Math.imul(a^a>>>13,3266489909);return (4294967296*(2097151&b)+(a>>>0)).toString(36)+"."+t.length.toString(36)};
const H=v=>hash(canon(v));
export function loadSync(){try{Y.ses=JSON.parse(localStorage.getItem(SES)||"null");const m=JSON.parse(localStorage.getItem(META)||"null");if(m)Object.assign(Y,{uid:m.uid||"",meta:m.meta||{},last:m.last||"",at:m.at||0,/* older versions skipped lists they did not know, so read everything once more */full:m.v!==3&&!!m.last})}catch(e){}Cp.loadC()}
const keep=()=>{if(db.bad)return;try{localStorage.setItem(META,JSON.stringify({v:Y.full?1:3,uid:Y.uid,meta:Y.meta,last:Y.last,at:Y.at}))}catch(e){}Cp.saveC()};
async function auth(path,body,bearer,method="POST"){const r=await fetch(URL_+"/auth/v1/"+path,{method,headers:{apikey:KEY,"Content-Type":"application/json",...(bearer?{Authorization:"Bearer "+bearer}:{})},body:body&&JSON.stringify(body)});const j=await r.json().catch(()=>({}));if(!r.ok){const e=new Error(j.error_description||j.msg||j.message||"Sign-in failed");e.status=r.status;throw e}return j}
function setSes(j){const old=Y.ses||{},s={access:j.access_token,refresh:j.refresh_token,exp:j.expires_at||Math.floor(Date.now()/1e3)+(j.expires_in||3600),email:(j.user&&j.user.email)||old.email||"",uid:(j.user&&j.user.id)||old.uid||"",two:j.user?!!totp(j.user):!!old.two};Y.ses=s;Y.out=false;localStorage.setItem(SES,JSON.stringify(s));if(s.uid&&Y.uid!==s.uid){Y.uid=s.uid;Y.meta={};Y.last="";Cp.dropC(s.uid);Coach.dropCloud();keep()}}
async function token(force){/* another tab may have renewed it already */try{const o=JSON.parse(localStorage.getItem(SES)||"null");if(o&&Y.ses&&o.uid===Y.ses.uid&&o.exp>Y.ses.exp)Y.ses=o}catch(e){}
  if(!Y.ses)throw new Error("Not signed in");if(!force&&Y.ses.exp-60>Date.now()/1e3)return Y.ses.access;/* a changed password ends the sign-in on other devices: nothing is lost, the user signs in again */
  try{setSes(await auth("token?grant_type=refresh_token",{refresh_token:Y.ses.refresh}))}catch(e){if(e.status>=400&&e.status<404)Y.out=true;throw e}return Y.ses.access}
async function rest(path,opt={}){for(let t=0;;t++){const k=await token(t>0);const r=await fetch(URL_+"/rest/v1/"+path,{...opt,headers:{apikey:KEY,Authorization:"Bearer "+k,"Content-Type":"application/json",...(opt.headers||{})}});if(r.status===401&&!t)continue;if(!r.ok){const j=await r.json().catch(()=>({})),e=new Error(j.message||"Error "+r.status);e.code=j.code;e.status=r.status;throw e}return r.status===201||r.status===204?null:r.json().catch(()=>null)}}
export async function signIn(email,pass,create){const j=await auth(create?"signup":"token?grant_type=password",{email,password:pass});if(!j.access_token)return "confirm";if(totp(j.user))return {code:j};setSes(j);return "ok"}
/* ---- two-step sign-in (js/v-mfa.js, supabase_mfa.sql) ---- */
const totp=u=>((u&&u.factors)||[]).find(f=>f.factor_type==="totp"&&f.status==="verified");
const factors=async k=>(await auth("user",null,k,"GET")).factors||[];
/* a new secret for the authenticator app; one that was never finished is taken away first */
export async function mfaStart(){const k=await token();for(const f of await factors(k))if(f.status!=="verified")await auth("factors/"+f.id,null,k,"DELETE");return auth("factors",{factor_type:"totp",friendly_name:"Nusa Planner",issuer:"Nusa Planner"},k)}
/* the code, checked: m is a sign-in that is not saved yet, or nothing for the one of this device. Returns the full sign-in */
export async function mfaVerify(m,code,id){const k=m?m.access_token:await token();if(!id){const f=(await factors(k)).find(f=>f.factor_type==="totp"&&f.status==="verified");if(!f)throw new Error("Two-step sign-in is not on");id=f.id}
  const ch=await auth("factors/"+id+"/challenge",{},k),j=await auth("factors/"+id+"/verify",{challenge_id:ch.id,code},k);
  const full={...j,user:{...j.user,factors:[...((j.user&&j.user.factors)||[]).filter(f=>f.id!==id),{id,factor_type:"totp",status:"verified"}]}};if(!m)setSes(full);return full}
export async function mfaStop(code){const j=await mfaVerify(null,code),f=totp(j.user);await auth("factors/"+f.id,null,j.access_token,"DELETE");Y.ses.two=false;localStorage.setItem(SES,JSON.stringify(Y.ses))}
export const signedIn=j=>setSes(j);
/* ---- forgotten password: an email with a link that opens the planner again ---- */
export const askReset=email=>auth("recover?redirect_to="+encodeURIComponent(new URL("./",location.href).href.split(/[?#]/)[0]),{email});
/* what an email link brought along; it is taken out of the address at once, so that it is not kept in the history */
export function fromEmail(){const h=location.hash;if(!/[#&](access_token|error|error_code)=/.test(h))return null;const q=new URLSearchParams(h.slice(1));history.replaceState(null,"",location.pathname+"#/settings");
  if(q.get("access_token")&&q.get("type")==="recovery"){let email="";try{email=JSON.parse(atob(q.get("access_token").split(".")[1].replace(/-/g,"+").replace(/_/g,"/"))).email||""}catch(e){}return {access_token:q.get("access_token"),refresh_token:q.get("refresh_token"),expires_in:+q.get("expires_in")||3600,email}}
  return q.get("access_token")?null:{bad:true}}
/* saves the new password and signs in here, unless someone else is signed in on this device or the sample is open: then it returns false */
export async function newPassword(m,password){const r=await fetch(URL_+"/auth/v1/user",{method:"PUT",headers:{apikey:KEY,Authorization:"Bearer "+m.access_token,"Content-Type":"application/json"},body:JSON.stringify({password})}),j=await r.json().catch(()=>({}));if(!r.ok){const e=new Error(j.msg||j.message||"The password could not be saved");e.status=r.status;throw e}
  if(db.demo||(Y.ses&&Y.ses.uid!==j.id))return false;setSes({...m,user:{id:j.id,email:j.email,factors:j.factors}});return true}
export function signOut(){Y.out=false;Y.ses=null;Y.state="";localStorage.removeItem(SES);Coach.dropCloud();Y.on()}
/* two spaces: my own rows (Y) and the rows shared as a couple (CC). A record is in one of them only: it has sh or it has not. */
const inS=(s,x)=>s===Y?!x.sh:!!CC.id&&x.sh===CC.id;
const rowsNow=(s=Y)=>{const r={};for(const l of s===Y?LISTS:Cp.SH)for(const x of db.S[l])if(inS(s,x))r[l+"/"+x.id]=x;if(s===Y)for(const k in db.S.cfg)r["cfg/"+k]=db.S.cfg[k];return r};
/* note what changed here since the last sync; untouched settings never overwrite settings from another device */
export function stamp(s=Y){
  /* an older version drops the settings it does not know: a link that got lost that way is put back, not taken for disconnected (that has a time in at) */
  if(s===Y){const m=Y.meta["cfg/gcal"],g=db.S.cfg.gcal;if(m&&m.b&&m.b.at&&g&&!g.at){db.S.cfg.gcal=copy(m.b);persist()}}
  const cur=rowsNow(s),first=s.last==="",now=Date.now(),M=s.meta,D=defCfg();
  for(const k in cur){const h=H(cur[k]),m=M[k];if(!m){const plain=k.startsWith("cfg/")&&H(D[k.slice(4)]??null)===h;M[k]={h,u:plain||first?0:now,d:plain?0:1};if(k.startsWith("cfg/"))M[k].b=copy(D[k.slice(4)]??{})}else if(m.h!==h||m.x)M[k]={h,u:Math.max(now,m.u+1),d:1,...(m.b&&!m.x?{b:m.b}:{}),...(m.q?{q:m.q}:{})};else if(!m.d&&!m.b&&joins(k))m.b=copy(cur[k])}
  for(const k in M)if(!(k in cur)&&!M[k].x&&!k.startsWith("cfg/"))M[k]={h:"",u:Math.max(now,M[k].u+1),d:1,x:1}}
export function apply(rows,s=Y){let ch=false;const O=s===Y?CC:Y;stamp();if(CC.id)stamp(CC);
  for(const r of rows){const l=s===Y?r.col.slice(P.length):r.col,k=l+"/"+r.id,m=s.meta[k];if(s===Y?l!=="cfg"&&!LISTS.includes(l):!Cp.SH.includes(l))continue;const data=r.data&&l!=="cfg"?s===Y?Cp.here(l,r.data):Cp.come(l,r.data):r.data;
    if(joins(k)&&data&&!r.deleted&&m&&!m.x){const def=l==="cfg"?defCfg()[r.id]||{}:{},their={...def,...data};if(m.q===r.u){m.b=copy(their);delete m.q}else{const a=db.S[l],i=l==="cfg"?-1:a.findIndex(x=>x.id===r.id),mine=l==="cfg"?a[r.id]:a[i];
      if(mine&&H(their)!==H(m.b??null)){/* the Google link is one choice, not two fields: the later one stands */const v=k==="cfg/gcal"?copy((mine.at||0)>(their.at||0)?mine:their):merge3(m.b,mine,their,m.u>r.u),h=H(v);if(l==="cfg")a[r.id]=v;else a[i]=v;const same=h===H(their);s.meta[k]={h,u:same?r.u:Math.max(Date.now(),m.u+1,r.u+1),d:same?0:1,b:copy(their)};ch=true;continue}}}
    if(m&&m.u>=r.u)continue;
    if(l==="cfg"){if(!data)continue;db.S.cfg[r.id]={...(defCfg()[r.id]||{}),...data};s.meta[k]={h:H(db.S.cfg[r.id]),u:r.u,d:0,b:copy(db.S.cfg[r.id])}}
    else{const a=db.S[l],i=a.findIndex(x=>x.id===r.id),mine=i>=0&&inS(s,a[i]),om=O.meta[k];
      if(r.deleted){if(mine)a.splice(i,1);s.meta[k]={h:"",u:r.u,d:0,x:1};if(!mine)continue}
      else if(data){
        /* the record is in the other space here. Shared wins, and a newer edit made here goes along; coming back to private counts only if it is the later step */
        if(i>=0&&!mine){if(s===Y&&om&&om.u>=r.u)continue;if(s===CC&&om&&om.d&&om.u>r.u){a[i]={...a[i],sh:CC.id,own:data.own};s.meta[k]={h:"",u:r.u,d:1};ch=true;continue}}
        if(i>=0)a[i]=data;else a.push(data);s.meta[k]={h:H(data),u:r.u,d:0,...(joins(k)?{b:copy(data)}:{})}}else continue}
    ch=true}
  if(ch){db.S.savedAt=Math.max(Date.now(),db.S.savedAt+1);persist()}return ch}
/* a payment that was deleted, not one that has not arrived yet */
Cp.onGone(id=>!!Y.meta["tx/"+id]||!CC.meta["fam/"+id]);
/* what waits to be sent from a space, and the note that it was */
const waiting=s=>{const cur=rowsNow(s),o=[];for(const k in s.meta){const m=s.meta[k];if(!m.d)continue;const i=k.indexOf("/"),l=k.slice(0,i);if(!m.x&&cur[k]===undefined)continue;if(!m.u)m.u=Date.now();o.push({k,row:{...(s===Y?{}:{couple_id:CC.id}),col:s===Y?P+l:l,id:k.slice(i+1),data:m.x?null:s===Y?cur[k]:Cp.out(l,cur[k]),deleted:!!m.x,u:m.u}})}return o};
const sentAll=(s,o)=>{for(const x of o){const m=s.meta[x.k];if(m&&joins(x.k)&&!m.x)m.q=x.row.u;if(m&&m.u===x.row.u)m.d=0}};
const upsert=(path,rows)=>rest(path,{method:"POST",headers:{Prefer:"resolution=merge-duplicates,return=minimal"},body:JSON.stringify(rows)});
/* ---- Couple Sharing (supabase_couple.sql) ---- */
/* what the server says about the couple; true when something changed */
export function takeCouple(v){const c=v.couple,was=canon([CC.id,CC.on,CC.invite,CC.sp]);if(CC.id&&(!c||c.id!==CC.id)){stamp(CC);Cp.end(Y.meta);persist()}
  if(c){Object.assign(CC,{id:c.id,name:c.name,sp:c.spouse,since:c.since})}Object.assign(CC,{uid:Y.ses?Y.ses.uid:Y.uid,on:!!v.on,invite:v.invite||null,off:false,at:Date.now()});keep();return canon([CC.id,CC.on,CC.invite,CC.sp])!==was}
/* asked every ten minutes, or at every sync while an invite waits for an answer */
let askNow=false;/* a tap on Sync now asks about the couple too */export const askCouple=()=>{askNow=true};
export async function couple(force){force=force||askNow;askNow=false;const old=Date.now()-CC.at;if(!Y.ses||db.demo||(!force&&CC.at&&old<(CC.off?36e5:CC.invite?1e4:6e5)))return false;const uid=Y.ses.uid;let v;
  try{v=await fn("planner_couple_status")}catch(e){if(e.status!==404)throw e;const w=!CC.off;Object.assign(CC,{uid,off:true,at:Date.now()});return w}
  return Y.ses&&Y.ses.uid===uid?takeCouple(v):false}
export const invite=async n=>takeCouple(await fn("planner_couple_invite",{p_name:n}));
export const cancelInvite=async()=>{await fn("planner_couple_cancel");return couple(true)};
export const join=async(c,n)=>{const r=await fn("planner_couple_join",{p_code:c,p_name:n});if(r&&r.ok)takeCouple(r);return r||{}};
/* everything is sent first, so that both copies are complete */
const calm=async()=>{while(Y.busy)await new Promise(ok=>setTimeout(ok,100));await syncNow();if(Y.state!=="ok")throw new Error("offline")};
export const leave=async()=>{await calm();await fn("planner_couple_leave");await couple(true);await syncNow()};
async function shared(){Cp.spouseId();let ch=false,last=back(CC.last),top=CC.last;
  for(;;){const rows=await page("couple_id=eq."+CC.id,last,"planner_shared")||[];if(!rows.length)break;ch=apply(rows,CC)||ch;last=top=rows[rows.length-1].srv_at;if(rows.length<500)break}
  Cp.tidy();stamp();stamp(CC);CC.last=top||new Date(0).toISOString();
  if(CC.on){const o=waiting(CC);try{for(let i=0;i<o.length;i+=200)await upsert("planner_shared?on_conflict=couple_id,col,id",o.slice(i,i+200).map(x=>x.row))}
    catch(e){/* refused: sharing was stopped, or Pro has ended */if(e.status!==401&&e.status!==403&&e.code!=="42501")throw e;const id=CC.id;ch=await couple(true)||ch;if(CC.id===id&&CC.on)throw e;return ch}
    sentAll(CC,o)}
  persist();return ch}
const back=t=>t?new Date(Date.parse(t)-15000).toISOString():"";
const page=(where,last,table="outsource_records")=>rest(`${table}?select=col,id,data,deleted,u,srv_at&order=srv_at.asc&limit=500&${where}${last?"&srv_at=gt."+encodeURIComponent(last):""}`);
export async function syncNow(){if(!Y.ses||db.demo)return;if(Y.busy){Y.again=true;return}Y.busy=true;Y.state="busy";Y.on();let changed=false;
  try{
    stamp();changed=await couple();let last=Y.full?"":back(Y.last),top=Y.last;
    for(;;){const rows=await page("col=like."+P+"*",last)||[];if(!rows.length)break;changed=apply(rows)||changed;last=top=rows[rows.length-1].srv_at;if(rows.length<500)break}
    /* the shared part goes first: a record that has just been shared is safe there before its private copy is taken away */
    if(CC.id)changed=await shared()||changed;
    const out=waiting(Y);for(let i=0;i<out.length;i+=200)await upsert("outsource_records?on_conflict=user_id,col,id",out.slice(i,i+200).map(o=>o.row));
    sentAll(Y,out);
    Y.full=false;Y.last=top||new Date(0).toISOString();Y.at=Date.now();Y.state="ok";keep();
    /* the coach portal's rows, read only */
    if((db.S.cfg.app.hide||[]).indexOf("coach")<0){const st=Coach.loadCloud();let l=back(st.last),n=0;for(;;){const rows=await page("col=in.("+Coach.COLS.join(",")+")",l)||[];if(!rows.length)break;Coach.takeRows(st,rows);n+=rows.length;l=st.last=rows[rows.length-1].srv_at;if(rows.length<500)break}
      if(n)Coach.keepCloud(st);if(Object.keys(st.rows).length){Coach.useCloud(st);changed=changed||n>0}}
    if(db.S.cfg.app.rcloud)await sendReceipts();
  }catch(e){Y.err=e&&e.message||"";Y.state=!navigator.onLine||e instanceof TypeError?"off":e.status===404||e.code==="42P01"||e.code==="PGRST205"?"setup":"err";keep()}
  Y.busy=false;Y.on(changed);if(Y.again){Y.again=false;setTimeout(syncNow,400)}}
/* ---- receipts: only when switched on. They sit in rows of their own (plf_receipt), so normal syncing never downloads them ---- */
const SENT="miyPlannerRcp",F="plf_receipt",sent=()=>{try{const v=JSON.parse(localStorage.getItem(SENT)||"null");if(v&&v.uid===Y.uid)return v}catch(e){}return {uid:Y.uid,k:{}}};
const b64=b=>new Promise((ok,no)=>{const f=new FileReader();f.onload=()=>ok(f.result);f.onerror=no;f.readAsDataURL(b)});
export const receiptState=()=>{const s=sent();let up=0,big=0;for(const k in s.k)s.k[k]===2?big++:s.k[k]===1&&up++;return {up,big}};
async function sendReceipts(){const s=sent(),used=new Set(db.S.tx.flatMap(papers)),have=new Set(await fileKeys()),post=row=>rest("outsource_records?on_conflict=user_id,col,id",{method:"POST",headers:{Prefer:"resolution=merge-duplicates,return=minimal"},body:JSON.stringify([row])});const save=()=>localStorage.setItem(SENT,JSON.stringify(s));
  for(const k of used)if(have.has(k)&&!s.k[k]){const f=await fileGet(k);if(!f||!f.blob)continue;if(f.blob.size>3e6){s.k[k]=2;save();continue}await post({col:F,id:k,data:{name:f.name||"",type:f.type,b64:await b64(f.blob)},deleted:false,u:Date.now()});s.k[k]=1;save()}
  for(const k in s.k)if(!used.has(k)&&s.k[k]===1){await post({col:F,id:k,data:null,deleted:true,u:Date.now()});delete s.k[k];save()}}
/* a receipt that was added on another device */
export async function getReceipt(k){const have=await fileGet(k);if(have||!Y.ses||db.demo)return have;try{const r=await rest(`outsource_records?select=data&col=eq.${F}&id=eq.${encodeURIComponent(k)}&deleted=is.false`),d=r&&r[0]&&r[0].data;if(!d||!/^data:(image\/|application\/pdf)/.test(d.b64||""))return null;const f={blob:await(await fetch(d.b64)).blob(),name:d.name,type:d.type};await filePut(k,f);const s=sent();s.k[k]=1;localStorage.setItem(SENT,JSON.stringify(s));return f}catch(e){return null}}
export function soon(){if(!Y.ses||db.demo)return;clearTimeout(timer);timer=setTimeout(syncNow,1500)}
export const label=()=>{if(db.demo)return"Sample data";if(!Y.ses)return"Not synced";if(Y.out)return"Sign in again";const d=new Date(Y.at),t=String(d.getHours()).padStart(2,"0")+":"+String(d.getMinutes()).padStart(2,"0");return {busy:"Syncing…",ok:"Synced "+t,off:"Offline",setup:"Sync not set up",err:"Sync problem"}[Y.state]||"Signed in"};
/* ---- Google Calendar (js/gcal.js): the coach portal's function reads it; e.said is a message for the person ---- */
export async function googleEvents(url){for(let t=0;;t++){const k=await token(t>0),r=await fetch(URL_+"/functions/v1/portal-calendar",{method:"POST",headers:{apikey:KEY,Authorization:"Bearer "+k,"Content-Type":"application/json"},body:JSON.stringify({url,full:true,tz:Intl.DateTimeFormat().resolvedOptions().timeZone})});
  if(r.status===401&&!t)continue;const j=await r.json().catch(()=>({}));if(r.ok&&Array.isArray(j.events))return j.events;const e=new Error("Error "+r.status);e.said=j.error||"Could not read the calendar. Try again.";throw e}}
/* the link the same person connected in the coach portal, or "" */
export const portalLink=async()=>{const r=await rest("outsource_records?select=data&col=eq.pt2_set&id=eq.gcal&deleted=is.false");return r&&r[0]&&r[0].data&&r[0].data.url||""};
/* ---- automatic capture: the inbox an iPhone Shortcut writes to (supabase_capture.sql) ---- */
export const captureLink=k=>URL_+"/functions/v1/planner-link?k="+k;
export const newCaptureKey=()=>rest("rpc/planner_new_capture_key",{method:"POST",body:"{}"});
export const captures=()=>rest("planner_captures?select=id,app,body,at&order=at.desc&limit=500");
/* ---- phone notifications (supabase_push.sql, push/index.ts); js/push.js decides what to send ---- */
export const pushKey=async()=>{const r=await fetch(URL_+"/functions/v1/planner-push");if(!r.ok)throw new Error("Error "+r.status);return (await r.json()).key};
export const push=(n,b)=>fn("planner_push_"+n,b);
/* ---- Pro (supabase_pro.sql): the status, using a code, and the owner's list ---- */
const fn=(n,b={})=>rest("rpc/"+n,{method:"POST",body:JSON.stringify(b)});
export const proStatus=()=>fn("planner_pro_status"),redeem=c=>fn("planner_redeem",{p_code:c}),makeCode=(k,n,a)=>fn("planner_make_code",{p_kind:k,p_note:n,p_amount:a}),receipts=()=>fn("planner_receipts"),listCodes=()=>fn("planner_list_codes"),stopCode=c=>fn("planner_stop_code",{p_code:c});
