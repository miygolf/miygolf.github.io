/* Nusa Planner Pro: one year at a time, opened with a code. Who has Pro is kept on the server (supabase_pro.sql).
   Automatic capture is locked there too. The other Pro tools work on the device, so they are locked on the screen only. */
import {android,esc,today,addDays,dmy,rm} from "./util.js";
import {db} from "./store.js";
import {sheet,toast,ic,btn,empty} from "./ui.js";
import {C as CC} from "./couple.js";
import {Y,proStatus,redeem,receipts,makeCode,listCodes,stopCode} from "./sync.js";
import {showReceipt,pickReceipt,receiptNo} from "./receipt.js";
import {giveFile,download} from "./report.js";
export const PRICE=79;
/* what Pro opens: key, name, what it does. The same names stand on the website, nusa-planner/compare/. */
export const TOOLS=[["couple","Couple Sharing","One Pro for husband and wife. Share shopping, trips, calendar, bills, savings and a family budget."],
["capture","Automatic capture","Your bank and e-wallet payments arrive by themselves. You check them and tap Add."],
["bank","Bank statement reading","Bring in a whole statement at once. Payments you already recorded are left out."],
["ahead","Coming weeks","See what your accounts will hold over the next 30, 60 or 90 days, before the money runs short."],
["worth","Net worth","What you have minus what you owe, kept at the end of every month."],
["who","Spending by person","See what each person in the family costs, month by month."],
["invest","Investments","Keep what you put in next to what it is worth: ASB, unit trusts, gold and shares."],
["tax","Income tax estimate","See your tax for the year, and which reliefs you can still use."],
["zakat","Zakat guide","Works out zakat on your income and savings, and what is left to pay."],
["reading","Family library and reading log","Every book in the house, who is reading it, and how far they are."],
["reports","PDF, Excel and printed reports","Your money as a clean report, to save, print or send."]];
const tool=k=>TOOLS.find(t=>t[0]===k);
const KEY="miyPlanner.pro",SITE="https://planner.nusagolf.com/",WA="https://wa.me/60198728829?text=";
let P={},seen=0;try{P=JSON.parse(localStorage.getItem(KEY)||"{}")||{}}catch(e){}
/* is Pro open here? The sample shows everything. The last answer is kept, so it also works offline until the year is over. */
export function isPro(){if(db.demo)return true;const s=me();return !!(s.off||s.owner||(s.pro&&(!s.until||Date.parse(s.until)>Date.now())))}
/* a screen, or the last part of its address, that is closed now */
export const shut=k=>!!tool(String(k).split("/").pop())&&!isPro();
/* what we know about the person signed in now; {} before the first answer */
const me=()=>Y.ses&&P.uid===Y.ses.uid?P:{};
const day=t=>new Date(t).toLocaleDateString("en-CA"),kindName=k=>k==="student"?"Student":"Paid";
export async function refresh(){if(!Y.ses||db.demo)return me();const uid=Y.ses.uid,was=isPro();let s;
  try{s=await proStatus()}catch(e){if(e.status!==404)throw e;s={off:true}}
  if(!Y.ses||Y.ses.uid!==uid)return me();P={...s,uid};seen=Date.now();try{localStorage.setItem(KEY,JSON.stringify(P))}catch(e){}if(isPro()!==was)redraw();return P}
/* Settings and a closed screen ask at most every ten minutes */
let asking=false;export function freshen(then){if(!Y.ses||db.demo||asking||(P.uid===Y.ses.uid&&Date.now()-seen<6e5))return;asking=true;const was=JSON.stringify(me());refresh().then(()=>{if(JSON.stringify(me())!==was)then()}).catch(()=>{seen=Date.now()-54e4}).finally(()=>{asking=false})}
/* run f if Pro is open here, otherwise ask once more or show what Pro is */
export const need=f=>isPro()?f():Y.ses?gate(f):proSheet();
/* what stands in place of a closed screen */
const KEPT={invest:["investment","inv"],reading:["book","books"]};
export function wall(k,title){const [,n,what]=tool(k),wait=Y.ses&&P.uid!==Y.ses.uid,c=KEPT[k]&&db.S[KEPT[k][1]].length;
  return `${title?`<div class="head"><h1>${esc(title)}</h1></div>`:""}<section class="card wall">${wait?empty("Checking if you have Pro. This needs internet once."):`<span class="lock">${ic("lock")}</span><h2>${esc(n)}</h2><p>${esc(what)}</p><p class="soft sm">Part of Pro. RM ${PRICE} a year, free for our golf students.</p>
  <div class="chips wrap">${btn("pro","See Pro",{c:"p"})}${btn("demoHere","Try it with sample data",{i:"eye"})}</div>${c?`<p class="note">Your ${c} ${KEPT[k][0]}${c===1?" is":"s are"} still here. Search finds ${c===1?"it":"them"}, and your backup file has ${c===1?"it":"them"} too.</p>`:""}`}</section>`}
