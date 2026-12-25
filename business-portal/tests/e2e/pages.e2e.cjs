// Opens every page, tab, record and filter value of the demo business and looks for errors.   (needs: reset.sh, seed.mjs)
const { chromium, assert, step, open, login, done, BASE } = require("./lib.cjs");
const START = ["/dashboard", "/transactions", "/accounting", "/coaching", "/inventory", "/sales", "/sales/new", "/purchases", "/purchases/new", "/expenses", "/customers", "/suppliers", "/banking", "/invoices", "/invoices/new", "/reports", "/tax", "/team", "/settings", "/profile", "/more", "/drafts", "/accounting/journal", "/search", "/owed", "/plan", "/month-end", "/expenses/regular"];
(async () => {
  const b = await chromium.launch(), p = await open(b, "android"); console.log("Every page and filter"); await login(p, "owner"); const seen = new Set(), queue = START.map((u) => [u, 0]), bad = [], kinds = {}; let n = 0;
  // A search or filter page is read as HTML on the server; an error there leaves a digest that is not one of Next's own redirects.
  const worker = async () => { for (;;) { const next = queue.shift(); if (!next) return; const [u, depth] = next; if (seen.has(u)) continue; seen.add(u); n++;
    const r = await p.request.get(BASE + u), t = await r.text(); if (r.status() !== 200 || /data-dgst="(?!NEXT_)|\$RX\("[^"]*","(?!NEXT_)/.test(t)) { bad.push(`${u} (${r.status()})`); continue; }
    if (depth > 2) continue; const path = u.split("?")[0], q = new URLSearchParams(u.split("?")[1]);
    for (const [, h] of t.matchAll(/<a [^>]*?href="(\/[^"]*)"/g)) { const l = h.replace(/&amp;/g, "&"); if (/^\/(api|_next|icons)/.test(l)) continue; const kind = l.replace(/[0-9a-f]{8}-[0-9a-f-]{27}/g, "ID").replace(/page=\d+/, "page=N"); kinds[kind] = (kinds[kind] ?? 0) + 1; if (kinds[kind] <= 3) queue.push([l, depth + 1]); }
    for (const [, tag, body] of t.matchAll(/<select([^>]*)>([\s\S]*?)<\/select>/g)) { const name = tag.match(/ name="([^"]+)"/)?.[1]; if (!name || depth > 1) continue; for (const [, v] of [...body.matchAll(/<option value="([^"]*)"/g)].slice(0, 12)) { const x = new URLSearchParams(q); if (v) x.set(name, v); if (name === "p" && v === "custom") { x.set("from", "2026-01-01"); x.set("to", "2026-12-31"); } queue.push([`${path}?${x}`, 3]); } }
    if (depth === 0 && /name="q"/.test(t)) for (const s of ["a", "O'Brien, (x)%_", "INV"]) queue.push([`${path}?q=${encodeURIComponent(s)}`, 3]); } };
  await step("no page, tab, record or filter ends in an error", async () => { for (let i = 0; i < 6 && queue.length; i++) await Promise.all(Array.from({ length: 6 }, worker)); assert.deepEqual(bad, []); assert.ok(n > 150, `only ${n} addresses were opened`); });
  console.log(`        ${n} addresses opened`); await done(b);
})().catch((e) => { console.error(e); process.exit(1); });
