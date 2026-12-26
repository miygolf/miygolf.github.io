/* Public and school holidays by state.
   2027 public holidays: Prime Minister's Department list, FMM circular GI/15/2026 (27 Aug 2026). "*" may still move by a day.
   2027 school terms: KPM academic calendar 2027, Lampiran A to C. Add each new year below. */
import {parse,addDays,iso} from "./util.js";
import {db} from "./store.js";
export const STATE={SGR:"Selangor",KUL:"Kuala Lumpur",PJY:"Putrajaya",LBN:"Labuan",JHR:"Johor",KDH:"Kedah",KTN:"Kelantan",MLK:"Melaka",NGS:"Negeri Sembilan",PHG:"Pahang",PRK:"Perak",PLS:"Perlis",PNG:"Pulau Pinang",SBH:"Sabah",SWK:"Sarawak",TRG:"Terengganu"};
const ALL=Object.keys(STATE).join(" "),FT="KUL PJY LBN";
/* [month-day, name, states] */
const Y27=[["01-01","New Year","KUL LBN PJY MLK NGS PHG PRK PNG SBH SWK SGR"],["01-06","Israk and Mikraj","KDH NGS PLS TRG"],["01-14","Yang di-Pertuan Besar's Birthday","NGS"],["01-22","Thaipusam","KUL PJY JHR NGS PRK PNG SGR"],["02-01","Federal Territory Day",FT],["02-06","Chinese New Year",ALL],["02-07","Chinese New Year",ALL],["02-08","Awal Ramadan*","JHR KDH"],["02-20","Declaration of Independence Day","MLK"],["02-24","Nuzul Al-Quran","KUL LBN PJY KTN PHG PRK PLS PNG SGR TRG"],["03-04","Sultan of Terengganu's Installation Day","TRG"],["03-10","Hari Raya Aidilfitri*",ALL],["03-11","Hari Raya Aidilfitri*",ALL],["03-12","Hari Raya Aidilfitri*","MLK"],["03-23","Sultan of Johor's Birthday","JHR"],["03-26","Good Friday","SBH SWK"],["03-30","Governor of Sabah's Birthday","SBH"],["04-26","Sultan of Terengganu's Birthday","TRG"],["05-01","Labour Day",ALL],["05-16","Arafah Day","KTN TRG"],["05-17","Raja of Perlis's Birthday","PLS"],["05-17","Hari Raya Haji*",ALL],["05-18","Hari Raya Haji*","KDH KTN PLS TRG"],["05-20","Wesak Day",ALL],["05-22","Pahang Hol Day","PHG"],["05-30","Kaamatan","LBN SBH"],["05-31","Kaamatan","LBN SBH"],["06-01","Gawai Dayak","SWK"],["06-02","Gawai Dayak","SWK"],["06-06","Awal Muharram",ALL],["06-07","Agong's Birthday",ALL],["06-20","Sultan of Kedah's Birthday","KDH"],["07-07","George Town World Heritage Day","PNG"],["07-10","Governor of Penang's Birthday","PNG"],["07-11","Sultan Iskandar Hol Day","JHR"],["07-22","Sarawak Day","SWK"],["07-30","Sultan of Pahang's Birthday","PHG"],["08-15","Maulidur Rasul",ALL],["08-24","Governor of Melaka's Birthday","MLK"],["08-31","National Day",ALL],["09-16","Malaysia Day",ALL],["09-29","Sultan of Kelantan's Birthday","KTN"],["09-30","Sultan of Kelantan's Birthday","KTN"],["10-09","Governor of Sarawak's Birthday","SWK"],["10-28","Deepavali*",ALL.replace("SWK ","")],["11-05","Sultan of Perak's Birthday","PRK"],["12-11","Sultan of Selangor's Birthday","SGR"],["12-24","Christmas Eve","SBH"],["12-25","Christmas",ALL],["12-26","Israk and Mikraj","KDH NGS PLS TRG"]];
const Y26=[["12-11","Sultan of Selangor's Birthday","SGR"],["12-24","Christmas Eve","SBH"],["12-25","Christmas",ALL]];
/* days that never move, for years whose list is not in here yet */
const FIXED=[["01-01","New Year",Y27[0][2]],["02-01","Federal Territory Day",FT],["05-01","Labour Day",ALL],["08-31","National Day",ALL],["09-16","Malaysia Day",ALL],["12-25","Christmas",ALL]];
const FULL={2027:Y27};
export const complete=y=>!!FULL[y];
/* weekly rest day used for replacement holidays: Friday in Kedah, Kelantan and Terengganu, Sunday elsewhere */
export const FRI=["KDH","KTN","TRG"];
export const stateOfZone=z=>z==="WLY02"?"LBN":z.startsWith("WLY")?"KUL":z.slice(0,3);
/* Klang Valley: people live in one and work in the other, so both show until one is chosen */
export const states=()=>{const a=db.S.cfg.app.states;if(a&&a.length)return a;const s=stateOfZone(db.S.cfg.salah.zone||"SGR01");return s==="SGR"||s==="KUL"?["SGR","KUL"]:[s]};
const memo={};
/* date -> name for one state and year, with replacement days */
export function stateYear(st,y){const k=st+y;if(memo[k])return memo[k];const L=(FULL[y]||(y==2026?Y26:FIXED)).filter(h=>h[2].split(" ").includes(st)).map(h=>[y+"-"+h[0],h[1]]),o={},rest=FRI.includes(st)?5:0,more=[];
  for(const [d,n] of L){if(o[d]&&o[d]!==n){o[d]+=", "+n;more.push([d,n])}else{o[d]=n;if(parse(d).getDay()===rest)more.push([d,n])}}
  for(const [d,n] of more){let r=addDays(d,1);while(o[r])r=addDays(r,1);o[r]=n.replace("*","")+" holiday (replacement)"}
  return memo[k]=o}
