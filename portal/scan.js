/* The receipt scanner of the coach portal: finds the paper in a photo, straightens and cleans it, and reads the shop, date and total.
   Everything runs on the device. Loaded by index.html only when something is scanned. The same as planner/scan.js except what understand() gives back
   (the type of expense, receipt or invoice); it is a copy because each app keeps its own files for use without internet: change both. */
const V=new URL("vendor/scan/",import.meta.url).href;
const mk=(w,h)=>{const c=document.createElement("canvas");c.width=Math.max(1,Math.round(w));c.height=Math.max(1,Math.round(h));return c};
const ctx=c=>c.getContext("2d",{willReadFrequently:true});
export function fit(src,maxSide,maxPx=Infinity,maxUp=1){const k=Math.min(maxUp,maxSide/Math.max(src.width,src.height),Math.sqrt(maxPx/(src.width*src.height)));if(k===1)return src;
  let c=src;while(k<.5&&c.width*.5>src.width*k){const h=mk(c.width/2,c.height/2);ctx(h).drawImage(c,0,0,h.width,h.height);c=h}   /* halving first keeps thin print readable */
  const o=mk(src.width*k,src.height*k),g=ctx(o);g.imageSmoothingQuality="high";g.drawImage(c,0,0,o.width,o.height);return o}

/* what a file is, from its first bytes: phones often give a file without a type or a proper name */
export function kind(buf){const b=new Uint8Array(buf,0,Math.min(1024,buf.byteLength)),t=String.fromCharCode(...b);return t.includes("%PDF-")?"pdf":t.slice(4,8)==="ftyp"&&/^(hei[cxms]|hev[cxms]|mif1|msf1)/.test(t.slice(8,12))?"heic":"photo"}
/* HEIC and HEIF, what iPhones and many Samsungs take: Safari opens them itself, Chrome cannot, so the opener (2 MB) is loaded only then */
let hf=null;
async function heic(buf){hf??=import(V+"libheif.min.mjs").then(m=>m.default());let lib;try{lib=await hf}catch(e){hf=null;throw new Error("load")}
  const all=new lib.HeifDecoder().decode(new Uint8Array(buf));if(!all||!all.length)throw new Error("picture");
  try{const i=all.find(x=>x.is_primary&&x.is_primary())||all[0],w=i.get_width(),h=i.get_height(),c=mk(w,h),g=ctx(c),I=g.createImageData(w,h);await new Promise((ok,no)=>i.display(I,d=>d?ok():no(new Error("picture"))));g.putImageData(I,0,0);return c}finally{for(const i of all)i.free()}}

/* ---- open a photo, the right way up ---- */
export async function photo(file){let b=null;
  try{b=await createImageBitmap(file,{imageOrientation:"from-image"})}catch(e){const u=URL.createObjectURL(file);try{b=await new Promise((ok,no)=>{const i=new Image();i.onload=()=>ok(i);i.onerror=()=>no(new Error("picture"));i.src=u})}catch(x){const f=await file.arrayBuffer();if(kind(f)!=="heic")throw x;b=await heic(f)}finally{setTimeout(()=>URL.revokeObjectURL(u),2000)}}
  const w=b.naturalWidth||b.width,h=b.naturalHeight||b.height,k=Math.min(1,3000/Math.max(w,h)),c=mk(w*k,h*k),g=ctx(c);g.fillStyle="#fff";g.fillRect(0,0,c.width,c.height);g.imageSmoothingQuality="high";g.drawImage(b,0,0,c.width,c.height);if(b.close)b.close();return c}
export function turn(src){const c=mk(src.height,src.width),g=ctx(c);g.translate(c.width,0);g.rotate(Math.PI/2);g.drawImage(src,0,0);return c}

