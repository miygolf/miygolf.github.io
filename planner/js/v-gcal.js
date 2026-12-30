/* Google Calendar: the card in Settings, connecting, and one event */
import {esc,dmy,ddm,t12,pad,iso,today,addDays} from "./util.js";
import {db} from "./store.js";
import {btn,form,sheet,toast,ic} from "./ui.js";
import {Y,portalLink} from "./sync.js";
import * as Gc from "./gcal.js";
const clock=t=>{const d=new Date(t);return t12(pad(d.getHours())+":"+pad(d.getMinutes()))};
export function gcalCard(){const G=Gc.G,url=Gc.link(),p=t=>`<p class="soft sm" style="margin:4px 0 12px">${t}</p>`,same=G.url===url,n=Gc.coming();
  const st=Gc.reading()?"Reading your calendar…":!Y.ses||Y.out?"Sign in again to keep reading your calendar.":same&&G.err?G.err:same&&G.at?`Read ${iso(new Date(G.at))===today()?"today":dmy(iso(new Date(G.at)))} at ${clock(G.at)}. ${n} ${n===1?"event":"events"} coming up.`:"Not read yet.";
  return `<section class="card" id="gcal"><h2>Google Calendar</h2>${url?`<p class="${same&&G.err&&!Gc.reading()?"note w":"soft sm"}" role="status" style="margin:4px 0 12px">${esc(st)}</p><div class="chips wrap">${Y.ses&&!Y.out?btn("gcalNow","Read it now",{i:"loop"}):btn("signIn","Sign in",{c:"p",i:"cloud"})}${btn("gcalOff","Disconnect",{c:"d"})}</div>`:
    `${p("See your Google Calendar inside your planner, with a warning when two things are at the same time. The planner only reads it; it never changes it.")}${db.demo?p("Leave the sample first, then connect it."):Y.ses&&!Y.out?btn("gcalOn","Connect my calendar",{c:"p",i:"plan"}):`${p("This needs an account, because our server reads the calendar for you.")}${btn("signIn","Sign in or make an account",{c:"p",i:"cloud"})}`}`}</section>`}
const done=ok=>toast(ok?`Google Calendar is connected. ${Gc.coming()} events coming up.`:!navigator.onLine?"Saved. Your calendar is read when you are online.":Gc.G.err||"Could not read the calendar. Try again.",...(ok?[]:[["OK",()=>{}]]));
export function connect(){const s=form("Connect Google Calendar",[
    {k:"_",t:"html",html:()=>`<ol class="sm" style="padding-left:18px"><li>Open <a href="https://calendar.google.com/calendar/u/0/r/settings" target="_blank" rel="noopener">Google Calendar settings</a>. On a phone, use the browser and choose “Desktop site”.</li><li>On the left, tap your calendar under “Settings for my calendars”.</li><li>Scroll to “Integrate calendar”.</li><li>Copy “Secret address in iCal format” and paste it here.</li></ol>`},
    {k:"url",l:"Secret address in iCal format",ph:"https://calendar.google.com/…/basic.ics",hint:"Treat it like a password: anyone who has it can read your calendar.",check:v=>Gc.RIGHT.test(fix(v.url))?"":"That is not the secret address. It starts with https://calendar.google.com/calendar/ical/ and ends with basic.ics."}],{url:""},
    {ok:"Connect",save:v=>{toast("Reading your calendar…");Gc.setLink(fix(v.url)).then(done)}});
  /* a coach who connected it in the portal does not have to look for the link again */
  portalLink().then(url=>{if(!Gc.RIGHT.test(url)||!s.el.isConnected)return;const b=document.createElement("div");b.className="note g";b.innerHTML=`<p style="margin-bottom:10px">Your coach portal is already connected to a Google Calendar.</p><button type="button" class="btn p" id="gcP">${ic("plan")}Use the same calendar</button>`;
    s.el.querySelector(".bd").prepend(b);b.querySelector("#gcP").onclick=()=>{s.close();toast("Reading your calendar…");Gc.setLink(url).then(done)}}).catch(()=>{})}
const fix=u=>String(u||"").trim().replace(/^webcal:\/\//i,"https://");
export function now(){if(!navigator.onLine)return toast("No connection. Try again when you are online.");Gc.read(true).then(ok=>ok?toast("Your calendar is up to date"):Gc.G.err&&toast(Gc.G.err,["OK",()=>{}]))}
export function disconnect(){const url=Gc.link();Gc.setLink("");toast("Google Calendar is disconnected",["Undo",()=>Gc.setLink(url)])}
/* one event: only to look at, because Google is where it is changed */
export function open(id){const v=Gc.find(id);if(!v)return toast("This event is no longer in Google Calendar");const a=v.all?v.s:iso(new Date(v.s)),b=v.all?addDays(v.e,-1):iso(new Date(v.e)),dt=a.split("-").map(Number).join("/");
  const when=v.all?a===b?`${ddm(a)}, all day`:`${ddm(a)} – ${ddm(b)}`:a===b?`${ddm(a)}, ${clock(v.s)}${v.e===v.s?"":" – "+clock(v.e)}`:`${ddm(a)}, ${clock(v.s)} – ${ddm(b)}, ${clock(v.e)}`;
  sheet("Google Calendar",`<div class="stk"><h3 data-own style="font-size:20px">${esc(v.t)}</h3><div><div class="row"><span class="m"><span>When</span><b>${esc(when)}</b></span></div>${v.p?`<div class="row"><span class="m"><span>Where</span><b>${esc(v.p)}</b></span></div>`:""}</div><p class="soft sm">This event comes from Google Calendar. Change it there and it changes here too.</p></div>`,
    `<a class="btn p" href="https://calendar.google.com/calendar/r/day/${dt}" target="_blank" rel="noopener">Open in Google Calendar</a>`)}
