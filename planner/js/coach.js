/* reads (never changes) the MIY coach portal: lessons for the calendar and coaching money.
   The sums follow portal/index.html: package money counts only as sessions are coached, up to what was paid. */
import {r2,ymEnd,ymAdd,today,by} from "./util.js";
export const COLS=["portal_students","portal_packs","portal_lessons","pt2_exps","pt2_draws","portal_cfg"];
export const C={students:{},packs:[],lessons:[],exps:[],draws:[],share:70,at:0,src:""};
const KEY="miyPlanner.coach";
const adopt=(v,src,at)=>{C.students=Object.fromEntries((v.students||[]).map(s=>[s.id,s.name]));C.packs=v.packs||[];C.lessons=v.lessons||[];C.exps=v.exps||[];C.draws=v.draws||[];const s=Number(v.biz&&v.biz.share);C.share=v.biz&&v.biz.share!==""&&s>=0&&s<=100&&v.biz.share!=null?s:70;C.src=src;C.at=at||Date.now();lp=null};
let lp=null;
export function clearCoach(){adopt({},"",0);C.at=0;C.src=""}
/* portal used in this same browser: read its own copy */
export function fromDevice(){try{const v=JSON.parse(localStorage.getItem("miyPortal2")||"null");if(v&&(v.lessons||[]).length){adopt(v,"device",v.savedAt);return true}}catch(e){}return false}
/* rows that came over sync are kept here, without phone numbers or notes */
/* v: a store made before own pay was known is read from the start once more */
export function loadCloud(){const none={v:2,last:"",rows:{}};try{const s=JSON.parse(localStorage.getItem(KEY)||"null");return s?{...s,...(s.v===2?{}:{v:2,last:""})}:none}catch(e){return none}}
export function dropCloud(){localStorage.removeItem(KEY)}
const pick=(o,ks)=>Object.fromEntries(ks.filter(k=>o[k]!=null).map(k=>[k,o[k]]));
const KEEP={portal_students:["id","name"],portal_packs:["id","studentId","name","size","price","date","pays","refs","adj","end","void"],portal_lessons:["id","studentId","date","time","mins","units","status","packId","itemName","fee","paidOn","venue","void","trial","grp"],pt2_exps:["id","date","amt","cat","note"],pt2_draws:["id","date","amt","acct","note"],portal_cfg:["share"]};
export function takeRows(store,rows){for(const r of rows){if(!KEEP[r.col]||(r.col==="portal_cfg"&&r.id!=="biz"))continue;const k=r.col+"/"+r.id;if(r.deleted)delete store.rows[k];else if(r.data)store.rows[k]=pick(r.data,KEEP[r.col])}return store}
export function useCloud(store){const g=c=>Object.keys(store.rows).filter(k=>k.startsWith(c+"/")).map(k=>store.rows[k]);
  adopt({students:g("portal_students"),packs:g("portal_packs"),lessons:g("portal_lessons"),exps:g("pt2_exps"),draws:g("pt2_draws"),biz:store.rows["portal_cfg/biz"]||{}},"cloud",store.at)}
export function keepCloud(store){store.at=Date.now();try{localStorage.setItem(KEY,JSON.stringify(store))}catch(e){}}
/* ---- lessons ---- */
const coached=l=>l.status==="done"||l.status==="noshow";
export const nameOf=l=>C.students[l.studentId]||"Student";
export function lessonsOn(d){const m=new Map();for(const l of C.lessons){if(l.date!==d||l.void||l.status==="cancelled")continue;const k=l.grp?l.grp+"|"+(l.time||""):l.id;const x=m.get(k);if(x)x.names.push(nameOf(l));else m.set(k,{id:l.id,date:d,time:l.time||"",mins:+l.mins||60,venue:l.venue||"",status:l.status,names:[nameOf(l)]})}
  return [...m.values()].sort(by("time"))}
/* ---- money ---- */
const units=l=>Math.max(Number(l.units)||1,.5);
const sumP=(xs,d)=>(xs||[]).reduce((a,x)=>a+(!d||x.date<=d?+x.amt||0:0),0);
const per=p=>p&&+p.size?(+p.price||0)/(+p.size):0;
const ofPack=id=>{if(!lp){lp=new Map();for(const l of C.lessons)if(l.packId){const a=lp.get(l.packId);a?a.push(l):lp.set(l.packId,[l])}}return lp.get(id)||[]};
const used=(p,d)=>p.end&&d>=p.end.date?+p.end.price||0:ofPack(p.id).filter(l=>coached(l)&&l.date<=d).reduce((a,l)=>a+per(p)*units(l),0);
const packUse=(p,d)=>Math.min(used(p,d),sumP(p.pays,d)-sumP(p.refs,d));
const usableOn=l=>l.paidOn>l.date?l.paidOn:l.date;
/* usable = as shown in the portal; received = what students paid; value = lessons taught (for the tax estimate) */
export function coachMonth(k){const e=ymEnd(k),p0=ymEnd(ymAdd(k,-1)),inK=s=>!!s&&s.slice(0,7)===k;
  const single=C.lessons.filter(l=>!l.packId&&l.paidOn&&coached(l)&&!l.void&&inK(usableOn(l))).reduce((a,l)=>a+(+l.fee||0),0);
  const pack=C.packs.reduce((a,p)=>a+packUse(p,e)-packUse(p,p0),0);
  const received=C.packs.reduce((a,p)=>a+(p.pays||[]).filter(x=>inK(x.date)).reduce((b,x)=>b+(+x.amt||0),0)-(p.refs||[]).filter(x=>inK(x.date)).reduce((b,x)=>b+(+x.amt||0),0),0)+C.lessons.filter(l=>!l.packId&&inK(l.paidOn)&&(l.status!=="cancelled"||l.keepPay)&&!l.void).reduce((a,l)=>a+(+l.fee||0),0);
  const value=C.lessons.filter(l=>inK(l.date)&&coached(l)&&!l.void).reduce((a,l)=>a+(l.packId?per(C.packs.find(p=>p.id===l.packId))*units(l):+l.fee||0),0);
  return {usable:r2(r2(single*C.share/100)+r2(r2(pack)*C.share/100)),received:r2(received),value:r2(value),exp:r2(C.exps.filter(x=>inK(x.date)).reduce((a,x)=>a+(+x.amt||0),0)),lessons:C.lessons.filter(l=>inK(l.date)&&coached(l)&&!l.void).length}}
export const hasCoach=()=>C.lessons.length>0;
