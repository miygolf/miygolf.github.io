/* one report description, three outputs: print preview, PDF, Excel.
   {title, period, who[], hero:{label,value,tiles:[[label,value]]}, parts:[{h, cols:[..], rows:[[..]], total:[..], note}]}
   A cell is text, or a number (shown as money). cols starting with ">" are right-aligned. */
import {android,esc,rm2,pad,dmy,today} from "./util.js";
import {tr,trReport} from "./lang.js";
const cell=v=>typeof v==="number"?rm2(v):String(v??"");
const right=c=>c[0]===">",name=c=>c.replace(/^>/,"");
/* r.keep: names and addresses that are never translated */
const own=(r,v)=>(r.keep||[]).includes(v)?" data-notr":"";
export const reportHtml=r=>`<div class="rp-top"><img src="icons/nusa-240.jpg" alt="Nusa Golf" width="64" height="64"><div><b${own(r,r.who[0])}>${esc(r.who[0]||"Nusa Planner")}</b>${r.who.slice(1).filter(Boolean).map(x=>`<span${own(r,x)}>${esc(x)}</span>`).join("")}</div><span class="rp-per">${esc(r.period)}</span></div>
<h1>${esc(r.title)}</h1><div class="rp-hero"><span>${esc(r.hero.label)}</span><strong>${esc(cell(r.hero.value))}</strong><div>${r.hero.tiles.map(([a,b])=>`<p><span>${esc(a)}</span><b>${esc(cell(b))}</b></p>`).join("")}</div></div>
${r.parts.filter(p=>p.rows.length||p.empty).map(p=>`<h2>${esc(p.h)}</h2>${p.rows.length?`<table><thead><tr>${p.cols.map(c=>`<th${right(c)?' class="r"':""}>${esc(name(c))}</th>`).join("")}</tr></thead><tbody>${p.rows.map(x=>`<tr>${p.cols.map((c,i)=>`<td${right(c)?' class="r"':""}${own(r,x[i])}>${esc(cell(x[i]))}</td>`).join("")}</tr>`).join("")}</tbody>${p.total?`<tfoot><tr>${p.cols.map((c,i)=>`<td${right(c)?' class="r"':""}>${esc(cell(p.total[i]))}</td>`).join("")}</tr></tfoot>`:""}</table>`:`<p class="rp-note">${esc(p.empty)}</p>`}${p.note?`<p class="rp-note">${esc(p.note)}</p>`:""}`).join("")}
<p class="rp-foot">Made with Nusa Planner on ${esc(dmy(today()))}</p>`;
export const fileName=(r,ext)=>("Nusa-Planner "+r.title+" "+r.period).replace(/[^\w.-]+/g,"-")+"."+ext;
const once={};const script=u=>once[u]||(once[u]=new Promise((ok,no)=>{const s=document.createElement("script");s.src=u;s.onload=ok;s.onerror=()=>{delete once[u];no(new Error("Could not load the PDF maker"))};document.head.append(s)}));
const asData=b=>new Promise(ok=>{const f=new FileReader();f.onload=()=>ok(f.result);f.readAsDataURL(b)}),dataUrl=async u=>asData(await(await fetch(u)).blob());
/* scanned pages, one on each A4 page */
export async function picsPdf(blobs){await script("vendor/jspdf.umd.min.js");const d=new jspdf.jsPDF({unit:"pt",format:"a4",compress:true}),W=d.internal.pageSize.getWidth()-48,H=d.internal.pageSize.getHeight()-48;
  for(const [i,b] of blobs.entries()){const u=await asData(b),p=d.getImageProperties(u),k=Math.min(W/p.width,H/p.height,.75);if(i)d.addPage();d.addImage(u,p.fileType||"JPEG",24+(W-p.width*k)/2,24,p.width*k,p.height*k)}return d.output("blob")}
