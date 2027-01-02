/* the reader of Google calendars, portal/supabase/portal-calendar.ts, as the planner and as the portal ask for it. Made-up data, Google is pretended.
   Run: node planner/tests/gcal.test.mjs (the first run gets ical.js from npm into a temporary folder) */
import assert from "assert";import {execSync} from "child_process";import {readFileSync,writeFileSync,mkdirSync,existsSync} from "fs";import {tmpdir} from "os";import {join} from "path";import {pathToFileURL,fileURLToPath} from "url";import {stripTypeScriptTypes} from "module";
const dir=join(tmpdir(),"planner-gcal-test"),src=readFileSync(fileURLToPath(new URL("../../portal/supabase/portal-calendar.ts",import.meta.url)),"utf8");
mkdirSync(dir,{recursive:true});writeFileSync(join(dir,"package.json"),'{"type":"module"}');if(!existsSync(join(dir,"node_modules/ical.js")))execSync("npm i --silent ical.js@2.2.1",{cwd:dir});
writeFileSync(join(dir,"fn.mjs"),stripTypeScriptTypes(src.replace("'npm:ical.js@2.2.1'","'ical.js'").replace(/^import \{ createClient \}.*$/m,"const createClient: any = null")));
const {parseEvents,handle}=await import(pathToFileURL(join(dir,"fn.mjs")));
const TZ="Asia/Kuala_Lumpur",now=new Date("2026-12-30T00:00:00Z"),ev=s=>"BEGIN:VEVENT\n"+s.trim()+"\nEND:VEVENT",ics=(...e)=>("BEGIN:VCALENDAR\nVERSION:2.0\nPRODID:-//Google Inc//Google Calendar 70.9054//EN\n"+e.map(ev).join("\n")+"\nEND:VCALENDAR\n").replace(/\n/g,"\r\n");
const text=ics("UID:a\nDTSTART:20261231T060000Z\nDTEND:20261231T070000Z\nSUMMARY:Dentist\nLOCATION:Klinik Demo\\, Shah Alam",
  "UID:b\nDTSTART;VALUE=DATE:20270102\nDTEND;VALUE=DATE:20270104\nSUMMARY:Cuti sekolah\nTRANSP:TRANSPARENT",
  "UID:c\nDTSTART:20270105T010000Z\nDTEND:20270105T020000Z\nSUMMARY:Weekly call\nRRULE:FREQ=WEEKLY",
  "UID:c\nRECURRENCE-ID:20270112T010000Z\nDTSTART:20270113T030000Z\nDTEND:20270113T040000Z\nSUMMARY:Weekly call, moved",
  "UID:d\nDTSTART:20270106T010000Z\nDTEND:20270106T010000Z\nSUMMARY:Just a moment",
  "UID:e\nDTSTART:20270107T010000Z\nDTEND:20270107T020000Z\nSUMMARY:Off\nSTATUS:CANCELLED",
  "UID:ev-1@miyplanner\nDTSTART:20270108T010000Z\nDTEND:20270108T020000Z\nSUMMARY:From the planner",
  "UID:g\nDTSTART:20270109T010000Z\nDTEND:20270109T020000Z\nSUMMARY:No thanks\nATTENDEE;PARTSTAT=DECLINED:mailto:me@example.com");
