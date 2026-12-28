/* Couple Sharing on the screen: the invite, what is shared, and the family's month. The rules are in couple.js. */
import {tr,MS} from "./lang.js";
import {esc,today,dm,dmy,rm,sum,by,ymAdd,ymName,pct} from "./util.js";
import {db,get,put,save,setCfg,defCfg} from "./store.js";
import {ic,btn,chip,bar,empty,tile,toast} from "./ui.js";
import {C,AUTO,info,isSh,auto,byMe,mark,famMonth,famBudget,nameOf} from "./couple.js";
import * as Sync from "./sync.js";
import {isPro,PRICE,refresh} from "./v-pro.js";
import {catList} from "./money.js";
import {go} from "./ui.js";
export const V={k:""};
const LIST={bill:"bills",loan:"loans"};
/* the small sign on everything that both can see */
export const shMark=(l,x)=>{const r=typeof x==="string"?get(LIST[l]||l,x):x;return isSh(r)?`<span class="shm" title="Shared">${ic("family")}<span class="vh">Shared</span></span>`:""};
const day=t=>new Date(t).toLocaleDateString("en-CA"),SITE="https://planner.nusagolf.com/planner/";
/* what each switch would share when asked to share what is already there */
const OPEN={events:x=>(x.rep&&x.rep!=="none"?!x.until||x.until>=today():x.date>=today()),tasks:x=>!x.done,shop:()=>true,trips:x=>x.end>=today(),goals:x=>!x.src&&x.by>=today(),bills:x=>!x.income&&!x.off,savs:()=>true};
const month=()=>V.k||(V.k=today().slice(0,7));
const mineOnly=l=>l==="spend"?db.S.tx.filter(x=>x.kind==="exp"&&x.st!=="plan"&&x.fam!==info().id&&x.date.slice(0,7)===month()&&!isSh(x.bill&&get("bills",x.bill))):db.S[l].filter(x=>!x.sh&&OPEN[l](x));
const both=l=>l==="spend"?db.S.tx.filter(x=>x.fam===info().id&&x.date.slice(0,7)===month()):db.S[l].filter(isSh);
const PRIV="https://planner.nusagolf.com/privacy/"+(MS?"#bm":"");
const what=`<section class="card"><h2>What you share is up to you</h2><p class="soft sm" style="margin-top:6px">Each of you signs in with your own account and keeps a private planner. You choose what goes to both: shopping, trips, calendar, tasks, goals, bills, savings goals and spending.</p><p class="soft sm" style="margin-top:8px">Never shared: accounts and balances, income, loans, investments, tax, zakat, prayer, habits, fitness, reading and notes.</p><p class="soft sm" style="margin-top:8px">The notice says what the other one can see, and what we keep. <a class="lk" href="${PRIV}" target="_blank" rel="noopener">Privacy notice</a></p></section>`;
const head=(t,s)=>`<div class="head"><div><h1>${t}</h1><p>${s}</p></div></div>`;
const myName=()=>{const a=db.S.cfg.app.name||"",m=(get("people","me")||{}).name||"";return m&&m!=="Me"?m:a};
export function couple(){const i=info();if(i)return together(i);const H=head("Couple Sharing","One Pro for husband and wife");
  if(!Sync.Y.ses)return `${H}<section class="card"><h2>First, your own account</h2><p class="soft sm" style="margin:6px 0 12px">Both of you need an account, so that your planners can meet.</p>${btn("signIn","Sign in or make an account",{c:"p",i:"cloud"})}</section>${what}<p>${btn("demoHere","Try it with sample data",{i:"eye"})}</p>`;
  if(!C.at||C.uid!==Sync.Y.ses.uid){ask();return `${H}<section class="card">${empty(failed?"Could not check. Are you online?":"Checking…",failed?btn("coAsk","Try again",{c:"s"}):"")}</section>${what}`}
  if(C.off)return `${H}<section class="card">${empty("Couple Sharing is not switched on yet.")}</section>${what}`;
  const v=C.invite,inv=!isPro()?`<p class="soft sm" style="margin:6px 0 12px">Inviting is part of Pro, RM ${PRICE} a year. Your husband or wife then has Pro too, at no extra cost.</p><div class="chips wrap">${btn("pro","See Pro",{c:"p"})}${btn("demoHere","Try it with sample data",{i:"eye"})}</div>`
    :v?`<p class="soft sm" style="margin-top:6px">Send this code to your husband or wife. It works once, until ${dmy(day(v.until))}.</p><p class="code" data-notr>${esc(v.code)}</p><div class="chips wrap"><a class="btn p" href="https://wa.me/?text=${encodeURIComponent(tr(letter(v.code)))}" target="_blank" rel="noopener">Send on WhatsApp</a>${btn("coCopy","Copy")}${btn("coCancel","Cancel invite",{c:"d"})}</div>`
    :`<p class="soft sm" style="margin:6px 0 12px">You get a code to send. Pro is then on for both of you, at no extra cost.</p><div class="f"><div><label for="coN">Your name, as they will see it</label><input id="coN" data-fk="coN" maxlength="40" autocomplete="given-name" value="${esc(myName())}"></div><div>${btn("coInvite","Make an invite code",{c:"p"})}</div></div>`;
  return `${H}<div class="g2"><section class="card"><h2>Invite your husband or wife</h2>${inv}</section>
  <section class="card"><h2>Got a code?</h2><p class="soft sm" style="margin:6px 0 12px">You do not need Pro to join.</p><div class="f"><div><label for="coC">Invite code</label><input id="coC" data-fk="coC" autocomplete="off" autocapitalize="characters" spellcheck="false" placeholder="ABCD-EFGH-JKLM"></div><div><label for="coM">Your name, as they will see it</label><input id="coM" data-fk="coM" maxlength="40" autocomplete="given-name" value="${esc(myName())}"></div><div class="note w hide" id="coE" role="alert"></div><div>${btn("coJoin","Join",{c:"p"})}</div></div></section></div>${what}`}
