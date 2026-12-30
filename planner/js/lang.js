/* English or Bahasa Melayu. The screens are written in English; ms.js holds the Malay for each text. With Malay chosen, every text that appears on the page is looked up as it appears, before it is drawn. What people type themselves is never changed: not in the fields, not in the lists, not in what is saved. */
const KEY="miyPlanner.lang";
export const LANG=(()=>{try{return localStorage.getItem(KEY)==="ms"?"ms":"en"}catch(e){return "en"}})(),MS=LANG==="ms";
export const setLang=v=>{try{v==="ms"?localStorage.setItem(KEY,"ms"):localStorage.removeItem(KEY)}catch(e){}location.reload()};
const EX=new Map(),PT=[],memo=new Map(),rx=s=>s.replace(/[.*+?^${}()|[\]\\]/g,"\\$&");
/* in the English {} is any text, {#} a number or an amount, {,} text without a comma; {} after a full stop may be empty */
export function load(text){for(const l of text.split("\n")){const i=l.indexOf("~");if(i<1)continue;const a=l.slice(0,i),b=l.slice(i+1);if(!/\{[#,]?\}/.test(a)){EX.set(a,b);continue}
  const p=a.split(/\{[#,]?\}/),h=a.match(/\{[#,]?\}/g);let n=0;PT.push({p,h,z:p.join("").length,k:p.reduce((x,y)=>y.length>x.length?y:x,""),re:null,b:b.replace(/\{(\d?)\}/g,(m,d)=>"\u0001"+(d||++n)+"\u0002")})}
  PT.sort((a,b)=>b.z-a.z)}
const reOf=x=>x.re||(x.re=new RegExp("^"+x.p.map((s,i)=>i?(/\.$/.test(x.p[i-1])&&i===x.p.length-1&&!s?"([^]*)":x.h[i-1]==="{#}"?"((?:−|\\+|RM |\\d)[\\d.,]*[km%]?)":x.h[i-1]==="{,}"?"([^,:]+?)":"([^]+?)")+rx(s):rx(s)).join("")+"$"));
/* the person's own words: names and notes from the records */
const OWN=new Set(["title","name","desc","place","note","notes","text","body","author","lender","who","by","ref","no","where","qty","what","n","words","reg","biz"]);
let more=()=>[];export const alsoOwn=f=>{more=f};let mine=()=>null,own=new Set(),at=null,stale=true;
export const ownFrom=f=>{mine=f};export const changed=()=>{stale=true};
function fresh(){const S=mine();if(!S||!stale&&at===S)return;stale=false;at=S;own=new Set();memo.clear();
  const add=x=>{for(const k in x){const v=x[k];if(typeof v==="string"){if(OWN.has(k)&&v.trim()&&v!=="Me")own.add(v.trim())}else if(k==="tags"&&Array.isArray(v)){for(const t of v)own.add(String(t))}else if(k==="items"&&Array.isArray(v))for(const t of v)if(t)add(t)}};
  for(const l in S)if(Array.isArray(S[l]))for(const x of S[l])add(x);if(S.cfg&&S.cfg.app)add(S.cfg.app);for(const t of more())if(t.trim())own.add(t.trim())}
/* a word that is also a word of the planner, such as Groceries, is translated outside a title; a whole phrase never is */
const typed=(s,deep)=>own.has(s)&&(!EX.has(s)||!s.includes("&")&&s.split(" ").length>(deep?1:2));
function piece(s,deep){const lead=/^\s*/.exec(s)[0],core=s.trim();if(!core||!/[A-Za-z]/.test(core))return s;const tail=s.slice(lead.length+core.length);if(typed(core,deep))return s;
  let r=EX.get(core);if(r===undefined&&core.includes(" · "))r=core.split(" · ").map(p=>piece(p,deep)).join(" · ");
  if(r===undefined&&deep<5){for(const x of PT){if(!core.includes(x.k)||!core.startsWith(x.p[0])||x.z<6&&(core.length>70||/[.;] /.test(core)))continue;const m=reOf(x).exec(core);if(m){r=x.b.replace(/\u0001(\d)\u0002/g,(q,d)=>piece(m[+d]||"",deep+1));break}}
    /* the first sentence, then the rest, then part by part */
    if(r===undefined&&/[.?] [A-Z]/.test(core)){const i=core.search(/[.?] [A-Z]/)+1;r=piece(core.slice(0,i),deep+1)+" "+piece(core.slice(i+1),deep)}
    if(r===undefined&&/, |: | \/ |\n/.test(core)){const sep=core.includes("\n")?"\n":[": ",", "," / "].find(x=>core.includes(x));r=core.split(sep).map(p=>piece(p,sep===", "||sep===": "?deep+1:deep)).join(sep)}}
  return r===undefined?s:lead+r+tail}
export function tr(s){if(!MS||typeof s!=="string"||!s)return s;fresh();let r=memo.get(s);if(r===undefined){r=piece(s,0);if(memo.size>6000)memo.clear();memo.set(s,r)}return r}
/* the words of one language, also when this device shows the other: for reminders on another phone of the same person */
let had=false;
export async function sayIn(l){if(l!=="ms")return s=>s;if(MS)await ready;else if(!had){load((await import("./ms.js")).default);had=true}changed();return s=>{fresh();return s?piece(s,0):s}}
/* for a report: every word in it, not the numbers */
export function trReport(r){if(!MS)return r;const t=v=>typeof v==="string"&&!(r.keep||[]).includes(v)?(v[0]===">"?">"+tr(v.slice(1)):tr(v)):v,L=a=>a&&a.map(t);return {...r,title:t(r.title),period:t(r.period),hero:{label:t(r.hero.label),value:t(r.hero.value),tiles:r.hero.tiles.map(L)},parts:r.parts.map(p=>({...p,h:t(p.h),cols:L(p.cols),rows:p.rows.map(L),total:L(p.total),note:t(p.note),empty:t(p.empty)}))}}
/* ---- the page ---- */
const did=new WeakMap(),ATT=["placeholder","aria-label","title","alt"],NO="script,style,textarea,code,[data-notr]",TITLE=".m b,.e,.nt,.yb,[data-own]";
function text(n){const s=n.nodeValue;if(!s||did.get(n)===s)return;const e=n.parentElement;if(!e||e.closest(NO))return;fresh();if(own.has(s.trim())&&e.closest(TITLE))return;const r=tr(s);if(r!==s){did.set(n,r);n.nodeValue=r}}
function atts(e){if(e.closest(NO))return;let d=did.get(e);for(const a of ATT){const s=e.getAttribute(a);if(!s||d&&d[a]===s)continue;const r=tr(s);if(r!==s){if(!d)did.set(e,d={});d[a]=r;e.setAttribute(a,r)}}}
function walk(n){if(n.nodeType===3)return text(n);if(n.nodeType!==1)return;const w=document.createTreeWalker(n,5);for(let x=n;x;x=w.nextNode())x.nodeType===3?text(x):atts(x)}
/* resolves when the words are there; the first screen waits for it */
export const ready=!MS||typeof document==="undefined"?null:import("./ms.js").then(m=>{load(m.default);document.documentElement.lang="ms";
  new MutationObserver(ms=>{for(const m of ms)if(m.type==="childList")m.addedNodes.forEach(walk);else if(m.type==="characterData")text(m.target);else atts(m.target)}).observe(document.documentElement,{subtree:true,childList:true,characterData:true,attributes:true,attributeFilter:ATT});walk(document.documentElement);
  const c=window.confirm.bind(window),p=window.prompt.bind(window);window.confirm=s=>c(tr(s));window.prompt=(s,v)=>p(tr(s),v)}).catch(()=>{});
