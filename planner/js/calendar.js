/* what happens on a day: repeats, holidays, and everything else that carries a date */
import {parse,addDays,diff,by,today,t12} from "./util.js";
import {db,get} from "./store.js";
import {lessonsOn} from "./coach.js";
import {hol,school} from "./holidays.js";
import {googleOn} from "./gcal.js";
export const REP=[["none","Does not repeat"],["daily","Every day"],["weekdays","Monday to Friday"],["weekly","Every week"],["monthly","Every month"],["yearly","Every year"]];
export function occurs(e,d){if(d<e.date||(e.until&&d>e.until)||(e.skip||[]).includes(d))return false;if(d===e.date)return true;const a=parse(e.date),b=parse(d);
  switch(e.rep){case"daily":return true;case"weekdays":return b.getDay()>0&&b.getDay()<6;case"weekly":return diff(e.date,d)%7===0;
    case"monthly":{const last=new Date(b.getFullYear(),b.getMonth()+1,0).getDate();return b.getDate()===Math.min(a.getDate(),last)}
    case"yearly":return a.getMonth()===b.getMonth()&&(a.getDate()===b.getDate()||(a.getMonth()===1&&a.getDate()===29&&b.getDate()===28&&new Date(b.getFullYear(),1,29).getMonth()!==1));default:return false}}
export const KIND={work:"Work shift",appointment:"Appointment",family:"Family event",golf:"Golf",other:"Event"};
export const hidden=k=>(db.S.cfg.app.hide||[]).includes(k);
/* a Google event that is in the planner too (brought in from a file, or a lesson of the coach portal) is not shown twice */
const plain=s=>String(s).replace(/\s+/g," ").trim().toLowerCase().slice(0,80).trim();
const twice=(g,out,ls)=>out.some(x=>(x.time||"")===g.time&&plain(x.title)===plain(g.title))||!!g.time&&ls.some(l=>l.time===g.time&&(/^golf lesson/i.test(g.title)||l.names.some(n=>inTitle(g.title,short(n)))));
/* the name a student is called by: "Puan Aida Demo" is aida, "Nur Aida Demo" is nur aida */
const TITLE=/^(puan|pn|encik|en|cik|tuan|dr|mr|mrs|ms|mdm|madam|coach|dato'?|datuk|datin)\.?$/,FIRST=/^(mohd|muhd|muhammad|muhamad|mohamad|mohammad|md|nur|nurul|siti|abdul|abd|wan|nik|tengku|ku|syed|sharifah)\.?$/;
const short=n=>{const w=plain(n).split(" ");if(w.length>1&&TITLE.test(w[0]))w.shift();return FIRST.test(w[0])&&w[1]?w[0]+" "+w[1]:w[0]};
const inTitle=(t,n)=>!!n&&` ${plain(t).replace(/[^\p{L}\d'.]+/gu," ")} `.includes(` ${n} `);
/* {t:type,id,title,sub,time,cls,done,go} sorted for display */
export function dayItems(d,o={}){const S=db.S,out=[];
  const ho=hol(d),sc=school(d);if(ho)out.push({t:"hol",title:ho,sub:"Public holiday",cls:"hol",k:0});if(sc&&!o.brief)out.push({t:"hol",title:sc,sub:"KPM calendar",cls:"school",k:0});
  const ls=hidden("coach")?[]:lessonsOn(d);for(const l of ls)out.push({t:"lesson",id:l.id,title:"Lesson: "+l.names.join(", "),sub:[l.mins+" min",l.venue,l.status==="done"?"done":""].filter(Boolean).join(" · "),time:l.time,mins:l.mins,cls:"golf",done:l.status==="done",k:2});
  for(const e of S.events)if(occurs(e,d))out.push({t:"events",id:e.id,date:d,title:e.title,sub:[KIND[e.kind]||"Event",e.end&&e.time?`until ${t12(e.end)}`:"",e.place,(get("people",e.who)||{}).name].filter(Boolean).join(" · "),time:e.time||"",cls:e.kind==="work"?"work":e.kind==="family"?"fam":e.kind==="golf"?"golf":"appt",k:2});
  for(const p of S.plans)if(p.start<=d&&(p.end||p.start)>=d)out.push({t:"plans",id:p.id,title:p.title,sub:p.kind==="leave"?"Leave / day off":p.kind==="goal"?"Goal work":"Plan",cls:p.kind==="goal"?"goal":p.kind==="leave"?"leave":"plan",k:4});
  if(!hidden("travel"))for(const t of S.trips)if(t.start<=d&&t.end>=d)out.push({t:"trips",id:t.id,title:t.title,sub:"Trip"+(t.place?" · "+t.place:""),cls:"trip",k:1});
  if(!hidden("fitness"))for(const w of S.workouts)if(w.date===d)out.push({t:"workouts",id:w.id,title:w.title||w.type,sub:[w.type,w.done?"done":"planned",w.mins?w.mins+" min":"",w.km?w.km+" km":""].filter(Boolean).join(" · "),time:w.time||"",cls:"fit",done:!!w.done,k:3});
  if(!hidden("reading")&&!o.noReads)for(const r of S.reads)if(r.date===d){const b=get("books",r.book)||{};out.push({t:"reads",id:r.id,title:b.title||"Reading",sub:["Reading",(get("people",r.person)||{}).name,r.pages?r.pages+" pages":""].filter(Boolean).join(" · "),cls:"read",done:true,k:5})}
  if(!hidden("things"))for(const x of S.things)if(x.ends===d&&!x.gone)out.push({t:"things",id:x.id,title:x.name+(x.what?": "+x.what.toLowerCase():""),sub:"Ends today",cls:"bill",k:1});
  for(const x of S.tasks)if(x.due===d)out.push({t:"tasks",id:x.id,title:x.title,star:!!x.star,sub:"Task"+(x.who&&get("people",x.who)?" · "+get("people",x.who).name:""),cls:"task",done:!!x.done,k:4});
  out.push(...googleOn(d).filter(g=>!twice(g,out,ls)).map(g=>({t:"gcal",id:g.id,date:d,title:g.title,sub:["Google Calendar",g.time&&g.end!==g.time?`until ${g.end==="24:00"?"midnight":t12(g.end)}`:"",g.place].filter(Boolean).join(" · "),time:g.time,end:g.end,free:g.free,cls:"goog",k:g.time?2:1})));
  return out.sort((a,b)=>(a.time||"99").localeCompare(b.time||"99")||a.k-b.k||by("title")(a,b))}
