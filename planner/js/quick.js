/* one typed line, English or Malay, becomes a record: "lunch 12.50", "esok 3pm dentist", "lari 5km 30 min", "beli susu", "gaji 5000" */
import {today,addDays,parse,pad,iso,r2} from "./util.js";
import {guess} from "./rules.js";
const DOWS={sunday:0,sun:0,ahad:0,monday:1,mon:1,isnin:1,tuesday:2,tue:2,tues:2,selasa:2,wednesday:3,wed:3,rabu:3,thursday:4,thu:4,thurs:4,khamis:4,friday:5,fri:5,jumaat:5,saturday:6,sat:6,sabtu:6};
const MO={jan:1,january:1,januari:1,feb:2,february:2,februari:2,mar:3,mac:3,march:3,apr:4,april:4,may:5,mei:5,jun:6,june:6,jul:7,july:7,julai:7,aug:8,august:8,ogos:8,ogo:8,sep:9,sept:9,september:9,oct:10,october:10,okt:10,oktober:10,nov:11,november:11,dec:12,december:12,dis:12,disember:12};
const W=a=>Object.keys(a).sort((x,y)=>y.length-x.length).join("|");
/* "not right after a letter or digit" is checked by hand: iPhones before iOS 16.4 cannot read a pattern with a lookbehind and would show an empty page */
const E="(?![\\p{L}\\d])",after=(src,not)=>({exec(s){const r=new RegExp(src,"giu");let m;while(m=r.exec(s)){if(!m.index||!not.test(s[m.index-1]))return m;r.lastIndex=m.index+1}return null},test(s){return !!this.exec(s)}});
const WD=/[\p{L}\d]/u,LET=/\p{L}/u,NUM=/[\p{L}\d./#-]/u,rx=s=>after("(?:"+s+")"+E,WD);
const ACT=[["Running","run|running|lari|jog|jogging|larian"],["Walking","walk|walking|jalan kaki|hike|hiking"],["Cycling","cycling|cycle|basikal|berbasikal"],["Gym","gym|workout|senaman"],["Swimming","swim|swimming|renang|berenang"],["Badminton","badminton"],["Football","futsal|football|bola sepak"],["Golf round","18 holes|9 holes|main golf|golf round"],["Golf practice","golf practice|driving range|range session|putting|latihan golf"]];
const INC="duit masuk|masuk duit|gaji|salary|income|received|terima|dapat duit|duit masuk|bonus|dividen|dividend|commission|komisen|refund|bayaran masuk|paid me";
const TASK="task|todo|to do|kena|remind me to|remind me|ingatkan|ingat|jangan lupa|don'?t forget to|don'?t forget|need to|perlu";
const EVT="meeting|mesyuarat|appointment|janji temu|dentist|doctor|doktor|klinik|class|kelas|kenduri|majlis|wedding|birthday|flight|interview|lesson|lunch with|dinner with|jumpa|lawatan|event|temujanji|mesyuarat|interbiu|temuduga|discussion|call with|zoom";
/* a number before one of these is a quantity, not money */
const UNIT="litres?|liters?|l|ml|kg|g|gram|pcs?|pieces?|packs?|packets?|paket|bungkus|biji|botol|bottles?|tin|cans?|kotak|box(?:es)?|keping|ekor|ikat|dozen|dozens|pax|orang|people|persons?|kids|students?|x";
/* who pays: "student bayar 250", "Aida bayar 250" is money coming in; "sewa bayar 500" or "nak bayar 50" is not */
const PAID="bayar|byr|paid|pays|transfer(?:red)?",FROM="students?|pelajar|clients?|klien|customers?|pelanggan|parents?|ibu bapa",SELF="kena|nak|dah|sudah|telah|lepas|baru|jangan|lupa|tolong|sila|mesti|perlu|pergi|pi|utk|untuk|saya|aku|sy|i|we|kami|kita|just|have|has|had|been|already|to|must|need|auto|bill|bil|hutang|duit|sewa|yuran|loan|ansuran|cukai|insurans|insurance|takaful|zakat|kad|card|kereta|rumah|air|api|elektrik|letrik|internet|telefon|phone|rent|fees?|tax|saman|parking|tol|deposit|sekolah|tadika|tuisyen";
const payer=t=>{const m=new RegExp("^\\s*((?:\\p{L}+[ '’.@-]*){1,3}?)\\s+(?:dah |sudah |has |already )?(?:"+PAID+")(?:\\s+(?:me|saya|kelas|class|lesson|coaching|pakej|package))?\\s*$","iu").exec(t);if(!m)return"";const w=m[1].trim().replace(/\s+(?:dah|sudah|has|already)$/i,"");if(rx(FROM).test(w))return w;return w.split(/\s+/).length<3&&!rx(SELF).test(w)&&!guess(w)?w:""};
/* money put aside or moved between own accounts */
const SAVE="(?:simpan(?:an)?|save|saving|menabung|tabung)",POT="(?:savings?|simpanan|tabung|tabungan|asb|asnb|tabung haji|th|akaun simpanan|savings account)";
const cap=s=>s?s[0].toUpperCase()+s.slice(1):s;
export function parseQuick(text,T=today()){let s=" "+String(text||"").replace(/\s+/g," ").trim()+" ";const raw=s.trim();if(!raw)return null;const o={date:"",time:"",end:"",amt:0,mins:0,km:0,pages:0};
  const eat=(re,f)=>{const m=re.exec(s);if(!m)return null;const r=f(m);if(r===false)return null;s=s.slice(0,m.index)+" "+s.slice(m.index+m[0].length);return m};
  const near=(d,m,y)=>{if(!(m>=1&&m<=12&&d>=1&&d<=31))return false;let Y=y?+y<100?2000+ +y:+y:+T.slice(0,4);if(d>new Date(Y,m,0).getDate())return false;let r=`${Y}-${pad(m)}-${pad(d)}`;if(!y&&r<addDays(T,-60))r=(Y+1)+r.slice(4);o.date=r};
  let force="";eat(/^\s*(note|nota|task|todo|shop|beli|buy|event|spend|belanja|income)\s*:/i,m=>{force={note:"notes",nota:"notes",task:"tasks",todo:"tasks",shop:"shop",beli:"shop",buy:"shop",event:"events",spend:"exp",belanja:"exp",income:"inc"}[m[1].toLowerCase()]});
  if(force==="notes")return {kind:"notes",title:cap(s.trim()),...o,date:T};
  /* dates */
  eat(after("(20\\d\\d)-(\\d{1,2})-(\\d{1,2})(?!\\d)",/\d/),m=>near(+m[3],+m[2],m[1]))||eat(after("(\\d{1,2})/(\\d{1,2})(?:/(\\d{2,4}))?(?![\\d.])",/[\d.]/),m=>near(+m[1],+m[2],m[3]))||
  eat(rx(`(?:on |pada )?(\\d{1,2})(?:st|nd|rd|th|hb)? ?(${W(MO)})(?: (20\\d\\d))?`),m=>near(+m[1],MO[m[2].toLowerCase()],m[3]))||eat(rx(`(?:on |pada )?(${W(MO)}) (\\d{1,2})(?:st|nd|rd|th)?`),m=>near(+m[2],MO[m[1].toLowerCase()]))||
  eat(rx("day after tomorrow|lusa"),()=>{o.date=addDays(T,2)})||eat(rx("tomorrow|tmrw|tmr|esok|besok|bsk|esk|sok"),()=>{o.date=addDays(T,1)})||eat(rx("yesterday|semalam|smlm|kelmarin"),()=>{o.date=addDays(T,-1)})||eat(rx("today|hari ini|hari ni|harini|hr ni|tonight|malam ni|malam ini|mlm ni|mlm ini"),m=>{o.date=T;o.night=/tonight|malam|mlm/i.test(m[0])})||
  eat(rx(`(?:on |this |hari |next |last )?(${W(DOWS)})(?: depan| lepas| ni| ini)?`),m=>{const w=DOWS[m[1].toLowerCase()];let n=(w-parse(T).getDay()+7)%7;if(/^last | lepas$/i.test(m[0]))n=n?n-7:-7;else if(/ depan$|^next /i.test(m[0]))n=n||7;o.date=addDays(T,n)})||
  eat(rx("(?:pada )?(\\d{1,2}) ?hb"),m=>{const d=+m[1],k=T.slice(0,7),dn=x=>new Date(+x.slice(0,4),+x.slice(5),0).getDate();if(d<1||d>31)return false;let q=k;if(d<+T.slice(8)){const n=new Date(+k.slice(0,4),+k.slice(5),1);q=iso(n).slice(0,7)}o.date=q+"-"+pad(Math.min(d,dn(q)))});
  /* times */
  const T24=(h,m,ap)=>{h=+h;m=+(m||0);if(h>23||m>59)return"";ap=(ap||"").toLowerCase();const nite=/malam|mlm/.test(ap);if(/^t/.test(ap)&&!nite){if(h<5)h+=12}else if(nite&&(h===12||h<5)){if(h===12)h=0}else if(/^p\.?m|petang|ptg/.test(ap)||nite){if(h<12)h+=12}else if(/^a|^p(?:a)?g/.test(ap)&&h===12)h=0;return pad(h)+":"+pad(m)};
  const AP="am|pm|a\\.m\\.|p\\.m\\.|pagi|pg|pgi|petang|ptg|ptng|tengah malam|tgh malam|tgh mlm|malam|mlm|tengah hari|tengahari|tgh hari|tghari|tghhari|tgh hri",AT="at|pukul|pkul|kul|jam|pkl";
  eat(rx(`(?:from |dari |(?:${AT}) ?)?(\\d{1,2})(?:[:.](\\d\\d))? ?(${AP})? ?(?:-|–|to|until|hingga|sampai) ?(\\d{1,2})(?:[:.](\\d\\d))? ?(${AP})`),m=>{o.end=T24(m[4],m[5],m[6]);let a=T24(m[1],m[2],m[3]||m[6]);if(!m[3]&&a>o.end)a=T24(m[1],m[2],"am");o.time=a})||
  eat(rx(`(?:(?:${AT}) ?)?(\\d{1,2})(?:[:.](\\d\\d))? ?(${AP})`),m=>{const t=T24(m[1],m[2],m[3]);if(!t)return false;o.time=t})||eat(rx(`(?:(?:${AT}) ?)?([01]?\\d|2[0-3]):([0-5]\\d)`),m=>{o.time=T24(m[1],m[2])})||eat(rx(`(?:${AT}) ?([01]?\\d|2[0-3])(?:[.:]([0-5]\\d))?`),m=>{const h=+m[1];o.time=pad(h>0&&h<7?h+12:h)+":"+(m[2]||"00")})||(o.night&&(o.time=""));
  if(!o.time&&!force&&rx(EVT).test(s)&&!/\brm/i.test(s))eat(after("(1[0-2]|[1-9])\\.(00|15|30|45)(?![\\p{L}\\d./]| ?rm)",/[\p{L}\d./]/u),m=>{const h=+m[1];o.time=pad(h<7?h+12:h)+":"+m[2]});
  /* amounts of time, distance, pages */
  eat(rx("(\\d+(?:\\.\\d+)?) ?(?:hours?|hrs?|h|jam)(?: ?(\\d+) ?(?:minutes?|mins?|minit|m))?"),m=>{o.mins=Math.round(m[1]*60+ +(m[2]||0))})||eat(rx("(\\d+) ?(?:minutes?|mins?|minit)"),m=>{o.mins=+m[1]});
  eat(rx("(\\d+(?:[.,]\\d+)?) ?(?:km|kilometres?|kilometers?|kilometer)"),m=>{o.km=r2(m[1].replace(",","."))});
  const low=s.toLowerCase(),A=ACT.find(a=>rx(a[1]).test(low));
  if(A&&/^(Running|Walking|Cycling)$/.test(A[0])&&!o.km&&!/\brm/i.test(low))eat(rx("(\\d{1,3}(?:\\.\\d+)?) ?k"),m=>{o.km=+m[1]});
  if(rx("qur'?an|quran|mengaji|ngaji|tilawah").test(low)){const m=/(\d+)\s*(?:pages?|muka surat|ms|mukasurat)?/.exec(low);if(m&&+m[1]>0&&+m[1]<=604)return {kind:"quran",title:"Qur'an",...o,pages:+m[1],date:o.date||T}}
  /* money: RM first, else a loose number (last one) */
  const N="(\\d{1,3}(?:,\\d{3})+(?:\\.\\d{1,2})?|\\d+(?:\\.\\d{1,2})?)( ?k)?",val=(a,k)=>r2(+a.replace(/,/g,"")*(k?1000:1));
  eat(after("rm ?"+N+E,LET),m=>{o.amt=val(m[1],m[2]);o.rm=1})||eat(after(N+" ?(?:ringgit|rm)"+E,WD),m=>{o.amt=val(m[1],m[2]);o.rm=1})||
  /* the last loose number that is not a quantity */
  (!o.time&&force!=="shop"&&!(A&&(o.mins||o.km))&&!/^\s*(?:buy|beli) \d+ \p{L}[^\d]*$/iu.test(s)&&eat({exec:t=>{const r=after(N+"(?![\\p{L}\\d/-])(?! ?(?:"+UNIT+")"+E+")(?![\\d.]*\\d)",NUM);let m,at=0,x=null;while(m=r.exec(" ".repeat(at)+t.slice(at))){x=m;at=m.index+m[0].length}return x}},m=>{if(/^0\d|^\d{7}/.test(m[1]))return false;
    /* "jumpa client 3": a small whole number with a meeting word is an hour */
    if(!force&&rx(EVT).test(low)&&/^(?:[1-9]|1[0-2])$/.test(m[1])&&!m[2]){const h=+m[1];o.time=pad(h<7?h+12:h)+":00";return}o.amt=val(m[1],m[2])}));
  let kind=force;
  if(!force&&o.amt){const p=payer(s.trim()),v=new RegExp("^\\s*"+SAVE+E,"iu"),to=new RegExp("^\\s*(?:transfer|pindah(?:kan)?|move|masuk(?:kan)?|put)\\s+(?:(?:duit|wang|money)\\s+)?(?:ke|to|into|dalam|in)\\s+"+POT+E,"iu");
    if(p){kind="inc";s=" "+p+" "}else if(v.test(s)||to.test(s)){kind="save";s=s.replace(v," ").replace(new RegExp("^\\s*(?:transfer|pindah(?:kan)?|move|masuk(?:kan)?|put)\\s+","iu")," ").replace(/^\s*(?:duit|wang|money)\s/iu," ").replace(/^\s*(?:ke|to|into|dalam|in|for|untuk|utk)\s/iu," ")}}
  if(!kind){if(A&&!o.rm&&(o.mins||o.km||!o.amt)&&!rx(TASK).test(low)&&!rx("buy|beli").test(low))kind="workouts";
    else if(o.amt&&(o.rm||!rx(EVT).test(low)||!o.time))kind=rx(INC).test(low)?"inc":"exp";
    else if(rx(TASK).test(low))kind="tasks";
    else if(!o.time&&/^\s*(?:buy|beli)\s/i.test(s))kind="shop";
    else if(o.time||(o.date&&rx(EVT).test(low)))kind="events";
    else kind="tasks"}
  if(kind==="tasks")s=s.replace(new RegExp("^\\s*(?:"+TASK+")"+E,"iu")," ");
  if(kind==="shop")s=s.replace(/^\s*(?:buy|beli)\s/i," ");
  if(kind==="exp")s=s.replace(/^\s*(?:spent|spend|paid|pay|bayar|byr|belanja|buy|beli)\s/i," ").replace(/^\s*(?:for|on|untuk)\s/i," ");
  if(kind==="inc")s=s.replace(/^\s*(?:received|terima|income)\s+(?=\S)/i," ").replace(/^\s*(?:from|dari|daripada)\s/i," ");
  let t=s.replace(/\s+/g," ").trim().replace(/\s+(?:on|at|for|pada|pukul|untuk|by|in|dari|from)$/i,"").replace(/^(?:on|at|pada|for)\s+/i,"").replace(/^[\s,.;:-]+|[\s,;:-]+$/g,"");
  const r={kind,title:cap(t),...o};
  if(kind==="workouts"){r.type=A?A[0]:"Other";r.done=!(r.date>T);if(rx(A?A[1]:"x").test(t)&&t.split(" ").length<2)r.title=""}
  if(kind==="shop")r.items=t.split(/\s*(?:,|;| dan | and |&)\s*/i).filter(Boolean).map(cap);
  if(!r.title&&kind!=="workouts")r.title=kind==="exp"||kind==="save"?"":kind==="inc"?"Income":cap(raw);
  if(["exp","inc","save","events","workouts"].includes(kind))r.date=r.date||T;
  if(["exp","inc","save"].includes(kind)&&o.amt&&!o.rm&&rx(EVT).test(low))r.unsure=true;delete r.night;delete r.rm;return r}
