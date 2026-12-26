/* calendar files (.ics): the planner's days into the phone's own calendar with alarms, and other calendars into the planner */
import {addDays,parse,pad,iso,today,dayIn,ymAdd,diff} from "./util.js";
const TZ="Asia/Kuala_Lumpur";
const txt=s=>String(s||"").replace(/\\/g,"\\\\").replace(/\r?\n/g,"\\n").replace(/([,;])/g,"\\$1");
const fold=l=>{const e=new TextEncoder();if(e.encode(l).length<=74)return l;let o="",n=0;for(const c of l){const b=e.encode(c).length;if(n+b>73){o+="\r\n ";n=1}o+=c;n+=b}return o};
const D=d=>d.replace(/-/g,""),DT=(d,t)=>D(d)+"T"+t.replace(":","")+"00";
export const plusMin=(d,t,m)=>{const a=+t.slice(0,2)*60+ +t.slice(3)+m,n=Math.floor(a/1440),r=((a%1440)+1440)%1440;return [n?addDays(d,n):d,pad(Math.floor(r/60))+":"+pad(r%60)]};
/* items: {uid,title,date,time,end,last(all-day last day),place,note,rule:{freq,interval,byday,until,date,last},skip:[],alarm:[minutes before]} */
export function makeIcs(items,name="Nusa Planner"){const stamp=new Date().toISOString().replace(/[-:]|\.\d+/g,""),L=["BEGIN:VCALENDAR","VERSION:2.0","PRODID:-//Nusa Golf//Nusa Planner//EN","CALSCALE:GREGORIAN","METHOD:PUBLISH","X-WR-CALNAME:"+txt(name),"X-WR-TIMEZONE:"+TZ,"BEGIN:VTIMEZONE","TZID:"+TZ,"BEGIN:STANDARD","DTSTART:19700101T000000","TZOFFSETFROM:+0800","TZOFFSETTO:+0800","TZNAME:+08","END:STANDARD","END:VTIMEZONE"];
  for(const x of items){L.push("BEGIN:VEVENT","UID:"+x.uid+"@miyplanner","DTSTAMP:"+stamp,"SUMMARY:"+txt(x.title));
    if(x.time){let [e,t]=x.end?[x.end<=x.time?addDays(x.date,1):x.date,x.end]:plusMin(x.date,x.time,x.mins||60);L.push(`DTSTART;TZID=${TZ}:${DT(x.date,x.time)}`,`DTEND;TZID=${TZ}:${DT(e,t)}`)}
    else L.push("DTSTART;VALUE=DATE:"+D(x.date),"DTEND;VALUE=DATE:"+D(addDays(x.last||x.date,1)),"TRANSP:TRANSPARENT");
    if(x.rule){const r=x.rule;let s="FREQ="+r.freq;if(r.byday)s+=";BYDAY="+r.byday;if(r.last)s+=`;BYMONTHDAY=${Array.from({length:r.last-27},(_,i)=>28+i).join(",")};BYSETPOS=-1`;if(r.until)s+=";UNTIL="+(x.time?D(r.until)+"T155959Z":D(r.until));L.push("RRULE:"+s)}
    if((x.skip||[]).length)L.push(x.time?`EXDATE;TZID=${TZ}:`+x.skip.map(d=>DT(d,x.time)).join(","):"EXDATE;VALUE=DATE:"+x.skip.map(D).join(","));
    if(x.place)L.push("LOCATION:"+txt(x.place));if(x.note)L.push("DESCRIPTION:"+txt(x.note));
    for(const m of x.alarm||[])L.push("BEGIN:VALARM","ACTION:DISPLAY","DESCRIPTION:"+txt(x.title),`TRIGGER:${m<0?"":"-"}PT${Math.abs(m)}M`,"END:VALARM");L.push("END:VEVENT")}
  L.push("END:VCALENDAR");return L.map(fold).join("\r\n")+"\r\n"}