/* the standard PDF fonts know Latin letters only */
const plain=s=>cell(s).replace(/−/g,"-").replace(/[–—]/g,"-").replace(/[‘’]/g,"'").replace(/[“”]/g,'"').replace(/…/g,"...").replace(/·/g,"\u00b7").replace(/[^\x20-\xff]/g,"?");
export async function makePdf(r,land){r=trReport(r);await script("vendor/jspdf.umd.min.js");const logo=await dataUrl("icons/nusa-240.jpg").catch(()=>null);
  const d=new jspdf.jsPDF({unit:"pt",format:"a4",orientation:land?"landscape":"portrait",compress:true}),W=d.internal.pageSize.getWidth(),Hh=d.internal.pageSize.getHeight(),L=44,Rr=W-44,w=Rr-L;let y=44;
  const T=(s,x,yy,o={})=>{d.setFont("helvetica",o.b?"bold":"normal");d.setFontSize(o.z||9);d.setTextColor(...(o.c||[38,40,44]));d.text(plain(s),x,yy,{align:o.a||"left"})};
  if(logo)d.addImage(logo,"JPEG",L-6,y-14,54,54);T(r.who[0]||"Nusa Planner",L+58,y+6,{b:1,z:12});r.who.slice(1).filter(Boolean).forEach((x,i)=>T(x,L+58,y+20+i*12,{z:8.5,c:[94,96,100]}));T(r.period,Rr,y+6,{a:"right",c:[94,96,100]});
  y+=52;d.setDrawColor(128,130,134);d.setLineWidth(1.2);d.line(L,y,Rr,y);y+=30;T(r.title,L,y,{b:1,z:20});y+=16;
  d.setFillColor(10,10,11);d.roundedRect(L,y,w,74,7,7,"F");T(r.hero.label,L+16,y+18,{z:8.5,c:[208,210,214]});T(r.hero.value,L+16,y+39,{b:1,z:18,c:[255,255,255]});
  const tw=(w-32)/Math.max(r.hero.tiles.length,1);r.hero.tiles.forEach(([a,b],i)=>{T(a,L+16+i*tw,y+54,{z:7.5,c:[208,210,214]});T(b,L+16+i*tw,y+66,{b:1,z:9.5,c:[255,255,255]})});y+=96;
  const need=h=>{if(y+h>Hh-46){d.addPage();y=52;return true}return false};
  for(const p of r.parts){if(!p.rows.length&&!p.empty)continue;need(64);T(p.h,L,y,{b:1,z:11.5,c:[79,81,85]});y+=12;
    if(!p.rows.length){T(p.empty,L,y+4,{c:[94,96,100]});y+=26;continue}
    d.setFontSize(8.5);const n=p.cols.length,ws=p.cols.map((c,i)=>{d.setFont("helvetica","bold");let m=d.getTextWidth(plain(name(c)));for(const x of [...p.rows,p.total||[]]){m=Math.max(m,d.getTextWidth(plain(x[i])))}return Math.min(m+14,w*.5)});
    const all=ws.reduce((a,b)=>a+b,0),tx=ws.map((x,i)=>i).filter(i=>!right(p.cols[i])),big=()=>tx.reduce((a,i)=>ws[i]>ws[a]?i:a,tx[0]);
    /* spare room goes to the widest text column; when it is too wide, the widest text columns wrap */
    if(tx.length){if(all<w)ws[big()]+=w-all;else for(let o=all-w,g=0;o>0&&g<400;g++){const i=big(),c=Math.min(4,o);if(ws[i]<48)break;ws[i]-=c;o-=c}}
    const xs=[];ws.reduce((a,b,i)=>(xs[i]=a,a+b),L);
    const line=(x,o={})=>{d.setFont("helvetica",o.b?"bold":"normal");d.setFontSize(8.5);const cells=p.cols.map((c,i)=>right(c)?[plain(x[i])]:d.splitTextToSize(plain(x[i]),ws[i]-10)),h=Math.max(...cells.map(c=>c.length))*10.5+6;
      if(need(h)&&!o.head)line(p.cols.map(name),{b:1,head:1});if(o.head||o.b){d.setFillColor(...(o.head?[232,234,238]:[227,229,233]));d.rect(L,y,w,h,"F")}else{d.setDrawColor(219,221,225);d.setLineWidth(.5);d.line(L,y+h,Rr,y+h)}
      cells.forEach((c,i)=>c.forEach((s,j)=>T(s,right(p.cols[i])?xs[i]+ws[i]-6:xs[i]+6,y+11.5+j*10.5,{b:o.b,z:8.5,a:right(p.cols[i])?"right":"left"})));y+=h};
    line(p.cols.map(name),{b:1,head:1});for(const x of p.rows)line(x);if(p.total)line(p.total,{b:1});
    if(p.note){d.setFont("helvetica","normal");d.setFontSize(7.5);for(const s of d.splitTextToSize(plain(p.note),w)){need(12);T(s,L,y+11,{z:7.5,c:[94,96,100]});y+=9.5}}y+=26}
  const np=d.getNumberOfPages();for(let i=1;i<=np;i++){d.setPage(i);T(tr("Made with Nusa Planner on "+dmy(today())),L,Hh-24,{z:7.5,c:[118,120,124]});T(tr(`Page ${i} of ${np}`),Rr,Hh-24,{z:7.5,c:[118,120,124],a:"right"})}
  return new File([d.output("blob")],fileName(r,"pdf"),{type:"application/pdf"})}
