/* a small read-only reader for SQLite files (another app's backup). Ordinary tables only; nothing is sent anywhere. */
export function sqlite(buf){const u=new Uint8Array(buf),v=new DataView(u.buffer,u.byteOffset,u.byteLength),td=new TextDecoder();
  if(u.length<512||td.decode(u.subarray(0,15))!=="SQLite format 3")throw new Error("not sqlite");
  const ps=v.getUint16(16)===1?65536:v.getUint16(16),U=ps-u[20];
  const varint=p=>{let n=0;for(let i=0;i<8;i++){const b=u[p++];n=n*128+(b&127);if(b<128)return[n,p]}return[n*256+u[p],p+1]};
  const int=(p,len)=>{let n=u[p]>127?u[p]-256:u[p];for(let i=1;i<len;i++)n=n*256+u[p+i];return n};
  const record=a=>{const at=new DataView(a.buffer,a.byteOffset,a.byteLength),vi=p=>{let n=0;for(;;){const b=a[p++];n=n*128+(b&127);if(b<128)return[n,p]}};
    let [end,p]=vi(0),d=end;const out=[];
    while(p<end){let t;[t,p]=vi(p);let x=null,len=0;
      if(t>=1&&t<=6){len=[1,2,3,4,6,8][t-1];let n=a[d]>127?a[d]-256:a[d];for(let i=1;i<len;i++)n=n*256+a[d+i];x=n}
      else if(t===7){len=8;x=at.getFloat64(d)}else if(t===8||t===9)x=t-8;
      else if(t>=12){len=Math.floor((t-12)/2);x=t%2?td.decode(a.subarray(d,d+len)):a.subarray(d,d+len)}
      d+=len;out.push(x)}
    return out};
  function* walk(page,depth=0){const base=(page-1)*ps,h=base+(page===1?100:0),type=u[h],n=v.getUint16(h+3);
    if(depth>30||(type!==5&&type!==13))throw new Error("bad page");
    for(let i=0;i<n;i++){let p=base+v.getUint16(h+(type===5?12:8)+i*2);
      if(type===5){yield* walk(v.getUint32(p),depth+1);continue}
      let size;[size,p]=varint(p);[,p]=varint(p);
      /* a long row continues on overflow pages */
      const X=U-35,M=Math.floor((U-12)*32/255)-23,K=M+(size-M)%(U-4),local=size<=X?size:K<=X?K:M;
      if(local===size){yield record(u.subarray(p,p+size));continue}
      const all=new Uint8Array(size);all.set(u.subarray(p,p+local));let got=local,next=v.getUint32(p+local);
      while(got<size&&next){const o=(next-1)*ps,part=u.subarray(o+4,o+4+Math.min(U-4,size-got));all.set(part,got);got+=part.length;next=v.getUint32(o)}
      yield record(all)}
    if(type===5)yield* walk(v.getUint32(h+8),depth+1)}
  const tables={};for(const [type,name,,root,sql] of walk(1))if(type==="table")tables[name]={root,sql};
  /* column names, in order, from the CREATE TABLE text */
  const columns=sql=>{const s=sql.replace(/--[^\n]*|\/\*[\s\S]*?\*\//g," "),parts=[];let depth=0,cur="";
    for(const c of s.slice(s.indexOf("(")+1,s.lastIndexOf(")"))){if(c==="(")depth++;else if(c===")")depth--;if(c===","&&!depth){parts.push(cur);cur=""}else cur+=c}
    parts.push(cur);return parts.map(x=>x.trim()).filter(x=>x&&!/^(primary|unique|foreign|check|constraint)\b/i.test(x)).map(x=>x.split(/[\s(]+/)[0].replace(/^["'`[]|["'`\]]$/g,""))};
  return {has:n=>!!tables[n],rows(n){const t=tables[n];if(!t)return[];const cols=columns(t.sql);return[...walk(t.root)].map(r=>Object.fromEntries(cols.map((c,i)=>[c,r[i]??null])))}}}
