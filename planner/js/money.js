/* family money sums. Everything that moves is one row in tx:
   exp = spending, inc = income, loan = repayment, save = put into a savings goal, back = someone paid you back, xfer = between accounts.
   st "plan" = expected, not yet paid or received. */
import {r2,sum,ym,ymAdd,ymEnd,addDays,dayIn,by,today,parse} from "./util.js";
import {db,get,put,save} from "./store.js";
import {reliefOf,isCost} from "./rules.js";
import {C,coachMonth,hasCoach} from "./coach.js";
import {iPay,theirPay,theirSaved,byMe,info} from "./couple.js";
export const LOANCAT="Loan repayments",SAVECAT="Savings",COSTCAT="Coaching costs";
export const inK=(d,k)=>!!d&&d.slice(0,k.length)===k;
export const catList=()=>db.S.cfg.cats.list.map(c=>c.n);
export const budgetCats=()=>[...catList(),LOANCAT,SAVECAT];
/* a budget stays the same every month until it is changed */
export function budgetOf(k){const xs=db.S.buds.filter(b=>b.id<=k).sort(by("id"));const b=xs[xs.length-1];return b?{from:b.id,cats:b.cats||{}}:{from:"",cats:{}}}
export function setBudget(k,cat,amt){const cur=budgetOf(k),row={id:k,cats:{...cur.cats}};if(amt>0)row.cats[cat]=r2(amt);else delete row.cats[cat];const i=db.S.buds.findIndex(b=>b.id===k);if(i>=0)db.S.buds[i]=row;else db.S.buds.push(row)}
/* bills: which ones fall in a month, and are they paid */
export const FREQ={monthly:["Every month",1],quarterly:["Every 3 months",3],half:["Every 6 months",6],yearly:["Every year",12]};
export function billIn(b,k){if(b.off&&k>b.off)return false;const s=b.start.slice(0,7);if(k<s)return false;const[y1,m1]=s.split("-").map(Number),[y2,m2]=k.split("-").map(Number);return ((y2-y1)*12+m2-m1)%(FREQ[b.freq]||FREQ.monthly)[1]===0}
/* income: true = money that comes in regularly, such as a salary */
const regs=(k,inc)=>db.S.bills.filter(b=>!!b.income===inc&&billIn(b,k)).map(b=>{const t=db.S.tx.find(x=>x.bill===b.id&&x.for===k)||(b.sh?theirPay(b.id,k):null);return {b,due:dayIn(k,b.start.slice(8)),paid:t||null,amt:t?+t.amt:+b.amt||0}}).sort((a,b)=>a.due.localeCompare(b.due));
export const billsOf=k=>regs(k,false),incomesOf=k=>regs(k,true);
/* bills paid by standing instruction are recorded on their due day. The id is fixed, so two phones never record it twice. */
/* unticking one of those must not bring it back the next day */
export function stopAuto(t){if(!String(t.id).startsWith("ap-"))return;const b=get("bills",t.bill);if(b&&!(b.noAuto||[]).includes(t.for))db.S.bills[db.S.bills.indexOf(b)]={...b,noAuto:[...(b.noAuto||[]),t.for]}}
export function autopay(){const t=today(),k=t.slice(0,7),out=[];for(const m of [ymAdd(k,-1),k])for(const x of [...billsOf(m),...incomesOf(m)]){const b=x.b,id=`ap-${b.id}-${m}`;if(!b.auto||!iPay(b)||x.paid||x.due>t||x.due<(b.autoFrom||t)||(b.noAuto||[]).includes(m)||get("tx",id))continue;const c=reliefOf(b.name,b.cat);out.push({id,kind:b.income?"inc":"exp",date:x.due,amt:+b.amt,desc:b.name,st:"done",bill:b.id,for:m,...(b.acc?{acc:b.acc}:{}),...(b.income?{tax:b.tax||"biz"}:{cat:b.cat,...(b.who?{who:b.who}:{}),...(c?{relief:{c,ok:false}}:{})})})}db.S.tx.push(...out);return out}
/* loans */
export const loanPaid=l=>r2((+l.paid0||0)+sum(db.S.tx.filter(x=>x.loan===l.id&&x.st!=="plan"),x=>x.amt));
export const loanLeft=l=>Math.max(0,r2((+l.total||0)-loanPaid(l)));
export function loansOf(k){return db.S.loans.filter(l=>!l.lent&&+l.monthly>0&&l.start.slice(0,7)<=k&&(!l.end||l.end.slice(0,7)>=k)).map(l=>{const ps=db.S.tx.filter(x=>x.loan===l.id&&x.st!=="plan"&&inK(x.date,k)),p=sum(ps,x=>x.amt),need=Math.min(+l.monthly,r2(loanLeft(l)+p));return {l,due:dayIn(k,l.start.slice(8)),paid:p,left:Math.max(0,r2(need-p))}}).filter(x=>x.left>0||x.paid>0).sort((a,b)=>a.due.localeCompare(b.due))}
export const coachMode=()=>hasCoach()?db.S.cfg.app.coach||"off":"off";
export function coachIn(k){const m=coachMode();if(m==="off")return 0;const c=coachMonth(k);return m==="received"?c.received:c.usable}
/* the coach portal's expenses. One that is also recorded here (same amount, the same day or a day apart) is a "twin" and is not counted again. */
export function coachCosts(bizOnly){const rows=C.exps.filter(x=>+x.amt>0&&x.date).map(x=>({id:x.id,date:x.date,amt:+x.amt,type:x.cat||"Other",note:x.note||"",twin:false})).sort(by("date","id"));if(!rows.length)return rows;
  const used=new Set(),own=new Map();for(const x of db.S.tx)if(x.kind==="exp"&&x.st!=="plan"&&(!bizOnly||isCost(x))){const k=x.date+"|"+r2(+x.amt),l=own.get(k);l?l.push(x.id):own.set(k,[x.id])}
  for(const gaps of [[0],[-1,1]])for(const r of rows)if(!r.twin)for(const g of gaps){const id=(own.get(addDays(r.date,g)+"|"+r2(r.amt))||[]).find(i=>!used.has(i));if(id){used.add(id);r.twin=true;break}}
  return rows}
