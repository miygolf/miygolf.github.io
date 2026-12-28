/* sign in and sync between devices. Same account and table as the coach portal (outsource/supabase_setup.sql); planner rows are named pln_*, so the other apps leave them alone.
   The newest edit of a row wins, on the phone and on the server. Records that two phones edit on the same day (the prayers of a day, budgets, settings) are joined field by field instead; for those m.b keeps the last shared version and m.q the edit that was sent but not yet seen back. */
import {db,LISTS,persist,canon,defCfg,fileGet,filePut,fileKeys,papers} from "./store.js";
import * as Coach from "./coach.js";
import {merge3,copy} from "./merge.js";
const joins=k=>/^(cfg|salah|buds)\//.test(k);
const URL_="https://apbtqdqjlilaixybodiv.supabase.co",KEY="sb_publishable_DVmdMyqcQgC6aL-xbwV9yw_xL20yrUg",SES="miyPlannerSes",META="miyPlannerSync",P="pln_";
export const Y={ses:null,uid:"",meta:{},last:"",at:0,state:"",err:"",out:false,full:false,busy:false,again:false,on:()=>{}};
let timer=null;
const hash=t=>{let a=0xdeadbeef,b=0x41c6ce57;for(let i=0;i<t.length;i++){const c=t.charCodeAt(i);a=Math.imul(a^c,2654435761);b=Math.imul(b^c,1597334677)}a=Math.imul(a^a>>>16,2246822507)^Math.imul(b^b>>>13,3266489909);b=Math.imul(b^b>>>16,2246822507)^Math.imul(a^a>>>13,3266489909);return (4294967296*(2097151&b)+(a>>>0)).toString(36)+"."+t.length.toString(36)};
const H=v=>hash(canon(v));
export function loadSync(){try{Y.ses=JSON.parse(localStorage.getItem(SES)||"null");const m=JSON.parse(localStorage.getItem(META)||"null");if(m)Object.assign(Y,{uid:m.uid||"",meta:m.meta||{},last:m.last||"",at:m.at||0,/* older versions skipped lists they did not know, so read everything once more */full:m.v!==2&&!!m.last})}catch(e){}}
const keep=()=>{if(db.bad)return;try{localStorage.setItem(META,JSON.stringify({v:Y.full?1:2,uid:Y.uid,meta:Y.meta,last:Y.last,at:Y.at}))}catch(e){}};
async function auth(path,body){const r=await fetch(URL_+"/auth/v1/"+path,{method:"POST",headers:{apikey:KEY,"Content-Type":"application/json"},body:JSON.stringify(body)});const j=await r.json().catch(()=>({}));if(!r.ok){const e=new Error(j.error_description||j.msg||j.message||"Sign-in failed");e.status=r.status;throw e}return j}
function setSes(j){const old=Y.ses||{},s={access:j.access_token,refresh:j.refresh_token,exp:j.expires_at||Math.floor(Date.now()/1e3)+(j.expires_in||3600),email:(j.user&&j.user.email)||old.email||"",uid:(j.user&&j.user.id)||old.uid||""};Y.ses=s;Y.out=false;localStorage.setItem(SES,JSON.stringify(s));if(s.uid&&Y.uid!==s.uid){Y.uid=s.uid;Y.meta={};Y.last="";Coach.dropCloud();keep()}}
async function token(force){/* another tab may have renewed it already */try{const o=JSON.parse(localStorage.getItem(SES)||"null");if(o&&Y.ses&&o.uid===Y.ses.uid&&o.exp>Y.ses.exp)Y.ses=o}catch(e){}
  if(!Y.ses)throw new Error("Not signed in");if(!force&&Y.ses.exp-60>Date.now()/1e3)return Y.ses.access;/* a changed password ends the sign-in on other devices: nothing is lost, the user signs in again */
  try{setSes(await auth("token?grant_type=refresh_token",{refresh_token:Y.ses.refresh}))}catch(e){if(e.status>=400&&e.status<404)Y.out=true;throw e}return Y.ses.access}
