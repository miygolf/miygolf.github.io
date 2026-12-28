/* Couple Sharing, the part without a screen: what is shared, with whom, and how a shared record looks on each side.
   A shared record sits in the same list as the private ones and carries sh (the couple) and own (who shared it), so every screen shows it.
   sync.js keeps the two apart: records with sh go to planner_shared (supabase_couple.sql), all others to the person's own rows.
   Payments (tx) always stay private. One that counts for the family leaves a short copy in the list fam, which only the payer can change. */
import {canon,CODES,sum} from "./util.js";
import {db,get,put,del,before,loaded,defCfg} from "./store.js";
/* what the server said last, kept for offline use; meta and last are for sync, as in Y */
export const C={id:"",uid:"",name:"",sp:{id:"",name:""},since:"",on:false,invite:null,off:false,at:0,meta:{},last:""};
export const SH=["events","tasks","shop","trips","titems","goals","glogs","bills","savs","fbuds","fam"];
/* what can be switched on under "New things I add": key, name */
export const AUTO=[["events","Calendar"],["tasks","Tasks"],["shop","Shopping"],["trips","Trips"],["goals","Goals"],["bills","Bills"],["savs","Savings goals"],["spend","Spending I type in"]];
const KEY="miyPlannerCouple",DEMO={id:"demo",uid:"me",name:"Me",sp:{id:"sp",name:"Wife"},since:"",on:true};
export function loadC(){try{const v=JSON.parse(localStorage.getItem(KEY)||"null");if(v)Object.assign(C,v,{at:0})}catch(e){}}
export function saveC(){if(db.bad)return;try{localStorage.setItem(KEY,JSON.stringify(C))}catch(e){}}
const empty=()=>({id:"",name:"",sp:{id:"",name:""},since:"",meta:{},last:""});
export function dropC(uid){Object.assign(C,empty(),{uid,on:false,invite:null,off:false,at:0});saveC()}
/* the couple, or null. info().on is false when neither of the two has Pro any more: then nothing new is sent. */
export const info=()=>db.demo?DEMO:C.id?C:null;
export const isSh=x=>!!(x&&x.sh&&info()&&x.sh===info().id);
const cfg=()=>({...defCfg().couple,...(db.S.cfg.couple||{})});
export const auto=l=>!!(info()&&info().on&&(cfg().auto||{})[l]);
export const byMe=x=>!info()||!x.own||x.own===info().uid;
export const nameOf=uid=>{const i=info();return !i?"":uid===i.uid?"Me":i.sp.name};
/* share a record, or stop sharing it */
export function mark(x,on,l){const i=info(),{sh,own,...r}=x;if(!on||!i){delete r.pay;delete r.mine;return r}return {...r,...(l==="bills"&&!r.pay?{pay:i.uid}:{}),sh:i.id,own:own||i.uid}}
/* for records made without a form */
export const fresh=(l,x)=>auto(l)?mark(x,true,l):x;
/* a payment typed in counts for the family by itself, if that is switched on */
export const famNew=()=>auto("spend")?{fam:info().id}:{};
/* a shared bill is paid by one of the two; only that one plans for it */
export const iPay=b=>!isSh(b)||!b.pay||b.pay===info().uid;
/* what the other one paid: a shared bill in a month, or into a shared savings goal */
export const theirPay=(bill,k)=>info()&&db.S.fam.find(f=>f.bill===bill&&f.for===k&&!byMe(f))||null;
export const theirSaved=(sav,to)=>info()?sum(db.S.fam.filter(f=>f.kind==="save"&&f.sav===sav&&!byMe(f)&&(!to||f.date<=to)),f=>f.amt):0;
/* ---- the other person in the People list ---- */
export function spouseId(){const i=info();if(!i)return "";if(db.demo)return "p2";const w=cfg().who;if(w&&get("people",w))return w;
  const P=db.S.people;if(!P.length)put("people",{id:"me",name:"Me",color:CODES[0]});
  const o=P.find(p=>p.id!=="me"&&p.name.trim().toLowerCase()===i.sp.name.toLowerCase())||put("people",{id:"sp-"+i.sp.id.slice(0,8),name:i.sp.name,color:CODES[P.length%6]});
  db.S.cfg.couple={...cfg(),who:o.id};return o.id}
/* "me" is a different person on each side, and so are the ids of the People list: on the way they are written as @account or ~name */
const WHO=["events","tasks","trips","bills"];
const each=(l,x,f)=>{if(!WHO.includes(l)||!x)return x;if(Array.isArray(x.who))return {...x,who:x.who.map(f)};return x.who?{...x,who:f(x.who)}:x};
export function out(l,x){const {sh,...d}=x;const s=spouseId();
  /* some parts of a shared record are each person's own: the account a bill is paid from, and which goal is the main one */
  const own={...(l==="bills"&&d.acc?{acc:d.acc}:{}),...(l==="goals"&&d.main?{main:true}:{})},mine={...(d.mine||{})};delete mine[C.uid];if(Object.keys(own).length)mine[C.uid]=own;delete d.acc;delete d.main;delete d.mine;if(Object.keys(mine).length)d.mine=mine;
  return each(l,d,w=>w==="me"?"@"+C.uid:w===s?"@"+C.sp.id:/^[@~]/.test(w)?w:get("people",w)?"~"+get("people",w).name:w)}