/* ---- find the paper: the big light shape with four corners ---- */
const cross=(o,a,b)=>(a[0]-o[0])*(b[1]-o[1])-(a[1]-o[1])*(b[0]-o[0]);
const area=p=>Math.abs(p.reduce((s,a,i)=>{const b=p[(i+1)%p.length];return s+a[0]*b[1]-b[0]*a[1]},0))/2;
function hull(pts){pts.sort((a,b)=>a[0]-b[0]||a[1]-b[1]);const half=xs=>{const h=[];for(const p of xs){while(h.length>1&&cross(h[h.length-2],h[h.length-1],p)<=0)h.pop();h.push(p)}h.pop();return h};return [...half(pts),...half(pts.slice().reverse())]}
/* the four-sided shape with the most area inside the outline */
function quadIn(h){const p=h.slice();while(p.length>22){let at=0,min=Infinity;for(let i=0;i<p.length;i++){const t=Math.abs(cross(p[(i+p.length-1)%p.length],p[i],p[(i+1)%p.length]));if(t<min){min=t;at=i}}p.splice(at,1)}
  let best=null,top=0;for(let a=0;a<p.length;a++)for(let b=a+1;b<p.length;b++)for(let c=b+1;c<p.length;c++)for(let d=c+1;d<p.length;d++){const q=[p[a],p[b],p[c],p[d]],s=area(q);if(s>top){top=s;best=q}}return best}
/* top left, top right, bottom right, bottom left */
function order(q){const cx=q.reduce((s,p)=>s+p[0],0)/4,cy=q.reduce((s,p)=>s+p[1],0)/4,r=q.slice().sort((a,b)=>Math.atan2(a[1]-cy,a[0]-cx)-Math.atan2(b[1]-cy,b[0]-cx));let i=0;for(let k=1;k<4;k++)if(r[k][0]+r[k][1]<r[i][0]+r[i][1])i=k;return [0,1,2,3].map(k=>r[(i+k)%4])}
export const whole=()=>[[0,0],[1,0],[1,1],[0,1]];
export function isConvex(q){const s=q.map((p,i)=>Math.sign(cross(p,q[(i+1)%4],q[(i+2)%4])));return s.every(x=>x>0)}
/* paper seen at an angle still has corners of roughly 90 degrees and opposite sides of a like length; a patch of light on a table has not */
function likePaper(q,W,H){const L=q.map((p,i)=>Math.hypot(p[0]-q[(i+1)%4][0],p[1]-q[(i+1)%4][1]));if(Math.min(L[0],L[2])<Math.max(L[0],L[2])*.55||Math.min(L[1],L[3])<Math.max(L[1],L[3])*.55)return false;
  if(q.filter(p=>(p[0]<3||p[0]>W-3)&&(p[1]<3||p[1]>H-3)).length>1)return false;
  return q.every((p,i)=>{const a=q[(i+3)%4],b=q[(i+1)%4],c=((a[0]-p[0])*(b[0]-p[0])+(a[1]-p[1])*(b[1]-p[1]))/(L[(i+3)%4]*L[i]||1);return Math.abs(c)<.5})}
