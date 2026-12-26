/* what happens on a day: repeats, holidays, and everything else that carries a date */
import {parse,addDays,diff,by,today,t12} from "./util.js";
import {db,get} from "./store.js";
import {lessonsOn} from "./coach.js";
/* Federal, Kuala Lumpur and Selangor holidays 2027, from the list announced by the Prime Minister's Department (FMM circular GI/15/2026). * may still move by a day. */
export const HOL={"2026-12-11":"Sultan of Selangor's Birthday","2026-12-25":"Christmas","2027-01-01":"New Year (KL)","2027-01-22":"Thaipusam","2027-02-01":"Federal Territory Day (KL)","2027-02-06":"Chinese New Year","2027-02-07":"Chinese New Year","2027-02-08":"Chinese New Year holiday (replacement)","2027-02-24":"Nuzul Al-Quran","2027-03-10":"Hari Raya Aidilfitri*","2027-03-11":"Hari Raya Aidilfitri*","2027-05-01":"Labour Day","2027-05-17":"Hari Raya Haji*","2027-05-20":"Wesak Day","2027-06-06":"Awal Muharram","2027-06-07":"Agong's Birthday","2027-06-08":"Awal Muharram holiday (replacement)","2027-08-15":"Maulidur Rasul","2027-08-16":"Maulidur Rasul holiday (replacement)","2027-08-31":"National Day","2027-09-16":"Malaysia Day","2027-10-28":"Deepavali*","2027-12-11":"Sultan of Selangor's Birthday","2027-12-25":"Christmas"};
export const REP=[["none","Does not repeat"],["daily","Every day"],["weekdays","Monday to Friday"],["weekly","Every week"],["monthly","Every month"],["yearly","Every year"]];
export function occurs(e,d){if(d<e.date||(e.until&&d>e.until)||(e.skip||[]).includes(d))return false;if(d===e.date)return true;const a=parse(e.date),b=parse(d);
  switch(e.rep){case"daily":return true;case"weekdays":return b.getDay()>0&&b.getDay()<6;case"weekly":return diff(e.date,d)%7===0;
    case"monthly":{const last=new Date(b.getFullYear(),b.getMonth()+1,0).getDate();return b.getDate()===Math.min(a.getDate(),last)}
    case"yearly":return a.getMonth()===b.getMonth()&&(a.getDate()===b.getDate()||(a.getMonth()===1&&a.getDate()===29&&b.getDate()===28&&new Date(b.getFullYear(),1,29).getMonth()!==1));default:return false}}
export const KIND={work:"Work shift",appointment:"Appointment",family:"Family event",golf:"Golf",other:"Event"};
export const hidden=k=>(db.S.cfg.app.hide||[]).includes(k);
/* {t:type,id,title,sub,time,cls,done,go} sorted for display */
export function dayItems(d,o={}){const S=db.S,out=[];
  if(HOL[d])out.push({t:"hol",title:HOL[d],sub:"Public holiday",cls:"hol",k:0});
  if(!hidden("coach"))for(const l of lessonsOn(d))out.push({t:"lesson",id:l.id,title:"Lesson: "+l.names.join(", "),sub:[l.mins+" min",l.venue,l.status==="done"?"done":""].filter(Boolean).join(" · "),time:l.time,cls:"golf",done:l.status==="done",k:2});
  for(const e of S.events)if(occurs(e,d))out.push({t:"events",id:e.id,date:d,title:e.title,sub:[KIND[e.kind]||"Event",e.end&&e.time?`until ${t12(e.end)}`:"",e.place,(get("people",e.who)||{}).name].filter(Boolean).join(" · "),time:e.time||"",cls:e.kind==="work"?"work":e.kind==="family"?"fam":e.kind==="golf"?"golf":"appt",k:2});
  for(const p of S.plans)if(p.start<=d&&(p.end||p.start)>=d)out.push({t:"plans",id:p.id,title:p.title,sub:p.kind==="leave"?"Leave / day off":p.kind==="goal"?"Goal work":"Plan",cls:p.kind==="goal"?"goal":p.kind==="leave"?"leave":"plan",k:4});
  if(!hidden("travel"))for(const t of S.trips)if(t.start<=d&&t.end>=d)out.push({t:"trips",id:t.id,title:t.title,sub:"Trip"+(t.place?" · "+t.place:""),cls:"trip",k:1});
  if(!hidden("fitness"))for(const w of S.workouts)if(w.date===d)out.push({t:"workouts",id:w.id,title:w.title||w.type,sub:[w.type,w.done?"done":"planned",w.mins?w.mins+" min":"",w.km?w.km+" km":""].filter(Boolean).join(" · "),time:w.time||"",cls:"fit",done:!!w.done,k:3});
  if(!hidden("reading")&&!o.noReads)for(const r of S.reads)if(r.date===d){const b=get("books",r.book)||{};out.push({t:"reads",id:r.id,title:b.title||"Reading",sub:["Reading",(get("people",r.person)||{}).name,r.pages?r.pages+" pages":""].filter(Boolean).join(" · "),cls:"read",done:true,k:5})}
  for(const x of S.tasks)if(x.due===d)out.push({t:"tasks",id:x.id,title:x.title,sub:"Task"+(x.who&&get("people",x.who)?" · "+get("people",x.who).name:""),cls:"task",done:!!x.done,k:4});
  return out.sort((a,b)=>(a.time||"99").localeCompare(b.time||"99")||a.k-b.k||by("title")(a,b))}
