/* yearly goal: a straight line from the first number to the target, and what was really logged */
import {by,diff,r2,pct,rm,ymEnd,ymAdd,today,dm,dmy} from "./util.js";
import {db,get} from "./store.js";
import * as M from "./money.js";
import {theirSaved} from "./couple.js";
/* the main goal of a year: the one that ends in it, else a longer one that runs through it (the one ending soonest) */
export const mainGoal=y=>{const k=String(y),g=db.S.goals.filter(x=>x.main&&String(x.from).slice(0,4)<=k&&String(x.by).slice(0,4)>=k).sort(by("by"));return g.find(x=>String(x.by).slice(0,4)===k)||g[0]||null};
/* a goal over more than one calendar year needs years with its dates */
export const long=g=>String(g.from).slice(0,4)!==String(g.by).slice(0,4);
export const gday=(g,d)=>long(g)?dmy(d):dm(d);
/* "Save 100k by Dec 2029" that ends in 2027: the later year in the name, or "" */
export const nameYear=g=>{const n=Math.max(0,...(String(g.title).match(/\b20\d\d\b/g)||[]).map(Number));return n>+String(g.by).slice(0,4)?String(n):""};
/* goals that count by themselves, from what is already in the planner */
export const SRC=[["","I log it myself"],["sav","A savings goal"],["income","Income received (RM)"],["coach","Coaching income (RM)"],["saved","Money saved (RM)"],["rounds","Golf rounds"],["golf","Golf practice (hours)"],["workouts","Workouts done"],["km","Distance (km)"],["books","Books finished"],["quran","Qur'an pages"],["habit","A habit (times done)"]];
const tot=(xs,f)=>r2(xs.reduce((a,x)=>a+(+f(x)||0),0));
function count(g,d){const S=db.S,In=x=>x>=g.from&&x<=d,done=S.workouts.filter(w=>w.done&&In(w.date)),T=k=>S.tx.filter(x=>x.kind===k&&x.st!=="plan"&&In(x.date));
  const coach=()=>{let a=0;for(let k=g.from.slice(0,7);k<=d.slice(0,7);k=ymAdd(k,1))a+=M.coachIn(k);return a};
  switch(g.src){case"sav":{const s=get("savs",g.ref);return s?r2((+s.start||0)+(s.sh?theirSaved(s.id,d):0)+tot(S.tx.filter(x=>x.sav===s.id&&x.st!=="plan"&&x.date<=d),x=>x.amt)):0}case"income":return r2(tot(T("inc").filter(M.isInc),x=>x.amt)+coach());case"coach":return r2(coach());case"saved":return tot(T("save"),x=>x.amt);
    case"rounds":return done.filter(w=>w.type==="Golf round").length;case"golf":return Math.round(tot(done.filter(w=>w.type==="Golf practice"),w=>w.mins)/6)/10;case"workouts":return done.length;case"km":return tot(done,w=>w.km);case"books":return S.books.filter(b=>b.status==="done"&&b.done&&In(b.done)).length;case"quran":return tot(S.quran.filter(q=>In(q.date)),q=>q.pages);case"habit":return S.hlogs.filter(x=>x.h===g.ref&&In(x.date)).length}return 0}
let memo={k:"",v:{}};
function autoLogs(g){const t=today(),k=db.S.savedAt+t+db.S.tx.length;if(memo.k!==k)memo={k,v:{}};const id=g.id+g.src+g.ref+g.from+g.start+M.coachMode();if(memo.v[id])return memo.v[id];const out=[],end=t<g.by?t:g.by,st=g.src==="sav"?0:+g.start||0;
  if(t>=g.from)for(let m=g.from.slice(0,7);m<=end.slice(0,7);m=ymAdd(m,1)){const d=ymEnd(m)<end?ymEnd(m):end;out.push({id:"auto"+m,goal:g.id,date:d,val:r2(st+count(g,d)),auto:true})}return memo.v[id]=out}
export const logsOf=g=>g.src?autoLogs(g):db.S.glogs.filter(l=>l.goal===g.id).sort(by("date"));
export const latest=(g,d)=>{const xs=logsOf(g).filter(l=>!d||l.date<=d);return xs.length?xs[xs.length-1]:null};
export const valueAt=(g,d)=>{const l=latest(g,d);return l?+l.val:+g.start||0};
export const progress=(g,d)=>{const a=+g.start||0,b=+g.target||0,v=valueAt(g,d);return b===a?0:Math.max(0,Math.min(100,(v-a)/(b-a)*100))};
export const planAt=(g,d)=>{const a=+g.start||0,b=+g.target||0,n=diff(g.from,g.by),x=Math.max(0,Math.min(n,diff(g.from,d)));return n>0?r2(a+(b-a)*x/n):b};
export const fmt=(g,v)=>g.unit==="RM"?rm(v):`${r2(v).toLocaleString("en-MY")}${g.unit?" "+g.unit:""}`;
/* what is needed by the end of a month */
export const monthTarget=(g,k)=>({to:planAt(g,ymEnd(k)>g.by?g.by:ymEnd(k)),from:planAt(g,k+"-01")});