export function findPaper(src){const s=fit(src,260),W=s.width,H=s.height,N=W*H,d=ctx(s).getImageData(0,0,W,H).data;let v=new Float32Array(N);
  for(let i=0;i<N;i++)v[i]=Math.min(d[i*4],d[i*4+1],d[i*4+2]);   /* the darkest colour part: white stays high, wood and grass do not */
  for(let t=0;t<2;t++){const o=new Float32Array(N);for(let y=0;y<H;y++)for(let x=0;x<W;x++){let a=0,n=0;for(let j=-1;j<2;j++)for(let i=-1;i<2;i++){const X=x+i,Y=y+j;if(X>=0&&Y>=0&&X<W&&Y<H){a+=v[Y*W+X];n++}}o[y*W+x]=a/n}v=o}
  const hist=new Float64Array(256);for(const x of v)hist[x|0]++;
  const otsu=lo=>{let n=0,sum=0;for(let i=lo;i<256;i++){n+=hist[i];sum+=i*hist[i]}let w=0,sb=0,best=0,at=lo;for(let i=lo;i<256;i++){w+=hist[i];if(!w||w===n)continue;sb+=i*hist[i];const m=sb/w-(sum-sb)/(n-w),z=w*(n-w)*m*m;if(z>best){best=z;at=i}}return at};
  const t1=otsu(0),t2=otsu(t1+1),R=Math.max(2,Math.round(Math.max(W,H)/90));let win=null;
  const grow=(m,on)=>{for(const [dx,dy] of [[1,0],[0,1]]){const o=new Uint8Array(N);for(let y=0;y<H;y++)for(let x=0;x<W;x++){let r=on?0:1;for(let k=-R;k<=R;k++){const X=x+k*dx,Y=y+k*dy;if(X<0||Y<0||X>=W||Y>=H)continue;const z=m[Y*W+X];if(on?z:!z){r=on?1:0;break}}o[y*W+x]=r}m=o}return m};
  for(const t of new Set([t1,(t1+t2)>>1,t2,t1-18,t1+14])){if(t<20||t>250)continue;let m=new Uint8Array(N);for(let i=0;i<N;i++)m[i]=v[i]>t?1:0;m=grow(grow(m,true),false);   /* close the gaps that print leaves */
    const seen=new Uint8Array(N),st=new Int32Array(N);let big=null;
    for(let i=0;i<N;i++){if(!m[i]||seen[i])continue;let n=0,c=0;st[n++]=i;seen[i]=1;const px=[];while(n){const p=st[--n],x=p%W,y=(p/W)|0;c++;px.push(p);for(const [a,b] of [[1,0],[-1,0],[0,1],[0,-1]]){const X=x+a,Y=y+b,z=Y*W+X;if(X>=0&&Y>=0&&X<W&&Y<H&&m[z]&&!seen[z]){seen[z]=1;st[n++]=z}}}if(!big||c>big.c)big={c,px}}
    if(!big||big.c<N*.08)continue;
    const L=new Map();for(const p of big.px){const x=p%W,y=(p/W)|0,r=L.get(y);if(!r)L.set(y,[x,x]);else{if(x<r[0])r[0]=x;if(x>r[1])r[1]=x}}
    const pts=[];for(const [y,[a,b]] of L)pts.push([a,y],[b+1,y],[a,y+1],[b+1,y+1]);const h=hull(pts);if(h.length<4)continue;const q=quadIn(h);if(!q)continue;
    const ah=area(h),aq=area(q),share=aq/N,score=Math.min(aq/ah,1)*Math.min(big.c/ah,1);if(share<.1||share>.96||aq/ah<.86||big.c/ah<.72||!likePaper(order(q),W,H))continue;
    if(!win||score>win.score+.01)win={score,q}}
  if(!win)return {q:whole(),found:false};
  const cx=win.q.reduce((s,p)=>s+p[0],0)/4,cy=win.q.reduce((s,p)=>s+p[1],0)/4,q=order(win.q).map(([x,y])=>[Math.min(1,Math.max(0,(x+(cx-x)*.012)/W)),Math.min(1,Math.max(0,(y+(cy-y)*.012)/H))]);   /* a hair inside, so no strip of table shows */
  return isConvex(q)?{q,found:true}:{q:whole(),found:false}}