async function rest(path,opt={}){for(let t=0;;t++){const k=await token(t>0);const r=await fetch(URL_+"/rest/v1/"+path,{...opt,headers:{apikey:KEY,Authorization:"Bearer "+k,"Content-Type":"application/json",...(opt.headers||{})}});if(r.status===401&&!t)continue;if(!r.ok){const j=await r.json().catch(()=>({})),e=new Error(j.message||"Error "+r.status);e.code=j.code;e.status=r.status;throw e}return r.status===201||r.status===204?null:r.json().catch(()=>null)}}
export async function signIn(email,pass,create){const j=await auth(create?"signup":"token?grant_type=password",{email,password:pass});if(!j.access_token)return "confirm";setSes(j);return "ok"}
/* ---- forgotten password: an email with a link that opens the planner again ---- */
export const askReset=email=>auth("recover?redirect_to="+encodeURIComponent(new URL("./",location.href).href.split(/[?#]/)[0]),{email});
/* what an email link brought along; it is taken out of the address at once, so that it is not kept in the history */
export function fromEmail(){const h=location.hash;if(!/[#&](access_token|error|error_code)=/.test(h))return null;const q=new URLSearchParams(h.slice(1));history.replaceState(null,"",location.pathname+"#/settings");
  if(q.get("access_token")&&q.get("type")==="recovery"){let email="";try{email=JSON.parse(atob(q.get("access_token").split(".")[1].replace(/-/g,"+").replace(/_/g,"/"))).email||""}catch(e){}return {access_token:q.get("access_token"),refresh_token:q.get("refresh_token"),expires_in:+q.get("expires_in")||3600,email}}
  return q.get("access_token")?null:{bad:true}}
/* saves the new password and signs in here, unless someone else is signed in on this device or the sample is open: then it returns false */
export async function newPassword(m,password){const r=await fetch(URL_+"/auth/v1/user",{method:"PUT",headers:{apikey:KEY,Authorization:"Bearer "+m.access_token,"Content-Type":"application/json"},body:JSON.stringify({password})}),j=await r.json().catch(()=>({}));if(!r.ok){const e=new Error(j.msg||j.message||"The password could not be saved");e.status=r.status;throw e}
  if(db.demo||(Y.ses&&Y.ses.uid!==j.id))return false;setSes({...m,user:{id:j.id,email:j.email}});return true}
export function signOut(){Y.out=false;Y.ses=null;Y.state="";localStorage.removeItem(SES);Coach.dropCloud();Y.on()}
const rowsNow=()=>{const r={};for(const l of LISTS)for(const x of db.S[l])r[l+"/"+x.id]=x;for(const k in db.S.cfg)r["cfg/"+k]=db.S.cfg[k];return r};
/* note what changed here since the last sync; untouched settings never overwrite settings from another device */
export function stamp(){const cur=rowsNow(),first=Y.last==="",now=Date.now(),M=Y.meta,D=defCfg();
  for(const k in cur){const h=H(cur[k]),m=M[k];if(!m){const plain=k.startsWith("cfg/")&&H(D[k.slice(4)]??null)===h;M[k]={h,u:plain||first?0:now,d:plain?0:1};if(k.startsWith("cfg/"))M[k].b=copy(D[k.slice(4)]??{})}else if(m.h!==h||m.x)M[k]={h,u:Math.max(now,m.u+1),d:1,...(m.b&&!m.x?{b:m.b}:{}),...(m.q?{q:m.q}:{})};else if(!m.d&&!m.b&&joins(k))m.b=copy(cur[k])}
  for(const k in M)if(!(k in cur)&&!M[k].x&&!k.startsWith("cfg/"))M[k]={h:"",u:Math.max(now,M[k].u+1),d:1,x:1}}
export function apply(rows){let ch=false;stamp();
  for(const r of rows){const l=r.col.slice(P.length),k=l+"/"+r.id,m=Y.meta[k];if(l!=="cfg"&&!LISTS.includes(l))continue;
    if(joins(k)&&r.data&&m&&!m.x){const def=l==="cfg"?defCfg()[r.id]||{}:{},their={...def,...r.data};if(m.q===r.u){m.b=copy(their);delete m.q}else{const a=db.S[l],i=l==="cfg"?-1:a.findIndex(x=>x.id===r.id),mine=l==="cfg"?a[r.id]:a[i];
      if(mine&&H(their)!==H(m.b??null)){const v=merge3(m.b,mine,their,m.u>r.u),h=H(v);if(l==="cfg")a[r.id]=v;else a[i]=v;const same=h===H(their);Y.meta[k]={h,u:same?r.u:Math.max(Date.now(),m.u+1,r.u+1),d:same?0:1,b:copy(their)};ch=true;continue}}}
    if(m&&m.u>=r.u)continue;
    if(l==="cfg"){if(!r.data)continue;db.S.cfg[r.id]={...(defCfg()[r.id]||{}),...r.data};Y.meta[k]={h:H(db.S.cfg[r.id]),u:r.u,d:0,b:copy(db.S.cfg[r.id])}}
    else{const a=db.S[l],i=a.findIndex(x=>x.id===r.id);if(r.deleted){if(i>=0)a.splice(i,1);Y.meta[k]={h:"",u:r.u,d:0,x:1}}else if(r.data){if(i>=0)a[i]=r.data;else a.push(r.data);Y.meta[k]={h:H(r.data),u:r.u,d:0,...(joins(k)?{b:copy(r.data)}:{})}}else continue}
    ch=true}
  if(ch){db.S.savedAt=Math.max(Date.now(),db.S.savedAt+1);persist()}return ch}
const back=t=>t?new Date(Date.parse(t)-15000).toISOString():"";
const page=(where,last)=>rest(`outsource_records?select=col,id,data,deleted,u,srv_at&order=srv_at.asc&limit=500&${where}${last?"&srv_at=gt."+encodeURIComponent(last):""}`);
export async function syncNow(){if(!Y.ses||db.demo)return;if(Y.busy){Y.again=true;return}Y.busy=true;Y.state="busy";Y.on();let changed=false;
  try{
    stamp();let last=Y.full?"":back(Y.last),top=Y.last;
    for(;;){const rows=await page("col=like."+P+"*",last)||[];if(!rows.length)break;changed=apply(rows)||changed;last=top=rows[rows.length-1].srv_at;if(rows.length<500)break}
    const cur=rowsNow(),out=[];for(const k in Y.meta){const m=Y.meta[k];if(!m.d)continue;const i=k.indexOf("/");if(!m.x&&cur[k]===undefined)continue;if(!m.u)m.u=Date.now();out.push({k,row:{col:P+k.slice(0,i),id:k.slice(i+1),data:m.x?null:cur[k],deleted:!!m.x,u:m.u}})}
    for(let i=0;i<out.length;i+=200)await rest("outsource_records?on_conflict=user_id,col,id",{method:"POST",headers:{Prefer:"resolution=merge-duplicates,return=minimal"},body:JSON.stringify(out.slice(i,i+200).map(o=>o.row))});
    for(const o of out){const m=Y.meta[o.k];if(m&&joins(o.k)&&!m.x)m.q=o.row.u;if(m&&m.u===o.row.u)m.d=0}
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
/* ---- automatic capture: the inbox an iPhone Shortcut writes to (supabase_capture.sql) ---- */
export const captureLink=k=>URL_+"/functions/v1/planner-link?k="+k;
export const newCaptureKey=()=>rest("rpc/planner_new_capture_key",{method:"POST",body:"{}"});
export const captures=()=>rest("planner_captures?select=id,app,body,at&order=at.desc&limit=500");
/* ---- Pro (supabase_pro.sql): the status, using a code, and the owner's list ---- */
const fn=(n,b={})=>rest("rpc/"+n,{method:"POST",body:JSON.stringify(b)});
export const proStatus=()=>fn("planner_pro_status"),redeem=c=>fn("planner_redeem",{p_code:c}),makeCode=(k,n)=>fn("planner_make_code",{p_kind:k,p_note:n}),listCodes=()=>fn("planner_list_codes"),stopCode=c=>fn("planner_stop_code",{p_code:c});
