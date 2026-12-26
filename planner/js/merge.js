/* joining two edits of one record: what changed here and what changed on the other device both stay, field by field.
   base = the record as both last knew it. Where both changed the same field, the newer edit wins. */
import {canon} from "./util.js";
const eq=(a,b)=>canon(a??null)===canon(b??null),obj=x=>!!x&&typeof x==="object"&&!Array.isArray(x),key=x=>obj(x)?String(x.id??x.n??canon(x)):canon(x);
export const copy=x=>x===undefined?undefined:JSON.parse(JSON.stringify(x));
export function merge3(base,mine,theirs,mineNewer){
  if(eq(mine,theirs)||eq(theirs,base))return mine;if(eq(mine,base))return theirs;
  if(obj(mine)&&obj(theirs)){const b=obj(base)?base:{},o={};for(const k of new Set([...Object.keys(theirs),...Object.keys(mine)])){const v=merge3(b[k],mine[k],theirs[k],mineNewer);if(v!==undefined)o[k]=v}return o}
  if(Array.isArray(mine)&&Array.isArray(theirs)){const B=new Map((Array.isArray(base)?base:[]).map(x=>[key(x),x])),L=new Map(mine.map(x=>[key(x),x])),out=[],seen=new Set();
    for(const x of theirs){const k=key(x);seen.add(k);if(L.has(k))out.push(merge3(B.get(k),L.get(k),x,mineNewer));else if(!B.has(k)||!eq(B.get(k),x))out.push(x)}
    for(const x of mine){const k=key(x);if(!seen.has(k)&&(!B.has(k)||!eq(B.get(k),x)))out.push(x)}return out}
  return mineNewer?mine:theirs}
