/* bank statements: a CSV file, or text copied from a PDF statement or the bank's website. Nothing is sent anywhere. */
import {csv} from "./importer.js";
import {pad,today,addDays,diff,r2} from "./util.js";
import {db} from "./store.js";
import {guess} from "./rules.js";
const MO={jan:1,feb:2,mar:3,mac:3,apr:4,may:5,mei:5,jun:6,jul:7,aug:8,ogo:8,sep:9,oct:10,okt:10,nov:11,dec:12,dis:12};
export function readDate(s,T=today()){s=String(s||"").trim();let m,y,mo,d;if(m=/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/.exec(s))[,y,mo,d]=m;else if(m=/^(\d{4})(\d\d)(\d\d)$/.exec(s))[,y,mo,d]=m;else if(m=/^(\d{1,2})[-/. ](\d{1,2})(?:[-/. ](\d{2,4}))?(?!\d)/.exec(s))[,d,mo,y]=m;else if(m=/^(\d{1,2})[-/ ]?([A-Za-z]{3})[A-Za-z]*(?:[-/ ,]+(\d{2,4}))?/.exec(s)){d=m[1];mo=MO[m[2].toLowerCase()];y=m[3]}else return"";
  if(y&&+y<100)y=2000+ +y;const guessY=!y;y=+(y||T.slice(0,4));mo=+mo;d=+d;if(!(mo>=1&&mo<=12&&d>=1&&d<=new Date(y,mo,0).getDate()))return"";let r=`${y}-${pad(mo)}-${pad(d)}`;if(guessY&&r>addDays(T,3))r=(y-1)+r.slice(4);return r}
export function readAmt(s){s=String(s??"").trim();if(!/\d/.test(s))return null;const neg=/^\(.*\)$|^-|-$|\bDR\b|[−–]\s*\d/i.test(s),pos=/\+|\bCR\b/i.test(s),n=parseFloat(s.replace(/[^\d.]/g,""));return Number.isFinite(n)?{v:r2(n),s:neg?-1:pos?1:0}:null}
const clean=s=>String(s||"").replace(/\s+/g," ").replace(/\*+/g," ").trim().slice(0,90);
export function readCsv(text,T=today()){let rows=csv(text);const semi=rows.length&&rows.every(r=>r.length<3)&&/;/.test(text);if(semi)rows=csv(text.replace(/;/g,","));if(/\t/.test(text)&&rows.every(r=>r.length<3))rows=text.split(/\r?\n/).filter(Boolean).map(l=>l.split("\t"));
  const has=(r,re)=>r.findIndex(c=>re.test(String(c).trim()));let h=-1,C=null;
  for(let i=0;i<Math.min(rows.length,30);i++){const r=rows[i],d=has(r,/date|tarikh/i);if(d<0)continue;const de=has(r,/^(debit|withdrawal|money out|paid out|keluar)|debit amount|withdrawals?/i),cr=has(r,/^(credit|deposit|money in|paid in|masuk)|credit amount|deposits?/i),am=has(r,/amount|amaun|jumlah/i);if(am<0&&de<0&&cr<0)continue;
    let t=r.map((c,j)=>[c,j]).filter(([c,j])=>j!==d&&/desc|detail|particular|narrat|reference|butir|keterangan|merchant|beneficiary|transaction|type/i.test(c)&&!/date|amount|balance/i.test(c)).map(x=>x[1]);const main=t.filter(j=>/desc|detail|particular|narrat|butir|keterangan|merchant/i.test(r[j]));if(main.length)t=main;const io=has(r,/^(dr\/?cr|cr\/?dr|type|indicator|d\/c)$/i);h=i;C={d,de,cr,am,t,io};break}
  if(!C)return[];const out=[];
  for(const r of rows.slice(h+1)){const date=readDate(r[C.d],T);if(!date)continue;let a=null;if(C.de>=0||C.cr>=0){const x=C.de>=0?readAmt(r[C.de]):null,y=C.cr>=0?readAmt(r[C.cr]):null;a=x&&x.v?{v:x.v,s:-1}:y&&y.v?{v:y.v,s:1}:null}else{a=readAmt(r[C.am]);if(a&&C.io>=0){const f=String(r[C.io]).trim();if(/^(c|cr|credit)$/i.test(f))a.s=1;else if(/^(d|dr|debit)$/i.test(f))a.s=-1}}
    if(!a||!a.v)continue;out.push({date,desc:clean(C.t.map(j=>r[j]).filter(Boolean).join(" ")),amt:a.v,s:a.s})}
  /* no signs at all: money out */if(out.length&&C.de<0&&C.cr<0){const neg=out.some(x=>x.s<0);for(const x of out)if(!x.s)x.s=neg?1:-1}
  return out}
/* one payment a line: date, text, amount, sometimes the balance after it */
export function readText(text,T=today()){const out=[],DR="\\d{1,2}[-/.]\\d{1,2}(?:[-/.]\\d{2,4})?|\\d{4}-\\d\\d-\\d\\d|\\d{1,2}[ -]?(?:jan|feb|mar|mac|apr|may|mei|jun|jul|aug|ogo|sep|oct|okt|nov|dec|dis)[a-z]*(?:[ -,]+\\d{2,4}(?!\\d|[.,]\\d))?",re=new RegExp("^\\s*("+DR+")\\s+(?:(?:"+DR+")\\s+)?(.*)$","i"),am=/([-−+(]?\s?(?:RM|MYR)?\s?\d{1,3}(?:,\d{3})*\.\d\d\)?|[-−+(]?\s?(?:RM|MYR)?\s?\d+\.\d\d\)?)\s?(CR|DR|\+|-)?(?=\s|$)/gi;let cur=null,bal=null;
  for(const l of text.split(/\r?\n/)){const m=re.exec(l);if(!m){const s=clean(l);if(cur&&cur.more<2&&s&&!/\d\.\d\d/.test(s)&&/[a-z]/i.test(s)&&!/^(page|balance|statement|total|baki|penyata|muka)/i.test(s)){cur.x.desc=clean(cur.x.desc+" "+s);cur.more++}continue}
    const date=readDate(m[1],T),xs=[...m[2].matchAll(am)];if(!date||!xs.length)continue;const a=xs[0],raw=a[1]+(a[2]||""),v=readAmt(raw);if(!v||!v.v)continue;let s=v.s;const b=xs[1]?readAmt(xs[1][0]).v:null;if(!s&&b!=null&&bal!=null){if(Math.abs(bal+v.v-b)<.011)s=1;else if(Math.abs(bal-v.v-b)<.011)s=-1}if(b!=null)bal=b;
    const x={date,desc:clean(m[2].slice(0,a.index)),amt:v.v,s:s||-1};out.push(x);cur={x,more:0}}
  return out}
/* ready for the check list: already here? which category? */
export function prepare(rows){const T=db.S.tx,used=new Set();return rows.map((x,i)=>{const d=T.find(t=>!used.has(t.id)&&Math.abs(+t.amt-x.amt)<.005&&Math.abs(diff(t.date,x.date))<=2&&(x.s>0?["inc","back"].includes(t.kind)||t.kind==="xfer":!["inc","back"].includes(t.kind)));if(d)used.add(d.id);return {...x,i,dup:d?d.id:"",on:!d,cat:x.s<0?guess(x.desc)||"Other":""}})}
