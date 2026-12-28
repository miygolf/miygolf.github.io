/* the one-link receiver. Run: node --experimental-strip-types planner/tests/link.test.mjs */
import assert from "assert";import {handle} from "../capture-link/index.ts";
const K="nc_"+"a1".repeat(32),env=n=>({SUPABASE_URL:"http://db",SUPABASE_ANON_KEY:"pub"})[n];let got;
const db=ok=>async(u,o)=>{got=JSON.parse(o.body);return ok?Response.json("ok"):Response.json({message:"Unknown key"},{status:400})};
const send=(body,{k=K,method="POST",ok=true}={})=>handle(new Request("http://x/f?k="+k,{method,...(method==="POST"?{body}:{})}),env,db(ok));
/* the fields exactly as in the user's half-finished shortcut */
let r=await send(JSON.stringify({p_text:"Payment",message:"You paid RM9.90 to ZUS","":false}));assert.equal(await r.text(),"ok");assert.deepEqual(got,{p_key:K,p_text:"Payment You paid RM9.90 to ZUS",p_app:""});
await send(JSON.stringify({p_text:"RM5",p_key:K,p_app:"TNG"}));assert.deepEqual(got,{p_key:K,p_text:"RM5",p_app:"TNG"});
await send("Paid RM3 plain");assert.equal(got.p_text,"Paid RM3 plain");
await send(JSON.stringify({a:12,b:["Paid RM4",{app:"MAE",body:"to ZUS"}],c:null}));assert.deepEqual(got,{p_key:K,p_text:"12 Paid RM4 to ZUS",p_app:"MAE"});
got=null;r=await send(JSON.stringify({a:null,b:false}));assert.match(await r.text(),/True.False type.*"a":null/);assert.equal(got,null);
r=await send(JSON.stringify({a:"",b:""}));assert.match(await r.text(),/no notification text/);assert.equal(got,null);
assert.equal((await send("{}",{k:"bad"})).status,400);assert.equal((await send("",{method:"GET"})).status,405);assert.equal((await send("RM1",{ok:false})).status,403);assert.equal((await send("x".repeat(10001))).status,413);
/* the way that works on a real iPhone: Request Body = File, so the message itself is the body (real bank wording, made-up name and numbers) */
{const {readNote,prepareCaptures}=await import("../js/capture.js"),own="You've transferred RM 1.00 to ALI BIN ABU's TOUCH N GO eWALLET account ending ****0000. REF: 123M";
await send(own);assert.equal(got.p_text,own);
const [x]=prepareCaptures([{id:"x",app:"",body:own,at:"2026-12-28T02:58:10Z"}]);assert.equal(x.desc,"ALI BIN ABU (TOUCH N GO eWALLET)");assert.equal(x.on,false);assert.equal(x.why,"looks like a move");
const y=readNote("You've transferred RM 25.00 to SITI's MAYBANK account ending ****0000. REF: 1M");assert.equal(y.desc,"SITI (MAYBANK)");assert.equal(y.move,false);
const z=readNote("Paid RM 9.00 to ZUS using TNG eWallet");assert.equal(z.move,false);assert.equal(z.desc,"ZUS")}
console.log("all passed");
