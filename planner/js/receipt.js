/* The receipt of a Nusa Planner Pro payment. The server gives each paid code a number (supabase_pro.sql); the paper is made here, on the device.
   x: {no, amount, payer, email, made, stopped, days}, from planner_receipts (the buyer) or planner_list_codes (the owner). */
import {esc,dmy} from "./util.js";
import {sheet,toast,ic} from "./ui.js";
import {reportHtml,makePdf,giveFile} from "./report.js";
/* who the money went to: the registered business (SSM), then how to reach it. The PDF has room for four lines. */
const SELLER=["MIY GOLF TRADING","SSM NS0327967-T","Nusa Golf, WhatsApp 019-872 8829","planner.nusagolf.com"];
const day=t=>dmy(new Date(t).toLocaleDateString("en-CA"));
export const receiptNo=x=>"NP-"+String(x.no).padStart(4,"0");
export function receiptReport(x){const who=[x.payer,x.email].filter(Boolean),off=x.stopped&&day(x.stopped),amt=+x.amount;
  return {title:off?"Cancelled receipt":"Receipt",period:receiptNo(x),who:SELLER,keep:[...SELLER,...who],
    hero:{label:off?`Cancelled on ${off}`:"Paid",value:amt,tiles:[["Receipt number",receiptNo(x)],["Date",day(x.made)]]},
    parts:[...(who.length?[{h:"Received from",cols:["Name","Email"].filter((c,i)=>[x.payer,x.email][i]),rows:[who]}]:[]),
      {h:"Payment for",cols:["Item",">Amount"],rows:[[x.days===365?"Nusa Planner Pro, one year":`Nusa Planner Pro, ${x.days} days`,amt]],total:["Total paid",amt],
        note:off?`This receipt was cancelled on ${off} and is no longer valid.`:"Made by computer, so no signature is needed. Full refund within 7 days of paying."}]}}
export function showReceipt(x){const r=receiptReport(x);let file=null;
  const s=sheet(r.title,`<div class="rpv" role="dialog" aria-modal="true" aria-label="${esc(r.title)}"><div class="tb"><button type="button" class="btn s" data-close>${ic("x")}Close</button><b class="el"></b><button type="button" class="btn s p" id="rcG">${ic("down")}PDF</button></div><div class="sc"><div class="paper">${reportHtml(r)}</div></div></div>`,"",{raw:1}),pg=s.el.querySelector(".paper"),sc=s.el.querySelector(".sc"),g=s.el.querySelector("#rcG");
  const fit=()=>{if(!pg.isConnected){removeEventListener("resize",fit);return}pg.style.zoom=Math.min(1,(sc.clientWidth-20)/760)};fit();addEventListener("resize",fit);
  const give=async()=>{const a=await giveFile(file);if(a==="tap")toast("Your file is ready",["Save",give]);else if(a==="saved")toast("Saved to your downloads")};
  g.onclick=async()=>{g.disabled=true;try{file=file||await makePdf(r);await give()}catch(e){toast(e.message||"The file could not be made")}g.disabled=false}}
/* more than one year was paid: choose which */
export function pickReceipt(l){if(l.length===1){showReceipt(l[0]);return}
  const s=sheet("Receipts",l.length?l.map((x,i)=>`<button type="button" class="row" data-rn="${i}"><span class="m"><b>${receiptNo(x)}</b><span>${x.stopped?`Cancelled on ${day(x.stopped)}`:day(x.made)}</span></span></button>`).join(""):`<p class="soft">No receipts yet. A free code has none.</p>`);
  s.el.addEventListener("click",e=>{const b=e.target.closest("[data-rn]");if(b)showReceipt(l[+b.dataset.rn])})}
