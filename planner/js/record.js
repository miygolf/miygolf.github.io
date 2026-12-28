/* the finer parts of a money record: the item list, fees, the place, and an account's balance after it */
import {esc,num,r2,rm2} from "./util.js";
import {db} from "./store.js";
import {ic,toast} from "./ui.js";
/* ---- items and fees ----
   items: {n name, q how many, p price each}   fees: {n name, v "8%" or an amount, minus for a discount}
   With items the total is worked out from them. Without items the fees are a part of the amount typed in. */
const rate=v=>/%/.test(String(v))?num(v)/100:0;
export function calc({items=[],fees=[],amt=0}={}){
  const it=items.map(x=>r2((String(x.q??"").trim()===""?1:num(x.q))*num(x.p))),sub=r2(it.reduce((a,x)=>a+x,0)),has=it.some(x=>x);
  const fixed=fees.reduce((a,f)=>a+(rate(f.v)?0:num(f.v)),0),pc=fees.reduce((a,f)=>a+rate(f.v),0);
  const base=has?sub:num(amt)&&pc>-1?(num(amt)-fixed)/(1+pc):0,fee=fees.map(f=>r2(rate(f.v)?base*rate(f.v):num(f.v)));
  return {it,sub,has,fee,total:has?r2(sub+fee.reduce((a,x)=>a+x,0)):r2(num(amt))}}
