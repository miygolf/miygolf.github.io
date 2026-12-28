/* a picture for WhatsApp or Instagram: the golf hole in colour, the Nusa logo, and no money amounts unless you choose them */
import {sheet,toast,ic} from "./ui.js";
import {giveFile} from "./report.js";
import {esc} from "./util.js";
import {tr} from "./lang.js";
const W=1080,H=1350;
const img=src=>new Promise(ok=>{const i=new Image();i.onload=()=>ok(i);i.onerror=()=>ok(null);i.src=src});
function wrap(c,t,x,y,w,lh,max){const ws=String(t).split(/\s+/);let l="",n=0;for(let i=0;i<ws.length;i++){const s=l?l+" "+ws[i]:ws[i];if(c.measureText(s).width>w&&l){if(n===max-1){while(c.measureText(l+"…").width>w)l=l.slice(0,-1);c.fillText(l+"…",x,y+n*lh);return n+1}c.fillText(l,x,y+n*lh);n++;l=ws[i]}else l=s}c.fillText(l,x,y+n*lh);return n+1}
/* d: {over,title,big,sub,p:0..1,rows:[[label,value]],foot} */
export async function draw(d){d={...d,over:tr(d.over),title:tr(d.title),big:tr(d.big),sub:tr(d.sub),rows:d.rows.map(r=>r.map(tr))};try{await Promise.all([document.fonts.load("700 60px Hanken"),document.fonts.load("500 30px Hanken")])}catch(e){}const logo=await img("icons/nusa-512.png"),cv=document.createElement("canvas");cv.width=W;cv.height=H;const c=cv.getContext("2d"),f=(z,w=500)=>c.font=`${w} ${z}px Hanken, system-ui, sans-serif`,g=c.createLinearGradient(0,0,0,H);g.addColorStop(0,"#0d1613");g.addColorStop(.25,"#1f3329");g.addColorStop(.58,"#6f6a40");g.addColorStop(.78,"#d3a05a");c.fillStyle=g;c.fillRect(0,0,W,H);
  const hill=(pts,col)=>{c.fillStyle=col;c.beginPath();c.moveTo(0,H);c.lineTo(0,pts[0]);c.bezierCurveTo(W*.25,pts[1],W*.45,pts[2],W*.62,pts[3]);c.bezierCurveTo(W*.8,pts[4],W*.92,pts[5],W,pts[6]);c.lineTo(W,H);c.fill()};
  hill([930,860,960,920,880,900,870],"#5d6238");hill([990,960,1010,985,960,980,965],"#40592f");hill([1060,1040,1075,1060,1045,1055,1048],"#4f7f43");
  /* flight of the ball over the fairway to the pin */
  const A=[90,1040],B=[W*.42,560],C=[940,1048],at=t=>[(1-t)**2*A[0]+2*t*(1-t)*B[0]+t*t*C[0],(1-t)**2*A[1]+2*t*(1-t)*B[1]+t*t*C[1]];
  c.fillStyle="#8fbf66";c.beginPath();c.ellipse(930,1062,120,16,0,0,7);c.fill();c.strokeStyle="#f7f3e4";c.lineWidth=6;c.beginPath();c.moveTo(C[0],1060);c.lineTo(C[0],900);c.stroke();c.fillStyle="#c4502a";c.beginPath();c.moveTo(C[0],900);c.lineTo(C[0]+80,922);c.lineTo(C[0],944);c.fill();
  if(d.p!=null){c.setLineDash([4,16]);c.lineCap="round";c.lineWidth=4;c.strokeStyle="#fff6dc";c.beginPath();for(let i=0;i<=60;i++)c.lineTo(...at(i/60));c.stroke();c.setLineDash([]);c.strokeStyle="#f2ce7c";c.lineWidth=9;c.beginPath();const p=Math.max(0,Math.min(1,d.p));for(let i=0;i<=60;i++)c.lineTo(...at(p*i/60));c.stroke();const [x,y]=at(p);c.fillStyle="#fff";c.beginPath();c.arc(x,y,20,0,7);c.fill()}
  c.fillStyle="#3a2717";c.beginPath();c.moveTo(0,1100);c.bezierCurveTo(W*.3,1082,W*.6,1112,W,1092);c.lineTo(W,H);c.lineTo(0,H);c.fill();
  c.save();c.beginPath();c.arc(126,126,66,0,7);c.fillStyle="#fff";c.fill();c.clip();if(logo)c.drawImage(logo,60,60,132,132);c.restore();c.strokeStyle="#c79a45";c.lineWidth=5;c.beginPath();c.arc(126,126,67,0,7);c.stroke();
  c.fillStyle="#fff";f(38,700);c.fillText("NUSA PLANNER",218,120);c.fillStyle="#dddfe3";f(30);c.fillText(d.over||"",218,162);
  c.fillStyle="#fff";f(64,700);const n=wrap(c,d.title,60,300,W-120,72,2);let y=300+n*72;if(d.big){c.fillStyle="#f2ce7c";f(104,750);c.fillText(d.big,60,y+48);y+=70}if(d.sub){c.fillStyle="#f1e6cd";f(34);wrap(c,d.sub,60,y+38,W-120,44,2)}
  const R=d.rows.slice(0,4),cw=(W-120)/Math.max(1,R.length);R.forEach(([l,v],i)=>{const x=60+cw*i;c.fillStyle="#f2ce7c";let z=54;f(z,700);while(c.measureText(v).width>cw-44&&z>26)f(z-=2,700);c.fillText(v,x,1200);c.fillStyle="#e6dfc2";f(26);wrap(c,l,x,1240,cw-16,31,2)});return cv}
/* make(money) gives the numbers with or without amounts; money=null when there are none to hide */
export async function share(make,hasMoney){let show=false,cv=null;const s=sheet("Share picture",`<div id="shp" style="aspect-ratio:4/5;background:var(--sunk);border-radius:14px;overflow:hidden"></div>${hasMoney?`<label class="tg" style="margin-top:8px"><input type="checkbox" id="shm"><span>Show money amounts</span></label>`:""}`,`<button type="button" class="btn" data-close>Close</button><button type="button" class="btn p" id="shg">${ic("share")}Share or save</button>`);
  const box=s.el.querySelector("#shp"),go=async()=>{const d=make(show);cv=await draw(d);cv.style.cssText="width:100%;display:block";cv.setAttribute("role","img");cv.setAttribute("aria-label",`${tr(d.title)}. ${tr(d.big||"")} ${d.rows.map(r=>r.map(tr).join(" ")).join(", ")}`);box.replaceChildren(cv)};
  const t=s.el.querySelector("#shm");if(t)t.onchange=()=>{show=t.checked;go()};s.el.querySelector("#shg").onclick=()=>cv&&cv.toBlob(async b=>{const f=new File([b],"Nusa-Planner.png",{type:"image/png"}),r=await giveFile(f);if(r==="saved")toast("Saved to your downloads");else if(r==="tap")toast("The picture is ready",["Save",()=>giveFile(f)])},"image/png");await go()}