export const ruleOf=e=>{const d=+e.date.slice(8),u=e.until||"";return {daily:{freq:"DAILY",until:u},weekdays:{freq:"WEEKLY",byday:"MO,TU,WE,TH,FR",until:u},weekly:{freq:"WEEKLY",until:u},monthly:{freq:"MONTHLY",until:u,...(d>28?{last:d}:{})},yearly:{freq:"YEARLY",until:u}}[e.rep]||null};
/* ---- reading ---- */
const un=s=>s.replace(/\\n/gi,"\n").replace(/\\([,;\\])/g,"$1").trim();
const offset=(tz,utc)=>{try{const p=Object.fromEntries(new Intl.DateTimeFormat("en-US",{timeZone:tz,hourCycle:"h23",year:"numeric",month:"numeric",day:"numeric",hour:"numeric",minute:"numeric"}).formatToParts(new Date(utc)).map(x=>[x.type,+x.value]));return Date.UTC(p.year,p.month-1,p.day,p.hour,p.minute)-utc}catch(e){return null}};
function when(p,v){const m=/^(\d{4})(\d\d)(\d\d)(?:T(\d\d)(\d\d)\d\d(Z)?)?/.exec(v);if(!m)return null;if(!m[4])return {date:`${m[1]}-${m[2]}-${m[3]}`,time:""};let u=null;const wall=Date.UTC(+m[1],m[2]-1,+m[3],+m[4],+m[5]),tz=(/TZID="?([^;:"]+)/.exec(p)||[])[1];
  if(m[6])u=wall;else if(tz&&!/Kuala_Lumpur|Singapore/.test(tz)){const o=offset(tz,wall);if(o!=null)u=wall-offset(tz,wall-o)}
  if(u==null)return {date:`${m[1]}-${m[2]}-${m[3]}`,time:m[4]+":"+m[5]};const d=new Date(u+offset(TZ,u));return {date:`${d.getUTCFullYear()}-${pad(d.getUTCMonth()+1)}-${pad(d.getUTCDate())}`,time:pad(d.getUTCHours())+":"+pad(d.getUTCMinutes())}}
