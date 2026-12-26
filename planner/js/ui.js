/* sheets, forms, toasts and icons */
import {esc,num,today} from "./util.js";
export const $=s=>document.querySelector(s);
const I={home:'<path d="M4 11 12 4l8 7v9h-5v-6H9v6H4z"/>',plan:'<rect x="4" y="5" width="16" height="15" rx="2"/><path d="M4 10h16M8 3v4M16 3v4"/>',life:'<path d="M12 20s-7.5-4.6-7.5-10A4.3 4.3 0 0 1 12 7.4 4.3 4.3 0 0 1 19.500 10c0 5.400-7.500 10-7.500 10z"/>',family:'<circle cx="9" cy="8" r="3.200"/><path d="M3 20c0-3.500 2.700-5.500 6-5.500s6 2 6 5.500M16 5.200a3.200 3.200 0 0 1 0 5.800M18 14.800c2 .7 3 2.400 3 5.200"/>',money:'<path d="M4 7h14a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2zM4 7l11-3v3M16 13.500h1"/>',
plus:'<path d="M12 5v14M5 12h14"/>',search:'<circle cx="11" cy="11" r="6.500"/><path d="m16 16 4.500 4.500"/>',cloud:'<path d="M7 18.500a4 4 0 0 1-.6-7.950A6 6 0 0 1 18 11.500a3.500 3.500 0 0 1 0 7z"/>',gear:'<circle cx="12" cy="12" r="3"/><path d="M12 3v3M12 18v3M3 12h3M18 12h3M5.600 5.600l2.100 2.100M16.300 16.300l2.100 2.100M18.400 5.600l-2.100 2.100M7.700 16.300l-2.100 2.100"/>',x:'<path d="m6 6 12 12M18 6 6 18"/>',check:'<path d="m5 12.500 4.500 4.500L19 7.500"/>',left:'<path d="m14.500 5-7 7 7 7"/>',right:'<path d="m9.500 5 7 7-7 7"/>',edit:'<path d="m4 20 1-4L16 5l3 3L8 19zM14 7l3 3"/>',flag:'<path d="M6 21V4l11 4-11 4"/>',run:'<circle cx="15" cy="4.500" r="1.700"/><path d="m8 21 3-6-3-3 3-5 4 3h4M7 9l4-2M11 15l4 2v4"/>',book:'<path d="M12 6c-2-1.500-5-2-8-1.500V18c3-.5 6 0 8 1.500 2-1.500 5-2 8-1.500V4.500C17 4 14 4.500 12 6zM12 6v13.500"/>',bill:'<path d="M6 3h12v18l-3-2-3 2-3-2-3 2zM9 8h6M9 12h6"/>',down:'<path d="M12 4v11M7 11l5 5 5-5M5 20h14"/>',up:'<path d="M12 20V9M7 13l5-5 5 5M5 4h14"/>',list:'<path d="M9 6h11M9 12h11M9 18h11M4.500 6h.01M4.500 12h.01M4.500 18h.01"/>',trip:'<path d="m3 13 7-1 4-8 2 .5-1.500 7.500 5-.5c1.500 0 1.500 2.500 0 2.500l-5-.5L16 21l-2 .5-4-8z"/>',moon:'<path d="M19 14.500A8 8 0 0 1 9.500 5a7.500 7.500 0 1 0 9.500 9.500z"/>',clip:'<path d="m8 12.500 6-6a2.800 2.800 0 0 1 4 4l-8 8a4.500 4.500 0 0 1-6.400-6.400L11 5"/>',link:'<path d="M9 7H6a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h9a2 2 0 0 0 2-2v-3M13 4h7v7M20 4l-9 9"/>',trash:'<path d="M5 7h14M10 7V4h4v3M7 7l1 13h8l1-13"/>',task:'<rect x="4" y="4" width="16" height="16" rx="4"/><path d="m8 12.500 3 3 5-6"/>',eye:'<path d="M2.500 12S6 5.500 12 5.500 21.500 12 21.500 12 18 18.500 12 18.500 2.500 12 2.500 12z"/><circle cx="12" cy="12" r="2.800"/>'};
export const ic=n=>`<svg class="i" viewBox="0 0 24 24" aria-hidden="true">${I[n]||""}</svg>`;
export const btn=(a,label,o={})=>`<button type="button" class="btn ${o.c||""}" data-a="${a}"${o.x!=null?` data-x="${esc(o.x)}"`:""}${o.y!=null?` data-y="${esc(o.y)}"`:""}>${o.i?ic(o.i):""}${esc(label)}</button>`;
export const chip=(a,x,label,on,n)=>`<button type="button" class="chip" data-a="${a}" data-x="${esc(x)}" aria-pressed="${!!on}">${esc(label)}${n?`<i>${esc(n)}</i>`:""}</button>`;
export const bar=(p,o={})=>`<span class="pb"><i class="${o.over?"o":""}" style="width:${Math.max(0,Math.min(100,p)).toFixed(1)}%"></i>${o.plan>0?`<i class="pl" style="left:${Math.min(100,p).toFixed(1)}%;width:${Math.max(0,Math.min(100-p,o.plan)).toFixed(1)}%"></i>`:""}</span>`;
export const tick=(a,x,on,label,y)=>`<button type="button" class="ck tk" data-a="${a}" data-x="${esc(x)}"${y!=null?` data-y="${esc(y)}"`:""} aria-pressed="${!!on}" aria-label="${esc(label)}"><i>${ic("check")}</i></button>`;
export const empty=(t,b="")=>`<div class="empty">${esc(t)}${b?`<br>${b}`:""}</div>`;
export const tile=(l,v,s="",k="")=>`<div class="tile ${k}"><span>${esc(l)}</span><b class="mv">${esc(v)}</b>${s?`<em>${esc(s)}</em>`:""}</div>`;
/* ---- toast ---- */
let tt;export function toast(m,...acts){const t=$("#toast");t.replaceChildren(document.createTextNode(m),...acts.map(([l,f])=>{const b=document.createElement("button");b.type="button";b.textContent=l;b.onclick=()=>{t.classList.remove("on");f()};return b}));t.style.paddingRight=acts.length?"":"17px";t.classList.add("on");clearTimeout(tt);tt=setTimeout(()=>t.classList.remove("on"),acts.length?7000:2600)}
/* ---- sheets: the phone's back button closes the one on top ---- */
const stack=[],waiting=[];let pops=0;
/* run f once the closing sheet's own history step is done, otherwise the browser would undo it */
export const later=f=>pops||stack.length?waiting.push(f):f();
export const nav={fwd:false};
export const go=h=>later(()=>{if((location.hash||"#/home")!==h){nav.fwd=true;location.hash=h}});
export const sheetOpen=()=>stack.length>0;
export function sheet(title,body,foot="",o={}){const w=document.createElement("div");w.className=o.raw?"":"shade";const from=document.activeElement;
  w.innerHTML=o.raw?body:`<div class="sheet" role="dialog" aria-modal="true" aria-label="${esc(title)}"><div class="sh"><h2>${esc(title)}</h2><button type="button" class="x" data-close aria-label="Close">${ic("x")}</button></div><div class="bd">${body}</div>${foot?`<div class="ft">${foot}</div>`:""}</div>`;
  $("#layer").append(w);document.body.style.overflow="hidden";const me={w,ask:o.ask,from,onclose:o.onclose};stack.push(me);history.pushState({s:stack.length},"");
  w.addEventListener("click",e=>{if(e.target===w||e.target.closest("[data-close]"))close(me)});
  const f=w.querySelector("[autofocus]")||w.querySelector(".x")||w.querySelector("button");if(f&&!(f.matches("input")&&matchMedia("(pointer:coarse)").matches))f.focus({preventScroll:true});return {el:w,close:()=>close(me,true)}}