let ck="",cv={};
/* what to show on a day for the chosen states; names the state when only some of them have it */
export function hol(d){const ss=states(),y=d.slice(0,4),k=ss.join()+y;if(k!==ck){ck=k;cv={};const by={};for(const s of ss){const o=stateYear(s,y);for(const x in o)((by[x]=by[x]||{})[o[x]]=by[x][o[x]]||[]).push(s)}
    for(const x in by)cv[x]=Object.entries(by[x]).map(([n,l])=>l.length<ss.length?`${n} (${l.map(s=>s==="KUL"?"KL":STATE[s]).join(", ")})`:n).join(", ")}
  return cv[d]||""}
/* ---- school ---- */
const SA=[["2027-01-01","2027-01-03","School holiday, term starts 4 Jan"],["2027-03-05","2027-03-14","School holiday, term 1"],["2027-05-21","2027-06-05","Mid-year school holiday"],["2027-08-27","2027-09-04","School holiday, term 2"],["2027-12-03","2028-01-02","Year-end school holiday"]];
const SB=[["2027-01-01","2027-01-03","School holiday, term starts 4 Jan"],["2027-03-06","2027-03-14","School holiday, term 1"],["2027-05-22","2027-06-06","Mid-year school holiday"],["2027-08-28","2027-09-05","School holiday, term 2"],["2027-12-04","2028-01-02","Year-end school holiday"]];
const X=(n,...d)=>d.map(x=>["2027-"+x,"2027-"+x,n]);
const CNY="School closed, Chinese New Year",HAJI="School closed, Hari Raya Haji",DEE="School closed, Deepavali";
const EXTRA={KDH:[...X(CNY,"02-09","02-10","02-11"),...X(HAJI,"05-16","05-18","05-19"),...X(DEE,"10-27")],KTN:[...X(CNY,"02-08","02-09","02-10","02-11"),...X(HAJI,"05-16","05-19"),...X(DEE,"10-27")],B:[...X(CNY,"02-05","02-09","02-10","02-11","02-12"),...X(HAJI,"05-18","05-19"),...X("School closed, Wesak","05-21")]};EXTRA.TRG=EXTRA.KTN;
export function schoolIn(st,d){const A=FRI.includes(st),L=[...(A?SA:SB),...(A?EXTRA[st]:[...EXTRA.B,...X(DEE,...(st==="SWK"?["10-28"]:["10-27","10-29"]))])],x=L.find(r=>r[0]<=d&&r[1]>=d);return x?x[2]:""}
export const school=d=>db.S.cfg.app.school===false?"":schoolIn(states()[0],d);
/* stretches of days off, and where one or two days of leave make a longer one */
export function longWeekends(st,y,from){const wk=FRI.includes(st)?[5,6]:[6,0],free=d=>wk.includes(parse(d).getDay())||!!stateYear(st,d.slice(0,4))[d],out=[],end=`${y}-12-31`;
  const run=(a,taken)=>{let b=a;while(free(addDays(b,1))||taken.includes(addDays(b,1)))b=addDays(b,1);return b};
  for(let d=from&&from>`${y}-01-01`?from:`${y}-01-01`;d<=end;d=addDays(d,1)){if(!free(d)||free(addDays(d,-1)))continue;const e=run(d,[]),n=days(d,e);const g1=addDays(e,1),g2=addDays(e,2);let best=null;
    if(free(g2))best=[g1];else if(free(addDays(e,3)))best=[g1,g2];
    if(best){const z=run(d,best),t=days(d,z);const hs=names(st,d,z);if(hs.length&&t>=5&&t-best.length>=3)out.push({a:d,b:z,n:t,leave:best,why:hs})}
    if(n>=3){const hs=names(st,d,e);if(hs.length)out.push({a:d,b:e,n,leave:[],why:hs})}}
  return out.sort((p,q)=>p.a.localeCompare(q.a)||p.n-q.n)}
const days=(a,b)=>Math.round((parse(b)-parse(a))/864e5)+1;
const names=(st,a,b)=>{const s=new Set();for(let d=a;d<=b;d=addDays(d,1)){const n=stateYear(st,d.slice(0,4))[d];if(n)s.add(n.replace(/\*| holiday \(replacement\)/g,""))}return [...s]};