/* ---- pull the four corners straight ---- */
export function flatten(src,q,maxPx=2.6e6){const P=q.map(([x,y])=>[x*src.width,y*src.height]),D=(a,b)=>Math.hypot(a[0]-b[0],a[1]-b[1]);
  let w=Math.max(D(P[0],P[1]),D(P[3],P[2])),h=Math.max(D(P[0],P[3]),D(P[1],P[2]));const k=Math.min(1,Math.sqrt(maxPx/(w*h)),3800/Math.max(w,h));w=Math.max(8,Math.round(w*k));h=Math.max(8,Math.round(h*k));
  const [[x0,y0],[x1,y1],[x2,y2],[x3,y3]]=P,dx1=x1-x2,dx2=x3-x2,sx=x0-x1+x2-x3,dy1=y1-y2,dy2=y3-y2,sy=y0-y1+y2-y3,det=dx1*dy2-dx2*dy1||1e-9,g=(sx*dy2-dx2*sy)/det,i=(dx1*sy-sx*dy1)/det;
  const a=x1-x0+g*x1,b=x3-x0+i*x3,d=y1-y0+g*y1,e=y3-y0+i*y3,SW=src.width,SH=src.height,S=ctx(src).getImageData(0,0,SW,SH).data,o=mk(w,h),G=ctx(o),I=G.createImageData(w,h),O=I.data;
  for(let y=0,n=0;y<h;y++){const v=(y+.5)/h;for(let x=0;x<w;x++,n+=4){const u=(x+.5)/w,z=g*u+i*v+1;let X=(a*u+b*v+x0)/z-.5,Y=(d*u+e*v+y0)/z-.5;X=X<0?0:X>SW-1.001?SW-1.001:X;Y=Y<0?0:Y>SH-1.001?SH-1.001:Y;
    const xi=X|0,yi=Y|0,fx=X-xi,fy=Y-yi,A=(yi*SW+xi)*4,B=A+(xi<SW-1?4:0),C=A+(yi<SH-1?SW*4:0),E=C+(B-A);
    for(let c=0;c<3;c++)O[n+c]=(S[A+c]*(1-fx)+S[B+c]*fx)*(1-fy)+(S[C+c]*(1-fx)+S[E+c]*fx)*fy;O[n+3]=255}}
  G.putImageData(I,0,0);return o}

/* ---- white paper, dark print: takes out shadows and yellow light ---- */
export function clean(src){const W=src.width,H=src.height,c=mk(W,H),g=ctx(c);g.drawImage(src,0,0);const I=g.getImageData(0,0,W,H),d=I.data,N=W*H,y=new Uint8Array(N);for(let i=0;i<N;i++)y[i]=(d[i*4]*77+d[i*4+1]*150+d[i*4+2]*29)>>8;
  const B=Math.max(12,Math.round(Math.max(W,H)/60)),cw=Math.ceil(W/B),ch=Math.ceil(H/B);let bg=new Float32Array(cw*ch);
  for(let j=0;j<ch;j++)for(let i=0;i<cw;i++){const hi=new Uint16Array(256);let n=0;for(let Y=j*B;Y<Math.min(H,(j+1)*B);Y+=2)for(let X=i*B;X<Math.min(W,(i+1)*B);X+=2){hi[y[Y*W+X]]++;n++}let t=n*.12,v=255;while(v>0&&(t-=hi[v])>0)v--;bg[j*cw+i]=v}
  const pass=f=>{const o=new Float32Array(cw*ch);for(let j=0;j<ch;j++)for(let i=0;i<cw;i++){const xs=[];for(let b=-1;b<2;b++)for(let a=-1;a<2;a++){const X=i+a,Y=j+b;if(X>=0&&Y>=0&&X<cw&&Y<ch)xs.push(bg[Y*cw+X])}o[j*cw+i]=f(xs)}bg=o};
  pass(x=>Math.max(...x));pass(x=>x.reduce((a,b)=>a+b,0)/x.length);
  for(let Y=0,n=0;Y<H;Y++){const v=Math.min(ch-1,Math.max(0,(Y+.5)/B-.5)),j=v|0,j2=Math.min(ch-1,j+1),fy=v-j;for(let X=0;X<W;X++,n++){const u=Math.min(cw-1,Math.max(0,(X+.5)/B-.5)),i=u|0,i2=Math.min(cw-1,i+1),fx=u-i;
    const b=(bg[j*cw+i]*(1-fx)+bg[j*cw+i2]*fx)*(1-fy)+(bg[j2*cw+i]*(1-fx)+bg[j2*cw+i2]*fx)*fy,r=(y[n]/Math.max(b,40)-.3)/.58,k=r<=0?0:r>=1?255:255*r;d[n*4]=d[n*4+1]=d[n*4+2]=k}}
  g.putImageData(I,0,0);return c}

