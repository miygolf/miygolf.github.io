// Copies the private files (receipts, product photos, logo) out of or back into Supabase Storage.
//   node --env-file=.env.local scripts/files.mjs down FOLDER       (backup)
//   node --env-file=.env.local scripts/files.mjs up FOLDER         (restore; files that exist are kept)
import { createClient } from "@supabase/supabase-js"; import fs from "node:fs"; import path from "node:path";
const [how, dir] = process.argv.slice(2), key = process.env.SUPABASE_SECRET_KEY, url = process.env.NEXT_PUBLIC_SUPABASE_URL, B = "business-files";
if (!["down", "up"].includes(how) || !dir || !key || !url) { console.error("Usage: files.mjs down|up FOLDER, with NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SECRET_KEY set"); process.exit(1); }
const st = createClient(url, key, { auth: { persistSession: false } }).storage.from(B); let n = 0;
const TYPES = { ".pdf": "application/pdf", ".png": "image/png", ".webp": "image/webp" };
async function list(prefix) { const out = []; for (let offset = 0; ; offset += 100) { const { data, error } = await st.list(prefix, { limit: 100, offset }); if (error) throw error; for (const x of data) { const p = prefix ? `${prefix}/${x.name}` : x.name; if (x.id) out.push(p); else out.push(...(await list(p))); } if (data.length < 100) return out; } }
if (how === "down") for (const p of await list("")) { const to = path.join(dir, p); if (!path.resolve(to).startsWith(path.resolve(dir) + path.sep)) throw new Error("odd file name"); if (fs.existsSync(to)) { n++; continue; } const { data, error } = await st.download(p); if (error) throw error; fs.mkdirSync(path.dirname(to), { recursive: true, mode: 0o700 }); fs.writeFileSync(to, Buffer.from(await data.arrayBuffer()), { mode: 0o600 }); n++; }
else for (const e of fs.readdirSync(dir, { recursive: true, withFileTypes: true })) { if (!e.isFile()) continue; const f = path.join(e.parentPath, e.name), p = path.relative(dir, f).split(path.sep).join("/"); const { error } = await st.upload(p, fs.readFileSync(f), { contentType: TYPES[path.extname(p).toLowerCase()] ?? "image/jpeg", upsert: false }); if (error && !/exists|duplicate/i.test(error.message)) throw error; n++; }
console.log(`${n} files ${how === "down" ? "saved in" : "restored from"} ${dir}`);
