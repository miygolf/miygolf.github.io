/* scan a receipt or invoice: take or choose it, fit the corners, read it into the spending form, look at it later.
   The heavy part (scan.js, vendor/scan) is loaded at the first scan. Nothing is sent to a reading service. */
import {esc,today,diff,ymName,dm,dmy,rm,rm2,r2,nid,num} from "./util.js";
import {db,get,put,save,filePut,fileDel,papers} from "./store.js";
import {sheet,toast,ic,later} from "./ui.js";
import {getReceipt,Y} from "./sync.js";
import {guess} from "./rules.js";
import {catList} from "./money.js";
import {giveFile,picsPdf} from "./report.js";
const lib=()=>import("../scan.js");
/* ---- choosing a file: "cam" opens the camera on a phone, "file" also takes a PDF ---- */
let inp=null;
export function pickFile(accept,cb){if(inp)inp.remove();const i=inp=document.createElement("input");i.type="file";i.hidden=true;if(accept==="cam"){i.accept="image/*";i.setAttribute("capture","environment")}else i.accept=accept==="file"?"image/*,application/pdf":accept;
  i.onchange=()=>{i.remove();if(i.files[0])cb(i.files[0])};document.body.append(i);i.click()}
/* the two buttons that start a scan; a computer without a touch screen has no camera button */
export const scanBtns=(a="data-a=\"scan\" data-x",n=0)=>`<div class="scb"><button type="button" class="btn cam${n?"":" p"}" ${a}="cam">${ic("scan")}${n?"Add a page":"Take photo"}</button><button type="button" class="btn" ${a}="file">${ic("img")}${n?"Add a file":"Photo or PDF"}</button></div>`;
const n_=(x,w)=>`${x} ${w}${x===1?"":"s"}`;

/* ---- the paper inside the spending form ----
   a page: k = its key once it is kept, blob and url = the picture, text = its words, canvas = still to be read */
