// Invented demo business for tests and screenshots. Everything goes through the same database functions as the app.
//   node --env-file=/tmp/business-portal-e2e/env tests/e2e/seed.mjs [users]      ("users": only the logins and an empty business)
import { createClient } from "@supabase/supabase-js";
const url = process.env.NEXT_PUBLIC_SUPABASE_URL, opt = { auth: { persistSession: false } };
if (!/^http:\/\/(127\.0\.0\.1|localhost)/.test(url ?? "")) throw new Error("The demo data may only go into a local test stack.");
const admin = createClient(url, process.env.SUPABASE_SECRET_KEY, opt), c = createClient(url, process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY, opt);
const must = (r) => { if (r.error) throw new Error(JSON.stringify(r.error)); return r.data; };
const PASSWORD = "Fairway12345", ids = {};
for (const [k, n] of [["owner", "Olive Owner"], ["manager", "Mira Manager"], ["coach", "Cody Coach"], ["sales", "Sam Sales"], ["accountant", "Aida Accountant"]]) ids[k] = must(await admin.auth.admin.createUser({ email: `${k}@demo.test`, password: PASSWORD, email_confirm: true, user_metadata: { full_name: n } })).user.id;
const b = must(await admin.rpc("create_business", { p_owner: ids.owner, p: { legal_name: "Demo Golf Enterprise", trade_name: "Demo Golf", registration_number: "202600000001" } }));
for (const k of ["manager", "coach", "sales", "accountant"]) must(await admin.from("business_members").insert({ business_id: b, user_id: ids[k], role: k }));
must(await c.auth.signInWithPassword({ email: "owner@demo.test", password: PASSWORD }));
const set = async (fn, p) => must(await c.rpc(fn, { p_business: b, p })), go = async (fn, p) => must(await c.rpc(fn, { p_business: b, p, p_key: crypto.randomUUID() }));
const find = async (t, col, v) => must(await c.from(t).select("id").eq(col, v).limit(1).single()).id;
await set("save_coach", { display_name: "Cody Coach", profile_id: ids.coach });
if (process.argv[2] !== "users") {
  const now = new Date(Date.now() + 8 * 3600e3), D = (ago) => new Date(now - ago * 864e5).toISOString().slice(0, 10), T = (h) => new Date(Date.now() + h * 3600e3).toISOString();
  const bank = await set("save_bank_account", { account_name: "Maybank", kind: "bank", bank_name: "Maybank", account_number: "514123456789", opening_balance: "18000", opening_date: D(170) });
  const pay = (a, m = "duitnow_qr") => [{ amount: String(a), method: m, bank_account_id: bank }];
  const cust = {}; for (const [n, p] of [["Farid Rahman", "0121110001"], ["Mei Ling Tan", "0121110002"], ["Suresh Kumar", "0121110003"], ["Hana Yusof", "0121110004"], ["Daniel Lee", "0121110005"]]) cust[n] = await set("save_customer", { name: n, phone: p });
  const sup = await set("save_supplier", { name: "Pro Golf Wholesale", phone: "0377770001" }), man = await set("save_supplier", { name: "Uncle Lim", supplier_type: "individual", phone: "0191110009" });
  const cat = (n) => find("product_categories", "name", n), prod = {};
  for (const [sku, name, cls, ct, price, min] of [["DRV-MAX10", "Max 10 Driver", "new", "Drivers", "2100", "2"], ["BALL-TS12", "Tour Soft balls (12)", "new", "Golf balls", "145", "10"], ["GLV-M", "Cabretta glove M", "new", "Gloves", "75", "6"], ["PRE-IRON", "Forged iron set 5-PW", "preloved", "Irons", "1650", "0"], ["PRE-PUT", "Blade putter 34in", "preloved", "Putters", "420", "0"]]) prod[sku] = await set("save_product", { sku, product_name: name, classification: cls, category_id: await cat(ct), selling_price: price, minimum_stock: min });
  await go("create_purchase", { supplier_id: sup, date: D(150), receive_now: true, items: [{ product_id: prod["DRV-MAX10"], quantity: "5", unit_cost: "1450" }, { product_id: prod["BALL-TS12"], quantity: "40", unit_cost: "92" }, { product_id: prod["GLV-M"], quantity: "20", unit_cost: "38" }], payments: pay(8000, "bank_transfer") });
  await go("create_purchase", { supplier_id: man, date: D(80), receive_now: true, items: [{ product_id: prod["PRE-IRON"], quantity: "1", unit_cost: "900", serial_number: "FI-2210", condition: "excellent", listing_price: "1650" }, { product_id: prod["PRE-PUT"], quantity: "1", unit_cost: "180", serial_number: "BP-77", condition: "good", listing_price: "420" }], payments: pay(1080, "cash") });
  const coach2 = await find("coaches", "display_name", "Olive Owner"), coach1 = await find("coaches", "display_name", "Cody Coach");
  const st = {}; let n = 0; for (const name of Object.keys(cust)) { await set("save_student", { customer_id: cust[name], coach_id: n++ % 2 ? coach1 : coach2 }); st[name] = await find("students", "customer_id", cust[name]); }
  const pk = (x) => find("coaching_packages", "package_name", x), exp = (x) => find("expense_categories", "name", x);
  const farid = await go("sell_package", { student_id: st["Farid Rahman"], package_id: await pk("10 lessons"), date: D(120), payments: pay(2200) }); const mei = await go("sell_package", { student_id: st["Mei Ling Tan"], package_id: await pk("5 lessons"), date: D(60), payments: pay(700) });
  for (const [who, e, coach, ds] of [["Farid Rahman", farid.id, coach2, [118, 104, 90, 70, 55, 30, 12]], ["Mei Ling Tan", mei.id, coach1, [57, 40, 9]]]) for (const d of ds) await go("create_lesson", { student_ids: [st[who]], coach_id: coach, use_package: true, enrolment_id: e, lesson_type: "private", lesson_at: T(-24 * d), location: "Driving range", completed: true });
  for (const [who, d] of [["Suresh Kumar", 130], ["Hana Yusof", 95], ["Suresh Kumar", 62], ["Daniel Lee", 33], ["Hana Yusof", 15], ["Suresh Kumar", 2]]) await go("create_lesson", { student_ids: [st[who]], coach_id: coach2, fee: "250", lesson_type: "private", lesson_at: T(-24 * d), location: "Driving range", completed: true, payments: d === 2 ? [] : pay(250, "cash") });
  await go("create_lesson", { student_ids: [st["Farid Rahman"]], coach_id: coach2, use_package: true, enrolment_id: farid.id, lesson_type: "private", lesson_at: T(26), location: "Driving range" }); await go("create_lesson", { student_ids: [st["Mei Ling Tan"]], coach_id: coach1, use_package: true, enrolment_id: mei.id, lesson_type: "private", lesson_at: T(50), location: "Driving range" });
  const irons = must(await c.from("inventory_items").select("id").eq("serial_number", "FI-2210").single()).id;
  await go("create_expense", { category_id: await exp("Refurbishment"), inventory_item_id: irons, description: "Regrip iron set", amount: "120", pay: "bank", method: "cash", bank_account_id: bank, date: D(75) });
  for (const [who, sku, q, price, d, paid] of [["Daniel Lee", "DRV-MAX10", "1", "2100", 110, 2100], ["Farid Rahman", "BALL-TS12", "3", "145", 88, 435], ["Hana Yusof", "DRV-MAX10", "1", "2050", 50, 2050], ["Mei Ling Tan", "GLV-M", "2", "75", 20, 150], ["Suresh Kumar", "BALL-TS12", "6", "140", 6, 840], ["Daniel Lee", "DRV-MAX10", "1", "2100", 3, 1000]]) await go("create_sale", { customer_id: cust[who], date: D(d), items: [{ product_id: prod[sku], quantity: q, unit_price: price }], payments: pay(paid) });
  await go("create_sale", { customer_id: cust["Mei Ling Tan"], date: D(18), items: [{ product_id: prod["PRE-IRON"], inventory_item_id: irons, quantity: "1", unit_price: "1600" }], payments: pay(1600) });
  await go("create_sale", { stage: "quotation", customer_id: cust["Hana Yusof"], date: D(1), items: [{ product_id: prod["DRV-MAX10"], quantity: "1", unit_price: "2100" }] });
  for (const [name, act, a, d, what] of [["Petrol", "COACH", "180", 125, "Petrol"], ["Driving range", "COACH", "450", 95, "Range bay rental"], ["Petrol", "COACH", "165", 64, "Petrol"], ["Phone", "GEN", "159", 45, "Phone plan"], ["Driving range", "COACH", "450", 28, "Range bay rental"], ["Petrol", "COACH", "172.40", 8, "Petrol"], ["Phone", "GEN", "159", 5, "Phone plan"]]) await go("create_expense", { category_id: await exp(name), activity_id: act, description: what, amount: a, pay: "bank", method: "card", bank_account_id: bank, date: D(d) });
  await go("create_expense", { category_id: await exp("Repairs"), activity_id: "NEW", supplier_id: sup, description: "Display stand repair", amount: "240", pay: "later", due_date: D(-9), date: D(4) });
  await go("record_transaction", { type: "drawing", amount: "1500", date: D(25), bank_account_id: bank, description: "Monthly drawing" });
}
console.log("seeded", b);
