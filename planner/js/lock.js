/* A password on a backup file: AES-GCM, with the key made from the password by PBKDF2. The password is kept nowhere, so a forgotten one cannot be brought back. */
const ITER=600000,b64=b=>new Promise(ok=>{const f=new FileReader();f.onload=()=>ok(f.result.slice(f.result.indexOf(",")+1));f.readAsDataURL(new Blob([b]))}),un=s=>Uint8Array.from(atob(s),c=>c.charCodeAt(0));
const key=async(pass,salt,iter,use)=>crypto.subtle.deriveKey({name:"PBKDF2",hash:"SHA-256",salt,iterations:iter},await crypto.subtle.importKey("raw",new TextEncoder().encode(pass.normalize("NFC")),"PBKDF2",false,["deriveKey"]),{name:"AES-GCM",length:256},false,[use]);
/* the text of a backup → the text of a locked backup; only the date stays readable */
export async function lock(text,pass){const salt=crypto.getRandomValues(new Uint8Array(16)),iv=crypto.getRandomValues(new Uint8Array(12)),data=await crypto.subtle.encrypt({name:"AES-GCM",iv},await key(pass,salt,ITER,"encrypt"),new TextEncoder().encode(text));
  return JSON.stringify({app:"miy-planner",v:1,locked:1,at:JSON.parse(text).at,iter:ITER,salt:await b64(salt),iv:await b64(iv),data:await b64(data)})}
/* throws when the password is wrong or the file was changed */
export async function unlock(v,pass){return new TextDecoder().decode(await crypto.subtle.decrypt({name:"AES-GCM",iv:un(v.iv)},await key(pass,un(v.salt),v.iter,"decrypt"),un(v.data)))}