export function desk(x,given,o){const was=x?papers(x):[],isNew=!x,touched=new Set(isNew?["amt","desc","cat","date"].filter(k=>o.given[k]):[]),got=new Set();let F=null,over=false,moved=false,busy=false,reads=0,say="",act=null,sums=[],old="";
  const D={pages:[...was.map(k=>({k})),...(given||[])],used:!!given};
  /* the total is a reading, not a fact: the other amounts are one tap away. A date in another month is said, because the spending is listed there */
  const more=()=>{if(!F||!D.pages.length)return "";const a=r2(num(F.v.amt)),xs=sums.filter(n=>n!==a).slice(0,3),k=old&&F.v.date===old?old:"";
    return (xs.length?`<div class="alt"><p>Wrong amount? Also on the paper:</p>${xs.map(n=>`<button type="button" class="btn s" data-sum="${n}">${rm2(n)}</button>`).join("")}</div>`:"")+(k?`<div class="alt"><p>${`Dated ${dmy(k)}, so it is listed under ${ymName(k.slice(0,7))}.`}</p><button type="button" class="btn s" data-now>Use today's date</button></div>`:"")};
  const inner=()=>`${D.pages.length?`<div class="ths">${D.pages.map((p,i)=>`<div><button type="button" class="pg" data-pg="${i}" aria-label="Open page ${i+1}">${p.url?`<img src="${p.url}" alt="">`:p.file?"PDF":p.none?"On another device":"…"}</button><button type="button" class="rx" data-rp="${i}" aria-label="Remove page ${i+1}"><i>${ic("x")}</i></button></div>`).join("")}</div>`:""}${scanBtns("data-scan",D.pages.length)}<div class="say" role="status">${say}</div>${more()}`;
  D.html=()=>`<div class="ppr">${inner()}</div>`;
  const draw=()=>{if(over||!F)return;F.redraw();const e=F.el.querySelector(".ppr");if(e)e.innerHTML=inner();for(const k of got){const f=F.el.querySelector(`[data-k="${k}"]`);if(f)f.classList.add("got")}};
  const tell=(t,label,f)=>{say=t?`<p>${t}</p>${label?`<button type="button" class="btn s" data-pact>${esc(label)}</button>`:""}`:"";act=f||null;draw()},wait=t=>tell(`<i class="spin"></i>${esc(t)}`);
  /* in a form filled in by hand the buttons are at the bottom, and the paper goes to the top: go there, or it looks as if nothing happened */
  const seen=()=>{const e=F&&!over&&F.el.querySelector(".ppr");if(e)e.scrollIntoView({block:"nearest"})};
  const show=(p,blob)=>{p.blob=blob;p.url=URL.createObjectURL(blob)};
  D.bind=f=>{F=f;if(given)F.mark();
    F.el.addEventListener("input",e=>{const k=e.target.dataset&&e.target.dataset.k;if(k){touched.add(k);got.delete(k);e.target.classList.remove("got")}});
    F.el.addEventListener("click",e=>{const at=s=>e.target.closest(s);let b;
      if(b=at("[data-scan]"))pickFile(b.dataset.scan,D.take);
      else if(b=at("[data-rp]")){const i=+b.dataset.rp,[p]=D.pages.splice(i,1);F.mark();tell("");toast("Page removed",["Undo",()=>{if(over)return;D.pages.splice(Math.min(i,D.pages.length),0,p);draw()}])}
      else if(b=at("[data-pg]"))look(F.v.desc||"Receipt",D.pages,+b.dataset.pg);
      else if(b=at("[data-sum]")){F.fill("amt",(+b.dataset.sum).toFixed(2));got.add("amt");touched.add("amt");tell("Amount changed. Save to keep it.")}
      else if(at("[data-now]")){F.fill("date",today());got.delete("date");touched.add("date");draw()}
      else if(at("[data-pact]")&&act)act()});
    if(given)tell("The scan is added to this spending. Save to keep it.");
    for(const p of D.pages)if(p.k&&!p.url)getReceipt(p.k).then(r=>{if(over)return;if(!r)p.none=true;else if(/^image/.test(r.type))show(p,r.blob);else p.file=r;draw()})};
  D.take=async f=>{if(over)return;if(busy){toast("One moment, the last page is still opening");return}busy=true;D.used=true;let isPdf=f.type==="application/pdf"||/\.pdf$/i.test(f.name),have=false;wait(isPdf?"Opening the PDF…":"Opening the photo…");seen();
    /* read at once: a file from a cloud folder can be gone a moment later */
    try{const buf=await f.arrayBuffer();if(!buf.byteLength)throw new Error("empty");have=true;const m=await lib();if(over)return;isPdf=m.kind(buf)==="pdf";f=new Blob([buf],{type:isPdf?"application/pdf":f.type});
      if(!isPdf){const c=await m.photo(f);if(over){c.width=0;return}tell("");crop(m,c,(k,flat)=>add(m,[{...k,canvas:flat}]),D.take);return}
      const d=await m.pdf(f,bad=>prompt(bad?"That password is not right. Try again:":"This PDF has a password. Type it to open the PDF:"),t=>over||wait(t)),ps=[];
      for(const p of d.pages)ps.push({...await m.pack(p.canvas),text:p.text,canvas:p.text?null:p.canvas});if(over)return;
      add(m,ps,d.left?`Only the first ${d.pages.length} pages were kept. `:"")
    }catch(e){if(!over)tell(e&&e.stop?"":!have?"Your phone did not hand over this file. Save it on the phone first, then choose it again.":e&&/import|module|fetch|load/i.test(e.message||"")?"The scanner could not load. Connect to the internet once, then try again.":isPdf?"This PDF could not be opened. Take a photo of it instead.":"This picture could not be opened. Try a JPG or PNG, or take a new photo.")}
    finally{busy=false}};
  function add(m,ps,pre=""){if(over)return;for(const p of ps){show(p,new Blob([p.buf],{type:"image/jpeg"}));delete p.buf;D.pages.push(p)}F.mark();read(m,pre);seen()}
  /* the words of every new page together: the total is often on the last one */
  async function read(m,pre){reads++;let bad=false;wait("Reading the paper…");const slow=setTimeout(()=>over||!reads||wait("Reading the paper… The first scan takes longer, because the reader is downloaded once."),8000);
    try{for(const p of D.pages.slice())if(p.canvas&&!p.text){const c=p.canvas;p.canvas=null;try{p.text=await m.read(c)}catch(e){bad=true}c.width=c.height=0;if(over)return}}finally{clearTimeout(slow);reads--}
    if(reads)return;const u=m.understand(D.pages.flatMap(p=>p.text||[]),today()),v=F.v,cats=catList();
    const set=(k,x)=>{if(!x||touched.has(k)||(!isNew&&v[k]))return;F.fill(k,x);got.add(k)};
    set("amt",u.total?u.total.toFixed(2):"");set("date",u.date);sums=isNew&&u.total?[u.total,...u.other]:[];old=isNew&&got.has("date")&&u.date.slice(0,7)!==today().slice(0,7)?u.date:"";set("desc",u.shop);set("rno",u.no);
    const cat=guess(u.shop)||guess(u.about);if(u.shop||u.total)set("cat",cat||(cats.includes("Other")?"Other":""));draw();
    const amt=r2(num(v.amt)),near=isNew&&amt?db.S.tx.filter(t=>t.kind==="exp"&&r2(t.amt)===amt&&Math.abs(diff(t.date,v.date||today()))<=3):[],bare=near.find(t=>!t.receipt);
    const same=db.S.tx.find(t=>!(x&&t.id===x.id)&&t.receipt&&(near.includes(t)||(u.no.length>4&&t.rno===u.no&&r2(t.amt)===amt))),nm=t=>esc(t.desc||t.cat);
    if(bare){const plan=bare.st==="plan";tell(pre+(plan?`You planned ${rm(bare.amt)} for ${nm(bare)} on ${dm(bare.date)}.`:`You already have ${rm(bare.amt)} for ${nm(bare)} on ${dm(bare.date)}, without a receipt.`),plan?"This is the payment for it":"Add this paper to it",()=>{if(!get("tx",bare.id))return;moved=true;const pages=D.pages.filter(p=>!p.k);F.close();later(()=>o.open(bare.id,{pages,over:{rno:v.rno||"",...(plan?{st:"done",date:v.date||bare.date}:{})}}))})}
    else if(same)tell(pre+`<b>Is this the same one?</b> ${rm(same.amt)} for ${nm(same)} on ${dm(same.date)} already has a receipt.`);
    else if(!isNew&&u.total&&u.total!==amt)tell(pre+`The paper says ${rm2(u.total)}, this spending is ${rm2(amt)}.`,`Use ${rm2(u.total)}`,()=>{F.fill("amt",u.total.toFixed(2));got.add("amt");tell("")});
    else tell(pre+(bad?"The words could not be read, but the scan is kept. Type the details.":!u.total&&!amt?"The total could not be read. Type it in.":isNew?got.has("cat")&&!cat?"Filled in from the paper. Check the amount and date, and choose a category.":"Filled in from the paper. Check the amount and date, then save.":"The scan is added. Save to keep it."))}
  /* the pictures are kept first, then the record that points to them */
  D.saving=done=>(v,s)=>{const neu=D.pages.filter(p=>!p.k);if(!neu.length){done(v);return}if(busy)return false;busy=true;
    (async()=>{try{for(const p of neu){const k="r"+nid();await filePut(k,{blob:p.blob,name:"scan.jpg",type:"image/jpeg"});p.k=k}}catch(e){busy=false;F.mark();toast("The scan could not be kept. Free some space on this device, then save again");return}busy=false;if(over){for(const p of neu)fileDel(p.k);return}done(v);s.close()})();return false};
  D.into=(row,v)=>{const ks=D.pages.map(p=>p.k);if(ks.length){row.receipt=ks[0];if(ks.length>1)row.more=ks.slice(1);if(v.rno)row.rno=v.rno}for(const k of was)if(!ks.includes(k))fileDel(k)};
  D.end=()=>{over=true;if(moved)return;for(const p of D.pages)if(p.url)URL.revokeObjectURL(p.url);if(D.used)lib().then(m=>m.rest()).catch(()=>{})};
  return D}

