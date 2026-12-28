/* payment notifications that an iPhone Shortcut sent to the inbox → spending and income for the check list */
import {pad,diff,r2} from "./util.js";
const local=d=>`${d.getFullYear()}-${pad(d.getMonth()+1)}-${pad(d.getDate())}`;
const IN=/\b(received|credited|you(?:'ve)? got|diterima|terima|money in|refund(?:ed)?|cashback)\b/i,MOVE=/\b(reload(?:ed)?|top[ -]?up|topped up|tambah nilai|own account|to .{1,80}\be-?wallet account)\b/i,
  PAID=/\b(paid|payment|pay|spent|purchase|debited|transferred|transfer|sent|charged|deducted|successful|bayar(?:an)?|pindahan)\b/i;
export function readNote(text){const t=String(text||"").replace(/\s+/g," ").trim(),m=/\b(?:RM|MYR)\s?((?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d{1,2})?)/i.exec(t);if(!m)return null;
  const amt=r2(+m[1].replace(/,/g,""));if(!amt)return null;
  const s=IN.test(t)?1:-1,to=/\b(?:to|at|from|kepada|daripada|di)\s+(?!your\b|RM\s?\d|MYR\s?\d|\d)(.+?)(?=\s+(?:on|using|via|with|from|for|pada|is|has|was)\b|[.,;!](?:\s|$)|$)/i.exec(t);
  return {amt,s,move:MOVE.test(t),sure:s>0||PAID.test(t),desc:(to?to[1].replace(/^(.+?)['’]s (.+?) account ending\b.*$/i,"$1 ($2)"):t).slice(0,90)}}
/* new ones only; anything already typed or brought in, or reported twice (card and bank), is not ticked */
export function prepareCaptures(list,{tx=[],seen=[],guess=()=>"",coach=false}={}){const had=new Set([...seen,...tx.map(t=>t.id)]),used=new Set(),mine=tx.filter(t=>!String(t.id).startsWith("cap-")),done=[],out=[];
  for(const c of list.slice().sort((a,b)=>a.at<b.at?-1:1)){const id="cap-"+c.id,x=readNote(c.body);if(!x)continue;const when=new Date(c.at),date=local(when);
    const twice=done.some(y=>y.amt===x.amt&&y.s===x.s&&y.app!==c.app&&when-y.when<3*60000);done.push({amt:x.amt,s:x.s,app:c.app,when});
    if(had.has(id))continue;
    const dup=mine.find(t=>!used.has(t.id)&&Math.abs(+t.amt-x.amt)<.005&&Math.abs(diff(t.date,date))<=1&&(x.s>0?t.kind==="inc"||t.kind==="back":t.kind==="exp"));if(dup)used.add(dup.id);
    out.push({id,date,time:pad(when.getHours())+":"+pad(when.getMinutes()),amt:x.amt,s:x.s,desc:x.desc,set:0,cat:x.s<0?guess(x.desc)||"Other":"",tax:x.s>0?"biz":"",dup:dup?dup.id:"",
      why:dup?"already here":twice?"reported twice":x.move?"looks like a move":coach&&x.s>0?"a lesson fee? already in coach portal":!x.sure?"check: may not be a payment":"",on:!dup&&!twice&&!x.move&&x.sure&&!(coach&&x.s>0)})}
  return out.reverse().map((x,i)=>({...x,i}))}