/* as kept in the record; empty lines are left out */
export const tidyItems=xs=>(xs||[]).filter(x=>String(x.n||"").trim()||num(x.p)).map(x=>({n:String(x.n||"").trim().slice(0,80),q:String(x.q??"").trim()===""?1:num(x.q),p:r2(num(x.p))}));
export const tidyFees=xs=>(xs||[]).filter(x=>num(x.v)).map(x=>({n:String(x.n||"").trim().slice(0,40),v:rate(x.v)?num(x.v)+"%":r2(num(x.v))}));
export const tagList=s=>[...new Set(String(s||"").split(/[,#]/).map(x=>x.trim().slice(0,30)).filter(Boolean))];
const parts=v=>({items:v.hasItems?v.items:[],fees:v.hasFees?v.fees:[],amt:v.amt});
const inp=(l,i,f,x,label,ph,mode="")=>`<input data-l="${l}" data-i="${i}" data-f="${f}" value="${esc(x??"")}" aria-label="${label}" placeholder="${ph}" autocomplete="off"${mode?` inputmode="${mode}"`:""}>`;
const cut=(l,i,n)=>`<button type="button" class="rx2" data-cut="${l}" data-i="${i}" aria-label="Remove ${esc(n||"line "+(i+1))}">${ic("x")}</button>`;
const add=(l,t)=>`<button type="button" class="btn s" data-more="${l}">${ic("plus")}${t}</button>`;
const sumUp=v=>{const c=calc(parts(v)),a=r2(num(v.amt));if(!c.has)return "";return `<p class="tot"><span>Items</span><b class="mv">${rm2(c.sub)}</b></p>${v.hasFees&&c.fee.some(x=>x)?`<p class="tot"><span>With fees</span><b class="mv">${rm2(c.total)}</b></p>`:""}${a!==c.total&&c.total>0?`<p class="tot"><span>The amount above is ${rm2(a)}</span><button type="button" class="btn s" data-use>Use ${rm2(c.total)}</button></p>`:""}`};
export const itemsHtml=v=>`<div class="its" data-box="items">${v.items.map((x,i)=>`<div class="itr">${inp("items",i,"n",x.n,"Item "+(i+1),"Item")}${cut("items",i,x.n)}<span class="qp">${inp("items",i,"q",x.q,"How many","1","decimal")}<i>×</i>${inp("items",i,"p",x.p,"Price each","Price")}<b class="mv" data-lt="${i}"></b></span></div>`).join("")}${add("items","Add item")}<div data-sum></div></div>`;
export const feesHtml=v=>`<div class="its" data-box="fees">${v.fees.map((x,i)=>`<div class="fer">${inp("fees",i,"n",x.n,"Fee "+(i+1),"Service tax")}${inp("fees",i,"v",x.v,"Percent or amount","8%")}<b class="mv" data-lf="${i}"></b>${cut("fees",i,x.n)}</div>`).join("")}${add("fees","Add fee")}<small>Type 8% or 2.50. Put a minus in front for a discount.</small></div>`;
/* keeps the sums right while typing. The amount follows the items until it is typed by hand. */
export function bindRecord(fm,after){const v=fm.v,E=fm.el;let last=calc(parts(v)).has?calc(parts(v)).total:null;
  const show=()=>{const c=calc(parts(v));if(c.has){const a=r2(num(v.amt));if((!a||a===last)&&c.total>0&&a!==c.total)fm.fill("amt",c.total.toFixed(2));last=c.total}
    for(const e of E.querySelectorAll("[data-lt]"))e.textContent=rm2(c.it[+e.dataset.lt]||0);for(const e of E.querySelectorAll("[data-lf]"))e.textContent=rm2(c.fee[+e.dataset.lf]||0);
    const s=E.querySelector("[data-sum]");/* only when it differs, or a tap on its button is lost */if(s){const t=sumUp(v);if(s.dataset.t!==t){s.dataset.t=t;s.innerHTML=t}}const a=E.querySelector(".aft");if(a)a.outerHTML=after(v)};
  const paint=(l,i)=>{const b=E.querySelector(`[data-box="${l}"]`);if(!b)return;b.outerHTML=(l==="items"?itemsHtml:feesHtml)(v);show();const e=i!=null&&E.querySelector(`[data-l="${l}"][data-i="${i}"][data-f="n"]`);if(e)e.focus()};
  const more=l=>{v[l].push(l==="items"?{n:"",q:"",p:""}:{n:"",v:""});fm.mark();paint(l,v[l].length-1)};
  E.addEventListener("input",e=>{const d=e.target.dataset||{};if(d.l){v[d.l][+d.i][d.f]=e.target.value;fm.mark()}show()});
  E.addEventListener("change",show);
  E.addEventListener("keydown",e=>{if(e.key==="Enter"&&e.target.dataset.l){e.preventDefault();more(e.target.dataset.l)}});
  E.addEventListener("click",e=>{const at=s=>e.target.closest(s);let b;if(b=at("[data-more]"))more(b.dataset.more);else if(b=at("[data-cut]")){v[b.dataset.cut].splice(+b.dataset.i,1);fm.mark();paint(b.dataset.cut)}
    else if(at("[data-use]")){const c=calc(parts(v));last=c.total;fm.fill("amt",c.total.toFixed(2));show()}else if(at("[data-here]"))here(fm);else if(at("[data-v]"))show()});
  show()}
/* ---- the place ---- kept only when the button is tapped, never by itself */
const far=(a,b)=>Math.hypot((a[0]-b[0])*110574,(a[1]-b[1])*111320*Math.cos(a[0]*Math.PI/180));
export function nearPlace(at,tx,max=150){let best=null,d=max;for(const x of tx)if(x.place&&Array.isArray(x.at)){const m=far(at,x.at);if(m<d){d=m;best=x.place}}return best||""}
export function places(){const n=new Map();for(const x of db.S.tx)if(x.place)n.set(x.place,(n.get(x.place)||0)+1);return [...n].sort((a,b)=>b[1]-a[1]).slice(0,60).map(x=>x[0])}
function here(fm){if(!navigator.geolocation){toast("This device cannot give its location");return}toast("Looking for your location…");
  navigator.geolocation.getCurrentPosition(p=>{if(!fm.el.isConnected)return;const at=[+p.coords.latitude.toFixed(4),+p.coords.longitude.toFixed(4)],n=nearPlace(at,db.S.tx);fm.v.at=at;fm.v.atNew=1;fm.mark();
    if(n){fm.fill("place",n);toast("You are at "+n)}else{const e=fm.el.querySelector('[data-k="place"]');if(e)e.focus();toast(fm.v.place?"Location kept with this place":"Location found. Type its name once, and it is remembered")}},
    e=>toast(e.code===1?"Location is not allowed for this site. Turn it on in the browser settings, or type the place":"No location right now. Type the place instead"),{enableHighAccuracy:true,timeout:15000,maximumAge:60000})}