const hash=t=>{let a=5381,b=52711;for(let i=0;i<t.length;i++){a=(a*33^t.charCodeAt(i))>>>0;b=(b*31+t.charCodeAt(i))>>>0}return a.toString(36)+b.toString(36)};
const WD=["SU","MO","TU","WE","TH","FR","SA"];
/* returns {events:[planner events], simple:n rules that could not be kept in full} */
export function readIcs(text,T=today()){if(!/BEGIN:VCALENDAR/i.test(text))throw new Error("This is not a calendar file (.ics)");const L=text.replace(/\r?\n[ \t]/g,"").split(/\r?\n/),out=[];let e=null,deep=0,simple=0;const moved={};
  for(const l of L){if(/^BEGIN:VEVENT/i.test(l)){e={ex:[]};deep=0;continue}if(!e)continue;if(/^BEGIN:/i.test(l)){deep++;continue}if(/^END:VEVENT/i.test(l)){if(e.s&&!/CANCELLED/i.test(e.status||"")){if(e.rid)(moved[e.uid]=moved[e.uid]||[]).push(e.rid.date);out.push(e)}e=null;continue}if(/^END:/i.test(l)){deep--;continue}if(deep)continue;
    const i=l.search(/:(?=(?:[^"]*"[^"]*")*[^"]*$)/);if(i<0)continue;const k=l.slice(0,i),v=l.slice(i+1),n=k.split(";")[0].toUpperCase();
    if(n==="SUMMARY")e.title=un(v);else if(n==="UID")e.uid=v;else if(n==="LOCATION")e.place=un(v);else if(n==="DESCRIPTION")e.note=un(v).slice(0,600);else if(n==="DTSTART")e.s=when(k,v);else if(n==="DTEND")e.e=when(k,v);else if(n==="RRULE")e.r=Object.fromEntries(v.toUpperCase().split(";").map(x=>x.split("=")));else if(n==="EXDATE")e.ex.push(...v.split(",").map(x=>when(k,x)).filter(Boolean).map(x=>x.date));else if(n==="RECURRENCE-ID")e.rid=when(k,v);else if(n==="STATUS")e.status=v}
  const ev=[];for(const x of out){const uid=(x.uid||x.title+x.s.date)+(x.rid?x.rid.date:""),base={title:x.title||"Event",kind:"other",who:"",date:x.s.date,time:x.s.time,end:x.s.time&&x.e&&x.e.date===x.s.date?x.e.time:"",place:x.place||"",note:x.note||"",rep:"none",until:"",src:"ics"},r=x.rid?null:x.r,put=(o,n="")=>{const id="ic"+hash(uid+n);const sk=[...new Set([...x.ex,...(x.rid?[]:moved[x.uid]||[])])];ev.push({id,...base,...o,...(sk.length?{skip:sk}:{})})};
    if(!r){/* an all-day event over several days becomes one row a day, up to two weeks */const last=!x.s.time&&x.e?addDays(x.e.date,-1):x.s.date,n=Math.min(13,Math.max(0,diff(x.s.date,last)));for(let i=0;i<=n;i++)put({date:addDays(x.s.date,i)},i?"d"+i:"");continue}
    const iv=+(r.INTERVAL||1),by=(r.BYDAY||"").split(",").filter(Boolean);let until=r.UNTIL?when("",r.UNTIL).date:"";const f=r.FREQ;let rep=iv===1?{DAILY:"daily",WEEKLY:"weekly",MONTHLY:"monthly",YEARLY:"yearly"}[f]:"";
    if(rep==="daily"&&by.length)rep="";if(rep==="weekly"&&by.some(b=>!WD.includes(b)))rep="";if((rep==="monthly"||rep==="yearly")&&(by.length||(r.BYMONTHDAY||"").includes(",")&&!r.BYSETPOS||r.BYSETPOS&&!/^28,/.test(r.BYMONTHDAY||"")))rep="";
    const N=+r.COUNT||0;if(!rep){/* a rule the planner has no word for: write out the next year */simple++;const ds=expand(x.s.date,r,T);ds.forEach((d,i)=>put({date:d},"x"+d));continue}
    if(rep==="weekly"&&by.length>1){if(by.length===5&&["MO","TU","WE","TH","FR"].every(b=>by.includes(b))){if(N)until=nth(x.s.date,N,d=>parse(d).getDay()%6);put({rep:"weekdays",until});continue}if(N)until=nth(x.s.date,N,d=>by.includes(WD[parse(d).getDay()]));for(const b of by){const d=addDays(x.s.date,(WD.indexOf(b)-parse(x.s.date).getDay()+7)%7);if(!until||d<=until)put({date:d,rep:"weekly",until},b)}continue}
    if(N&&N<2){put({});continue}if(N)until=rep==="daily"?addDays(x.s.date,N-1):rep==="weekly"?addDays(x.s.date,7*(N-1)):rep==="monthly"?dayIn(ymAdd(x.s.date.slice(0,7),N-1),x.s.date.slice(8)):(+x.s.date.slice(0,4)+N-1)+x.s.date.slice(4);
    put({rep,until})}
  return {events:ev,simple}}
const nth=(d,n,f)=>{let x=d;for(let i=0;i<4000;i++){if(f(x)&&!--n)return x;x=addDays(x,1)}return x};
function expand(s,r,T){const out=[],iv=+(r.INTERVAL||1),by=(r.BYDAY||"").split(",").filter(Boolean),until=r.UNTIL?when("",r.UNTIL).date:"9999",end=addDays(T>s?T:s,366);let c=0;const N=+r.COUNT||1e9;const mon=d=>addDays(d,-((parse(d).getDay()+6)%7));
  for(let d=s;d<=end&&d<=until&&c<N&&out.length<200;d=addDays(d,1)){const p=parse(d),w=WD[p.getDay()],dom=p.getDate();let ok=false;const months=(p.getFullYear()-+s.slice(0,4))*12+p.getMonth()-(+s.slice(5,7)-1),ord=()=>by.some(b=>{const m=/^(-?\d)?(\w\w)$/.exec(b);if(!m||m[2]!==w)return false;if(!m[1])return true;const n=+m[1],e=new Date(p.getFullYear(),p.getMonth()+1,0).getDate();return n>0?Math.ceil(dom/7)===n:Math.ceil((e-dom+1)/7)===-n});
    if(r.FREQ==="DAILY")ok=diff(s,d)%iv===0&&(!by.length||by.includes(w));else if(r.FREQ==="WEEKLY")ok=(diff(mon(s),mon(d))/7)%iv===0&&(by.length?by.includes(w):w===WD[parse(s).getDay()]);
    else if(r.FREQ==="MONTHLY")ok=months%iv===0&&(by.length?ord():r.BYMONTHDAY?r.BYMONTHDAY.split(",").some(x=>+x===dom):dom===+s.slice(8));else if(r.FREQ==="YEARLY")ok=(months/12)%iv===0&&(by.length?ord():dom===+s.slice(8));
    if(ok){c++;if(d>=addDays(T,-60))out.push(d)}}return out}
