import {isCost} from "./rules.js";
/* what the planner works out by itself: cash ahead, net worth, streaks, things to notice, zakat */
import {today,addDays,ym,ymAdd,ymEnd,r2,sum,diff,by,rm,dm,mondayOf,parse,pct} from "./util.js";
import {db,get,put,save} from "./store.js";
import * as M from "./money.js";
import {isZakat} from "./rules.js";
import {coachMonth} from "./coach.js";
import {dayItems,hidden} from "./calendar.js";
import {iPay} from "./couple.js";
/* ---- cash in the coming weeks ---- */
export function averages(){const t=today(),from=addDays(t,-60),X=db.S.tx.filter(x=>x.kind==="exp"&&x.st!=="plan"&&!x.bill&&x.date>from&&x.date<=t),first=db.S.tx.filter(x=>x.kind==="exp"&&x.st!=="plan").map(x=>x.date).sort()[0],n=first?Math.min(60,diff(first,t)+1):0;
  /* one-off big payments would distort a daily figure, so the largest 5% are left out */
  const v=X.map(x=>+x.amt).sort((a,b)=>a-b),cut=v.length>20?v.slice(0,Math.floor(v.length*.95)):v;const ks=[1,2,3].map(i=>ymAdd(t.slice(0,7),-i)),cs=ks.map(M.coachIn).filter(x=>x>0);
  return {day:n>=14?r2(sum(cut,x=>x)/n):0,known:n>=14,coach:cs.length?r2(sum(cs,x=>x)/cs.length):0}}
export function forecast(n=60,o={}){const t=today(),a=averages(),S=db.S,start=sum(S.accts.filter(x=>!x.closed&&x.type!=="savings"),M.balance),ev=[],add=(d,title,amt,kind)=>ev.push({date:d<t?t:d,title,amt:r2(amt),kind,late:d<t}),end=addDays(t,n);
  for(let k=ymAdd(t.slice(0,7),-1);k<=end.slice(0,7);k=ymAdd(k,1)){const old=k<t.slice(0,7);for(const x of M.billsOf(k))if(!x.paid&&iPay(x.b)&&x.due<=end)add(x.due,x.b.name,-x.amt,"bill");for(const x of M.incomesOf(k))if(!x.paid&&x.due<=end&&!(old))add(x.due,x.b.name,x.amt,"inc");}
  /* a loan's future payments stop once it is paid off */
  for(const l of S.loans.filter(l=>!l.lent&&+l.monthly>0)){let left=M.loanLeft(l);for(let k=ymAdd(t.slice(0,7),-1);k<=end.slice(0,7)&&left>0;k=ymAdd(k,1)){const x=M.loansOf(k).find(q=>q.l.id===l.id);if(!x||!x.left||x.due>end)continue;const p=Math.min(left,k>t.slice(0,7)?+l.monthly:x.left);left=r2(left-p);add(x.due,l.name,-p,"loan")}}
  for(const x of S.tx)if(x.st==="plan"&&x.date<=end&&x.date>=addDays(t,-31))add(x.date,x.desc||x.cat||"Planned",x.kind==="inc"?+x.amt:-x.amt,x.kind==="inc"?"inc":"plan");
  ev.sort((p,q)=>p.date.localeCompare(q.date)||q.amt-p.amt);const days=[];let b=start,i=0;const sp=o.spend===false?0:a.day,co=o.coach===false?0:a.coach*12/365;
  for(let j=0;j<=n;j++){const d=addDays(t,j);while(i<ev.length&&ev[i].date===d){b=r2(b+ev[i].amt);ev[i].after=b;i++}if(j)b=r2(b-sp+co);days.push([d,b])}
  const low=days.reduce((p,q)=>q[1]<p[1]?q:p,days[0]);return {start,days,events:ev,low,end:days[n][1],avg:a}}