/* ---- fit the four corners on the paper ---- */
function crop(m,src,use,take){let q=null,mode="Clean",done=false;
  const s=sheet("Fit the paper",`<p class="soft sm" id="czH" role="status"></p><div class="crop"><canvas></canvas><svg aria-hidden="true" viewBox="0 0 100 100" preserveAspectRatio="none"><path fill="#00000073" fill-rule="evenodd"/><polygon fill="none" stroke="#2fbf83" stroke-width="2.5" vector-effect="non-scaling-stroke"/></svg>${["Top left","Top right","Bottom right","Bottom left"].map(n=>`<button type="button" class="cor" aria-label="${n} corner"></button>`).join("")}<canvas class="lp hide" width="224" height="224"></canvas></div>
    <div class="seg" role="group" aria-label="Look">${["Clean","Colour"].map(x=>`<button type="button" data-m="${x}" aria-pressed="${x===mode}">${x}</button>`).join("")}</div><div class="scb" style="margin-top:10px"><button type="button" class="btn" data-c="turn">${ic("loop")}Turn</button><button type="button" class="btn" data-c="all">Whole photo</button></div>`,
    `<button type="button" class="btn" data-c="again">Another photo</button><button type="button" class="btn p" data-c="use">Use this scan</button>`,{onclose:()=>{done=true;removeEventListener("resize",size);src.width=0}});
  const E=x=>s.el.querySelector(x),box=E(".crop"),cv=E("canvas"),lp=E(".lp"),cs=[...s.el.querySelectorAll(".cor")];
  const draw=()=>{const p=q.map(([x,y])=>[x*100,y*100]);E(".crop polygon").setAttribute("points",p.map(a=>a.join()).join(" "));E(".crop path").setAttribute("d","M0 0H100V100H0ZM"+p.map(a=>a.join(" ")).join("L")+"Z");cs.forEach((e,i)=>{e.style.left=p[i][0]+"%";e.style.top=p[i][1]+"%"})};
  const find=()=>{const f=m.findPaper(src);q=f.q;E("#czH").textContent=f.found?"Drag a corner if it is not right.":"The edges were not clear. Drag the corners onto the paper."};
  function size(){const k=Math.min((box.parentElement.clientWidth-84)/src.width,innerHeight*.46/src.height),v=m.fit(src,1400);box.style.width=Math.round(src.width*k)+"px";box.style.height=Math.round(src.height*k)+"px";cv.width=v.width;cv.height=v.height;cv.getContext("2d").drawImage(v,0,0);draw()}
  const move=(i,x,y)=>{const n=q.map(a=>a.slice());n[i]=[Math.min(1,Math.max(0,x)),Math.min(1,Math.max(0,y))];if(m.isConvex(n)){q=n;draw()}};
  /* a round glass shows what is under the finger */
  const glass=i=>{const [x,y]=q[i],g=lp.getContext("2d"),r=Math.max(src.width,src.height)*.05,left=x>.5;lp.classList.remove("hide");lp.style.left=left?"8px":"auto";lp.style.right=left?"auto":"8px";g.fillStyle="#333";g.fillRect(0,0,224,224);g.drawImage(src,x*src.width-r,y*src.height-r,r*2,r*2,0,0,224,224);g.strokeStyle="#2fbf83";g.lineWidth=4;g.beginPath();g.moveTo(112,82);g.lineTo(112,142);g.moveTo(82,112);g.lineTo(142,112);g.stroke()};
  cs.forEach((b,i)=>{let off=null;
    b.onpointerdown=e=>{const r=box.getBoundingClientRect();off=[e.clientX-r.left-q[i][0]*r.width,e.clientY-r.top-q[i][1]*r.height];b.setPointerCapture(e.pointerId);glass(i);e.preventDefault()};
    b.onpointermove=e=>{if(!off)return;const r=box.getBoundingClientRect();move(i,(e.clientX-r.left-off[0])/r.width,(e.clientY-r.top-off[1])/r.height);glass(i)};
    b.onpointerup=b.onpointercancel=()=>{off=null;lp.classList.add("hide")};
    b.onkeydown=e=>{const d={ArrowLeft:[-1,0],ArrowRight:[1,0],ArrowUp:[0,-1],ArrowDown:[0,1]}[e.key];if(d){e.preventDefault();move(i,q[i][0]+d[0]*.01,q[i][1]+d[1]*.01)}}});
  s.el.addEventListener("click",async e=>{const b=e.target.closest("[data-m],[data-c]");if(!b||done)return;if(b.dataset.m){mode=b.dataset.m;for(const x of b.parentElement.children)x.setAttribute("aria-pressed",x===b);return}
    const c=b.dataset.c;if(c==="turn"){const o=src;src=m.turn(o);o.width=0;find();size()}else if(c==="all"){q=m.whole();draw()}
    else if(c==="again"){pickFile(matchMedia("(pointer:coarse)").matches?"cam":"file",take);s.close()}
    else if(c==="use"){if(b.disabled)return;b.disabled=true;b.textContent="One moment…";await new Promise(r=>setTimeout(r,30));
      try{const flat=m.flatten(src,q),k=await m.pack(mode==="Clean"?m.clean(flat):flat);if(done)return;s.close();use(k,flat)}catch(e){toast("That did not work. Try another photo")}finally{b.disabled=false;b.textContent="Use this scan"}}});
  addEventListener("resize",size);find();size()}