/* run f only with Pro, asking the server first */
export async function gate(f){if(!Y.ses||db.demo){f();return}let s;try{s=await refresh()}catch(e){toast("Could not check. Are you online?");return}s.off||s.pro?f():proSheet()}
export function remind(){if(!Y.ses||db.demo)return;refresh().then(s=>{if(s.off||s.owner||!s.until)return;const u=day(s.until),t=today();if(u>addDays(t,14)||u<addDays(t,-14))return;const k="miyPlanner.proSaid";try{if(localStorage.getItem(k)===t)return;localStorage.setItem(k,t)}catch(e){}
  toast(s.pro?`Pro ends on ${dmy(u)}`:"Pro has ended. Your records are all still here.",["Renew",proSheet])}).catch(()=>{})}
export function card(){const s=me();if(s.off)return "";const until=s.until&&dmy(day(s.until));
  const t=db.demo||!Y.ses?`RM ${PRICE} a year, free for our golf students. Sign in to use a code.`:s.owner?"You are the owner, so Pro is always on.":s.pro&&s.kind==="couple"?`On through ${esc(CC.sp.name||"your husband or wife")}${until?`, until ${until}`:""}.`:s.pro?`On until ${until}.${s.kind==="student"?" Free for students.":""}`:s.until?`Ended on ${until}. Your records are all still here.`:`Opens ${TOOLS.length} more tools, such as automatic capture, tax and reports. RM ${PRICE} a year, free for our golf students.`;
  return `<section class="card"><h2>Nusa Planner Pro</h2><p class="soft sm" style="margin:4px 0 12px">${t}</p><div class="chips wrap">${s.owner?btn("proCodes","Pro codes",{c:"p"}):btn("pro",s.pro?"Add a year":s.until?"Renew":"See Pro",{c:s.pro?"":"p"})}${!db.demo&&s.kind==="paid"&&!s.owner?btn("proReceipt","Receipt",{i:"bill"}):""}</div></section>`}
/* the buyer's own receipts, from the server */
export async function myReceipts(){try{pickReceipt(await receipts()||[])}catch(e){toast(e.status===404?"Receipts are not switched on yet.":"Could not load the receipt. Are you online?")}}
export function proSheet(){const s=me(),until=s.until&&dmy(day(s.until));
  const w=sheet("Nusa Planner Pro",`<div class="f"><div>${s.pro?`<p class="note g">Pro is on until ${until}.</p>`:s.until?`<p class="note w">Pro ended on ${until}. Your records are all still here.</p>`:""}<p style="font-size:26px;font-weight:720;margin-top:${s.until?14:0}px">RM ${PRICE} <span class="soft" style="font-size:16px;font-weight:500">for one year</span></p>
    <ul class="tools">${TOOLS.map(t=>`<li>${ic("check")}${esc(t[1])}</li>`).join("")}</ul>
    <p class="soft sm" style="margin-top:12px">Automatic capture works on an iPhone with iOS 27. The Android way is new and still being tested, so ask us before you buy. Everything else in the planner is free. Full refund within 7 days of paying.</p>
    <p class="sm" style="margin-top:8px"><a href="${SITE}compare/" target="_blank" rel="noopener">Compare Free and Pro</a></p></div>
    <div class="chips wrap">${btn("proPay","Buy Pro",{c:"p"})}<a class="btn" href="${WA}${encodeURIComponent("Hi, I have a question about Nusa Planner Pro.")}" target="_blank" rel="noopener">Ask us first</a></div>
    ${Y.ses&&!db.demo?`<div><label for="prC">Your code</label><input id="prC" autocomplete="off" autocapitalize="characters" spellcheck="false" placeholder="ABCD-EFGH-JKLM"><small>Our golf students get a free code. Ask your coach.</small></div><div class="note w hide" id="prM" role="alert"></div>`:`<div class="note">Have a code? Sign in first, in Settings.</div>`}</div>`,Y.ses&&!db.demo?`<button type="button" class="btn p" id="prG">Use this code</button>`:"");
  const g=w.el.querySelector("#prG");if(!g)return;const c=w.el.querySelector("#prC"),m=w.el.querySelector("#prM"),say=t=>{m.textContent=t;m.classList.remove("hide")};
  const go=async()=>{if(c.value.replace(/[^a-z0-9]/gi,"").length!==12){say("A code has 12 letters and numbers.");return}g.disabled=true;let r;try{r=await redeem(c.value)}catch(e){say(e.status===404?"Pro is not switched on yet.":"Could not check the code. Are you online?");return}finally{g.disabled=false}
    if(!r||!r.ok){say({used:"This code was already used by someone else.",yours:"You have already used this code.",stopped:"This code was stopped. Ask us for a new one.",wait:"Too many wrong codes. Try again in an hour."}[r&&r.why]||"This code is not right. Check it and try again.");return}
    P={...r,uid:Y.ses.uid};seen=Date.now();try{localStorage.setItem(KEY,JSON.stringify(P))}catch(e){}w.close();redraw();const on=`Pro is on until ${dmy(day(r.until))}`;toast(on);
    /* a paid code brings its receipt at once; without it (no internet now) it stays under Settings */
    if(r.kind==="paid"&&!r.owner)try{const l=await receipts();if(l&&l[0]){showReceipt(l[0]);toast(on)}}catch(e){}};
  g.onclick=go;c.onkeydown=e=>{if(e.key==="Enter"&&!e.isComposing)go()}}