/* ---- the two of them ---- */
function together(i){const S=db.S,k=month(),m=famMonth(k),nm=esc(i.sp.name),left=Math.round((m.budget-m.spent)*100)/100,A={...defCfg().couple.auto,...((S.cfg.couple||{}).auto||{})};
  const cats=[...new Set([...catList(),...Object.keys(m.cats)])],row=f=>{const mine=byMe(f),b=`<b>${esc(f.desc||f.cat||"Payment")}</b><span>${esc([dm(f.date),f.cat,mine?"Me":i.sp.name].filter(Boolean).join(" · "))}</span>`;return `<${mine?`button type="button" data-a="open" data-x="tx" data-y="${esc(f.id)}"`:"div"} class="row"><span class="m">${b}</span><span class="amt mv">${rm(f.amt)}</span></${mine?"button":"div"}>`};
  return `${head("You and "+nm,i.since?`Sharing since ${dmy(day(i.since))}`:"Couple Sharing")}
  ${i.on?"":`<p class="note w">Sharing is paused, because neither of you has Pro now. You both still see everything that was shared, and nothing is deleted. ${btn("pro","See Pro",{c:"s"})}</p>`}
  <div class="mh"><button type="button" class="btn s" data-a="coMk" data-x="-1" aria-label="Previous month">${ic("left")}</button><h2 style="flex:1;text-align:center">${ymName(k)}</h2><button type="button" class="btn s" data-a="coMk" data-x="1" aria-label="Next month">${ic("right")}</button></div>
  <div class="tiles">${tile("Spent together",rm(m.spent))}${tile("Paid by me",rm(m.mine))}${tile("Paid by "+i.sp.name,rm(m.theirs))}${tile("Left in budget",m.budget?rm(left):"–",m.budget?`of ${rm(m.budget)}`:"No budget yet","k")}</div>
  <div class="side"><section class="card"><h2>Family budget</h2><p class="soft sm">Both of you can change it. It stays the same every month until you do.</p><table class="bud"><thead><tr><th>Category</th><th>Budget (RM)</th><th class="r">Used</th></tr></thead><tbody>${cats.map(n=>{const c=m.cats[n]||{budget:0,used:0};return `<tr><td>${esc(n)}<div style="margin-top:5px;max-width:240px">${bar(pct(c.used,c.budget||c.used||1),{over:c.budget>0&&c.used>c.budget})}</div></td><td><input inputmode="decimal" data-fbud="${esc(n)}" data-fk="fb-${esc(n)}" value="${c.budget||""}" placeholder="0" aria-label="Budget for ${esc(n)}"${i.on?"":" disabled"}></td><td class="r mv ${c.budget&&c.used>c.budget?"bad":""}">${c.used?rm(c.used):"–"}</td></tr>`}).join("")}</tbody></table></section>
  <div class="stk"><section class="card"><div class="ch"><h2>Family spending</h2>${i.on?btn("coPay","Add",{i:"plus",c:"s"}):""}</div>${m.xs.slice().sort(by("date","id")).reverse().slice(0,60).map(row).join("")||empty("Nothing counted for the family in this month.")}<p class="soft sm" style="margin-top:8px">Payments of shared bills are counted by themselves. For anything else, switch on “Count in our family budget” when you add it.</p></section></div></div>
  <section class="card"><h2>What you share</h2><p class="soft sm" style="margin:4px 0 8px">Switch on what is shared by itself when you add something new. You can still choose for each one.</p>${AUTO.map(([l,n])=>{const a=both(l).length,x=i.on?mineOnly(l).length:0;return `<div class="row"><label class="tg m"><input type="checkbox" data-a="coAuto" data-x="${l}"${A[l]?" checked":""}${i.on?"":" disabled"}><span>${n}<small class="soft">${l==="spend"?`${a} of mine this month`:`${a} shared`}</small></span></label>${x?btn("coAll",`Share ${x} more`,{x:l,c:"s"}):""}</div>`}).join("")}
  <p class="soft sm" style="margin-top:10px">Both of you can change, tick and delete what is shared. Only the one who shared it can make it private again. Accounts, balances, income, loans, investments, tax, zakat, prayer, habits, fitness, reading and notes are never shared.</p></section>
  ${db.demo?"":`<section class="card"><h2>Stop sharing</h2><p class="soft sm" style="margin:4px 0 12px">You both keep a copy of everything shared, in your own planner. ${nm} no longer sees what you change.</p>${btn("coLeave","Stop sharing",{c:"d"})}</section>`}`}
