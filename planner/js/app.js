/* Nusa Planner: routes, taps and the frame around every screen */
import * as Mfa from "./v-mfa.js";
import {esc,today,nowT,addDays,mondayOf,ymAdd,parse,dm,dmy,rm} from "./util.js";
import {db,load,get,put,del,save,setDemo,takeOther,setCfg,before} from "./store.js";
import {$,ic,btn,chip,toast,sheet,sheetOpen,form,go,later,nav as step} from "./ui.js";
import {hidden} from "./calendar.js";
import * as F from "./forms.js";
import * as G from "./goal.js";
import * as P from "./prayer.js";
import * as Coach from "./coach.js";
import * as Sync from "./sync.js";
import {strava,gpx} from "./importer.js";
import {sample} from "./sample.js";
import {setBudget,ownPay} from "./money.js";
import {num} from "./util.js";
import {ownFrom,alsoOwn,changed,ready,setLang,LANG} from "./lang.js";
import {home} from "./v-home.js";
import * as Plan from "./v-plan.js";
import * as Life from "./v-life.js";
import * as Fam from "./v-family.js";
import * as Mon from "./v-money.js";
import * as Tax from "./v-tax.js";
import * as Set_ from "./v-settings.js";
import * as Nt from "./notify.js";
import * as Push from "./push.js";
import * as Week from "./v-week.js";
import * as Days from "./v-days.js";
import * as Qi from "./v-qibla.js";
import * as More from "./v-more.js";
import * as Q from "./v-quick.js";
import * as Pro from "./v-pro.js";
import * as Sh from "./share.js";
import * as Co from "./v-couple.js";
import * as Gc from "./gcal.js";
import * as Vg from "./v-gcal.js";
import {C as CC} from "./couple.js";
import {CARDS,off} from "./v-home.js";
import {review,snapNet} from "./insight.js";
import {autopay,overdue} from "./money.js";
import {snapshot} from "./store.js";
import {hm,dayIn,rm2} from "./util.js";
const NAV=[["home","Overview","home",[]],["plan","Plan","plan",[["year","Year"],["month","Month"],["week","Week"],["goal","Goal"],["tasks","Tasks"],["notes","Notes"],["review","Review"]]],["life","Life","life",[["prayer","Prayer"],["habits","Habits"],["fitness","Fitness"]]],["family","Family","family",[["shopping","Shopping"],["reading","Reading"],["travel","Travel"],["things","Things"],["people","People"],["couple","Couple"]]],["money","Money","money",[["finance","Finance"],["invest","Invest"],["zakat","Zakat"],["tax","Tax"]]]];
const nav=()=>NAV.map(([a,b,c,d])=>[a,b,c,d.filter(x=>!hidden(x[0]))]).filter(x=>x[0]==="home"||x[3].length);
const VIEW={home,week:Week.week,notes:Days.notes,review:Days.review_,habits:Days.habits,shopping:More.shopping,things:More.things,zakat:More.zakat,year:Plan.year,month:Plan.month,goal:Plan.goal,tasks:Plan.tasks,prayer:Life.prayer,fitness:Life.fitness,reading:Fam.reading,travel:Fam.travel,people:Fam.family,couple:Co.couple,finance:Mon.finance,invest:Mon.invest,tax:Tax.tax,settings:Set_.settings};
function route(){const p=location.hash.replace(/^#\/?/,"").split("/").filter(Boolean),n=nav();if(p[0]==="settings")return {a:"settings",v:"settings"};const s=n.find(x=>x[0]===p[0])||n[0];if(s[0]==="home")return {a:"home",v:"home"};const c=s[3].find(x=>x[0]===p[1])||s[3][0];if(c[0]==="finance"&&Mon.TABS.some(t=>t[0]===p[2]))Mon.V.tab=p[2];if(c[0]==="prayer"&&Life.TABS.some(t=>t[0]===p[2]))Life.V.tab=p[2];return {a:s[0],v:c[0],id:p[2]?decodeURIComponent(p[2]):""}}
const last={};let wkTop=0,R=null,lastDay=today(),fresh=false;
const key=e=>e&&e.dataset?e.dataset.fk||(e.dataset.a?`${e.dataset.a}|${e.dataset.x||""}|${e.dataset.y||""}`:""):"";
export function render(){const r=route(),same=R&&R.v===r.v&&R.id===r.id,n=nav(),main=$("#main"),ae=document.activeElement,fk=same&&main.contains(ae)?key(ae):"",sel=fk&&ae.matches("input")?[ae.value,ae.selectionStart]:null;
  const rows=same?[...main.querySelectorAll(".chips,.yr,.tw")].map(e=>e.scrollLeft):[];R=r;last[r.a]=r.v;
  const dot=!Sync.Y.ses||db.demo?"":{ok:"ok",busy:"busy",err:"err",setup:"err"}[Sync.Y.state]||"";
  $("#top").innerHTML=`<img class="logo" src="icons/nusa-192.png" alt="Nusa Golf" width="44" height="44"><a class="nm" href="#/home"><b>Nusa Planner</b><span>${esc(db.demo?"Sample data":dmy(today()))}</span></a><nav aria-label="Main">${n.map(([a,b,c])=>`<button type="button" data-a="sec" data-x="${a}"${a===r.a?' aria-current="page"':""}>${ic(c)}${b}</button>`).join("")}</nav><button type="button" class="btn p add" data-a="addMenu">${ic("plus")}Add</button><button type="button" class="ib" data-a="search" aria-label="Search">${ic("search")}</button><button type="button" class="ib" data-a="cloud" aria-label="${esc(Sync.label())}" title="${esc(Sync.label())}">${ic("cloud")}<i class="dot ${dot}"></i></button><button type="button" class="ib" data-a="go" data-x="#/settings" aria-label="Settings">${ic("gear")}</button>`;
  $("#tabs").innerHTML=n.map(([a,b,c])=>`<button type="button" data-a="sec" data-x="${a}"${a===r.a?' aria-current="page"':""}>${ic(c)}<span>${b}</span></button>`).join("");$("#tabs").style.gridTemplateColumns=`repeat(${n.length},1fr)`;
  const s=n.find(x=>x[0]===r.a);$("#bar").innerHTML=s&&s[3].length>1?s[3].map(([a,b])=>`<button type="button" class="chip" data-a="go" data-x="#/${r.a}/${a}"${a===r.v?' aria-current="page"':""}>${b}${Pro.shut(a)?"<i>Pro</i>":""}</button>`).join(""):"";{const b=$("#bar"),a=b.querySelector("[aria-current]");if(a&&(a.offsetLeft-b.offsetLeft<b.scrollLeft+10||a.offsetLeft+a.offsetWidth>b.scrollLeft+b.clientWidth-20))b.scrollLeft=a.offsetLeft-b.clientWidth/2+a.offsetWidth/2}
  let h="";const lk=r.v!=="couple"&&Pro.shut(r.v);try{h=lk?Pro.wall(r.v,s[3].find(x=>x[0]===r.v)[1]):VIEW[r.v](r.id)}catch(e){console.error(e);h=`<section class="card"><h2>This screen could not be shown</h2><p class="soft">Your data is safe. Save a backup under Settings and reload the page.</p><p class="sm soft">${esc(e.message)}</p></section>`}
  main.innerHTML=(db.demo&&r.v!=="settings"?`<div class="note" style="display:flex;gap:10px;align-items:center"><span style="flex:1">Sample data, not yours.</span>${btn("demoOff","Start my planner",{c:"s"})}</div>`:"")+(db.bad?`<p class="note w">This device is out of storage, so the last change is not saved. Save a backup and free some space.</p>`:"")+h;
  if(same)[...main.querySelectorAll(".chips,.yr,.tw")].forEach((e,i)=>{if(rows[i]&&!(fresh&&e.matches(".tw")))e.scrollLeft=rows[i]});
  main.querySelectorAll(".chips").forEach(c=>{const a=c.querySelector("[aria-pressed=true]");if(a&&!c.classList.contains("wrap")&&(a.offsetLeft-c.offsetLeft<c.scrollLeft||a.offsetLeft-c.offsetLeft+a.offsetWidth>c.scrollLeft+c.clientWidth))c.scrollLeft=a.offsetLeft-c.offsetLeft-40});
  if(r.v==="year"){Plan.yearDrag(main);if(!same){const y=main.querySelector(".yr"),t=main.querySelector(".td");if(y&&t&&y.scrollWidth>y.clientWidth)y.scrollLeft=Math.max(0,t.offsetLeft-120)}}
  if(r.v==="week"){Week.bind(main);const w=main.querySelector(".wks");if(w&&(!same||fresh)){const td=w.querySelector(".wc.tod"),f=w.querySelector(".wg"),now=main.querySelector(".wn");w.scrollLeft=td?Math.max(0,td.offsetLeft-58):0;w.scrollTop=now?Math.max(0,now.offsetTop-90):60}else if(w&&wkTop)w.scrollTop=wkTop;if(w)w.onscroll=()=>{wkTop=w.scrollTop};fresh=false}
  if(r.v==="goal")Plan.goalChart(main);if(r.v==="finance")Mon.bind(main);if(r.v==="prayer"){const t=main.querySelector("#hm");if(t&&(!same||fresh))t.scrollLeft=9999;fresh=false}
  const qb=r.v==="prayer"&&Life.V.tab==="qibla";document.body.classList.toggle("nofab",qb);if(qb)Qi.bind();else Qi.off();
  if(r.v==="settings"||lk||(r.v==="finance"&&Pro.shut(Mon.V.tab)))Pro.freshen(again);
  if(fk){const e=[...main.querySelectorAll("[data-fk],[data-a]")].find(x=>key(x)===fk);if(e){e.focus({preventScroll:true});if(sel&&e.matches("input")){e.value=sel[0];try{e.setSelectionRange(sel[1],sel[1])}catch(_){}}}}
  document.title=(r.v==="home"?"":(({settings:"Settings"})[r.v]||(s[3].find(x=>x[0]===r.v)||[])[1]||"")+" · ")+"Nusa Planner"}
let raf=0;const again=()=>{if(raf)return;raf=requestAnimationFrame(()=>{raf=0;render()})};
/* ---- adding ---- */
const ADD={exp:["Spending","bill",()=>F.tx("",{kind:"exp"})],inc:["Income","money",()=>F.tx("",{kind:"inc"})],events:["Event","plan",d=>F.events("",d?{date:d}:{})],tasks:["Task","task",d=>F.task("",d?{due:d}:{})],plans:["Plan","flag",d=>F.plan("",d?{start:d}:{})],workouts:["Workout","run",d=>F.workout("",d?{date:d,...(d>today()?{done:false}:{})}:{})],reads:["Reading","book",()=>F.read("")],quran:["Qur'an","moon",()=>F.quran("")],trips:["Trip","trip",()=>F.trip("")],habits:["Habit","loop",()=>F.habit("")],notes:["Note","note",()=>F.note("")],things:["Thing or paper","box",()=>F.thing("")]};
const MORE={xfer:()=>F.tx("",{kind:"xfer",lock:1}),save:y=>F.tx("",{kind:"save",sav:y||(db.S.savs[0]||{}).id,desc:"",lock:1}),back:y=>F.tx("",{kind:"back",loan:y,lock:1}),workoutsPlan:()=>F.workout("",{done:false}),books:()=>F.book(""),people:()=>F.person(""),bills:()=>F.bill(""),incomes:()=>F.bill("",{income:true}),loans:()=>F.loan("",false),lent:()=>F.loan("",true),savs:()=>F.saving(""),accts:()=>F.acct(""),inv:()=>F.inv("")};
const HID={workouts:"fitness",reads:"reading",quran:"prayer",trips:"travel",habits:"habits",notes:"notes",things:"things"};
function addMenu(d,text){const s=sheet(d?"Add on "+dm(d):"Add",Q.quickHtml(text)+`<div class="addg"><button type="button" class="scn cam" data-add="cam">${ic("scan")}Scan a receipt</button><button type="button" class="scf" data-add="file">${ic("img")}<span class="cam">Photo or PDF</span><span class="nocam">Scan a receipt (photo or PDF)</span></button>${Object.entries(ADD).filter(([k])=>!(HID[k]&&(hidden(HID[k])||Pro.shut(HID[k])))&&!(d&&["reads","quran","trips","habits","notes","things"].includes(k))).map(([k,v])=>`<button type="button" data-add="${k}">${ic(v[1])}${esc(v[0])}</button>`).join("")}</div>`);Q.quickBind(s,d);s.el.querySelector(".addg").onclick=e=>{const b=e.target.closest("[data-add]");/* the camera only opens straight from the tap, so before the sheet closes */if(b&&(b.dataset.add==="cam"||b.dataset.add==="file")){F.scan(b.dataset.add,d&&d<=today()?{date:d}:{});s.close();return}if(b){s.close();later(()=>{const k=b.dataset.add;d&&(k==="exp"||k==="inc")?F.tx("",{kind:k,date:d,st:d>today()?"plan":"done"}):ADD[k][2](d)})}}}
/* ---- search ---- */
const SR=[["events","Event",x=>x.title,x=>dmy(x.date)],["tasks","Task",x=>x.title,x=>x.due?dmy(x.due):""],["plans","Plan",x=>x.title,x=>dmy(x.start)],["tx","Money",x=>x.desc||x.cat,x=>`${rm(x.amt)}, ${dmy(x.date)}`],["bills","Bill",x=>x.name,x=>rm(x.amt)],["loans","Loan",x=>x.name,()=>""],["savs","Savings goal",x=>x.name,()=>""],["accts","Account",x=>x.name,()=>""],["inv","Investment",x=>x.name,()=>""],["workouts","Workout",x=>x.title||x.type,x=>dmy(x.date)],["books","Book",x=>x.title,x=>x.author||""],["trips","Trip",x=>x.title,x=>dmy(x.start)],["titems","Trip detail",x=>x.title,x=>(get("trips",x.trip)||{}).title||""],["goals","Goal",x=>x.title,()=>""],["notes","Note",x=>x.title,x=>dmy(x.date)],["habits","Habit",x=>x.name,()=>""],["things","Thing",x=>x.name,x=>[x.what,x.ends?dmy(x.ends):""].filter(Boolean).join(", ")],["shop","Shopping",x=>x.title,x=>x.done?"bought":"to buy"]];
function search(){const s=sheet("Search",`<input type="search" autofocus placeholder="Bills, trips, people, plans" aria-label="Search"><div id="sr"></div>`),i=s.el.querySelector("input"),o=s.el.querySelector("#sr");i.focus();
  const run=()=>{const q=i.value.trim().toLowerCase();const xs=q?SR.flatMap(([l,n,t,d])=>db.S[l].filter(x=>[t(x),x.note,x.body,x.what,x.place,x.cat,...(x.tags||[]).map(g=>"#"+g),...(Array.isArray(x.items)?x.items.map(i=>i.n):[])].join(" ").toLowerCase().includes(q)).map(x=>({l,n,x,t:t(x),d:d(x),at:x.date||x.start||x.due||""}))).concat(Gc.search(q).map(x=>({l:"gcal",n:"Google Calendar",x,t:x.title,d:dmy(x.date),at:x.date}))).sort((a,b)=>b.at.localeCompare(a.at)).slice(0,40):[];
    o.innerHTML=xs.map(r=>`<button type="button" class="row" data-l="${r.l}" data-id="${esc(r.x.id)}"><span class="m"><b>${esc(r.t)}</b><span>${esc([r.n,r.d].filter(Boolean).join(" · "))}</span></span></button>`).join("")||`<p class="empty">${q?"Nothing found.":"Type to search everything in the planner."}</p>`};
  i.oninput=run;run();o.onclick=e=>{const b=e.target.closest("[data-l]");if(!b)return;s.close();later(()=>open_(b.dataset.l,b.dataset.id))}}
const open_=(l,id,z)=>{const m={bills:"bill",loans:"loan"}[l]||l;if(m==="titems"){const t=get("titems",id);if(t){Fam.V.ttab=t.kind;go("#/family/travel/"+t.trip)}}else if(m==="tripEdit")F.trip(id);else if(m==="people")F.person(id);else if(m==="quran")F.quran(id);else F.openItem(m,id,z)};
function zone(){const c=db.S.cfg.salah;form("Prayer times",[{k:"zone",l:"JAKIM zone",t:"sel",o:Life.zoneOpts()},{k:"pages",l:"Qur'an goal, pages a day",t:"num",req:1}],{zone:c.zone,pages:c.pages},{save:v=>{setCfg("salah",v);prayerData()}})}
async function prayerData(){if(!navigator.onLine||hidden("prayer"))return;const z=db.S.cfg.salah.zone,y=+today().slice(0,4),ys=new Set([y]);if(today().slice(5,7)==="12")ys.add(y+1);if(Life.V.ptm)ys.add(+Life.V.ptm.slice(0,4));for(const a of ys)if(!P.hasYear(z,String(a))){const ok=await P.fetchYear(z,String(a)).catch(()=>false);if(ok)again()}}
/* ---- every tap ---- */
const A={...Co.T,coPay:()=>F.tx("",{kind:"exp",lock:1,_fam:true}),
  wk:x=>{fresh=true;wkTop=0;Week.V.w=+x?addDays(Week.start(),+x):"";again()},goWeek:x=>{Week.V.w=x;go("#/plan/week")},
  habit:x=>Days.tapHabit(x),habitDay:(x,y)=>Days.tapHabit(x,y),habitIdea:x=>F.habit("",{name:x}),fast:x=>Days.tapFast(today(),x),fastDay:x=>Days.tapFast(x,"cycle"),qada:()=>Days.qadaForm(),
  revPer:x=>{Days.V.per=x;again()},revAt:x=>{Days.step(+x);again()},revNote:()=>Days.reviewForm(),shareReview:()=>shareReview(),shareGoal:x=>shareGoal(x),
  shopTick:x=>{const i=get("shop",x);put("shop",{...i,done:!i.done});save()},shopAdd:()=>{const i=$("[data-shop]");if(!i.value.trim()){i.focus();return}const v=i.value;i.value="";More.shopAdd(v);i.focus()},shopClear:()=>More.shopClear(),shopSend:()=>More.shopSend(),shopPay:()=>F.tx("",{kind:"exp",desc:"Groceries",cat:"Groceries"}),
  zakatY:x=>{More.V.zy=+x;again()},zakatSet:()=>More.zakatForm(),zakatLink:()=>More.zakatLink(),zakatPay:x=>F.tx("",{kind:"exp",desc:"Zakat",cat:"Zakat & donations",amt:x,rel:"zakat"}),fcDays:x=>More.setFc({days:+x}),fcOn:x=>More.setFc({[x]:(db.S.cfg.app.fc||{})[x]===false}),
  tripOn:(x,y)=>F.trip("",{start:x,end:y}),brAll:()=>{Fam.V.all=true;again()},calOut:()=>Q.calOut(),calIn:()=>Q.calIn(),bankIn:()=>Pro.need(()=>Q.bankIn()),dooitIn:()=>Q.dooitIn(),captured:()=>Q.captured(),captureSetup:()=>Pro.gate(()=>Q.captureSetup()),pro:()=>Pro.proSheet(),proPay:()=>Pro.paySheet(),proCodes:()=>Pro.codes(),proReceipt:()=>Pro.myReceipts(),
  blur:()=>{const on=!document.documentElement.dataset.blur;Set_.setBlur(on);again()},homeSet:()=>form("What the Overview shows",[{k:"on",t:"multi",o:CARDS},{k:"_",t:"note",l:"Whole sections, such as Fitness or Zakat, are switched on and off under Settings."}],{on:CARDS.map(c=>c[0]).filter(k=>!off(k))},{save:v=>setCfg("app",{home:CARDS.map(c=>c[0]).filter(k=>!v.on.includes(k))})}),
  notify:x=>Nt.turn(x).then(p=>{toast(!Nt.cfg()[x]?"This reminder is off":p==="granted"?"Reminders are on":p==="denied"?"Notifications are blocked. Allow them for this site in your browser or phone settings.":p==="unsupported"?"This device cannot show notifications from a web page. On iPhone, add the planner to the Home Screen first.":"Allow notifications first");again()}),
  notifyPrayer:x=>{const c=Nt.cfg(),p=new Set(c.prayers);p.has(x)?p.delete(x):p.add(x);Nt.setNote({prayers:[...p]});Nt.check();Push.plan(true);again()},
  notifyLead:x=>{Nt.setNote({lead:+x});Push.plan(true);again()},notifyTest:()=>Set_.tryTest(again),notifyOn:()=>Push.connect().then(ok=>{toast(ok?"Reminders now reach this phone with the planner closed":"This phone could not be connected. Check the internet and try again.");if(ok)Push.plan(true);again()}),
  state:x=>Set_.pickState(x),school:()=>setCfg("app",{school:db.S.cfg.app.school===false}),rcloud:()=>Set_.receiptSync(),snaps:()=>Set_.snaps(),
  go:x=>go(x),sec:x=>go(x==="home"?"#/home":`#/${x}/${last[x]||""}`),addMenu,search,cloud:()=>{if(Sync.Y.ses&&!db.demo&&Sync.Y.state!=="setup"){Sync.syncNow().then(()=>toast(Sync.label()))}else go("#/settings")},
  add:(x,y)=>{const f=()=>MORE[x]?MORE[x](y):ADD[x][2]();({reads:1,books:1,inv:1})[x]?Pro.need(f):f()},newGoal:x=>F.goal("",x==="main"),glog:(x,y)=>F.glog(x,y),open:(x,y,z)=>open_(x,y,z),edit:(x,y)=>open_(x,y),
  task:x=>{const t=get("tasks",x);if(!t)return;const n={...t,done:!t.done};if(n.done)n.doneOn=today();else delete n.doneOn;put("tasks",n);const x2=n.done&&n.rep&&n.due?nextTask(n):null;if(x2)put("tasks",x2);else if(!n.done&&t.next&&get("tasks",t.next)&&!get("tasks",t.next).done){del("tasks",t.next)}save();if(n.done)toast(x2?`Done. Next: ${dm(x2.due)}`:"Done",["Undo",()=>{put("tasks",t);if(x2)del("tasks",x2.id);save()}])},
  woDone:x=>{const w=get("workouts",x);put("workouts",{...w,done:true});save();toast("Workout done",["Undo",()=>{put("workouts",w);save()}],["Details",()=>F.workout(x)])},
  payBill:(x,y)=>F.payBill(x,y||today().slice(0,7)),payLoan:(x,y)=>F.tx("",{kind:"loan",loan:x,amt:y||"",desc:"",lock:1}),
  yr:x=>{Plan.V.year=Plan.curYear()+ +x;again()},mo:x=>{Plan.V.month=ymAdd(Plan.V.month,+x);again()},goMonth:x=>{Plan.V.month=x;Plan.V.day="";R.v==="month"?again():go("#/plan/month")},goDay:x=>{Plan.V.month=x.slice(0,7);Plan.V.day=x;go("#/plan/month")},pickDay:x=>{Plan.V.day=x;again()},
  ltab:x=>{Life.V.tab=x;history.replaceState(null,"","#/life/prayer"+(x==="today"?"":"/"+x));fresh=true;again()},salah:(x,y)=>Life.cycle(x,y),ptm:x=>{Life.V.ptm=ymAdd(Life.V.ptm,+x);again();prayerData()},zone,compass:()=>Qi.compass(),locate:()=>Qi.locate(),setZone:x=>{Qi.setZone(x);prayerData()},
  fm:x=>{Life.V.fm=ymAdd(Life.V.fm,+x);again()},fitGoal:()=>form("Weekly goal",[{k:"days",l:"Active days",t:"num",req:1},{k:"mins",l:"Minutes",t:"num",req:1,h:1},{k:"km",l:"Distance (km)",t:"num",h:1}],{...db.S.cfg.fit},{save:v=>setCfg("fit",v)}),
  strava:()=>F.pickFile(".csv,.gpx,text/csv,application/gpx+xml",async f=>{try{const t=await f.text(),xs=/^\s*</.test(t)?[gpx(t)]:strava(t),neu=xs.filter(x=>!get("workouts",x.id));for(const x of neu)put("workouts",x);save();if(neu.length)Life.V.fm=neu.map(x=>x.date).sort().pop().slice(0,7);again();toast(neu.length?`${neu.length} activities added${xs.length>neu.length?`, ${xs.length-neu.length} were already here`:""}`:"These activities are already here",...(neu.length?[["Undo",()=>{for(const x of neu)db.S.workouts=db.S.workouts.filter(w=>w.id!==x.id);save()}]]:[]))}catch(e){toast(e.message)}}),
  rtab:x=>{Fam.V.rtab=x;again()},readBook:x=>F.read("",x),ttab:x=>{Fam.V.ttab=x;again()},titem:x=>F.titem((get("titems",x)||{}).trip,"",x),titemNew:(x,y)=>F.titem(x,y),tcheck:x=>{const t=get("titems",x);put("titems",{...t,done:!t.done});save()},
  payIn:x=>{const p=ownPay("").find(y=>y.id===x);if(p)F.payIn(p)},payFix:x=>{const t=get("tx",x);if(!t)return;put("tx",{...t,tax:"own"});save();toast("Counted once now",["Undo",()=>{put("tx",t);save()}])},
  histMore:()=>{Mon.V.n+=200;again()},mtab:x=>{Mon.V.tab=x;Mon.V.n=200;history.replaceState(null,"","#/money/finance/"+x);R.id=x;render();toY(0)},mk:x=>{Mon.V.k=ymAdd(Mon.V.k,+x);again()},cat:x=>{Mon.V.cat=x;again()},cats:()=>F.cats(),catNew:()=>F.catNew(),rcp:x=>F.showReceipt(x),rcAdd:x=>F.attach(x),scan:x=>F.scan(x),invSel:x=>{Mon.V.inv=Mon.V.inv===x?"":x;again()},invtx:(x,y)=>F.invtx(x,y),
  rPdf:x=>Pro.need(()=>Mon.out(x,"pdf")),rXls:x=>Pro.need(()=>Mon.out(x,"xls")),rView:x=>Pro.need(()=>Mon.preview(x)),
  taxY:x=>{Tax.V.y=+x;again()},taxMe:()=>Tax.details(),taxAmt:()=>Tax.amounts(Tax.taxY()),claimMore:()=>{Tax.V.all=true;again()},claimYes:x=>Tax.confirmClaim(x,true),claimNo:x=>Tax.confirmClaim(x,false),taxAdd:x=>Tax.addClaim(x),taxEdit:x=>Tax.addClaim("",x),taxDrop:x=>Tax.dropClaim(x),taxTyped:x=>Tax.editTyped(x),taxTypedNo:x=>Tax.dropTyped(x),notCost:x=>Tax.notCost(x),taxFold:x=>{Tax.fold(x);again()},
  gcalOn:()=>Vg.connect(),gcalNow:()=>Vg.now(),gcalOff:()=>Vg.disconnect(),
  mfaOn:()=>Mfa.turnOn(),mfaOff:()=>Mfa.turnOff(),
  signIn:()=>Set_.signInForm(),forgot:()=>Set_.forgot(),signOut:()=>{if(confirm("Sign out? Your planner stays on this device."))Push.leave().then(()=>Sync.signOut())},lang:x=>{if(x!==LANG)setLang(x)},syncNow:()=>{Sync.askCouple();return Sync.syncNow().then(()=>{Co.said()||toast(Sync.label())})},backup:()=>Set_.backup(),backupAll:()=>Set_.backup(true),restore:()=>Set_.restore(),coachMode:x=>Set_.coachMode(x),coachCost:x=>{Set_.coachCost(x);again()},theme:x=>{Set_.setTheme(x);again()},showSec:x=>Set_.toggle(x),me:()=>Set_.me(),wipe:()=>Set_.wipe(),wipeMoney:()=>Set_.wipeMoney(),
  demoHere:()=>{setDemo(true,sample());reset();again();toY(0);toast("Sample data. Your own planner is untouched.")},demoOn:()=>{setDemo(true,sample());reset();go("#/home");again();toast("Sample data. Your own planner is untouched.")},demoOff:()=>{setDemo(false);reset();go("#/home");again()}
};
/* the next round of a repeating task; its id is fixed so that two phones make the same one */
function nextTask(t){const root=t.root||t.id,dd=t.dd||+t.due.slice(8);let d=t.due;const step=x=>t.rep==="daily"?addDays(x,1):t.rep==="weekly"?addDays(x,7):t.rep==="monthly"?dayIn(ymAdd(x.slice(0,7),1),dd):dayIn((+x.slice(0,4)+1)+x.slice(4,7),dd);do d=step(d);while(d<today());const id=root+"_"+d;t.next=id;if(get("tasks",id))return null;const n={...t,id,root,dd,due:d,done:false};delete n.doneOn;delete n.next;return n}
function shareReview(){const s=Days.span_(),r=review(s.a,s.b),g=G.mainGoal(+s.b.slice(0,4)),e=s.b>today()?today():s.b,p=g?G.progress(g,e):null;Sh.share(m=>({over:s.name,title:g?g.unit==="RM"&&!m?`My goal for ${g.by.slice(0,4)}`:g.title:"My "+({w:"week",m:"month",y:"year"})[Days.V.per],big:p==null?"":Math.round(p)+"%",sub:(p==null?"":"of the way to the pin")+(m?`${p==null?"":". "}Income ${rm(r.income)}, spent ${rm(r.spent)}`:""),p:p==null?null:p/100,rows:[!hidden("coach")&&r.lessons?["lessons taught",String(r.lessons)]:null,r.tasks?["tasks done",String(r.tasks)]:null,r.workouts?["active time",hm(r.mins)]:null,r.habitP!=null?["habits kept",r.habitP+"%"]:null,r.pages?["pages read",String(r.pages)]:null].filter(Boolean)}),true)}
function shareGoal(id){const g=get("goals",id);if(!g)return;const p=G.progress(g),t=today(),money=g.unit==="RM",left=Math.max(0,Math.round((parse(g.by)-parse(t))/864e5));Sh.share(m=>({over:dmy(t),title:money&&!m?`My goal for ${g.by.slice(0,4)}`:g.title,big:Math.round(p)+"%",sub:p>=100?"Goal reached":"of the way to the pin",p:p/100,rows:[...(money&&!m?[]:[["so far",G.fmt(g,G.valueAt(g))],["target",G.fmt(g,g.target)]]),["days to go",String(left)]]}),money)}
/* once a day, and after every sync: bills on standing instruction, the month's net worth, a copy on this device */
function daily(){if(db.demo)return;const n=autopay();if(n.length){save();toast(n.length===1?`${n[0].desc}: ${rm(n[0].amt)} recorded by itself`:`${n.length} regular payments recorded by themselves`,["See",()=>go("#/money/finance/history")])}snapNet();snapshot(today())}
F.onAuto(()=>{if(!Sync.Y.ses||Sync.Y.state==="ok")daily()});
const badge=()=>{if(!navigator.setAppBadge||db.demo)return;const t=today(),n=db.S.tasks.filter(x=>!x.done&&x.due&&x.due<=t).length+overdue().length;(n?navigator.setAppBadge(n):navigator.clearAppBadge()).catch(()=>{})};
Qi.onPlace(()=>again());Pro.onPro(()=>again());Co.onCouple(()=>again());
const reset=()=>{Week.V.w="";Days.V.per="w";Days.V.at="";More.V.zy=0;fresh=true;Plan.V.year=0;Plan.V.flown=-1;Mon.V.cat="";Mon.V.inv="";Co.V.k=""};
document.addEventListener("click",e=>{const b=e.target.closest("[data-a]");if(!b||b.disabled||b.tagName==="SELECT")return;const f=A[b.dataset.a];if(!f)return;f(b.dataset.x||(b.dataset.a==="addMenu"?undefined:""),b.dataset.y,b.dataset.z)});
document.addEventListener("change",e=>{const t=e.target;if(t.dataset.a==="per"){Mon.V.per=t.value;return}if(t.dataset.bud!=null||t.dataset.fbud!=null){const v=num(t.value);if(v<0||(t.value.trim()&&!/\d/.test(t.value))){toast("Enter an amount");return}if(t.dataset.fbud!=null){Co.setFam(t.dataset.fbud,v);return}setBudget(Mon.V.k,t.dataset.bud,v);delete t.dataset.typing;save()}});
document.addEventListener("input",e=>{if(e.target.dataset.hq!=null){Mon.V.q=e.target.value;again()}});
document.addEventListener("keydown",e=>{if(e.key==="Enter"&&e.target.dataset.shop!=null&&!e.isComposing)A.shopAdd();if(e.key==="Enter"&&(e.target.dataset.bud!=null||e.target.dataset.fbud!=null))e.target.blur();if(e.key==="/"&&!sheetOpen()&&!e.target.matches("input,textarea,select")){e.preventDefault();search()}});
/* ---- moving around: new screens start at the top, "back" returns to where you were ---- */
const pos={};let at=location.hash;history.scrollRestoration="manual";
/* on phones #scr scrolls, on wide screens the page does */
const scr=$("#scr"),toY=y=>{scr.scrollTop=y;scrollTo(0,y)};
for(const t of [window,scr])t.addEventListener("scroll",()=>{pos[at]=scr.scrollTop||scrollY},{passive:true});
/* iOS pushes the whole page up for the keyboard and can forget to bring it back */
const typing=()=>{const e=document.activeElement;return !!e&&e.matches("input,textarea,select")},settle=()=>{if(!typing()&&scrollY&&getComputedStyle(scr).overflowY==="auto")scrollTo(0,0)};
addEventListener("focusout",()=>{setTimeout(settle,60);setTimeout(settle,450)});if(window.visualViewport)visualViewport.addEventListener("resize",settle);
const email=()=>{const m=Sync.fromEmail();if(m)setTimeout(()=>m.bad?Set_.signInForm(true):Set_.resetForm(m),60);return m};
addEventListener("hashchange",()=>{email();const y=step.fwd?0:pos[location.hash]||0;step.fwd=false;at=location.hash;render();toY(y);if(!sheetOpen())$("#main").focus({preventScroll:true})});
addEventListener("resize",(()=>{let w=innerWidth;return()=>{if(innerWidth!==w){w=innerWidth;again()}}})());
/* ---- keeping up to date ---- */
db.subs.push(()=>{again();badge();Sync.soon()});
Sync.Y.on=ch=>{Co.news();if(!Sync.Y.busy)Gc.read();if(R&&R.v==="couple"&&Sync.Y.state==="ok")ch=true;if(Sync.Y.state==="ok"&&!Sync.Y.busy){daily();Push.plan(ch?1:0)}const m=$("#main").contains(document.activeElement)&&document.activeElement.matches("input,textarea");if(ch&&!m)again();else{const d=$("#top .dot");if(d)d.className="dot "+(!Sync.Y.ses?"":{ok:"ok",busy:"busy",err:"err",setup:"err"}[Sync.Y.state]||"");if(R&&R.v==="settings")again()}};
addEventListener("storage",e=>{if(e.key==="miyPlanner.mode"){load();again()}else if(e.key==="miyPlanner.gcal"){Gc.load();changed();again()}else if(e.key&&e.key.startsWith("miyPlanner.")){if(takeOther())again()}else if(e.key==="miyPortal2"&&Coach.fromDevice())again()});
/* Google Calendar: read at the start, when the planner comes back, every ten minutes, and when another phone connected it */
Gc.onRead(ch=>{if(ch)changed();const m=$("#main").contains(document.activeElement)&&document.activeElement.matches("input,textarea");if((ch||R&&R.v==="settings")&&!m)again()});
/* a new day: screens that showed the current month, week or year move along; those the user moved stay */
function newDay(old){const m=old.slice(0,7),y=+old.slice(0,4),now=today(),nm=now.slice(0,7)!==m,ny=+now.slice(0,4)!==y,back=(v,k,was)=>{if(v[k]===was)v[k]=typeof was==="number"?0:""};
  if(Plan.V.day===old||nm)Plan.V.day="";if(nm){back(Plan.V,"month",m);back(Life.V,"ptm",m);back(Life.V,"fm",m);back(Mon.V,"k",m);back(Co.V,"k",m)}if(ny){back(Plan.V,"year",y);back(More.V,"zy",y);back(Tax.V,"y",y)}if(mondayOf(now)!==mondayOf(old))back(Week.V,"w",mondayOf(old));back(Days.V,"at",old)}
const wake=()=>{if(document.hidden){Qi.sleep();return}if(takeOther())again();Gc.read();Coach.fromDevice();if(today()!==lastDay){newDay(lastDay);lastDay=today();again();prayerData();if(!Sync.Y.ses)daily()}else if(["home","prayer"].includes(R.v))again();if(Sync.Y.ses&&Date.now()-Sync.Y.at>60000)Sync.syncNow()};
document.addEventListener("visibilitychange",wake);addEventListener("online",()=>{prayerData();Gc.read();if(Sync.Y.ses)Sync.syncNow()});
setInterval(()=>{if(document.hidden)return;Nt.check();Gc.read();if(today()!==lastDay)return wake();if(["home","prayer"].includes(R.v)&&!sheetOpen()&&!Qi.on())again();if(Sync.Y.ses&&(Date.now()-Sync.Y.at>300000||CC.invite&&R.v==="couple"))Sync.syncNow()},60000);
/* ---- start ---- */
$("#tabs").insertAdjacentHTML("afterend",`<button type="button" id="fab" data-a="addMenu" aria-label="Add">${ic("plus")}</button>`);
load();Sync.loadSync();Gc.load();Co.news();if(!Coach.fromDevice()){const c=Coach.loadCloud();if(c&&Object.keys(c.rows).length)Coach.useCloud(c)}
const sp=new URLSearchParams(location.search),q=sp.get("add"),qt=[sp.get("title"),sp.get("text")].filter(Boolean).join(" ").trim().slice(0,300);if(location.search)history.replaceState(null,"",location.pathname+location.hash);
ownFrom(()=>db.S);alsoOwn(Gc.words);db.subs.push(changed);before.push(changed);
/* with Malay chosen, the first screen waits for the words */
const start=()=>{
const mail=email();render();const askCaptured=()=>{if(Sync.Y.ses&&db.S.cfg.capture.on&&!sheetOpen())Q.captured(true)};setTimeout(askCaptured,2500);setTimeout(()=>Pro.remind(),6000);document.addEventListener("visibilitychange",()=>{if(!document.hidden)setTimeout(askCaptured,1500)});
if(mail){}else if(q==="quick"||qt)setTimeout(()=>addMenu(undefined,qt),60);else if(q&&ADD[q])setTimeout(()=>A.add(q),60);if(!Sync.Y.ses)daily();badge();prayerData();if(Sync.Y.ses)Sync.syncNow();
if(navigator.storage&&navigator.storage.persist)navigator.storage.persist().catch(()=>{});
if("serviceWorker" in navigator&&(location.protocol==="https:"||location.hostname==="localhost")){const had=!!navigator.serviceWorker.controller;navigator.serviceWorker.register("sw.js").catch(()=>{});navigator.serviceWorker.addEventListener("message",e=>{if(e.data&&/^#\//.test(e.data.go||"")&&!sheetOpen())location.hash=e.data.go});navigator.serviceWorker.addEventListener("controllerchange",()=>{if(had)toast("A new version is ready",["Reload",()=>location.reload()])})}};
ready?ready.then(start):start();