export const costsOn=()=>db.S.cfg.app.cost!==false&&!(db.S.cfg.app.hide||[]).includes("coach");
/* shown in Money for a day range, twins included */
export const costsIn=(a,b)=>costsOn()?coachCosts().filter(x=>x.date>=a&&x.date<=b):[];
/* own pay from the coach portal: money moved from the business to me. Lesson money is counted already, so this is never income again.
   "tx" is the record here of the same money (same amount, the same day or a day apart), if there is one. */
export function ownPay(k){if((db.S.cfg.app.hide||[]).includes("coach"))return [];const rows=C.draws.filter(x=>+x.amt>0&&x.date).map(x=>({id:x.id,date:x.date,amt:+x.amt,acct:x.acct||"",note:x.note||"",tx:null})).sort(by("date","id")),used=new Set(),mine=db.S.tx.filter(x=>x.st!=="plan"&&(x.kind==="inc"||x.kind==="xfer"));
  for(const gaps of [[0],[-1,1]])for(const r of rows)if(!r.tx)for(const g of gaps){const d=addDays(r.date,g),t=mine.find(x=>!used.has(x.id)&&x.date===d&&r2(+x.amt)===r2(r.amt));if(t){used.add(t.id);r.tx=t;break}}
  return rows.filter(x=>inK(x.date,k))}