/* ---- net worth ---- */
export function netNow(){const S=db.S,cash=M.totalCash(),inv=sum(S.inv,i=>M.invSum(i).val),lent=sum(S.loans.filter(l=>l.lent),M.loanLeft),things=sum((S.things||[]).filter(x=>x.count),x=>x.value||x.price),debt=sum(S.loans.filter(l=>!l.lent),M.loanLeft);return {cash,inv,lent,things,debt,net:r2(cash+inv+lent+things-debt)}}
/* one row a month, kept up to date while the month runs */
export function snapNet(){const S=db.S;if(db.demo||!(S.accts.length||S.inv.length||S.loans.length))return;const k=today().slice(0,7),n={id:k,...netNow()},o=get("nets",k);if(o&&JSON.stringify(o)===JSON.stringify(n))return;put("nets",n);save(true)}
/* ---- habits ---- */
export const dueOn=(h,d)=>d>=h.start&&(!h.off||d<=h.off)&&(h.per==="week"||(h.days&&h.days.length?h.days:["0","1","2","3","4","5","6"]).includes(String(parse(d).getDay())));
export const doneOn=(h,d)=>!!get("hlogs",h.id+"_"+d);
export function streak(h){const t=today(),L=new Set(db.S.hlogs.filter(x=>x.h===h.id).map(x=>x.date));let n=0,best=0,run=0;if(!L.size)return {n:0,best:0,unit:h.per==="week"?"weeks":"days"};
  const first=[...L].sort()[0]<h.start?[...L].sort()[0]:h.start;
  if(h.per==="week"){const need=+h.n||3;for(let w=mondayOf(first);w<=t;w=addDays(w,7)){let c=0;for(let i=0;i<7;i++)if(L.has(addDays(w,i)))c++;const cur=addDays(w,6)>=t;if(c>=need)run++;else if(!cur)run=0;best=Math.max(best,run)}n=run;return {n,best,unit:n===1?"week":"weeks"}}
  for(let d=first;d<=t;d=addDays(d,1)){if(L.has(d))run++;else if(dueOn(h,d)&&d<t)run=0;best=Math.max(best,run)}return {n:run,best,unit:run===1?"day":"days"}}