function off(me){const i=stack.indexOf(me);if(i<0)return;for(const s of stack.splice(i)){s.w.remove();if(s.onclose)s.onclose()}if(!stack.length)document.body.style.overflow="";if(me.from&&me.from.isConnected)me.from.focus({preventScroll:true})}
function close(me,force){if(!force&&me.ask&&me.ask()&&!confirm("Close without saving?"))return;const n=stack.length-stack.indexOf(me);if(stack.indexOf(me)<0)return;off(me);pops++;history.go(-n)}
addEventListener("popstate",()=>{if(pops){pops--;if(!pops&&!stack.length)for(const f of waiting.splice(0))f();return}const me=stack[stack.length-1];if(!me)return;if(me.ask&&me.ask()&&!confirm("Close without saving?")){history.pushState({s:stack.length},"");return}off(me)});
addEventListener("keydown",e=>{const me=stack[stack.length-1];if(!me)return;if(e.key==="Escape"){e.preventDefault();close(me)}
  else if(e.key==="Tab"){const f=[...me.w.querySelectorAll("button,input,select,textarea,a[href]")].filter(x=>!x.disabled&&x.offsetParent);if(!f.length)return;const a=f[0],b=f[f.length-1];if(e.shiftKey&&document.activeElement===a){e.preventDefault();b.focus()}else if(!e.shiftKey&&document.activeElement===b){e.preventDefault();a.focus()}}});
