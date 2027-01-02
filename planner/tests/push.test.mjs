/* the sender of phone notifications. Run: node --experimental-strip-types planner/tests/push.test.mjs */
import assert from "assert";import {createECDH,createDecipheriv,hkdfSync,createPublicKey,verify} from "crypto";import {handle,encrypt} from "../push/index.ts";
const u=b=>Buffer.from(b).toString("base64url"),d=s=>Buffer.from(s,"base64url"),env=n=>({SUPABASE_URL:"http://db",SUPABASE_SERVICE_ROLE_KEY:"svc"})[n];
/* the worked example in RFC 8291, appendix A: same keys and salt, same bytes */
{const priv="yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw",pub="BP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A8",x=u(d(pub).subarray(1,33)),y=u(d(pub).subarray(33)),C={name:"ECDH",namedCurve:"P-256"};
const pair={privateKey:await crypto.subtle.importKey("jwk",{kty:"EC",crv:"P-256",x,y,d:priv},C,true,["deriveBits"]),publicKey:await crypto.subtle.importKey("raw",d(pub),C,true,[])};
const out=await encrypt("When I grow up, I want to be a watermelon","BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4","BTBZMqHH6r4Tts7J_aSIgg",new Uint8Array(d("DGv6ra1nlYgDCS1FRnbzlw")),pair);
assert.equal(u(out),"DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN")}
/* a pretend phone, database and push service */
const ph=createECDH("prime256v1");ph.generateKeys();const auth=Buffer.alloc(16,7);
const open=b=>{const salt=b.subarray(0,16),as=b.subarray(21,86),ikm=hkdfSync("sha256",ph.computeSecret(as),auth,Buffer.concat([Buffer.from("WebPush: info\0"),ph.getPublicKey(),as]),32),k=hkdfSync("sha256",ikm,salt,"Content-Encoding: aes128gcm\0",16),n=hkdfSync("sha256",ikm,salt,"Content-Encoding: nonce\0",12),c=createDecipheriv("aes-128-gcm",Buffer.from(k),Buffer.from(n)),e=b.subarray(86);c.setAuthTag(e.subarray(-16));const t=Buffer.concat([c.update(e.subarray(0,-16)),c.final()]);assert.equal(t.at(-1),2);return JSON.parse(t.subarray(0,-1))};
let key=null,due=[],done=null,hits=[],answer={};
const db=async(url,o)=>{url=String(url);if(url.startsWith("http://db/")){assert.equal(o.headers.authorization,"Bearer svc");const n=url.split("planner_push_").pop(),b=JSON.parse(o.body);if(n==="key"){if(b.p_public&&!key)key={public:b.p_public,private:b.p_private};return Response.json(key)}if(n==="take"){const x=due;due=[];return Response.json(x)}if(n==="done"){done=b;return new Response(null,{status:204})}}
  hits.push({url,o});const s=answer[url]??201;if(!s)throw new TypeError("no line");return new Response("",{status:s})};
const ask=(m="POST")=>handle(new Request("http://x/f",{method:m}),env,db).then(async r=>({s:r.status,j:await r.json()}));
const a=await ask("GET"),b=await ask("GET");assert.match(a.j.key,/^[\w-]{87}$/);assert.equal(a.j.key,b.j.key,"one key for good");assert(!JSON.stringify(a.j).includes(key.private.d));
const it=(host,k)=>({d:host,k,at:"2027-03-17T05:16:00Z",title:"Zohor in 10 min",body:"Zohor at 13:26. "+"é".repeat(5),go:"#/life/prayer",tries:0,endpoint:"https://"+host+"/x/1",p256dh:u(ph.getPublicKey()),auth:u(auth)});
due=[it("web.push.apple.com","p|1"),it("fcm.googleapis.com","d|1"),it("gone.test","e|1"),it("busy.test","e|2"),it("dead.test","e|3"),it("bad.test","e|4")];answer={"https://gone.test/x/1":410,"https://busy.test/x/1":503,"https://dead.test/x/1":0,"https://bad.test/x/1":400};
const w=console.warn;console.warn=()=>{};const r=await ask();console.warn=w;assert.deepEqual(r,{s:200,j:{due:6,sent:2}});
const at=h=>hits.find(x=>x.url.includes(h)).o;assert.deepEqual(open(Buffer.from(at("apple").body)),{k:"p|1",title:"Zohor in 10 min",body:"Zohor at 13:26. ééééé",go:"#/life/prayer"});assert.equal(at("apple").headers.ttl,"1800");assert.equal(at("fcm").headers.ttl,"28800");
const [,t,k]=/^vapid t=(\S+), k=(\S+)$/.exec(at("apple").headers.authorization),[h,p,s]=t.split("."),raw=d(k);assert.equal(k,a.j.key);const cl=JSON.parse(d(p));assert.equal(cl.aud,"https://web.push.apple.com");assert(cl.exp>Date.now()/1e3&&cl.exp<Date.now()/1e3+86400);
assert(verify("sha256",Buffer.from(h+"."+p),{key:createPublicKey({key:{kty:"EC",crv:"P-256",x:u(raw.subarray(1,33)),y:u(raw.subarray(33))},format:"jwk"}),dsaEncoding:"ieee-p1363"},d(s)),"signed with our key");
assert.deepEqual(done.p_gone,["gone.test"]);assert.deepEqual(done.p_again.map(x=>x.d).sort(),["busy.test","dead.test"]);assert(!JSON.stringify(done).includes("endpoint"));
hits=[];assert.deepEqual((await ask()).j,{due:0,sent:0});assert.equal(hits.length,0);assert.equal((await ask("PUT")).s,405);
/* the same file as portal-push: its own functions in the database, a request may arrive late */
{let names=[];const pk=await ask("GET"),call=async(url,o)=>{url=String(url);if(!url.startsWith("http://db/")){hits.push({url,o});return new Response("",{status:201})}const n=url.split("/rpc/").pop();names.push(n);return Response.json(n.endsWith("key")?key:n.endsWith("take")?[{...it("web.push.apple.com","a|1"),go:"asks"}]:null)};hits=[];
const r=await(await handle(new Request("http://x/portal-push",{method:"POST"}),env,call)).json();assert.deepEqual(r,{due:1,sent:1});assert.deepEqual([...new Set(names)],["portal_push_key","portal_push_take"]);assert.equal(hits[0].o.headers.ttl,"28800");assert.equal(open(Buffer.from(hits[0].o.body)).go,"asks");assert.equal(JSON.parse(d(hits[0].o.headers.authorization.split(" t=")[1].split(".")[1])).sub,"https://miygolf.github.io/");assert(pk.j.key)}
console.log("all passed");