/* a refund or money moved from an own account comes in, but is not income: not for the totals, zakat or goals */
export const isInc=x=>x.kind==="inc"&&x.tax!=="own";
export function month(k){const T=db.S.tx.filter(x=>inK(x.date,k)),done=T.filter(x=>x.st!=="plan"),plan=T.filter(x=>x.st==="plan");
  const exp=done.filter(x=>x.kind==="exp"),loan=done.filter(x=>x.kind==="loan"),save=done.filter(x=>x.kind==="save"),inc=done.filter(x=>x.kind==="inc");
  const B=budgetOf(k),cats={};for(const c of budgetCats())cats[c]={budget:+B.cats[c]||0,used:0,plan:0};
  const at=c=>cats[c]||(cats[c]={budget:+B.cats[c]||0,used:0,plan:0});
  for(const x of exp)at(x.cat||"Other").used+=+x.amt;for(const x of loan)at(LOANCAT).used+=+x.amt;for(const x of save)at(SAVECAT).used+=+x.amt;
  const portal=costsIn(k+"-01",ymEnd(k)),cost=portal.filter(x=>!x.twin);for(const x of cost)at(COSTCAT).used+=x.amt;
  for(const x of plan)if(x.kind==="exp")at(x.cat||"Other").plan+=+x.amt;
  const bills=billsOf(k),loans=loansOf(k),regular=incomesOf(k);for(const x of bills)if(!x.paid&&iPay(x.b))at(x.b.cat||"Utilities").plan+=x.amt;for(const x of loans)at(LOANCAT).plan+=x.left;
  for(const c in cats){cats[c].used=r2(cats[c].used);cats[c].plan=r2(cats[c].plan);cats[c].left=r2(cats[c].budget-cats[c].used)}
  const coach=coachIn(k),budget=sum(Object.values(cats),c=>c.budget),spent=r2(sum(exp,x=>x.amt)+sum(loan,x=>x.amt)+sum(cost,x=>x.amt)),saved=sum(save,x=>x.amt),income=r2(sum(inc.filter(isInc),x=>x.amt)+coach),planned=sum(Object.values(cats),c=>c.plan);
  return {k,cats,budget,from:B.from,spent,saved,used:r2(spent+saved),income,coach,expected:r2(sum(plan.filter(isInc),x=>x.amt)+sum(regular.filter(x=>!x.paid),x=>x.amt)),regular,planned,left:r2(budget-spent-saved),over:r2(income-spent-saved),bills,loans,exp,inc,save,loan,plan,portal,cost}}
export const yearMonths=y=>Array.from({length:12},(_,m)=>month(ym(y,m)));
/* accounts: opening balance, then everything recorded from that day on */
const moves=(x,a)=>{if(x.st==="plan"||x.date<(a.on||"0000"))return 0;const v=+x.amt||0;return (x.acc===a.id?(x.kind==="inc"||x.kind==="back"?v:-v):0)+(x.acc2===a.id&&(x.kind==="xfer"||x.kind==="save")?v:0)};
/* adjustments correct the balance itself: no record in tx, so they are never income or spending */
export const adjs=a=>(a.adj||[]).filter(x=>x.date>=(a.on||"0000"));
export function balance(a,to){let b=(+a.open||0)+sum(adjs(a).filter(x=>!(to&&x.date>to)),x=>x.amt);for(const x of db.S.tx)if(!(to&&x.date>to))b+=moves(x,a);return r2(b)}
/* the balance once this record is saved, instead of what it was before the change */
/* the opening balance that makes the account show bal, when the records in `inside` are already part of it */
export const openFor=(a,bal,inside)=>r2(bal-sum(adjs(a).filter(x=>x.date===a.on),x=>x.amt)-sum(db.S.tx.filter(x=>inside(x.id)),x=>moves(x,a)));
export const balanceWith=(a,x,was)=>r2(balance(a)-(was?moves(was,a):0)+moves(x,a));
export const totalCash=()=>sum(db.S.accts.filter(a=>!a.closed),balance);
export const savedIn=s=>r2((+s.start||0)+(s.sh?theirSaved(s.id):0)+sum(db.S.tx.filter(x=>x.sav===s.id&&x.st!=="plan"),x=>x.amt));
/* investments: money put in, taken out, and what it is worth now */
export function invSum(i){const T=db.S.invtx.filter(x=>x.inv===i.id),s=k=>sum(T.filter(x=>x.kind===k),x=>x.amt);const put=s("in"),out=s("out"),div=s("div"),fee=s("fee");
  const val=+i.units>0&&+i.price>0?r2(i.units*i.price):i.value!==""&&i.value!=null?r2(i.value):r2(put-out);return {put,out,div,fee,val,gain:r2(val+out+div-put-fee)}}