export function setFam(cat,v){const i=info(),k=month(),cats={...famBudget(k)};if(v>0)cats[cat]=Math.round(v*100)/100;else delete cats[cat];const o=get("fbuds",k);put("fbuds",{id:k,cats,sh:i.id,own:o&&o.own||i.uid});save()}
/* ---- taps ---- */
let failed=false,busy=false,redraw=()=>{};export const onCouple=f=>{redraw=f};
function ask(){if(busy||failed)return;busy=true;Sync.couple(true).then(()=>{failed=false},()=>{failed=true}).finally(()=>{busy=false;redraw()})}
const letter=c=>`Let's share our family planner: shopping, trips, calendar and bills in one place.\n\n1. Open ${SITE} and make your own account.\n2. Go to Family, Couple.\n3. Type this code: ${c}\n\nThe code works once, for 7 days.`;
const $=s=>document.querySelector(s),offline=()=>toast("That did not work. Are you online?");
async function run(b,f){if(busy)return;busy=true;if(b)b.disabled=true;try{await f()}catch(e){/pro needed/i.test(e.message)?toast("Pro is needed to invite"):offline()}finally{busy=false;if(b)b.disabled=false;redraw()}}
export const T={
  coAsk:()=>{failed=false;redraw()},
  coInvite:()=>{const i=$("#coN"),n=i.value.trim();if(!n){toast("Type your name first");i.focus();return}run($("[data-a=coInvite]"),()=>Sync.invite(n))},
  coCopy:async()=>{try{await navigator.clipboard.writeText(C.invite.code);toast("Code copied")}catch(e){toast(C.invite.code)}},
  coCancel:()=>run(null,Sync.cancelInvite),
  coJoin:()=>{const c=$("#coC"),m=$("#coM"),box=$("#coE"),say=t=>{box.textContent=t;box.classList.remove("hide")};if(c.value.replace(/[^a-z0-9]/gi,"").length!==12){say("A code has 12 letters and numbers.");c.focus();return}if(!m.value.trim()){say("Type your name first.");m.focus();return}
    const code=c.value,name=m.value.trim();if(busy)return;busy=true;Sync.join(code,name).then(r=>{busy=false;if(!r.ok){say({self:"This is your own code. Send it to your husband or wife.",mine:"You are already sharing with someone.",wait:"Too many wrong codes. Try again in an hour.",pro:"The Pro of the person who invited you has ended."}[r.why]||"This code is not right, or it is too old. Ask for a new one.");return}redraw();Sync.syncNow()},()=>{busy=false;say("Could not check the code. Are you online?")})},
  coMk:x=>{V.k=ymAdd(month(),+x);redraw()},
  coAuto:x=>{const c={...defCfg().couple,...db.S.cfg.couple};setCfg("couple",{auto:{...c.auto,[x]:!c.auto[x]}})},
  coAll:l=>{const xs=mineOnly(l);if(!xs.length)return;const i=info(),t=l==="spend"?"tx":l;for(const x of xs)put(t,l==="spend"?{...x,fam:i.id}:mark(x,true,l));save();toast(`${xs.length} shared with ${i.sp.name}`,["Undo",()=>{for(const x of xs)if(get(t,x.id))put(t,x);save()}])},
  coLeave:()=>{const i=info();if(!confirm(`Stop sharing with ${i.sp.name}? You both keep a copy of everything shared.`))return;run($("[data-a=coLeave]"),Sync.leave)}
};
/* said once when it starts or ends, on both phones */
let was=null,told=false;/* true once after the message, so that nothing is said over it */export const said=()=>{const t=told;told=false;return t};
export function news(){if(db.demo||!Sync.Y.ses)return;const now=C.id;if(was===null||was===now){was=now;return}was=now;told=true;/* Pro may come or go with it */refresh().catch(()=>{});now?toast(`You and ${C.sp.name} now share`,["Choose what",()=>go("#/family/couple")]):toast("Sharing has stopped. You both keep a copy.")}
export const setCard=()=>`<section class="card"><h2>Couple Sharing</h2><p class="soft sm" style="margin:4px 0 12px">${info()?`You share with ${esc(info().sp.name)}.`:"One Pro for husband and wife, with shared shopping, trips, calendar, bills and budget."}</p>${btn("go",info()?"See what is shared":"Set up",{x:"#/family/couple",i:"family"})}</section>`;
export {nameOf};
