// The owner's 14 acceptance tests, done through the screens of the app on a phone.
//   node tests/e2e/acceptance.e2e.cjs android|ios      (needs an empty business: reset.sh, then seed.mjs users)
const { chromium, assert, step, open, login, go, fits, set, form, figure, fact, num, done } = require("./lib.cjs");
const device = process.argv[2] ?? "android", today = new Date(Date.now() + 8 * 3600e3).toISOString().slice(0, 10);
const eq = (a, b, what) => assert.equal(a, b, `${what}: expected ${b}, got ${a}`);
(async () => {
  console.log(`Acceptance tests on ${device}`);
  const b = await chromium.launch(), p = await open(b, device); let paid = {};
  await login(p, "owner");
  const saleForm = async (v) => { await go(p, "/sales/new"); if (v.customer) await set(p, "Customer", v.customer); await set(p, "Product", v.product); if (v.piece) await set(p, "Which one?", v.piece); await set(p, "Price each", v.price); if (v.paid) await set(p, "Amount (RM)", v.paid); await fits(p); await p.getByRole("button", { name: "Save sale" }).click(); await p.waitForURL(/\/(sales|invoices)\/[0-9a-f-]{36}/); await p.locator("h1").waitFor(); };

  await step("set-up: bank account, customers, suppliers and products", async () => {
    await go(p, "/banking"); await form(p, "Add account", { "Name in this portal": "Test Bank", "Balance when": "20000.00" }); await p.getByText("Test Bank").first().waitFor();
    for (const [n, t] of [["Aina Student", "0121000001"], ["Ben Buyer", "0121000002"]]) { await go(p, "/customers"); await form(p, "Add customer", { "Name": n, "Phone": t }); }
    await go(p, "/suppliers"); await form(p, "Add supplier", { "Name": "Golf Wholesale", "Phone": "0371000001" });
    for (const [n, ty, c] of [["Test Driver", "New", "Drivers"], ["Used Iron Set", "Preloved", "Irons"]]) { await go(p, "/inventory"); await form(p, "Add product", { "Type": ty, "Product name": n, "Category": c }); await p.waitForURL(/inventory\/[0-9a-f-]{36}/); }
    await go(p, "/purchases/new"); await set(p, "Supplier", "Golf Wholesale"); await set(p, "Product", "Test Driver"); await set(p, "Quantity", "5"); await set(p, "Cost each", "1000"); await p.getByRole("button", { name: "Save purchase" }).click(); await p.waitForURL(/purchases\/[0-9a-f-]{36}/);
    await go(p, "/purchases/new"); await set(p, "Supplier", "Golf Wholesale"); await set(p, "Product", "Used Iron Set"); await set(p, "Cost each", "500"); await set(p, "Serial number", "UI-1"); await set(p, "Asking price", "800"); await p.getByRole("button", { name: "Save purchase" }).click(); await p.waitForURL(/purchases\/[0-9a-f-]{36}/);
    await go(p, "/coaching?tab=students"); await form(p, "Add student", { "Name": "Cara Pupil", "Phone": "0121000003" });
  });

  await step(" 1. RM250 coaching invoice and payment: coaching revenue is RM250", async () => {
    await go(p, "/invoices/new"); await set(p, "Customer", "Aina Student"); await set(p, "Description", "Private lesson"); await set(p, "Price each", "250"); await p.getByRole("button", { name: "Create invoice" }).click(); await p.waitForURL(/invoices\/[0-9a-f-]{36}/);
    eq(await fact(p, "Outstanding"), 250, "before payment"); await form(p, "Record payment", {}); await p.getByText("Paid", { exact: true }).first().waitFor(); eq(await fact(p, "Outstanding"), 0, "after payment");
    eq(await figure(p, "profit-loss", "Coaching revenue"), 250, "coaching revenue");
  });
  await step(" 2. New product sold for RM1,500, cost RM1,000: gross profit RM500", async () => {
    await saleForm({ customer: "Ben Buyer", product: "Test Driver", price: "1500", paid: "1500" });
    eq(await figure(p, "profit-loss", "Gross profit", "p=year&activity=NEW"), 500, "gross profit of new equipment"); eq(await figure(p, "profit-loss", "New product COGS"), 1000, "cost of goods sold");
  });
  await step(" 3. Preloved RM500 plus RM50 repair, sold for RM800: gross profit RM250", async () => {
    await go(p, "/expenses"); await form(p, "Add expense", { "Amount (RM)": "50", "What was it for?": "New grips", "Category": "Refurbishment", "For a preloved item in stock": "Used Iron Set" });
    await saleForm({ customer: "Ben Buyer", product: "Used Iron Set", piece: "UI-1", price: "800", paid: "800" });
    eq(await figure(p, "profit-loss", "Preloved product COGS"), 550, "cost with the repair"); eq(await figure(p, "profit-loss", "Gross profit", "p=year&activity=PRE"), 250, "gross profit of preloved equipment");
  });
  await step(" 4. RM100 petrol: in the right activity and report", async () => {
    await go(p, "/expenses"); await form(p, "Add expense", { "Amount (RM)": "100", "What was it for?": "Petrol to the range", "Category": "Petrol", "Activity": "Golf Coaching" });
    eq(await figure(p, "expenses", "Petrol"), 100, "expense report"); eq(await figure(p, "profit-loss", "Petrol", "p=year&activity=COACH"), 100, "coaching profit and loss"); eq(await figure(p, "profit-loss", "Petrol", "p=year&activity=NEW"), null, "new equipment profit and loss");
  });
  await step(" 5. Owner takes RM500: less equity and cash, same profit", async () => {
    const [n, c, e] = [await figure(p, "profit-loss", "Net profit"), await figure(p, "balance-sheet", "Test Bank", ""), await figure(p, "balance-sheet", "Total equity", "")];
    await go(p, "/transactions"); await form(p, "Other money", { "What happened?": "Owner took money out", "Amount (RM)": "500", "Description": "Own use" });
    eq(await figure(p, "profit-loss", "Net profit"), n, "net profit"); eq(await figure(p, "balance-sheet", "Test Bank", ""), c - 500, "bank"); eq(await figure(p, "balance-sheet", "Total equity", ""), e - 500, "equity");
  });
  await step(" 6. Invoice RM1,000, receive RM400: RM600 outstanding", async () => {
    await go(p, "/invoices/new"); await set(p, "Customer", "Ben Buyer"); await set(p, "Description", "On-course coaching day"); await set(p, "Price each", "1000"); await p.getByRole("button", { name: "Create invoice" }).click(); await p.waitForURL(/invoices\/[0-9a-f-]{36}/);
    await form(p, "Record payment", { "Amount (RM)": "400" }); await p.getByText("Partly paid").first().waitFor(); eq(await fact(p, "Outstanding"), 600, "outstanding"); eq(await figure(p, "receivables", "Total", ""), 600, "customers owe");
  });
  await step(" 8 and 9. The full Profit and Loss has all three activities; the coaching one has only coaching", async () => {
    eq(await figure(p, "profit-loss", "Coaching revenue"), 1250, "coaching"); eq(await figure(p, "profit-loss", "New equipment revenue"), 1500, "new"); eq(await figure(p, "profit-loss", "Preloved equipment revenue"), 800, "preloved"); eq(await figure(p, "profit-loss", "Total revenue"), 3550, "total");
    eq(await figure(p, "profit-loss", "Total revenue", "p=year&activity=COACH"), 1250, "coaching only"); eq(await figure(p, "profit-loss", "New equipment revenue", "p=year&activity=COACH"), null, "no equipment in coaching"); eq(await figure(p, "profit-loss", "Net profit", "p=year&activity=COACH"), 1150, "coaching profit");
  });
  await step("10. Reverse a posted transaction: the original stays, the reversal is recorded", async () => {
    await go(p, "/transactions"); await p.getByText("Own use").first().click(); await p.waitForURL(/transactions\/[0-9a-f-]{36}/); const first = p.url(), number = await p.locator("h1").textContent();
    await form(p, "Reverse", { "Reason": "Entered twice" }, "Reverse it"); await go(p, new URL(first).pathname); await p.getByText("Reversed", { exact: true }).first().waitFor(); assert.equal(await p.locator("h1").textContent(), number); await p.getByText("Entered twice").first().waitFor();
    eq(await figure(p, "balance-sheet", "Owner drawings", ""), null, "drawings after the reversal");
  });
  await step("11. Importing a bank statement adds no second entry, also when it is imported twice", async () => {
    const before = await figure(p, "trial-balance", "Test Bank", ""); assert.ok(before > 0, "no bank balance found"); const D = today.split("-").reverse().join("/"), csv = `Date,Description,Debit,Credit,Balance\n${D},DUITNOW AINA,,250.00,\n${D},POS SALE,,1500.00,\n${D},PETROL,100.00,,\n`;
    await go(p, "/banking"); await p.getByText("Test Bank").first().click(); await p.waitForURL(/banking\/[0-9a-f-]{36}/); const url = new URL(p.url()).pathname;
    const send = async () => { await p.locator("input[type=file]").setInputFiles({ name: "statement.csv", mimeType: "text/csv", buffer: Buffer.from(csv) }); await p.getByRole("button", { name: /^Import/ }).click(); };
    await send(); await p.getByText("DUITNOW AINA").first().waitFor(); await fits(p); for (let i = 3; i > 0; i--) { await p.getByRole("button", { name: "Match", exact: true }).first().click(); if (i > 1) await p.waitForFunction((n) => [...document.querySelectorAll("main button")].filter((x) => x.textContent === "Match").length < n, i); } await p.getByText("Every statement line is matched").waitFor();
    await go(p, url); await send(); await p.getByText(/already|0 new/i).first().waitFor(); await go(p, url); await p.getByText("Every statement line is matched").waitFor(); eq(await figure(p, "trial-balance", "Test Bank", ""), before, "bank balance in the books");
  });
  await step("12. A journal that does not balance cannot be saved", async () => {
    await go(p, "/accounting/journal"); await set(p, "Description", "Wrong"); await p.locator("#a0").click(); await p.getByPlaceholder("Search").fill("Petrol"); await p.getByRole("option", { name: /Petrol/ }).first().click(); await p.locator("#dr0").fill("100"); await p.locator("#a1").click(); await p.getByPlaceholder("Search").fill("Prepaid"); await p.getByRole("option", { name: /Prepaid/ }).first().click(); await p.locator("#cr1").fill("90");
    assert.ok(await p.getByRole("button", { name: "Save journal" }).isDisabled()); await fits(p);
    // and the database refuses it when somebody goes around the screen
    const { createClient } = await import("@supabase/supabase-js"), c = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY, { auth: { persistSession: false } }); await c.auth.signInWithPassword({ email: "owner@demo.test", password: "Fairway12345" });
    const biz = (await c.from("businesses").select("id").single()).data.id, acc = (await c.from("accounts").select("id").in("account_code", ["6110", "1200"])).data, n = (await c.from("journal_entries").select("id", { count: "exact", head: true })).count;
    const r = await c.rpc("create_journal", { p_business: biz, p_key: crypto.randomUUID(), p: { date: today, description: "Wrong", activity_id: "GEN", lines: [{ account_id: acc[0].id, debit: "100", credit: "0", activity_id: "GEN" }, { account_id: acc[1].id, debit: "0", credit: "90", activity_id: "GEN" }] } });
    assert.match(r.error?.message ?? "", /balanc|equal/i); eq((await c.from("journal_entries").select("id", { count: "exact", head: true })).count, n, "number of journals");
  });
  await step("13. Prepaid lessons: a liability first, income lesson by lesson", async () => {
    const before = await figure(p, "profit-loss", "Coaching revenue"); await go(p, "/coaching?tab=students"); await p.getByText("Cara Pupil").first().click(); await p.waitForURL(/students\/[0-9a-f-]{36}/); const url = new URL(p.url()).pathname;
    await form(p, "Sell a package", { "Package": "5 lessons", "Amount (RM)": "1225" }, "Sell package"); eq(await figure(p, "balance-sheet", "Unearned coaching revenue", ""), 1225, "liability"); eq(await figure(p, "profit-loss", "Coaching revenue"), before, "revenue before the first lesson");
    await go(p, url); await form(p, "Add lesson", { "This lesson was already given": true }); await go(p, url); await p.getByText("Completed").first().waitFor();
    eq(await figure(p, "balance-sheet", "Unearned coaching revenue", ""), 980, "liability after one lesson"); eq(await figure(p, "profit-loss", "Coaching revenue"), before + 245, "revenue after one lesson");
  });
  await step(" 7. A coach and a sales person see only what they may see", async () => {
    const see = async (who, yes, no) => { const q = await open(b, device); await login(q, who); await go(q, "/more"); const t = await q.locator("main").innerText(); for (const x of yes) assert.ok(t.includes(x), `${who} should see ${x}`); for (const x of no) assert.ok(!t.includes(x), `${who} should not see ${x}`); return q; };
    const c = await see("coach", ["Coaching"], ["Accounting", "Banking", "Expenses", "User Management", "Purchases"]); for (const u of ["/reports/profit-loss", "/banking", "/expenses", "/team", "/settings"]) { await c.goto("http://localhost:3100" + u); await c.waitForLoadState("networkidle"); const t = await c.locator("body").innerText(); assert.ok(/do not have access|not found/i.test(t), `coach opened ${u}`); }
    await go(c, "/coaching?tab=students"); assert.ok(!(await c.locator("main").innerText()).includes("Cara Pupil"), "the coach sees a student of somebody else"); eq((await c.request.get("http://localhost:3100/api/export/profit-loss?format=csv")).status(), 403, "export by the coach");
    const s = await see("sales", ["Sales", "Inventory"], ["Accounting", "Banking", "User Management", "Reports\nTax"]); await s.goto("http://localhost:3100/reports/balance-sheet"); await s.waitForLoadState("networkidle"); assert.ok(/do not have access|not found/i.test(await s.locator("body").innerText())); await go(s, "/dashboard"); assert.ok(!/net profit/i.test(await s.locator("main").innerText()), "sales sees profit");
  });
  await step("The books agree at the end", async () => { await go(p, "/accounting?tab=check"); await p.getByText("The books agree").waitFor(); });
  await step("14. Every main page fits the phone without sideways scrolling", async () => {
    for (const u of ["/dashboard", "/transactions", "/coaching", "/coaching?tab=packages", "/inventory", "/inventory?tab=movements", "/inventory?tab=set-up", "/sales", "/purchases", "/expenses", "/customers", "/suppliers", "/banking", "/invoices", "/invoices?tab=receipts", "/reports", "/accounting", "/accounting?tab=journals", "/accounting?tab=periods", "/tax", "/tax?tab=e-invoice", "/tax?tab=sst", "/tax?tab=assets", "/tax?tab=rules", "/team", "/team?tab=log", "/settings", "/settings?tab=documents", "/settings?tab=lists", "/profile", "/more", "/drafts"]) await go(p, u);
  });
  await done(b);
})().catch((e) => { console.error(e); process.exit(1); });