/* ---- forms: a list of fields in, checked values out ----
   field: {k,l,t:text|num|date|time|sel|seg|area|chk|multi|note|html,o:[[value,label]],h:half width,req,ph,hint,show:v=>bool} */
export function form(title,fields,val,o){const v={...val},fid="f"+Math.random().toString(36).slice(2,6);let dirty=false;
  const one=f=>{const id=fid+f.k,x=v[f.k]??"",lab=f.l?`<label for="${id}">${esc(f.l)}</label>`:"",at=`id="${id}" data-k="${f.k}"${f.ph?` placeholder="${esc(f.ph)}"`:""}`;let c="";
    if(f.t==="note")return `<div class="note g">${esc(f.l)}</div>`;if(f.t==="html")return `<div>${f.html(v)}</div>`;
    if(f.t==="sel")c=lab+`<select ${at}>${f.o.map(([a,b])=>`<option value="${esc(a)}"${String(a)===String(x)?" selected":""}>${esc(b)}</option>`).join("")}</select>`;
    else if(f.t==="seg")c=(f.l?`<span class="fl">${esc(f.l)}</span>`:"")+`<div class="seg" role="group" data-k="${f.k}">${f.o.map(([a,b])=>`<button type="button" data-v="${esc(a)}" aria-pressed="${String(a)===String(x)}">${esc(b)}</button>`).join("")}</div>`;
    else if(f.t==="multi")c=(f.l?`<span class="fl">${esc(f.l)}</span>`:"")+`<div class="chips wrap" role="group" data-mk="${f.k}">${f.o.map(([a,b])=>`<button type="button" class="chip" data-v="${esc(a)}" aria-pressed="${(v[f.k]||[]).includes(a)}">${esc(b)}</button>`).join("")}</div>`;
    else if(f.t==="chk")c=`<label class="tg"><input type="checkbox" ${at}${x?" checked":""}><span>${esc(f.l)}</span></label>`;
    else if(f.t==="area")c=lab+`<textarea ${at}>${esc(x)}</textarea>`;
    else c=lab+`<input ${at} type="${{date:"date",time:"time",email:"email",pass:"password"}[f.t]||"text"}"${f.t==="num"?' inputmode="decimal"':""} value="${esc(x)}" autocomplete="off">`;
    return `<div class="${f.h?"h":""}">${c}${f.hint?`<small>${esc(f.hint)}</small>`:""}</div>`};
  const seen=()=>fields.filter(f=>!f.show||f.show(v)),html=()=>`<form class="f" novalidate>${seen().map(one).join("")}<button hidden></button></form>`;
  const foot=(o.del?`<button type="button" class="btn d" data-fdel>${esc(o.delText||"Delete")}</button>`:"")+(o.extra||[]).map(([t],i)=>`<button type="button" class="btn" data-fx="${i}">${esc(t)}</button>`).join("")+`<button type="button" class="btn p" data-fok>${esc(o.ok||"Save")}</button>`;
  const s=sheet(title,html(),foot,{ask:()=>dirty,onclose:o.onclose}),bd=s.el.querySelector(".bd");let shown=seen().map(f=>f.k).join();
  const redraw=()=>{const now=seen().map(f=>f.k).join();if(now!==shown||o.live){shown=now;const a=document.activeElement&&document.activeElement.dataset.k,sc=bd.scrollTop;bd.innerHTML=html();bd.scrollTop=sc;const e=a&&bd.querySelector(`[data-k="${a}"]`);if(e)e.focus({preventScroll:true})}};
  bd.addEventListener("input",e=>{const k=e.target.dataset.k;if(!k)return;dirty=true;v[k]=e.target.type==="checkbox"?e.target.checked:e.target.value;if(o.change&&e.target.matches("input:not([type=checkbox]),textarea"))return;});
  bd.addEventListener("change",e=>{const k=e.target.dataset.k;if(!k)return;v[k]=e.target.type==="checkbox"?e.target.checked:e.target.value;if(o.change)o.change(k,v);if(e.target.matches("select,[type=checkbox],[type=date]"))redraw()});
  bd.addEventListener("click",e=>{const b=e.target.closest("[data-v]");if(!b)return;dirty=true;const g=b.closest("[data-k]"),m=b.closest("[data-mk]");if(m){const a=new Set(v[m.dataset.mk]||[]);a.has(b.dataset.v)?a.delete(b.dataset.v):a.add(b.dataset.v);v[m.dataset.mk]=[...a];b.setAttribute("aria-pressed",a.has(b.dataset.v))}else if(g){v[g.dataset.k]=b.dataset.v;for(const x of g.children)x.setAttribute("aria-pressed",x===b);if(o.change)o.change(g.dataset.k,v);redraw()}});
  const ok=()=>{bd.querySelectorAll(".err").forEach(x=>x.remove());bd.querySelectorAll(".bad-in").forEach(x=>x.classList.remove("bad-in"));let bad=null;const out={...v};
    for(const f of seen()){let m="";if(f.t==="num"){const raw=String(v[f.k]??"").trim();out[f.k]=raw===""?(f.blank?"":0):num(raw);if(raw!==""&&!/\d/.test(raw))m="Enter a number";else if(f.req&&!(out[f.k]>0))m="Enter an amount above 0";else if(out[f.k]<0&&!f.neg)m="Cannot be below 0"}else if(typeof out[f.k]==="string"){out[f.k]=out[f.k].trim();if(f.req&&!out[f.k])m=f.t==="date"?"Choose a date":"Fill this in"}
      if(!m&&f.check)m=f.check(out)||"";if(m){const e=bd.querySelector(`[data-k="${f.k}"]`);if(e){e.classList.add("bad-in");e.insertAdjacentHTML("afterend",`<p class="err">${esc(m)}</p>`);bad=bad||e}}}
    if(bad){bad.scrollIntoView({block:"center"});if(bad.focus)bad.focus({preventScroll:true});return}dirty=false;const r=o.save(out,s);if(r!==false)s.close()};
  bd.addEventListener("submit",e=>{e.preventDefault();ok()});
  s.el.querySelector("[data-fok]").onclick=ok;const d=s.el.querySelector("[data-fdel]");if(d)d.onclick=()=>{dirty=false;s.close();o.del()};
  s.el.querySelectorAll("[data-fx]").forEach(b=>b.onclick=()=>{dirty=false;const r=o.extra[+b.dataset.fx][1](v);if(r!==false)s.close()});return {...s,v,redraw}}
/* ---- small charts (SVG) ---- */
export const niceMax=m=>{if(m<=0)return 1;const p=10**Math.floor(Math.log10(m));for(const k of [1,1.5,2,3,4,5,8,10])if(m<=k*p)return k*p;return 10*p};
