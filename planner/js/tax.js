/* Malaysian personal income tax, year of assessment 2027. An estimate only.
   b27 = Finance Bill 2026 (Budget 2027), passed by the Dewan Rakyat on 30 Nov 2026 and by the Dewan Negara in Dec 2026.
   old = the rules before Budget 2027 (YA 2026). Checked 26 Dec 2026. */
import {r2,sum} from "./util.js";
export const CHECKED="26 Dec 2026";
export const RULES={
  b27:{name:"Budget 2027 rules",note:"Passed by Parliament in December 2026. Publication in the Gazette was not confirmed when this was built.",
    bands:[[5e3,0],[2e4,1],[35e3,3],[5e4,6],[7e4,11],[1e5,18],[15e4,24],[4e5,25],[6e5,26],[1e6,28],[Infinity,30]],self:12000},
  old:{name:"Rules for YA 2026",note:"The rules before Budget 2027.",
    bands:[[5e3,0],[2e4,1],[35e3,3],[5e4,6],[7e4,11],[1e5,19],[4e5,25],[6e5,26],[2e6,28],[Infinity,30]],self:9000}
};
/* code: [name, short help, limit]; sub = limits that sit inside another relief */
const R=(id,name,help,cap,sub)=>({id,name,help,cap,sub:sub||[]});
export function reliefs(rules,house){const n=rules==="b27";return [
  R("life","Lifestyle",n?"Books, phone, computer, internet bill, AI app subscriptions, pet adoption and vaccination":"Books, phone, computer, internet bill, self-improvement courses",2500),
  R("sport","Sports","Equipment, facility and competition fees, gym, training"+(n?", sports shoes":""),1000,n?[["sport_shoes","Sports shoes",300]]:[]),
  R("med","Medical","Serious illness, fertility treatment. For you, spouse or child",10000,[["med_vax","Vaccination",1000],["med_dental","Dental",1000],["med_check","Check-ups, tests, mental health",1000],["med_learn","Child learning support",10000],...(n?[["med_birth","Postnatal care",3000],["med_breast","Breastfeeding equipment",1000]]:[])]),
  ...(n?[]:[R("med_breast","Breastfeeding equipment","Child 2 and under, once every 2 years",1000)]),
  R("parents","Parents and grandparents",n?"Medical and care costs":"Medical, special needs and carer costs",8000,[["par_check","Full check-up and vaccination",1000]]),
  R("edu","Education fees (yourself)","Approved course at a recognised institution",7000,n?[["edu_tvet","Technical and vocational (TVET)",3000],["edu_other","Other courses, children's tuition or classes",2000]]:[["edu_other","Upskilling courses",2000]]),
  R("childcare","Childcare","Registered centre or kindergarten, child 6 and under. From 2026 also a registered day care or transit centre, child 12 and under",3000),
  R("sspn","SSPN savings","Net deposits in the year",8000),
  R("epf","EPF","Approved scheme contributions",4000),
  R("lifeins","Life insurance, takaful or extra EPF","",3000),
  R("prs","Private retirement scheme (PRS)","",3000),
  R("medins","Medical and education insurance","",4000),
  R("socso","SOCSO and EIS","",350),
  ...(n?[R("socso2","Voluntary LINDUNG cover","For schemes that are not compulsory",150)]:[]),
  R("home","EV charging, composting, home CCTV","Household use, last year is YA 2027",2500),
  R("tour","Local attractions","Entrance fees in Malaysia",1000),
  R("equip","Equipment for a disabled person","For you, spouse, child or parent",6000),
  R("house","First home loan interest",house?"":"Choose the home price in My details first",house==="500"?7000:house==="750"?5000:0)
]}
export function codeList(rules){const out=[];for(const r of reliefs(rules,"500")){out.push([r.id,r.name]);for(const s of r.sub)out.push([s[0],r.name+": "+s[1]])}out.push(["don","Donation to an approved body"],["zakat","Zakat or fitrah (tax rebate)"]);return out}
export function banded(ci,bands){let lo=0,t=0;const rows=[];for(const [hi,rate] of bands){const inb=Math.max(0,Math.min(ci,hi)-lo),tx=r2(inb*rate/100);rows.push({lo,hi,rate,inb:r2(inb),tax:tx});t+=tx;lo=hi}return {tax:r2(t),rows}}
/* what counts per relief: sub-limits first, then the limit of the relief itself */
export function applyClaims(list,claims){return list.map(r=>{let raw=+claims[r.id]||0,ok=Math.min(raw,r.cap);const subs=r.sub.map(([id,name,cap])=>{const v=+claims[id]||0,u=Math.min(v,cap);raw+=v;ok+=u;return {id,name,cap,raw:r2(v),used:r2(u),left:r2(cap-u)}});const used=r2(Math.min(ok,r.cap));return {...r,subs,raw:r2(raw),used,left:r2(r.cap-used)}})}
/* d: details from the settings; inc: {emp,biz,bizExp,rent,other}; claims: {code: amount} */
export function estimate(d,inc,claims){const rs=RULES[d.rules]?d.rules:"b27",L=RULES[rs];
  const biz=Math.max(0,r2((+inc.biz||0)-(+inc.bizExp||0))),loss=Math.max(0,r2((+inc.bizExp||0)-(+inc.biz||0)));
  const others=r2((+inc.emp||0)+(+inc.rent||0)+(+inc.other||0));
  const aggregate=Math.max(0,r2(biz+others-loss));
  const don=Math.min(+claims.don||0,r2(aggregate*.1)),total=r2(aggregate-don);
  const auto=[["Yourself and dependent relatives",L.self]];
  if(d.dis)auto.push(["Disabled individual, extra",7000]);
  const spouse=d.status==="spouse";if(spouse)auto.push(["Husband or wife without own income",4000]);
  if(d.status!=="single"&&d.spouseDis)auto.push(["Disabled husband or wife, extra",6000]);
  const K=d.kids||{};
  if(+K.u18)auto.push([`Children under 18 (${+K.u18})`,2000*K.u18]);
  if(+K.preu)auto.push([`Children 18+ in full-time study, before diploma (${+K.preu})`,2000*K.preu]);
  if(+K.uni)auto.push([`Children 18+ in diploma or degree study (${+K.uni})`,8000*K.uni]);
  if(+K.dis)auto.push([`Disabled children (${+K.dis})`,8000*K.dis]);
  const autoSum=sum(auto,x=>x[1]),claimed=applyClaims(reliefs(rs,d.house),claims),claimSum=sum(claimed,x=>x.used);
  const chargeable=Math.max(0,r2(total-autoSum-claimSum)),B=banded(chargeable,L.bands);
  const reb=chargeable>0&&chargeable<=35000?400+(spouse?400:0):0,rebate=r2(Math.min(reb,B.tax)),zak=r2(Math.min(+claims.zakat||0,r2(B.tax-rebate)));
  const payable=r2(B.tax-rebate-zak),paid=+d.paid||0;
  const top=[...B.rows].reverse().find(x=>x.inb>0);
  return {rules:L,rs,biz,loss,others,aggregate,don:r2(don),total,auto,autoSum,claimed,claimSum,reliefs:r2(autoSum+claimSum),chargeable,bands:B.rows,tax:B.tax,rebate,zakat:zak,payable,paid,due:r2(payable-paid),top:top?top.rate:0}}