/* how to pay: the owner's own DuitNow QR (icons/duitnow-qr.png), unchanged, so the buyer types the amount. The owner checks the payment and sends the code. */
export function paySheet(){const w=sheet("Buy Pro",`<div class="f">${Y.ses&&!db.demo?"":`<div class="note">You need a free account to use the code. Make it in Settings, before or after you pay.</div>`}
    <div><h3>1. Pay RM ${PRICE}</h3><img src="icons/duitnow-qr.png" alt="DuitNow QR of MIY GOLF TRADING" width="467" height="660" style="display:block;width:min(100%,264px);height:auto;margin:10px auto;border-radius:12px;background:#fff">
    <p class="sm">Scan it with your bank or e-wallet app, and type RM ${PRICE} as the amount. Check that the name is MIY GOLF TRADING before you pay.</p>
    <p class="soft sm" style="margin:8px 0 10px">On this phone? Save the QR, open your bank or e-wallet app, tap Scan, then choose the picture from your photos.</p><button type="button" class="btn" id="ppS">${ic("down")}Save the QR</button></div>
    <div><h3>2. Send us the payment slip</h3><p class="soft sm" style="margin:4px 0 10px">Add your name. It is printed on your receipt.</p><a class="btn p" href="${WA}${encodeURIComponent(`Hi, I have paid RM ${PRICE} for Nusa Planner Pro (one year). I am sending the payment slip here.\n\nName for the receipt: `)}" target="_blank" rel="noopener">Send on WhatsApp</a></div>
    <div><h3>3. Type your code</h3><p class="soft sm" style="margin-top:4px">We check the payment by hand and send you a code. Type it in Settings, Nusa Planner Pro. Your receipt opens at once.</p></div></div>`),b=w.el.querySelector("#ppS");let f=null;
  /* Android's share list has no "save to photos", so there it is a download */
  const give=async()=>{const r=android()?download(f):await giveFile(f);if(r==="tap")toast("Your file is ready",["Save",give]);else if(r==="saved")toast("Saved to your downloads")};
  b.onclick=async()=>{try{f=f||new File([await(await fetch("icons/duitnow-qr.png")).blob()],"Nusa-Planner-Pro-DuitNow-QR.png",{type:"image/png"});await give()}catch(e){toast("The file could not be made")}}}