/* the picture that is kept: small enough to sync, big enough to read */
export async function pack(c){const s=fit(c,2600,1.7e6),blob=await new Promise(ok=>s.toBlob(ok,"image/jpeg",.62));if(!blob)throw new Error("picture");return {buf:await blob.arrayBuffer(),w:s.width,h:s.height}}

/* ---- read the words ---- */
let ocr=null;
const script=src=>new Promise((ok,no)=>{const e=document.createElement("script");e.src=src;e.onload=ok;e.onerror=()=>{e.remove();no(new Error("load"))};document.head.appendChild(e)});
async function reader(){ocr??=(async()=>{if(!window.Tesseract)await script(V+"tesseract.min.js");const w=await window.Tesseract.createWorker("eng",1,{workerPath:V+"worker.min.js",corePath:V+"tesseract-core-simd-lstm.wasm.js",langPath:V.slice(0,-1),workerBlobURL:false,cacheMethod:"none",errorHandler:()=>{}});await w.setParameters({preserve_interword_spaces:"1"});return w})();
  try{return await ocr}catch(e){ocr=null;throw e}}
let line=Promise.resolve();
/* Read as one block, line by line: as a column of text (4) the reader leaves out the prices when they stand far from the words. That way is tried second, for a photo with a table around the paper, when no line names a total.
   The white edge keeps the last digit of a price that touches the side. */
export function read(c){const job=line.then(async()=>{const w=await reader(),k=clean(fit(c,5000,5e6,Math.max(1,Math.min(2,1300/c.width)))),o=mk(k.width+80,k.height+80),g=ctx(o);g.fillStyle="#fff";g.fillRect(0,0,o.width,o.height);g.drawImage(k,40,40);
  const as=async m=>{await w.setParameters({tessedit_pageseg_mode:m});return (await w.recognize(o)).data.text.split("\n")},a=await as("6");if(a.some(named))return a;const b=await as("4");return b.some(named)?b:a});line=job.catch(()=>{});return job}
/* the reader takes about 100 MB of memory: let it go when the sheet is closed */
export async function rest(){const o=ocr;ocr=null;await line;if(o)try{(await o).terminate()}catch(e){}}

/* ---- PDF: every page becomes a picture; a PDF made by a computer already holds its words ---- */
export async function pdf(file,ask,say){const lib=await import(V+"pdf.min.mjs");lib.GlobalWorkerOptions.workerSrc=V+"pdf.worker.min.mjs";const bytes=new Uint8Array(await file.arrayBuffer());let doc,task,pw;
  for(let t=0;;t++){task=lib.getDocument({data:bytes.slice(),password:pw,wasmUrl:V+"wasm/",isEvalSupported:false});try{doc=await task.promise;break}catch(e){await task.destroy();if(e.name!=="PasswordException"||t>3)throw e;pw=ask(t>0);if(pw==null)throw Object.assign(new Error("password"),{stop:true})}}
  try{const out=[],n=Math.min(doc.numPages,12);
    for(let i=1;i<=n;i++){say(`Opening page ${i} of ${n}…`);const page=await doc.getPage(i),v1=page.getViewport({scale:1}),view=page.getViewport({scale:Math.min(2000/Math.max(v1.width,v1.height),3)}),c=mk(view.width,view.height);
      const it=(await page.getTextContent()).items.flatMap(x=>"str" in x&&x.str.trim()?[{s:x.str,x:x.transform[4],y:x.transform[5]}]:[]),rows=[];
      for(const x of it.sort((a,b)=>b.y-a.y||a.x-b.x)){const l=rows[rows.length-1];if(l&&Math.abs(l.y-x.y)<3)l.p.push(x);else rows.push({y:x.y,p:[x]})}
      const text=rows.map(l=>l.p.sort((a,b)=>a.x-b.x).map(p=>p.s).join(" "));await page.render({canvas:c,viewport:view,background:"#fff"}).promise;out.push({canvas:c,text:text.join("").length>=40?text:null})}
    return {pages:out,left:doc.numPages-n}}finally{await task.destroy()}}

