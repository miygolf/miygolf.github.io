/* yearly goal: a straight line from the first number to the target, and what was really logged */
import {by,diff,r2,pct,rm,ymEnd,today} from "./util.js";
import {db} from "./store.js";
export const mainGoal=y=>{const g=db.S.goals.filter(x=>x.main);return g.find(x=>String(x.by).slice(0,4)===String(y))||null};
export const logsOf=g=>db.S.glogs.filter(l=>l.goal===g.id).sort(by("date"));
export const latest=(g,d)=>{const xs=logsOf(g).filter(l=>!d||l.date<=d);return xs.length?xs[xs.length-1]:null};
export const valueAt=(g,d)=>{const l=latest(g,d);return l?+l.val:+g.start||0};
export const progress=(g,d)=>{const a=+g.start||0,b=+g.target||0,v=valueAt(g,d);return b===a?0:Math.max(0,Math.min(100,(v-a)/(b-a)*100))};
export const planAt=(g,d)=>{const a=+g.start||0,b=+g.target||0,n=diff(g.from,g.by),x=Math.max(0,Math.min(n,diff(g.from,d)));return n>0?r2(a+(b-a)*x/n):b};
export const fmt=(g,v)=>g.unit==="RM"?rm(v):`${r2(v).toLocaleString("en-MY")}${g.unit?" "+g.unit:""}`;
/* what is needed by the end of a month */
export const monthTarget=(g,k)=>({to:planAt(g,ymEnd(k)>g.by?g.by:ymEnd(k)),from:planAt(g,k+"-01")});