/* ---- a real .xlsx, written by hand: a zip without compression ---- */
const CRC=(()=>{const t=[];for(let n=0;n<256;n++){let c=n;for(let k=0;k<8;k++)c=c&1?0xedb88320^c>>>1:c>>>1;t[n]=c>>>0}return t})();
const crc=b=>{let c=~0;for(const x of b)c=CRC[(c^x)&255]^c>>>8;return ~c>>>0};
export function zip(files){const E=new TextEncoder(),out=[],dir=[];let off=0;const u=(n,s)=>{const a=[];for(let i=0;i<s;i++)a.push(n>>>8*i&255);return a};
  for(const [n,t] of files){const nb=E.encode(n),b=E.encode(t),c=crc(b),h=[...u(20,2),...u(0x800,2),...u(0,2),...u(0,2),...u(0x21,2),...u(c,4),...u(b.length,4),...u(b.length,4),...u(nb.length,2),0,0];
    const loc=new Uint8Array([...u(0x04034b50,4),...h]);dir.push(new Uint8Array([...u(0x02014b50,4),...u(20,2),...h,...u(0,2),...u(0,2),...u(0,2),...u(0,4),...u(off,4)]),nb);out.push(loc,nb,b);off+=loc.length+nb.length+b.length}
  const dl=dir.reduce((a,b)=>a+b.length,0);return new Blob([...out,...dir,new Uint8Array([...u(0x06054b50,4),0,0,0,0,...u(files.length,2),...u(files.length,2),...u(dl,4),...u(off,4),0,0])],{type:"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"})}
export function makeXlsx(r){r=trReport(r);const x=s=>esc(s).replace(/[\x00-\x08\x0b\x0c\x0e-\x1f]/g,"");const col=i=>i<26?String.fromCharCode(65+i):col(Math.floor(i/26)-1)+col(i%26);const rows=[];
  const add=(cells,st=0)=>{const n=rows.length+1;rows.push(`<row r="${n}">${cells.map((v,i)=>v===""||v==null?"":typeof v==="number"?`<c r="${col(i)}${n}" s="${st===1?4:2}"><v>${v}</v></c>`:`<c r="${col(i)}${n}" s="${st}" t="inlineStr"><is><t xml:space="preserve">${x(v)}</t></is></c>`).join("")}</row>`)};
  add([r.title],3);add([r.who.filter(Boolean).join(", ")]);add([r.period]);add([]);add([r.hero.label,r.hero.value],1);for(const t of r.hero.tiles)add(t);
  for(const p of r.parts){if(!p.rows.length)continue;add([]);add([p.h],3);add(p.cols.map(name),1);for(const v of p.rows)add(v);if(p.total)add(p.total,1);if(p.note)add([p.note])}
  const H='<?xml version="1.0" encoding="UTF-8" standalone="yes"?>',N="http://schemas.openxmlformats.org/";
  return new File([zip([["[Content_Types].xml",H+`<Types xmlns="${N}package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>`],
   ["_rels/.rels",H+`<Relationships xmlns="${N}package/2006/relationships"><Relationship Id="rId1" Type="${N}officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`],
   ["xl/workbook.xml",H+`<workbook xmlns="${N}spreadsheetml/2006/main" xmlns:r="${N}officeDocument/2006/relationships"><sheets><sheet name="Report" sheetId="1" r:id="rId1"/></sheets></workbook>`],
   ["xl/_rels/workbook.xml.rels",H+`<Relationships xmlns="${N}package/2006/relationships"><Relationship Id="rId1" Type="${N}officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="${N}officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`],
   ["xl/styles.xml",H+`<styleSheet xmlns="${N}spreadsheetml/2006/main"><numFmts count="1"><numFmt numFmtId="164" formatCode="#,##0.00;(#,##0.00)"/></numFmts><fonts count="3"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="14"/><name val="Calibri"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border/></borders><cellStyleXfs count="1"><xf/></cellStyleXfs><cellXfs count="5"><xf/><xf fontId="1" applyFont="1"/><xf numFmtId="164" applyNumberFormat="1"/><xf fontId="2" applyFont="1"/><xf numFmtId="164" fontId="1" applyNumberFormat="1" applyFont="1"/></cellXfs></styleSheet>`],
   ["xl/worksheets/sheet1.xml",H+`<worksheet xmlns="${N}spreadsheetml/2006/main"><cols><col min="1" max="1" width="38" customWidth="1"/><col min="2" max="9" width="18" customWidth="1"/></cols><sheetData>${rows.join("")}</sheetData></worksheet>`]])],fileName(r,"xlsx"),{type:"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"})}
/* phones: the share sheet (Files, iCloud, Drive, WhatsApp). Computers: a download.
   Chrome on Android refuses to share most kinds of file (.json, .xlsx, .ics) with the same error as a tap that is too long ago, so those are downloaded there.
   "tap" is said once per file at most: when it is refused again, it is downloaded too. */
const asked=new WeakSet(),shares=f=>!android()||/\.(png|jpe?g|webp|pdf|csv|txt)$/i.test(f.name);
export async function giveFile(file){const live=navigator.userActivation&&navigator.userActivation.isActive,touch=matchMedia("(pointer:coarse)").matches;if(touch&&shares(file)&&navigator.canShare&&navigator.canShare({files:[file]})){try{await navigator.share({files:[file],title:file.name});return "shared"}catch(e){if(e&&e.name==="AbortError")return "cancel";if(e&&e.name==="NotAllowedError"&&!live&&!asked.has(file)){asked.add(file);return "tap"}}}
  return download(file)}
export function download(file){const a=document.createElement("a"),u=URL.createObjectURL(file);a.href=u;a.download=file.name;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(u),60000);return "saved"}