/* ---- what the words say: only a suggestion, checked before it is saved ---- */
const MON=["jan","feb","mar","apr","may","jun","jul","aug","sep","oct","nov","dec"],MS={mac:"mar",mei:"may",ogo:"aug",okt:"oct",dis:"dec"};
const MN="jan|feb|mar|mac|apr|may|mei|jun|jul|aug|ogos|sep|oct|okt|nov|dec|dis";
/* the same sign twice: a unit such as #14-07/12 in an address is not a date */
const DATES=[/\b(\d{4})([-/.])(\d{1,2})\2(\d{1,2})\b/,/(?:^|[^\w#])(\d{1,2})([-/.])(\d{1,2})\2(\d{4}|\d{2})\b/,new RegExp(`\\b(\\d{1,2})[ \\-/.]*(${MN})[a-z]*[ ,.\\-/]*(\\d{4}|\\d{2})\\b`,"i"),new RegExp(`\\b(${MN})[a-z]*[ .]*(\\d{1,2})[ ,]+(\\d{4})\\b`,"i")];
const mon=s=>{const k=s.toLowerCase().slice(0,3);return MON.indexOf(MS[k]||k)+1};
const day=(y,m,d)=>{y=+y;if(y<100)y+=2000;m=+m;d=+d;if(m>12&&d<13)[m,d]=[d,m];   /* 12/28/2026, as some machines print it */
  const t=new Date(Date.UTC(y,m-1,d));return y>2000&&y<2100&&t.getUTCMonth()===m-1&&t.getUTCDate()===d?t.toISOString().slice(0,10):""};
export function findDate(l){for(const [i,re] of DATES.entries()){const m=l.match(re);if(!m)continue;const r=i===0?day(m[1],m[3],m[4]):i===1?day(m[4],m[3],m[1]):i===2?day(m[3],mon(m[2]),m[1]):day(m[3],mon(m[1]),m[2]);if(r)return r}return ""}
const NOT=/sub\s*-?\s*total|\b(tax|sst|gst|discount|diskaun|cukai)\s*total|total\s*(qty|quantity|items?\b|saving|discount|tax|sst|gst|unit)|\bchange\b|\bbaki\b|tender|saving|jimat|rounding|pembundaran|\bincludes?\b|\bpoints?\b|\bmata\b|\bpts\b|before\s*(disc|tax|sst|round)|sebelum|\bexcl/i;
/* what is left in a wallet, account or card, never what was paid */
const LEFT=/\bbaki\b|\b(wallet|available|current|card|account|closing|remaining|new|points?)\s*(balance|bal)\b|\bbalance\b(?!\s*(due|payable))|credit\s*limit/i;
const TOT=[/grand\s*total|amount\s*(due|payable)|jumlah\s*(perlu|besar|keseluruhan|bayaran)|total\s*(due|payable|amount|paid)|balance\s*due/i,/net+\s*(total|amount)|total\s*(sales|\(?(rm|myr)|inclusive|incl)|rounded\s*total|total\s*rounded|jumlah/i,/\btotal\b/i,/\b(amount|amaun)\b/i];
const PAID=/\b(cash|tunai|visa|master(card)?|card|kad|debit|credit|e-?wallet|tng|touch|duitnow|paid|bayaran)\b/i;
/* no lookbehind: iPhones before iOS 16.4 cannot read it and would not load this file */
const RM=/(?:^|[^\d.,])(?:RM|MYR)?\s?(\d{1,3}(?:,\d{3})+|\d+)(?:\s?\.\s?|,)(\d{2})(?![\d.:]|,\d|\s?%)/gi;
const money=l=>[...l.matchAll(RM)].map(m=>Math.round((+m[1].replace(/,/g,"")+ +m[2]/100)*100)/100).filter(n=>n>0);
/* on a line that names the total: also 32 90, when the point is too faint to see, and RM25 without sen */
const paid=l=>{const n=money(l);if(n.length)return n;let m=l.match(/(?:^|[^\d.,])(\d{1,5}) (\d{2})\D{0,3}$/);if(m)return [+m[1]+ +m[2]/100];m=l.match(/(?:RM|MYR)\s?(\d{1,3}(?:,\d{3})+|\d{1,6})(?![\d.,])/i);return m&&+m[1].replace(/,/g,"")?[+m[1].replace(/,/g,"")]:[]};
const r2=n=>Math.round(n*100)/100,GIVEN=/\b(cash|tunai|tender(ed)?|paid|bayar(an)?|diterima|received)\b/i,CHANGE=/\bchange\b|\bbaki\b|\bpulangan\b/i;
const named=l=>TOT.some(re=>re.test(l))&&!NOT.test(l)&&!LEFT.test(l)&&paid(l).length>0;
/* the total: the last line that names it, best name first; what was handed over less the change settles it */
function theTotal(all){let total=0;
  for(const re of TOT){const c=[];for(const [i,l] of all.entries()){if(!re.test(l)||NOT.test(l)||LEFT.test(l))continue;const n=paid(l);if(n.length)c.push(n[n.length-1]);else if(/^\D{0,6}\d[\d,]*\s?[.,]\s?\d{2}\D{0,3}$/.test(all[i+1]||""))c.push(money(all[i+1])[0]||0)}
    const top=Math.max(0,...c);if(top){total=c.filter(n=>n>=top/2).pop();break}}   /* a tax table at the bottom also says Total */
  const at=re=>all.filter(l=>re.test(l)&&!/total\s*(sales|\(|rm|incl)|wallet|account/i.test(l)),ch=at(CHANGE),gv=at(GIVEN).filter(l=>!CHANGE.test(l)),every=all.flatMap(money);
  if(ch.length&&gv.length){const c=ch.flatMap(money)[0],g=Math.max(0,...gv.flatMap(money)),x=c&&g>c?r2(g-c):0;
    if(x&&(every.includes(x)||Math.abs(x-total)<.06))return x;
    if(!total&&!c)for(let i=0;i+2<every.length;i++)if(r2(every[i]+every[i+2])===every[i+1])return every[i]}   /* words in one column, numbers in another */
  if(total)return total;
  const r=all.filter(l=>!NOT.test(l)&&!LEFT.test(l)),n=r.filter(l=>!PAID.test(l)).flatMap(money),m=n.length?n:r.flatMap(paid);return m.length?Math.max(...m):0}
const NOL=/(?:tax\s+|official\s+)?(invoice|invois|inv|receipt|resit|rcpt|bill|bil|doc(?:ument)?|order|transaction|trans|trx)(?:\s+rasmi)?\s*(?:no|num(?:ber)?|#|id)?\s*\.?\s*[:#.]*\s*([A-Z0-9][A-Z0-9/\-]{2,24})\b/i;
/* a payment screen of a bank or e-wallet names itself on top; the shop stands next to one of these words */
const PAYEE=/^(?:merchant(?: name)?|paid to|pay to|payment to|transfer(?:red)? to|beneficiary(?: name)?|recipient(?: name)?|penerima|nama penerima|biller(?: name)?)\b\s*[:.]?\s*(.*)$/i;
const payee=all=>{for(const [i,l] of all.entries()){const m=l.match(PAYEE);if(!m)continue;const v=m[1]||all[i+1]||"";if((v.match(/[a-z]/gi)||[]).length>=3&&!/^(account|acc|bank|reference|ref|id|type|no)\b/i.test(v))return v}return ""};
const CATS=[["Travel",/\b(petron(as)?|shell|petrol|caltex|bhp(etrol)?|ron\s?9[57]|diesel|parking|parkir|toll?|plus highway|grab(car)?|taxi|flight|airasia|hotel|tayar|tyre)\b/i],
  ["Phone & software",/\b(maxis|celcom(digi)?|digi|unifi|u\s?mobile|hotlink|telekom|apple\.com|icloud|google|adobe|canva|microsoft|subscription|broadband)\b/i],
  ["Range fee",/\b(driving\s*range|range\s*(fee|ball)|golf\s*range|bay\s*(fee|no|rental)|green\s*fee|buggy|bucket)\b/i],
  ["Training",/\b(course\s*fee|seminar|workshop|certification|pga|webinar|registration\s*fee)\b/i],
  ["Marketing",/\b(printing|banner|bunting|flyer|sticker|advert\w*|facebook|meta\s*ads|tiktok|signage|business\s*card)\b/i],
  ["Balls & gear",/\b(golf|titleist|callaway|taylormade|srixon|bridgestone|glove|grips?|tees|putter|decathlon|alignment)\b/i],
  ["Food",/\b(restoran|restaurant|cafe|kafe|kopi(tiam)?|coffee|nasi|mee|teh|makan|food|bakery|mcdonald'?s|kfc|starbucks|zus|tealive|burger|minum\w*)\b/i]];
export function understand(text,today){const all=text.map(l=>String(l).replace(/[|_~]+/g," ").replace(/\s+/g," ").trim()).filter(Boolean),flat=all.join("\n"),total=theTotal(all);
  /* other amounts to choose from when the total is not right: named ones first, then the largest */
  const line=re=>all.filter(l=>re.test(l)&&!LEFT.test(l)).flatMap(paid),other=[...new Set([...line(/total|jumlah|amount|amaun/i),...all.filter(l=>!LEFT.test(l)).flatMap(money).sort((a,b)=>b-a)])].filter(n=>n!==total).slice(0,3);
  /* a year read wrongly would put the spending where nobody finds it: older than two years is not believed */
  const from=(+today.slice(0,4)-2)+today.slice(4),real=x=>x&&x<=today&&x>=from;
  const ds=all.filter(l=>!/expir|valid|due|tarikh luput|before|sebelum|period|tempoh/i.test(l)).map(l=>/\d[\d/.-]{5,}\s*(—|–|-|to|hingga)\s*\d{1,4}[/.-]\d/i.test(l)?"":l),   /* from one day to another is what it is for, not when it was paid */
    d=(ds.filter(l=>/paid on|payment date|dibayar pada|tarikh bayaran/i.test(l)).map(findDate).find(real)||ds.filter(l=>/date|tarikh/i.test(l)).map(findDate).find(real)||ds.map(findDate).find(real))||"";
  const kind=/\b(tax\s+)?(invoice|invois)\b/i.test(flat)&&!/\b(receipt|resit|cash\s*(sale|bill))\b/i.test(flat)?"Invoice":"Receipt";
  let no="",weak="";for(const l of all){const m=l.match(NOL);if(!m||!/\d/.test(m[2])||findDate(m[2]))continue;if(/^inv/i.test(m[1])||/^(rec|res|rcp)/i.test(m[1])){no=m[2];break}weak=weak||m[2]}
  const top=(all.slice(0,8).find(l=>(l.match(/[a-z]/gi)||[]).length>=4&&(l.match(/[a-z0-9 .&'(),/-]/gi)||[]).length/l.length>.85&&!/^(tax\s+|official\s+|simplified\s+)*(invoice|receipt|resit|invois|cash (bill|sales?)|official|e-?invoice)\b|welcome|selamat|thank|^date|^tarikh|^tel|^page\b|^bill to/i.test(l))||"").replace(/^[^\w]+|[^\w).]+$/g,"").replace(/\s*\(?\d{6,}.*$/,"").slice(0,60);
  const shop=(payee(all)||top).slice(0,60),cat=(CATS.find(([,re])=>re.test(shop))||CATS.find(([,re])=>re.test(flat))||[""])[0];
  return {total,other,date:d,kind,no:(no||weak).toUpperCase(),shop,cat}}
