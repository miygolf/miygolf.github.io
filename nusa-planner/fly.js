/* The year as one ball flight, like the Nusa logo. Dates come from ../planner/js/holidays.js (2027): change both together. */
(function(){
var M=["January","February","March","April","May","June","July","August","September","October","November","December"];
var D=[
 [["4 Jan","School term starts"],["22 Jan","Thaipusam, some states"]],
 [["6–7 Feb","Chinese New Year"],["8 Feb","Ramadan starts"]],
 [["6–14 Mar","School holiday"],["10–11 Mar","Hari Raya Aidilfitri"]],
 [["April","Income tax season"]],
 [["17 May","Hari Raya Haji"],["20 May","Wesak Day"],["22 May","School holiday starts"]],
 [["6 Jun","Awal Muharram"],["7 Jun","Agong’s Birthday"]],
 [["July","Halfway. Check your goal"]],
 [["15 Aug","Maulidur Rasul"],["28 Aug","School holiday starts"],["31 Aug","National Day"]],
 [["16 Sep","Malaysia Day"]],
 [["28 Oct","Deepavali"]],
 [["November","Check your tax reliefs"]],
 [["4 Dec","School holiday starts"],["25 Dec","Christmas"]]];
var $=function(i){return document.getElementById(i)},path=$("path"),trail=$("trail"),shot=$("shot"),dots=$("dots"),slide=$("slide"),mon=$("mon");
var L=path.getTotalLength(),NS="http://www.w3.org/2000/svg",still=matchMedia("(prefers-reduced-motion:reduce)").matches,pos=0,raf=0,labels=[];
var el=function(n,a){var e=document.createElementNS(NS,n);for(var k in a)e.setAttribute(k,a[k]);dots.appendChild(e);return e};
var dot=function(p){var c=el("circle",{cx:p.x,cy:p.y,r:4,fill:"#6f757e"});path.parentNode.insertBefore(c,trail)};
M.forEach(function(m,i){var s=L*i/11,p=path.getPointAtLength(s),a=path.getPointAtLength(Math.max(0,s-2)),b=path.getPointAtLength(Math.min(L,s+2)),n=Math.hypot(b.x-a.x,b.y-a.y),nx=(b.y-a.y)/n,ny=-(b.x-a.x)/n;
 dot(p);
 var t=el("text",{x:p.x+nx*48,y:p.y+ny*48+7,"text-anchor":"middle"});t.textContent=m.slice(0,3);labels.push(t);
 var h=el("circle",{cx:p.x+nx*18,cy:p.y+ny*18,r:31,"class":"tap"});h.addEventListener("click",function(){slide.value=i;show(i)});t.addEventListener("click",function(){slide.value=i;show(i)})});
trail.style.strokeDasharray=L+" "+L;
function put(x){pos=x;var s=L*x/11,p=path.getPointAtLength(s);trail.style.strokeDashoffset=L-s;trail.style.visibility=s<1?"hidden":"";shot.setAttribute("cx",p.x);shot.setAttribute("cy",p.y)}
function show(i,slow){labels.forEach(function(t,k){t.setAttribute("class",k===i?"on":"")});slide.setAttribute("aria-valuetext",M[i]+" 2027");
 mon.innerHTML="<h2>"+M[i]+" 2027</h2><ul>"+D[i].map(function(r){return "<li><b>"+r[0]+"</b>"+r[1]+"</li>"}).join("")+"</ul>";
 cancelAnimationFrame(raf);if(still)return put(i);var from=pos,t0=0,ms=slow?1500:420;
 raf=requestAnimationFrame(function f(t){t0=t0||t;var k=Math.min(1,(t-t0)/ms),e=1-Math.pow(1-k,3);put(from+(i-from)*e);if(k<1)raf=requestAnimationFrame(f)})}
slide.addEventListener("input",function(){show(+slide.value)});
/* in 2027 it opens on this month, otherwise the ball flies the whole year and draws the logo */
var now=new Date(),first=now.getFullYear()===2027?now.getMonth():11;slide.value=first;put(0);show(first,true);
})();
