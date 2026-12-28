/* A notification does not say which app sent it, so the words in front of the amount stand for the bank: "you've transferred", "your qr payment of" */
export const shapeOf=t=>{const m=/\b(?:RM|MYR)\s?\d/i.exec(t),w=x=>x.toLowerCase().replace(/[^\p{L}'’ ]/gu," ").split(/\s+/).filter(Boolean);if(!m)return "";const a=w(t.slice(0,m.index));return (a.length?a:w(t.slice(m.index+2))).slice(0,4).join(" ")};
/* the last four digits of an account: [ours, the other side's] */
const lastOf=t=>{const o=["",""];for(const m of t.matchAll(/(?:ending(?: in| with)?|[*•xX.]{2,})\s*[*•xX.]*\s*(\d{4})\b/g)){const w=[...t.slice(0,m.index).matchAll(/\b(?:(?:from |to |with |using )?your|with|using|via|card)\b|\b(to|from|kepada|daripada)\b/gi)].pop(),k=w&&w[1]?1:0;if(!o[k])o[k]=m[1]}return o};
/* payment notifications that an iPhone Shortcut sent to the inbox → spending and income for the check list */
import {pad,diff,r2} from "./util.js";
const local=d=>`${d.getFullYear()}-${pad(d.getMonth()+1)}-${pad(d.getDate())}`;
const IN=/\b(received|credited|you(?:'ve)? got|diterima|terima|money in|refund(?:ed)?|cashback)\b/i,MOVE=/\b(reload(?:ed)?|top[ -]?up|topped up|tambah nilai|own account|to .{1,80}\be-?wallet account)\b/i,
  PAID=/\b(paid|payment|pay|spent|purchase|debited|transferred|transfer|sent|charged|deducted|successful|bayar(?:an)?|pindahan)\b/i;
export function readNote(text){const t=String(text||"").replace(/\s+/g," ").trim(),m=/\b(?:RM|MYR)\s?((?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d{1,2})?)/i.exec(t);if(!m)return null;
  const amt=r2(+m[1].replace(/,/g,""));if(!amt)return null;
  const s=IN.test(t)?1:-1,to=/\b(?:to|at|from|kepada|daripada|di)\s+(?!your\b|RM\s?\d|MYR\s?\d|\d)(.+?)(?=\s+(?:on|using|via|with|from|for|pada|is|has|was)\b|[.,;!](?:\s|$)|$)/i.exec(t);
  const [mine,theirs]=lastOf(t);return {amt,s,shape:shapeOf(t),mine,theirs,move:MOVE.test(t),sure:s>0||PAID.test(t),desc:(to?to[1].replace(/^(.+?)['’]s (.+?) account ending\b.*$/i,"$1 ($2)"):t).slice(0,90)}}
/* new ones only; anything already typed or brought in, or reported twice (card and bank), is not ticked */
export function prepareCaptures(list,{tx=[],seen=[],guess=()=>"",coach=false,accs={},ends={},ids=[]}={}){const had=new Set([...seen,...tx.map(t=>t.id)]),used=new Set(),real=i=>ids.includes(i)?i:"",mine=tx.filter(t=>t.kind==="xfer"||!String(t.id).startsWith("cap-")),done=[],out=[];
  for(const c of list.slice().sort((a,b)=>a.at<b.at?-1:1)){const id="cap-"+c.id,x=readNote(c.body);if(!x)continue;const when=new Date(c.at),date=local(when);
    const acc=real(ends[x.mine])||real(accs[x.shape]),to=real(ends[x.theirs]),other=to!==acc?to:"",
      twice=done.some(y=>y.amt===x.amt&&when-y.when<3*60000&&(y.s===x.s?y.app!==c.app||y.shape!==x.shape:y.move||x.move||!!other||y.other));done.push({amt:x.amt,s:x.s,app:c.app,shape:x.shape,move:x.move,other:!!other,when});
    if(had.has(id))continue;
    const dup=mine.find(t=>!used.has(t.id)&&Math.abs(+t.amt-x.amt)<.005&&Math.abs(diff(t.date,date))<=1&&(t.kind==="xfer"||(x.s>0?t.kind==="inc"||t.kind==="back":t.kind==="exp")));if(dup&&dup.kind!=="xfer")used.add(dup.id);
    out.push({id,date,time:pad(when.getHours())+":"+pad(when.getMinutes()),amt:x.amt,s:x.s,desc:x.desc,set:0,cat:x.s<0?guess(x.desc)||"Other":"",tax:x.s>0?"biz":"",acc,other,shape:x.shape,theirs:x.theirs,dup:dup?dup.id:"",
      why:dup?"already here":twice?"reported twice":other?"between your accounts":x.move?"looks like a move":coach&&x.s>0?"a lesson fee? already in coach portal":!x.sure?"check: may not be a payment":"",on:!dup&&!twice&&(!!other||(!x.move&&x.sure&&!(coach&&x.s>0)))})}
  return out.reverse().map((x,i)=>({...x,i}))}
