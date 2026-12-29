/* small helpers shared by every part of the planner */
import {MS} from "./lang.js";
/* the same number as VERSION in sw.js; shown in Settings (a test compares the two) */
export const VER=32;
/* an Android phone, also when its browser asks for the desktop site */
export const android=()=>/Android/.test(navigator.userAgent)||/Linux/.test(navigator.userAgent)&&matchMedia("(pointer:coarse)").matches;
export const esc=s=>String(s??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
export const pad=n=>String(n).padStart(2,"0");
export const r2=n=>Math.round(((Number(n)||0)+Number.EPSILON)*100)/100;
export const num=v=>{const n=parseFloat(String(v??"").replace(/[,\s]|RM/gi,""));return Number.isFinite(n)?n:0};
export const rm=n=>{n=r2(n);return n<0?"−"+rm(-n):"RM "+n.toLocaleString("en-MY",{minimumFractionDigits:n%1?2:0,maximumFractionDigits:2})};
export const rm2=n=>{n=r2(n);return n<0?"("+rm2(-n)+")":"RM "+n.toLocaleString("en-MY",{minimumFractionDigits:2,maximumFractionDigits:2})};
export const short=n=>{n=+n||0;const a=Math.abs(n);return a>=1e6?+(n/1e6).toFixed(1)+"m":a>=1e3?+(n/1e3).toFixed(1)+"k":String(Math.round(n))};
export const parse=s=>{const[y,m,d]=String(s).split("-").map(Number);return new Date(y,m-1,d||1)};
export const iso=d=>`${d.getFullYear()}-${pad(d.getMonth()+1)}-${pad(d.getDate())}`;
export const today=()=>iso(new Date());
export const nowT=()=>{const d=new Date();return pad(d.getHours())+":"+pad(d.getMinutes())};
export const addDays=(s,n)=>{const d=parse(s);d.setDate(d.getDate()+n);return iso(d)};
export const diff=(a,b)=>Math.round((Date.UTC(...ymd(b))-Date.UTC(...ymd(a)))/864e5);
const ymd=s=>{const[y,m,d]=s.split("-").map(Number);return [y,m-1,d]};
export const daysIn=(y,m)=>new Date(y,m+1,0).getDate();
export const MON=MS?["Jan","Feb","Mac","Apr","Mei","Jun","Jul","Ogo","Sep","Okt","Nov","Dis"]:["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"];
export const MONTHS=MS?["Januari","Februari","Mac","April","Mei","Jun","Julai","Ogos","September","Oktober","November","Disember"]:["January","February","March","April","May","June","July","August","September","October","November","December"];
export const DOW=MS?["Ahd","Isn","Sel","Rab","Kha","Jum","Sab"]:["Sun","Mon","Tue","Wed","Thu","Fri","Sat"];
export const DAYS=MS?["Ahad","Isnin","Selasa","Rabu","Khamis","Jumaat","Sabtu"]:["Sunday","Monday","Tuesday","Wednesday","Thursday","Friday","Saturday"];
export const ym=(y,m)=>`${y}-${pad(m+1)}`;
export const ymAdd=(k,n)=>{const[y,m]=k.split("-").map(Number),d=new Date(y,m-1+n,1);return ym(d.getFullYear(),d.getMonth())};
export const ymName=k=>{const[y,m]=k.split("-").map(Number);return MONTHS[m-1]+" "+y};
export const ymEnd=k=>{const[y,m]=k.split("-").map(Number);return iso(new Date(y,m,0))};
/* day of the month, kept inside short months: the 31st becomes 28 Feb */
export const dayIn=(k,d)=>{const e=+ymEnd(k).slice(8);return k+"-"+pad(Math.min(Math.max(+d||1,1),e))};
export const dm=s=>s?`${parse(s).getDate()} ${MON[parse(s).getMonth()]}`:"";
export const dmy=s=>s?`${dm(s)} ${s.slice(0,4)}`:"";
export const ddm=s=>s?`${DOW[parse(s).getDay()]} ${dm(s)}`:"";
export const range=(a,b)=>!b||a===b?dm(a):a.slice(0,7)===b.slice(0,7)?`${parse(a).getDate()}–${dm(b)}`:`${dm(a)} – ${dm(b)}`;
export const t12=t=>{if(!t)return"";const[h,m]=t.split(":").map(Number);return `${h%12||12}${m?":"+pad(m):""}${h<12?"am":"pm"}`};
export const hm=m=>{m=Math.round(+m||0);const h=Math.floor(m/60);return h?`${h} ${MS?"j":"h"}${m%60?` ${m%60} min`:""}`:`${m} min`};
export const nid=()=>Date.now().toString(36)+Math.random().toString(36).slice(2,8);
export const sum=(xs,f)=>r2(xs.reduce((a,x)=>a+(+f(x)||0),0));
export const pct=(a,b)=>b>0?Math.max(0,Math.min(100,a/b*100)):0;
export const by=(...ks)=>(a,b)=>{for(const k of ks){const x=String(a[k]??""),y=String(b[k]??"");if(x!==y)return x<y?-1:1}return 0};
export const mondayOf=s=>addDays(s,-((parse(s).getDay()+6)%7));
export const canon=v=>JSON.stringify(v,(k,x)=>x&&typeof x==="object"&&!Array.isArray(x)?Object.keys(x).sort().reduce((o,kk)=>(x[kk]===undefined||(o[kk]=x[kk]),o),{}):x);
/* a person's saved colour code, shown as one of six soft colours (--p1 to --p6 in app.css) */
export const CODES=["#2f5a3a","#a5482a","#b9861f","#41647a","#7a4358","#74492b"];
export const hueOf=c=>`var(--p${Math.max(0,CODES.indexOf(c))+1})`;