let redraw=()=>{};export const onPro=f=>{redraw=f};
/* ---- the owner's page: make codes, see who used them ---- */
const invite=(c,x)=>`Your Nusa Planner Pro code: ${c}\n\n1. Open ${SITE}planner/ and sign in.\n2. Go to Settings, Nusa Planner Pro.\n3. Type the code.\n\nIt lasts one year from that day. Set-up guide: ${SITE}capture/${x&&x.no?`\n\nYour receipt ${receiptNo(x)} opens when you use the code. It stays in Settings, Nusa Planner Pro.`:""}`;
export async function codes(){let kind="paid",list=null,made="";
  const w=sheet("Pro codes",`<div class="f"><div><span class="fl">For</span><div class="seg" role="group" id="pcK"><button type="button" data-v="paid" aria-pressed="true">Paid, RM ${PRICE}</button><button type="button" data-v="student" aria-pressed="false">Student, free</button></div></div>
    <div><label for="pcN">Name</label><input id="pcN" autocomplete="off" maxlength="80"><small id="pcH">It is printed on the receipt.</small></div><div><button type="button" class="btn p" id="pcG">Make a code</button></div><div id="pcM"></div><div id="pcL"><p class="soft sm">Loading…</p></div></div>`),q=x=>w.el.querySelector(x);
  const acts=c=>{const x=(list||[]).find(y=>y.code===c);return `<button type="button" class="btn s" data-cp="${esc(c)}">Copy</button><a class="btn s" href="https://wa.me/?text=${encodeURIComponent(invite(c,x))}" target="_blank" rel="noopener">WhatsApp</a>`},paper=x=>x&&x.no?`<button type="button" class="btn s" data-rc="${esc(x.code)}">Receipt</button>`:"";
  const draw=()=>{q("#pcM").innerHTML=made?`<div class="note g"><p style="font-size:22px;font-weight:700;letter-spacing:.03em">${esc(made)}</p><div class="chips wrap" style="margin-top:8px">${acts(made)}${paper((list||[]).find(x=>x.code===made))}</div></div>`:"";if(!list)return;
    const live=list.filter(x=>!x.stopped),bought=live.filter(x=>x.kind==="paid"),paid=bought.length,free=live.length-paid,left=live.filter(x=>!x.used).length;
    q("#pcL").innerHTML=list.length?`<h3>${paid} paid (${rm(bought.reduce((a,x)=>a+(+(x.amount??PRICE)),0))}), ${free} student${free===1?"":"s"}</h3><p class="soft sm">${left?`${left} code${left===1?"":"s"} not used yet.`:"All codes are used."}</p>${list.map(x=>`<div class="row" style="flex-wrap:wrap"><span class="m" style="flex-basis:100%"><b>${esc(x.note||"No name")}</b><span>${kindName(x.kind)} · ${esc(x.code)}${x.no?` · ${receiptNo(x)}`:""}<br>${x.stopped?`Stopped on ${dmy(day(x.stopped))}`:x.used?`Used by ${esc(x.email||"a deleted account")}${x.until?`, Pro until ${dmy(day(x.until))}`:""}`:"Not used yet"}</span></span>${x.stopped&&!x.no?"":`<span class="chips wrap">${x.used||x.stopped?"":acts(x.code)}${paper(x)}${x.stopped?"":`<button type="button" class="btn s d" data-st="${esc(x.code)}">Stop</button>`}</span>`}</div>`).join("")}`:`<p class="soft sm">No codes yet. Make the first one above.</p>`};
  const load=async()=>{try{list=await listCodes()||[];draw()}catch(e){const l=q("#pcL");if(l)l.innerHTML=`<p class="note w">Could not load the codes. Are you online?</p>`}};
  w.el.addEventListener("click",async e=>{const t=e.target,v=t.closest("[data-v]"),cp=t.closest("[data-cp]"),st=t.closest("[data-st]"),g=t.closest("#pcG"),rc=t.closest("[data-rc]");
    if(v){kind=v.dataset.v;q("#pcK").querySelectorAll("button").forEach(b=>b.setAttribute("aria-pressed",String(b===v)));q("#pcH").textContent=kind==="paid"?"It is printed on the receipt.":"Only you see it."}
    else if(rc)showReceipt(list.find(y=>y.code===rc.dataset.rc));
    else if(cp){try{await navigator.clipboard.writeText(cp.dataset.cp);toast("Code copied")}catch(err){toast(cp.dataset.cp)}}
    else if(g){g.disabled=true;try{made=await makeCode(kind,q("#pcN").value.trim(),PRICE);q("#pcN").value="";draw();await load()}catch(err){toast("Could not make a code. Are you online?")}g.disabled=false}
    else if(st){const x=list.find(y=>y.code===st.dataset.st);if(!confirm(x.used?`Take back the year from ${x.note||x.email||"this person"}? Their automatic capture stops if no time is left.`:"Stop this code? It can no longer be used."))return;st.disabled=true;try{await stopCode(x.code);if(made===x.code)made="";await load();toast("Code stopped")}catch(err){st.disabled=false;toast("Could not stop the code. Are you online?")}}});
  await load()}
