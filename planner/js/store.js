/* everything the planner remembers. One list per kind of record, so that sync can move single rows. */
import {nid,canon} from "./util.js";
export const LISTS=["goals","glogs","plans","events","tasks","workouts","people","books","reads","trips","titems","salah","quran","accts","tx","bills","loans","savs","buds","inv","invtx","habits","hlogs","fasts","notes","shop","things","nets","revs","fbuds","fam"];
export const DEF_CATS=[["Groceries",""],["Food & drinks",""],["Housing",""],["Utilities",""],["Phone & internet","life"],["Transport",""],["Fuel",""],["Tolls",""],["Childcare","childcare"],["Health","med"],["Education",""],["Books & devices","life"],["Sports","sport"],["Entertainment",""],["Family & gifts",""],["Zakat & donations",""],["Golf business",""],["Other",""]].map(([n,r])=>({n,r}));
export const defCfg=()=>({
  app:{name:"",biz:"",reg:"",hide:[],coach:"usable",states:[],school:true,home:[],rcloud:false,fc:{days:60,spend:true,coach:true}},
  cats:{list:DEF_CATS.map(x=>({...x})),rules:{}},
  salah:{zone:"SGR01",pages:4,qada:0,qfrom:"",qnet:""},
  fit:{days:4,mins:150,km:20},
  tax:{rules:"b27",status:"single",kids:{u18:0,preu:0,uni:0,dis:0},house:"",coach:true,y:{}},
  zakat:{nisab:"",method:"gross",y:{}},
  dooit:{seen:[],accts:{}},
  capture:{on:false,seen:[],accs:{},ends:{}},
  couple:{who:"",auto:{shop:true,trips:true}},
  gcal:{url:"",at:0}
});
export const blank=()=>({...Object.fromEntries(LISTS.map(l=>[l,[]])),cfg:defCfg(),savedAt:0,backupAt:0});
const KEY="miyPlanner.v1",DEMO="miyPlanner.demo";
export const db={S:blank(),demo:false,bad:false,subs:[]};
const fill=v=>{const b=blank();for(const l of LISTS)b[l]=Array.isArray(v&&v[l])?v[l].filter(x=>x&&typeof x==="object"&&x.id!=null):[];
  const d=defCfg();for(const k in d)b.cfg[k]={...d[k],...((v&&v.cfg&&v.cfg[k])||{})};b.savedAt=+(v&&v.savedAt)||0;b.backupAt=+(v&&v.backupAt)||0;return b};
export function load(){let v=null;try{db.demo=localStorage.getItem("miyPlanner.mode")==="demo";v=JSON.parse(localStorage.getItem(db.demo?DEMO:KEY)||"null")}catch(e){}db.S=fill(v)}
export function setDemo(on,data){db.demo=!!on;try{on?localStorage.setItem("miyPlanner.mode","demo"):localStorage.removeItem("miyPlanner.mode");if(!on)localStorage.removeItem(DEMO)}catch(e){}
  if(on){db.S=fill(data);for(const f of before)f();persist()}else load()}
export function persist(){try{localStorage.setItem(db.demo?DEMO:KEY,JSON.stringify(db.S));db.bad=false;return true}catch(e){db.bad=true;return false}}
/* run before every save (couple.js) */
export const before=[],loaded=[];
export function save(quiet){for(const f of before)f();db.S.savedAt=Math.max(Date.now(),db.S.savedAt+1);persist();if(!quiet)for(const f of db.subs)f()}
/* another tab or window saved something newer */
export function takeOther(){try{const v=JSON.parse(localStorage.getItem(db.demo?DEMO:KEY)||"null");if(v&&v.savedAt>db.S.savedAt){db.S=fill(v);return true}}catch(e){}return false}
export const get=(l,id)=>db.S[l].find(x=>x.id===id);
export function put(l,row){if(!row.id)row.id=nid();const a=db.S[l],i=a.findIndex(x=>x.id===row.id);if(i>=0)a[i]=row;else a.push(row);return row}
export function del(l,id){const a=db.S[l],i=a.findIndex(x=>x.id===id);return i>=0?a.splice(i,1)[0]:null}
/* removing something takes the rows that only make sense with it; returns a function that puts all of it back */
export function drop(l,id){const back=[],S=db.S;const take=(k,f)=>{for(const x of S[k].filter(f)){del(k,x.id);back.push([k,x])}};
  take(l,x=>x.id===id);
  if(l==="goals")take("glogs",x=>x.goal===id);if(l==="books")take("reads",x=>x.book===id);if(l==="trips")take("titems",x=>x.trip===id);if(l==="inv")take("invtx",x=>x.inv===id);if(l==="habits")take("hlogs",x=>x.h===id);
  /* what someone owes for a payment goes with it, unless some of it has been paid back */
  if(l==="tx")take("loans",x=>x.tx===id&&!S.tx.some(t=>t.loan===x.id));
  save();return ()=>{for(const [k,x] of back)put(k,x);save()}}
