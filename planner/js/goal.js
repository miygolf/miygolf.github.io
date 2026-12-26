/* yearly goal: a straight line from the first number to the target, and what was really logged */
import {by,diff,r2,pct,rm,ymEnd,ymAdd,today} from "./util.js";
import {db,get} from "./store.js";
import * as M from "./money.js";
export const mainGoal=y=>{const g=db.S.goals.filter(x=>x.main);return g.find(x=>String(x.by).slice(0,4)===String(y))||null};
/* goals that count by themselves, from what is already in the planner */
export const SRC=[["","I log it myself"],["sav","A savings goal"],["income","Income received (RM)"],["coach","Coaching income (RM)"],["saved","Money saved (RM)"],["rounds","Golf rounds"],["golf","Golf practice (hours)"],["workouts","Workouts done"],["km","Distance (km)"],["books","Books finished"],["quran","Qur'an pages"],["habit","A habit (times done)"]];
const tot=(xs,f)=>r2(xs.reduce((a,x)=>a+(+f(x)||0),0));
function count(g,d){const S=db.S,In=x=>x>=g.from&&x<=d,done=S.workouts.filter(w=>w.done&&In(w.date)),T=k=>S.tx.filter(x=>x.kind===k&&x.st!=="plan"&&In(x.date));
  const coach=()=>{let a=0;for(let k=g.from.slice(0,7);k<=d.slice(0,7);k=ymAdd(k,1))a+=M.coachIn(k);return a};
  switch(g.src){case"sav":{const s=get("savs",g.ref);return s?r2((+s.start||0)+tot(S.tx.filter(x=>x.sav===s.id&&x.st!=="plan"&&x.date<=d),x=>x.amt)):0}case"income":return r2(tot(T("inc").filter(M.isInc),x=>x.amt)+coach());case"coach":return r2(coach());case"saved":return tot(T("save"),x=>x.amt);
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