/* ---- look at the pages ---- */
const noPic=()=>Y.ses?"This page is on another device. Turn on “Receipt photos too” under Settings there.":"This page was added on another device.";
function look(title,ps,at,foot="",onclose){const s=sheet(title,ps.map((p,i)=>`<div class="pz">${p.url?`<img src="${p.url}" alt="Page ${i+1} of ${ps.length}">`:p.file?`<p>${esc(p.file.name||"PDF")}</p><p style="margin-top:10px"><a class="btn p" href="${p.href||(p.href=URL.createObjectURL(p.file.blob))}" target="_blank" rel="noopener">Open file</a></p>`:`<p class="soft">${noPic()}</p>`}</div>`).join(""),foot,{onclose});
  const z=s.el.querySelectorAll(".pz");if(at&&z[at])z[at].scrollIntoView();
  /* a tap makes the page big where it was tapped */
  s.el.addEventListener("click",e=>{if(e.target.tagName!=="IMG")return;const d=e.target.parentElement,r=e.target.getBoundingClientRect(),x=(e.clientX-r.left)/r.width,y=(e.clientY-r.top)/r.height;if(d.classList.toggle("z")){const n=e.target.getBoundingClientRect();d.scrollLeft=n.width*x-d.clientWidth/2;d.scrollTop=n.height*y-d.clientHeight/2}});return s}