/* what still has to be paid soon, for the day lists */
export function duesOn(d){const k=d.slice(0,7);return [...billsOf(k).filter(x=>x.due===d).map(x=>({t:"bill",id:x.b.id,for:k,title:x.b.name,sub:"Bill · "+(x.paid?byMe(x.paid)?"paid":"paid by "+info().sp.name:iPay(x.b)?"due":info().sp.name+" pays"),amt:x.amt,done:!!x.paid,cls:"bill"})),...incomesOf(k).filter(x=>x.due===d).map(x=>({t:"bill",id:x.b.id,for:k,title:x.b.name,sub:"Regular income · "+(x.paid?"received":"expected"),amt:x.amt,done:!!x.paid,cls:"goal"})),...loansOf(k).filter(x=>x.due===d).map(x=>({t:"loan",id:x.l.id,for:k,title:x.l.name,sub:"Loan · "+(x.left?"due":"paid"),amt:x.left||x.paid,done:!x.left,cls:"bill"})),
  ...db.S.tx.filter(x=>x.st==="plan"&&x.date===d).map(x=>({t:"tx",id:x.id,title:x.desc||x.cat||"Payment",sub:x.kind==="inc"?"Income expected":"Planned spending",amt:+x.amt,cls:x.kind==="inc"?"goal":"bill"}))]}
export function overdue(){const t=today(),k=t.slice(0,7),out=[];for(const m of [ymAdd(k,-1),k]){for(const x of billsOf(m))if(!x.paid&&iPay(x.b)&&x.due<t)out.push({t:"bill",id:x.b.id,for:m,title:x.b.name,due:x.due,amt:x.amt});for(const x of loansOf(m))if(x.left&&x.due<t)out.push({t:"loan",id:x.l.id,for:m,title:x.l.name,due:x.due,amt:x.left})}return out}
export const spentOn=d=>sum(db.S.tx.filter(x=>x.date===d&&x.st!=="plan"&&(x.kind==="exp"||x.kind==="loan")),x=>x.amt);

/* ---- clearing Money and nothing else ---- */
export const MONEY=[["tx","Spending, income and transfers"],["accts","Accounts"],["bills","Bills and regular income"],["loans","Loans"],["savs","Savings goals"],["buds","Monthly budgets"],["inv","Investments"],["invtx",""],["nets","Net worth history"]];
/* what is shared as a couple, and the payments that count there, belong to both and stay */
const both=(l,x)=>{const i=info(),sh=(k,id)=>{const o=id&&get(k,id);return !!(o&&o.sh)};return !!i&&(!!x.sh||l==="tx"&&(x.fam===i.id||sh("bills",x.bill)||sh("savs",x.sav)))};
export function moneyRows(){const go=[],stay=[];for(const [l] of MONEY)for(const x of db.S[l])(both(l,x)?stay:go).push([l,x]);return {go,stay}}
/* returns a function that puts it all back */
export function clearMoney(){const {go}=moneyRows(),C=db.S.cfg,was={dooit:C.dooit,capture:C.capture},gone=new Set(go.map(([l,x])=>l+"/"+x.id));
  for(const [l] of MONEY)db.S[l]=db.S[l].filter(x=>!gone.has(l+"/"+x.id));
  /* Dooit can be brought in again from the start; captured payments that were already checked do not come back */
  C.dooit={...C.dooit,seen:[],accts:{}};C.capture={...C.capture,accs:{},ends:{}};save();
  return ()=>{for(const [l,x] of go)if(!get(l,x.id))put(l,x);Object.assign(db.S.cfg,was);save()}}