const o={tz:TZ,now,owner:"me@example.com"},P=parseEvents(text,o),F=parseEvents(text,{...o,full:true}),t=x=>x.map(e=>e.t);
/* the planner: free events, places, moments, a year ahead; not its own events, not the declined ones */
assert.deepEqual(F.find(e=>e.t==="Dentist"),{t:"Dentist",s:"2026-12-31T06:00:00.000Z",e:"2026-12-31T07:00:00.000Z",p:"Klinik Demo, Shah Alam"});
assert.deepEqual(F.find(e=>e.t==="Cuti sekolah"),{t:"Cuti sekolah",s:"2027-01-02",e:"2027-01-04",all:1,f:1});
assert(t(F).includes("Just a moment"));for(const x of ["Off","From the planner","No thanks"])assert(!t(F).includes(x),x);
assert(F.some(e=>e.t==="Weekly call, moved"&&e.s==="2027-01-13T03:00:00.000Z")&&!F.some(e=>e.s==="2027-01-12T01:00:00.000Z"));assert(F.at(-1).s>"2028-01-20");
/* the portal: as before */
for(const x of ["Cuti sekolah","Just a moment","Off","No thanks"])assert(!t(P).includes(x),x);assert(t(P).includes("From the planner"));assert(P.at(-1).s<"2027-05-01");assert(P.every(e=>!("p" in e)&&!("f" in e)));
/* two series at the same time, one round of one of them moved: the other one stays */
{const two=ics("UID:x\nDTSTART:20270105T010000Z\nDTEND:20270105T020000Z\nSUMMARY:Aida\nRRULE:FREQ=WEEKLY;COUNT=3","UID:y\nDTSTART:20270105T010000Z\nDTEND:20270105T020000Z\nSUMMARY:Badrul\nRRULE:FREQ=WEEKLY;COUNT=3","UID:x\nRECURRENCE-ID:20270112T010000Z\nDTSTART:20270113T030000Z\nDTEND:20270113T040000Z\nSUMMARY:Aida, moved");
for(const full of [false,true])assert.deepEqual(parseEvents(two,{...o,full}).map(e=>e.t+" "+e.s.slice(5,10)).sort(),["Aida 01-05","Aida 01-19","Aida, moved 01-13","Badrul 01-05","Badrul 01-12","Badrul 01-19"])}
/* who may ask, and for what */
const real=globalThis.fetch,url="https://calendar.google.com/calendar/ical/me%40example.com/private-abc/basic.ics";let hits=0,code=200;globalThis.fetch=async()=>{hits++;return new Response(code===200?text:"",{status:code})};
const ask=async(body,tok="t")=>{const r=await handle(new Request("http://x",{method:"POST",headers:{authorization:"Bearer "+tok},body:JSON.stringify(body)}),async k=>k==="t"?"u1":null);return [r.status,await r.json()]};
assert.equal((await ask({url},"bad"))[0],401);assert.equal((await ask({url:"https://evil.test/basic.ics"}))[0],400);assert.equal((await ask({url:url.replace("google.com","google.com.evil.test")}))[0],400);assert.equal(hits,0);
assert.equal((await ask({url,tz:TZ,full:true}))[0],200);code=404;const bad=await ask({url,full:true});assert.equal(bad[0],502);assert.match(bad[1].error,/does not work any more/);assert(!JSON.stringify(bad).includes("private-abc"));
/* the academies' own lesson feeds: only that path on those two sites */
{const f="https://www.riisegolfacademy.com/api/calendar/feed/"+"a1".repeat(32)+".ics";code=200;const h=hits;{const r0=await ask({url:f,tz:TZ});assert.equal(r0[0],200,JSON.stringify(r0))};assert.equal(hits,h+1);
for(const u of [f.replace("www.","evil."),f.replace(".com",".com.evil.test"),f.replace("/feed/","/feed/../"),f+"?x=1",f.replace("https","http"),"https://www.nusagolf.com/api/cron"])assert.equal((await ask({url:u}))[0],400,u);assert.equal(hits,h+1,"nothing else is fetched");
code=404;const r=await ask({url:f});assert.equal(r[0],502);assert.match(r[1].error,/academy account/);assert(!JSON.stringify(r).includes("a1a1"))}
globalThis.fetch=real;
/* a big calendar: ten daily events for a year, and 5,000 old ones */
const many=ics(...Array.from({length:10},(_,i)=>`UID:r${i}\nDTSTART:20240101T0${i}0000Z\nDTEND:20240101T0${i}3000Z\nSUMMARY:Daily ${i}\nRRULE:FREQ=DAILY`),...Array.from({length:5000},(_,i)=>`UID:o${i}\nDTSTART:20200101T010000Z\nDTEND:20200101T020000Z\nSUMMARY:Old ${i}`)),a=performance.now(),n=parseEvents(many,{...o,full:true}).length;
assert.equal(n,3000);console.log(`a big calendar takes ${Math.round(performance.now()-a)} ms`);
console.log("all passed");