export function rate(h,from,to){let a=0,b=0;const t=today();for(let d=from<h.start?h.start:from;d<=to&&d<=t;d=addDays(d,1)){if(doneOn(h,d))a++;if(dueOn(h,d))b++}if(h.per==="week")b=Math.max(1,Math.round(b/7*(+h.n||3)));return {a,b,p:b?Math.min(100,a/b*100):0}}
/* ---- two things at the same time. Two events that are both in Google are left alone: they were planned there ---- */
const mins=t=>+t.slice(0,2)*60+ +t.slice(3);
export function span(x){const S=db.S;let a=x.time?mins(x.time):null;if(a==null)return null;let n=60;if(x.t==="events"){const e=get("events",x.id);if(e&&e.end){n=mins(e.end)-a;if(n<=0)n+=1440}}else if(x.t==="gcal")n=Math.max(15,mins(x.end)-a);else if(x.t==="lesson")n=x.mins||60;else if(x.t==="workouts"){const w=get("workouts",x.id);n=+(w&&w.mins)||45}return [a,a+n]}
export function clashes(d){const xs=dayItems(d,{noReads:true}).filter(x=>x.time&&!x.done&&(x.t==="lesson"||(x.t==="gcal"&&!x.free)||(x.t==="events"&&x.cls!=="work"&&["","me"].includes((get("events",x.id)||{}).who||"")))).map(x=>[x,span(x)]),out=[];for(let i=0;i<xs.length;i++)for(let j=i+1;j<xs.length;j++)if(!(xs[i][0].t==="gcal"&&xs[j][0].t==="gcal")&&xs[i][1][0]<xs[j][1][1]&&xs[j][1][0]<xs[i][1][1])out.push([xs[i][0],xs[j][0]]);return out}
/* ---- things that run out: road tax, warranty, passport ---- */
export const renewals=(n=30)=>{const t=today();return db.S.things.filter(x=>x.ends&&!x.gone&&diff(t,x.ends)<=(+x.warn||n)&&diff(t,x.ends)>-90).sort(by("ends"))};
/* ---- worth knowing now, most urgent first ---- */
export function notices(){const S=db.S,t=today(),k=t.slice(0,7),out=[],N=(p,text,go,x)=>out.push({p,text,go,x}),m=M.month(k),dn=+t.slice(8),dl=+ymEnd(k).slice(8);
  for(let i=0;i<7;i++){const d=addDays(t,i);for(const [a,b] of clashes(d))N(1,`${a.title} and ${b.title} are at the same time on ${i===0?"today":dm(d)}`.replace("on today","today"),"goDay",d)}
  for(const x of hidden("things")?[]:renewals())N(x.ends<t?0:2,x.ends<t?`${x.name}${x.what?`, ${x.what.toLowerCase()}`:""}: ended ${dm(x.ends)}`:`${x.name}${x.what?`, ${x.what.toLowerCase()}`:""}: ends ${dm(x.ends)}`,"go","#/family/things");
  if(S.accts.some(a=>a.type!=="savings"&&!a.closed)){const f=forecast(30,S.cfg.app.fc||{});if(f.low[1]<0&&f.start>=0)N(1,`Your accounts could run short from ${dm((f.days.find(d=>d[1]<0)||f.low)[0])}`,"go","#/money/finance/ahead")}
  if(m.budget){const over=Object.entries(m.cats).filter(([,c])=>c.budget&&c.used>c.budget).sort((a,b)=>(b[1].used-b[1].budget)-(a[1].used-a[1].budget));if(over.length)N(3,`${over[0][0]} is ${rm(over[0][1].used-over[0][1].budget)} over budget${over.length>1?`, and ${over.length-1} more`:""}`,"go","#/money/finance/overview");else if(dn>7&&dn<dl-2&&m.used/m.budget>dn/dl+.15)N(3,`${Math.round(m.used/m.budget*100)}% of the budget is used, ${dl-dn} days to go`,"go","#/money/finance/overview")}
  if(!hidden("habits"))for(const h of S.habits.filter(h=>!h.off)){const s=streak(h);if(s.n>=5&&h.per!=="week"&&dueOn(h,t)&&!doneOn(h,t))N(4,`${h.name}: keep your ${s.n}-day streak going today`,"go","#/life/habits")}
  const g=S.goals.find(g=>g.main&&g.from<=t&&g.by>=t);if(g&&!g.src){const L=S.glogs.filter(x=>x.goal===g.id).map(x=>x.date).sort().pop()||g.from;if(diff(L,t)>=30)N(4,`No result logged for your main goal since ${dm(L)}`,"glog",g.id)}
  if(!hidden("tax")){const w=S.tx.filter(x=>x.relief&&x.relief.c&&!x.relief.ok&&!x.relief.no&&x.kind==="exp"&&!isCost(x)&&x.date.slice(0,4)===t.slice(0,4)).length;if(w)N(5,`${w} ${w===1?"payment":"payments"} may count as tax relief`,"go","#/money/tax")}
  const bk=S.backupAt?(Date.now()-S.backupAt)/864e5:0;if(!db.demo&&S.tx.length+S.events.length>40&&(!S.backupAt||bk>60))N(6,S.backupAt?"Last backup file: over 2 months ago":"No backup file saved yet","go","#/settings");
  return out.sort((a,b)=>a.p-b.p)}
/* ---- zakat ---- */
export const NISAB={v:38748,y:2026,note:"Selangor, July to December 2026"};
export function zakatYear(y){const Z=db.S.cfg.zakat||{},o=(Z.y||{})[y]||{},t=today(),nis=+o.nisab||+Z.nisab||NISAB.v,cy=+t.slice(0,4),end=y+"-12-31",ks=Array.from({length:12},(_,i)=>ym(y,i)).filter(k=>k<=t.slice(0,7)),auto=r2(sum(ks,k=>M.month(k).income)),inc=o.inc!==undefined&&o.inc!==""?+o.inc:auto,ded=Z.method==="net"?+o.ded||0:0,base=Math.max(0,r2(inc-ded)),liq=db.S.accts.filter(a=>!a.closed&&a.type!=="card"),/* last year: what was there on 31 December; an account opened in the planner later has no known balance then */known=+y<cy?db.S.accts.filter(a=>a.type!=="card"&&(a.on||"0000")<=end):liq,ownCash=o.cash!==undefined&&o.cash!=="",cash=ownCash?+o.cash:+y>cy?0:r2(sum(known,a=>Math.max(0,M.balance(a,+y<cy?end:"")))),other=+o.other||0,hold=r2(cash+other),paid=sum(db.S.tx.filter(x=>x.kind==="exp"&&x.relief&&x.relief.c==="zakat"&&!x.relief.no&&x.st!=="plan"&&x.date.slice(0,4)===String(y)),x=>x.amt)+(+((db.S.cfg.tax.y||{})[y]||{}).zakat||0);
  const zi=base>=nis?r2(base*.025):0,zs=hold>=nis?r2(hold*.025):0;return {y,nis,auto,inc,ded,base,cash,other,hold,zi,zs,due:r2(zi+zs),paid,left:Math.max(0,r2(zi+zs-paid)),ownNis:!!(+o.nisab||+Z.nisab),at:ownCash?"own":+y>cy?"next":+y===cy?"now":known.length?"end":"none",miss:+y<cy&&!ownCash?liq.filter(a=>!known.includes(a)).length:0,own:o,method:Z.method||"gross"}}