export const here=(l,x)=>each(l,x,w=>{if(w[0]==="@")return w.slice(1)===C.uid?"me":C.id?spouseId():cfg().who||w;if(w[0]!=="~")return w;
  const n=w.slice(1),P=db.S.people,p=P.find(p=>p.name.trim().toLowerCase()===n.trim().toLowerCase());if(p)return p.id;
  const id="pn-"+n.trim().toLowerCase().replace(/[^\p{L}\d]+/gu,"-");return (get("people",id)||put("people",{id,name:n,color:CODES[P.length%6]})).id});
export function come(l,x){const d=here(l,{...x,sh:C.id});return d.mine&&d.mine[C.uid]?{...d,...d.mine[C.uid]}:d}
/* ---- keeping things in order before every save and sync ---- */
const famRow=x=>{const o={id:x.id,date:x.date,amt:+x.amt,kind:x.kind,desc:x.desc||""};for(const k of ["cat","bill","for","sav"])if(x[k])o[k]=x[k];return o};
let goneTx=()=>false;export const onGone=f=>{goneTx=f};
export function tidy(){const S=db.S;let i=info(),id=i?i.id:"";
  /* another tab may know more about the couple than this one */
  if(!db.demo&&SH.some(l=>S[l].some(x=>x.sh&&x.sh!==id))){loadC();i=info();id=i?i.id:""}
  /* marks of a couple that is over, or from a backup of before */
  for(const l of SH)for(const x of S[l].slice())if(x.sh&&x.sh!==id)l==="fam"?del(l,x.id):put(l,mark(x,false,l));
  if(!i)return;
  /* the parts of a trip or goal go with it */
  for(const [l,p,k] of [["titems","trips","trip"],["glogs","goals","goal"]])for(const x of S[l].slice()){const o=get(p,x[k]);if(o&&!!o.sh!==!!x.sh)put(l,o.sh?{...x,sh:o.sh,own:o.own}:mark(x,false,l))}
  if(!i.on)return;
  /* my payments that count for the family */
  const mine=new Map(S.fam.filter(byMe).map(f=>[f.id,f]));
  for(const x of S.tx){const f=mine.get(x.id),b=x.bill&&get("bills",x.bill),v=x.sav&&get("savs",x.sav),yes=x.st!=="plan"&&(x.kind==="exp"?x.fam===id||(b?!!b.sh:!!(f&&x.bill)):x.kind==="save"&&(v?!!v.sh:!!f));mine.delete(x.id);
    if(yes){const n={...famRow(x),sh:i.id,own:i.uid};if(!f||canon(f)!==canon(n))put("fam",n)}else if(f)del("fam",x.id)}
  /* only when the payment is known to be deleted: on a second phone it may simply not have arrived yet */
  for(const k of mine.keys())if(db.demo||goneTx(k))del("fam",k)}
before.push(tidy);
/* a backup is one person's: bringing it back leaves what is shared now as it is */
loaded.push(was=>{if(!info())return;for(const l of SH){const now=was[l].filter(isSh),ids=new Set(now.map(x=>x.id));db.S[l]=[...db.S[l].filter(x=>!ids.has(x.id)),...now]}});
/* the couple is over: what was in step is taken off here and comes back from the server as an own copy; what was changed here since stays */
export function end(meta){for(const l of SH)for(const x of db.S[l].slice()){if(x.sh!==C.id)continue;const m=C.meta[l+"/"+x.id];if(m&&!m.d){del(l,x.id);delete meta[l+"/"+x.id]}}
  Object.assign(C,empty());tidy()}
/* ---- the family's month ---- */
export function famBudget(k){const b=db.S.fbuds.filter(isSh).filter(b=>b.id<=k).sort((a,z)=>a.id<z.id?1:-1)[0];return b?b.cats||{}:{}}
export function famMonth(k){const xs=db.S.fam.filter(f=>f.kind==="exp"&&isSh(f)&&f.date.slice(0,7)===k),B=famBudget(k),cats={};for(const c in B)cats[c]={budget:+B[c],used:0,plan:0};
  for(const f of xs)(cats[f.cat||"Other"]||(cats[f.cat||"Other"]={budget:0,used:0,plan:0})).used+=+f.amt;
  for(const c in cats)cats[c].used=Math.round(cats[c].used*100)/100;const mine=sum(xs.filter(byMe),f=>f.amt),spent=sum(xs,f=>f.amt),budget=sum(Object.values(cats),c=>c.budget);
  return {xs,cats,spent,mine,theirs:Math.round((spent-mine)*100)/100,budget}}
