/* Dooit's backup file (db-….sqlite) → spending and income, ready for the check list.
   Moves between own accounts and balance corrections are not spending, so they are left out. */
import {sqlite} from "./sqlite.js";
import {pad,diff,r2} from "./util.js";
/* Dooit categories that are the same thing as one the planner already has; the others keep their Dooit name */
const SAME={"dine-out":"Food & drinks","food delivery":"Food & drinks","home":"Housing"};
const local=ms=>{const d=new Date(ms);return `${d.getFullYear()}-${pad(d.getMonth()+1)}-${pad(d.getDate())}`};
export function readDooit(buf){const db=sqlite(buf);if(!db.has("transactions")||!db.has("categories"))throw new Error("not Dooit");
  const cat=Object.fromEntries(db.rows("categories").map(c=>[c.id,String(c.name||"").trim()]));
  /* item lists, by the record they belong to */
  const its={};if(db.has("transaction_items"))for(const i of db.rows("transaction_items"))(its[i.transaction_id]=its[i.transaction_id]||[]).push({n:String(i.name||"").trim().slice(0,80),q:+i.quantity||1,p:r2((+i.price_cents||0)/100)});
  const rows=[];let moves=0,fixes=0;
  for(const t of db.rows("transactions")){const name=cat[t.category_id]||"";
    if(t.type==="transfer"){moves++;continue}
    if(t.type==="adjustment"||t.is_balance_adjustment||/^balance adjustment$/i.test(name)){fixes++;continue}
    if(t.type!=="expense"&&t.type!=="income")continue;
    const myr=t.currency_code&&t.currency_code!=="MYR"?(t.reporting_currency_code==="MYR"?t.reporting_amount_cents:null):t.amount_cents;
    if(!myr||!t.transaction_date)continue;
    const d=String(t.description||"").trim(),n=String(t.note||"").trim(),desc=(n&&n.toLowerCase()!==d.toLowerCase()?(d?d+" · "+n:n):d)||name;
    rows.push({id:"dt-"+t.id,date:local(t.transaction_date),at:t.transaction_date,desc:desc.replace(/\s+/g," ").slice(0,90),amt:r2(Math.abs(myr)/100),s:t.type==="income"?1:-1,from:name,...extra(t,its[t.id])})}
  rows.sort((a,b)=>b.at-a.at);return {rows,moves,fixes}}
const extra=(t,items)=>{const d=new Date(t.transaction_date),place=String(t.place_label||"").trim().slice(0,80),o={time:pad(d.getHours())+":"+pad(d.getMinutes())};
  if(place&&t.type!=="income"){o.place=place;if(typeof t.latitude==="number"&&typeof t.longitude==="number")o.geo=[+t.latitude.toFixed(4),+t.longitude.toFixed(4)]}
  if(items&&items.length&&(!t.currency_code||t.currency_code==="MYR"))o.items=items;return o};
/* what the check list hands on to a record */
export const extras=x=>({...(x.time?{time:x.time}:{}),...(x.place?{place:x.place,...(x.geo?{at:x.geo}:{})}:{}),...(x.items?{items:x.items}:{})});
/* records brought in before Planner kept the time, place and items get them now; nothing typed is replaced */
export function fillIn(rows,tx){const R=new Map(rows.map(x=>[x.id,x])),out=[];for(const t of tx){const x=R.get(t.id);if(!x)continue;const e=extras(x),n={...e,...t};if(t.place&&t.place!==x.place&&!t.at)delete n.at;if(Object.keys(n).length>Object.keys(t).length)out.push(n)}return out}
/* what is new: not brought in before, and not already typed in by hand */
export function prepareDooit(rows,{since="",tx=[],seen=[],cats=[],coach=false}){const had=new Set([...seen,...tx.map(t=>t.id)]),used=new Set(),hand=tx.filter(t=>!String(t.id).startsWith("dt-"));
  return rows.filter(x=>x.date>=since&&!had.has(x.id)).map((x,i)=>{
    const dup=hand.find(t=>!used.has(t.id)&&Math.abs(+t.amt-x.amt)<.005&&Math.abs(diff(t.date,x.date))<=1&&(x.s>0?t.kind==="inc"||t.kind==="back":t.kind==="exp"));if(dup)used.add(dup.id);
    const want=SAME[x.from.toLowerCase()]||x.from||"Other",cat=cats.find(c=>c.toLowerCase()===want.toLowerCase())||want;
    /* lesson money is already counted from the coach portal */
    const lesson=x.s>0&&coach&&/golf lesson|coaching/i.test(x.from);
    return {...x,i,set:0,cat:x.s<0?cat:"",tax:x.s<0?"":/refund/i.test(x.from)?"own":/salary|gaji/i.test(x.from)?"emp":/gift/i.test(x.from)?"no":/loan/i.test(x.from)?"own":"biz",
      dup:dup?dup.id:"",lesson,on:!dup&&!lesson}})}