/* payments with zakat in their name that are not counted as zakat yet */
export const zakatLoose=y=>db.S.tx.filter(x=>x.kind==="exp"&&x.st!=="plan"&&x.date.slice(0,4)===String(y)&&isZakat(x.desc)&&!(x.relief&&(x.relief.c==="zakat"||x.relief.no)));
/* ---- everything in a week, month or year ---- */
export function review(a,b){const S=db.S,t=today(),inR=d=>d>=a&&d<=b,T=S.tx.filter(x=>x.st!=="plan"&&inR(x.date)),exp=T.filter(x=>x.kind==="exp"||x.kind==="loan"),cats={};for(const x of exp)cats[x.kind==="loan"?M.LOANCAT:x.cat||"Other"]=r2((cats[x.kind==="loan"?M.LOANCAT:x.cat||"Other"]||0)+ +x.amt);
  const cost=M.costsIn(a,b).filter(x=>!x.twin);if(cost.length)cats[M.COSTCAT]=r2((cats[M.COSTCAT]||0)+sum(cost,x=>x.amt));
  const full=a.slice(8)==="01"&&b===ymEnd(b.slice(0,7));let coach=0;if(full)for(let k=a.slice(0,7);k<=b.slice(0,7);k=ymAdd(k,1))coach+=M.coachIn(k);
  const w=S.workouts.filter(x=>x.done&&inR(x.date)),five=["fajr","dhuhr","asr","maghrib","isha"];let pr=0,on=0,pd=0;for(const s of S.salah)if(inR(s.id)&&five.some(k=>s[k])){pd++;for(const k of five){if(s[k]==="on"||s[k]==="late")pr++;if(s[k]==="on")on++}}
  let les=0;for(let d=a;d<=b&&d<=t;d=addDays(d,1))les+=dayItems(d,{noReads:true}).filter(x=>x.t==="lesson"&&x.done).length;const H=S.habits.filter(h=>h.start<=b&&(!h.off||h.off>=a)).map(h=>({h,...rate(h,a,b)})),ha=sum(H,x=>Math.min(x.a,x.b)),hb=sum(H,x=>x.b);
  return {income:r2(sum(T.filter(M.isInc),x=>x.amt)+coach),coach:r2(coach),full,spent:sum([...exp,...cost],x=>x.amt),saved:sum(T.filter(x=>x.kind==="save"),x=>x.amt),cats:Object.entries(cats).sort((x,y)=>y[1]-x[1]),tasks:S.tasks.filter(x=>x.done&&x.doneOn&&inR(x.doneOn)).length,workouts:w.length,mins:sum(w,x=>x.mins),km:sum(w,x=>x.km),golf:w.filter(x=>/^Golf/.test(x.type)).length,lessons:les,prayed:pr,onTime:on,prayerDays:pd,quran:sum(S.quran.filter(q=>inR(q.date)),q=>q.pages),pages:sum(S.reads.filter(q=>inR(q.date)),q=>q.pages),books:S.books.filter(x=>x.status==="done"&&x.done&&inR(x.done)).length,habits:H,habitP:hb?Math.round(ha/hb*100):null}}
