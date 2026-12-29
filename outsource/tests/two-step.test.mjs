// Run by two-step.test.sh, which starts the throwaway database and API server.
import {createHmac} from "node:crypto";import {execFileSync} from "node:child_process";import assert from "node:assert/strict";
const {P,A,O,B,H,SQL}=process.env,b=x=>Buffer.from(JSON.stringify(x)).toString("base64url");
const jwt=c=>{const t=b({alg:"HS256",typ:"JWT"})+"."+b({exp:Date.now()/1e3+3600|0,...c});return t+"."+createHmac("sha256","throwaway-secret-of-32-characters-min").update(t).digest("base64url")};
const sql=(...a)=>execFileSync("psql",["-h","127.0.0.1","-p",P,"-U","postgres","-d","postgres","-v","ON_ERROR_STOP=1","-q","-X","-At",...a],{encoding:"utf8",stdio:["ignore","pipe","pipe"]}).trim();
const user=(sub,aal)=>jwt({sub,role:"authenticated",aal});
const who={code:user(O,"aal2"),pass:user(O,"aal1"),noAal:jwt({sub:O,role:"authenticated"}),other:user(B,"aal1"),half:user(H,"aal1"),anon:null,service:jwt({role:"service_role"})};
const call=async(w,path,opt={})=>{const r=await fetch(`http://127.0.0.1:${A}/${path}`,{...opt,headers:{"Content-Type":"application/json",...(who[w]?{Authorization:"Bearer "+who[w]}:{}),...(opt.headers||{})}});return{s:r.status,j:await r.json().catch(()=>null)}};
const wait=async(f,what)=>{for(let i=0;i<100;i++){try{if(await f())return}catch{}await new Promise(r=>setTimeout(r,100))}throw new Error("never: "+what)};
const refused=(r,what)=>{assert.equal(r.s,403,what+" "+JSON.stringify(r));assert.equal(r.j.code,"42501",what);assert.match(r.j.message,/^Two-step code needed/,what);assert.doesNotMatch(r.j.message,/row-level security/i,what)};
const post=body=>({method:"POST",body:JSON.stringify(body)});
let n=0;const ok=m=>{n++;console.log("ok  "+m)};

await wait(async()=>(await call("other","outsource_records")).s===200,"API server up");
assert.equal((await call("pass","outsource_records?select=col&order=col")).j.length,2);ok("before: a password alone reads the portal's and claim's rows");
const tables=sql("-c","select relname from pg_class where relnamespace='public'::regnamespace and relkind in ('r','v','m') order by 1").split("\n");
const rpcs=sql("-c","select distinct proname from pg_proc where pronamespace='public'::regnamespace and prorettype<>'trigger'::regtype and pronargs=0 and has_function_privilege('authenticated',oid,'execute') and proname<>'two_step_check' order by 1").split("\n");
const before={};for(const w of["code","other","half","anon","service"])for(const t of tables)before[w+t]=await call(w,t);

sql("-f",SQL);sql("-f",SQL);
await wait(async()=>(await call("pass","outsource_records")).s===403,"rule switched on without a restart");ok("the rule starts by itself, and the file can be run twice");
for(const t of tables)refused(await call("pass",t),t);
refused(await call("noAal","rounds"),"token without a level");ok(`password only: all ${tables.length} tables refused, with an error and never an empty list`);
for(const f of rpcs)refused(await call("pass","rpc/"+f,post({})),f);ok(`password only: ${rpcs.length} functions refused (${rpcs.slice(0,3).join(", ")} …)`);
const row={user_id:O,col:"portal",id:"new",data:{},u:2};
refused(await call("pass","outsource_records",post(row)),"insert");refused(await call("pass","outsource_records?id=eq.x",{method:"PATCH",body:'{"u":9}'}),"update");refused(await call("pass","outsource_records?id=eq.x",{method:"DELETE"}),"delete");
assert.equal(sql("-c",`select count(*), max(u) from outsource_records where user_id='${O}'`),"3|1");ok("password only: nothing written, changed or deleted");
for(const w of["code","other","half","anon","service"])for(const t of tables)assert.deepEqual(await call(w,t),before[w+t],w+" "+t);
ok("with the code, without two-step, half set up, not signed in, server key: every table answers as before");
assert.equal((await call("code","outsource_records")).j.length,3);assert.equal((await call("code","outsource_records",post(row))).s,201);
for(const w of["code","other"])assert.equal((await call(w,"rpc/my_coaches",post({}))).s,200,w);ok("with the code: reads, writes and functions work");
const cap=await call("anon","rpc/planner_capture",post({p_key:"nc_wrong",p_text:"x",p_app:"x"}));assert.doesNotMatch(JSON.stringify(cap),/Two-step/);assert.notEqual(cap.s,404);ok("automatic capture, which has no sign-in, still gets through");
const files=(u,aal)=>sql("-c",`begin; insert into storage.buckets(id,name) values('coaching-media','m') on conflict do nothing; insert into storage.objects(bucket_id,name,owner_id) values('coaching-media','${u}/a.mp4','${u}'); set local role authenticated; set local request.jwt.claims='${JSON.stringify({sub:u,aal,role:"authenticated"})}'; select count(*) from storage.objects; rollback`);
assert.deepEqual([files(O,"aal1"),files(O,"aal2"),files(B,"aal1")],["0","1","1"]);ok("lesson videos: closed to a password alone, open with the code or without two-step");
sql("-c","delete from auth.mfa_factors");assert.equal((await call("pass","rounds")).s,200);ok("two-step switched off: the password is enough again");
sql("-c",`insert into auth.mfa_factors values('${O}','verified')`);refused(await call("pass","rounds"),"on again");
sql("-c","alter role authenticator reset pgrst.db_pre_request; notify pgrst, 'reload config'");await wait(async()=>(await call("pass","rounds")).s===200,"undo");ok("the undo lines in the file work");
console.log(`${n} checks passed`);