export function setCfg(k,patch){db.S.cfg[k]={...db.S.cfg[k],...patch};save()}
/* without the link to Google Calendar: it opens the calendar for anyone who has it */
export function exportJson(){return JSON.stringify({app:"miy-planner",v:1,at:new Date().toISOString(),data:{...db.S,cfg:{...db.S.cfg,gcal:undefined}}})}
export function importJson(text){const v=JSON.parse(text);if(!v||v.app!=="miy-planner"||!v.data)throw new Error("This file is not a Nusa Planner backup");const was=db.S;db.S=fill(v.data);for(const f of loaded)f(was);save()}
/* how a backup differs from what is here: rows only in the backup, rows only here, rows that differ */
export function compare(text){const v=JSON.parse(text);if(!v||v.app!=="miy-planner"||!v.data)throw new Error("This file is not a Nusa Planner backup");const d=fill(v.data),miss=[];let neu=0,dif=0;for(const l of LISTS){const A=new Map(db.S[l].map(x=>[x.id,x])),B=new Set(d[l].map(x=>x.id));for(const x of d[l]){const o=A.get(x.id);if(!o)miss.push([l,x]);else if(canon(o)!==canon(x))dif++}for(const k of A.keys())if(!B.has(k))neu++}return {miss,neu,dif}}
export function addMissing(miss){for(const [l,x] of miss)if(!get(l,x.id))put(l,x);save()}
export const isEmpty=()=>LISTS.every(l=>!db.S[l].length);
/* ---- files (receipts) stay on this device, in IndexedDB. A record holds the key of the first page in receipt and of further pages in more ---- */
export const papers=x=>[x.receipt,...(x.more||[])].filter(Boolean);
let idb;const open=()=>idb||(idb=new Promise((ok,no)=>{const q=indexedDB.open("miyPlanner",1);q.onupgradeneeded=()=>q.result.createObjectStore("files");q.onsuccess=()=>{const d=q.result;d.onclose=()=>{idb=null};d.onversionchange=()=>{d.close();idb=null};ok(d)};q.onerror=()=>{idb=null;no(q.error)}}));
/* a phone can drop the connection while another app is in front, such as the photo picker: open it again once */
const run=async(mode,f)=>{let d=await open();try{d.transaction("files")}catch(e){idb=null;d=await open()}return new Promise((ok,no)=>{const t=d.transaction("files",mode),q=f(t.objectStore("files"));t.oncomplete=()=>ok(q&&q.result);t.onerror=t.onabort=()=>no(t.error)})};
export const fileGet=k=>run("readonly",s=>s.get(k)).catch(()=>null);
export const filePut=(k,v)=>run("readwrite",s=>s.put(v,k));
export const fileDel=k=>run("readwrite",s=>s.delete(k)).catch(()=>{});
const keys=()=>run("readonly",s=>s.getAllKeys()).catch(()=>[]);
export const fileKeys=()=>keys().then(a=>a.filter(k=>!String(k).startsWith("snap-")));
/* ---- a copy of everything, once a day, kept on this device for two weeks ---- */
export const snapKeys=()=>keys().then(a=>a.filter(k=>String(k).startsWith("snap-")).sort().reverse());
export async function snapshot(day){if(db.demo||isEmpty())return;const ks=await snapKeys(),k="snap-"+day;if(ks.includes(k))return;try{await filePut(k,{json:exportJson(),n:LISTS.reduce((a,l)=>a+db.S[l].length,0)});for(const o of ks.slice(13))await fileDel(o)}catch(e){}}
/* one more copy just before something big is deleted, with the time in its name */
export async function copyNow(day,time){try{await filePut(`snap-${day}~${time}`,{json:exportJson()});for(const o of (await snapKeys()).slice(14))await fileDel(o);return true}catch(e){return false}}
export {canon};
