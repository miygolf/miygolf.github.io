/* Two-step sign-in: the 6-digit code of an authenticator app, on top of the password. supabase_mfa.sql makes the server insist on it. */
import {esc} from "./util.js";
import {form,toast,later} from "./ui.js";
import {Y,mfaStart,mfaVerify,mfaStop,syncNow} from "./sync.js";
const offline=e=>e instanceof TypeError?"No connection. Try again when you are online.":"";
const why=e=>offline(e)||(e.status===429?"Too many tries. Wait a while, then try again.":/invalid totp|invalid code|verification failed|expired/i.test(e.message)?"That code is not right. Wait for the next one and type it again.":e.message);
const CODE={k:"code",l:"6-digit code",req:1,check:v=>/^\d{6}$/.test(v.code.replace(/\s/g,""))?"":"Type the 6 digits"};
const numbers=s=>{const i=s.el.querySelector('[data-k="code"]');if(i){i.inputMode="numeric";i.autocomplete="one-time-code"}};
/* one form that asks for a code and hands it to run; it stays open until run has worked */
function codeForm(title,fields,ok,run){let busy=false;numbers(form(title,fields,{code:""},{ok,save:(v,s)=>{(async()=>{if(busy)return;busy=true;try{const then=await run(v.code.replace(/\s/g,""));s.close();later(then)}catch(e){toast(why(e))}busy=false})();return false}}))}
/* m: a sign-in that has passed the password; then gets the full one */
export function askCode(m,then){codeForm("Two-step sign-in",[{k:"_",t:"note",l:"Open your authenticator app and type the code for Nusa Planner. Lost that phone? Message us on WhatsApp, 019-872 8829."},CODE],"Continue",async c=>{const j=await mfaVerify(m,c);return ()=>then(j)})}
export async function turnOn(){toast("One moment…");let f;try{f=await mfaStart()}catch(e){toast(why(e));return}
  codeForm("Turn on two-step sign-in",[{k:"_",t:"note",l:"From now on, signing in needs your password and a code from your phone. Use Google Authenticator, Microsoft Authenticator or the Passwords app on iPhone."},
    {k:"_q",t:"html",html:()=>`<p class="soft sm">1. Add Nusa Planner to the authenticator app. On this phone, tap the button. On another screen, scan the picture.</p><p style="margin:10px 0"><a class="btn" href="${esc(f.totp.uri)}">Open in authenticator app</a></p><img alt="QR code" src="${esc(f.totp.qr_code)}" width="180" height="180" style="display:block;margin:0 auto;background:#fff;padding:8px"><p class="soft sm" style="margin-top:8px">Or type this key into the app:</p><p class="code" data-notr style="word-break:break-all">${esc(f.totp.secret)}</p><p class="soft sm" style="margin-top:10px">2. Type the code the app now shows.</p>`},CODE],"Turn on",async c=>{await mfaVerify(null,c,f.id);return ()=>{toast("Two-step sign-in is on. Other devices must sign in again.",["OK",()=>{}]);syncNow();Y.on(true)}})}
export function turnOff(){codeForm("Turn off two-step sign-in",[{k:"_",t:"note",l:"Type the code from your authenticator app. After this your password alone opens the planner."},CODE],"Turn off",async c=>{await mfaStop(c);return ()=>{toast("Two-step sign-in is off");Y.on(true)}})}