export async function viewPaper(x,edit){if(!x||!x.receipt)return;const ps=[];for(const k of papers(x)){const f=await getReceipt(k);ps.push(!f?{}:/^image/.test(f.type)?{url:URL.createObjectURL(f.blob),blob:f.blob}:{file:f})}
  if(ps.every(p=>!p.url&&!p.file)){toast(Y.ses?"This receipt is on another device. Turn on receipt sync there.":"This receipt was added on another device");return}
  const end=()=>{for(const p of ps)for(const u of [p.url,p.href])if(u)setTimeout(()=>URL.revokeObjectURL(u),3e4)};
  const s=look(x.desc||x.cat||"Receipt",ps,0,`<button type="button" class="btn d" id="rcDel">Remove</button>${ps.some(p=>p.url)?`<button type="button" class="btn" id="rcPdf">${ic("down")}PDF</button>`:""}<button type="button" class="btn p" id="rcEd">Open spending</button>`,end);
  s.el.querySelector(".bd").insertAdjacentHTML("afterbegin",`<p class="soft sm" style="margin-bottom:10px"><span class="mv">${rm2(x.amt)}</span> · ${dmy(x.date)}${x.rno?` · No. ${esc(x.rno)}`:""}${ps.length>1?` · ${n_(ps.length,"page")}`:""}</p>`);
  s.el.querySelector("#rcEd").onclick=()=>{s.close();later(edit)};
  const pdf=s.el.querySelector("#rcPdf");if(pdf)pdf.onclick=async()=>{pdf.disabled=true;try{const b=await picsPdf(ps.filter(p=>p.blob).map(p=>p.blob)),f=new File([b],`Receipt-${x.date}-${(x.desc||x.cat||"").replace(/[^\w]+/g,"-").slice(0,40)}.pdf`,{type:"application/pdf"}),r=await giveFile(f);if(r==="tap")toast("The PDF is ready",["Save",()=>giveFile(f)])}catch(e){toast("The PDF could not be made: "+e.message)}pdf.disabled=false};
  s.el.querySelector("#rcDel").onclick=()=>{if(!confirm(ps.length>1?"Remove these pages?":"Remove this receipt?"))return;s.close();const y={...get("tx",x.id)};papers(x).forEach(fileDel);delete y.receipt;delete y.more;delete y.rno;put("tx",y);save()}}
