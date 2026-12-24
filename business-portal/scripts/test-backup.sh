#!/usr/bin/env bash
# Proves that a backup can be restored: demo business > backup > empty database made from setup_all.sql > restore > compare.
# Needs the local test stack (tests/e2e/stack.sh up). It never touches a real project.
set -euo pipefail
cd "$(dirname "$0")/.."; DB="postgresql://postgres@127.0.0.1:55441/postgres"; W="$(mktemp -d)"; trap 'rm -rf "$W"' EXIT
set -a; . /tmp/business-portal-e2e/env; set +a
q() { psql "$DB" -XAtc "$1"; }
SUM="select md5(string_agg(r::text, '' order by r.id)) from public.%s r"
bash tests/e2e/reset.sh; node tests/e2e/seed.mjs >/dev/null
node -e '
const { createClient } = require("@supabase/supabase-js"), c = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY, { auth: { persistSession: false } });
(async () => { const l = await c.auth.signInWithPassword({ email: "owner@demo.test", password: "Fairway12345" }); if (l.error) throw l.error; const b = (await c.from("businesses").select("id").single()).data.id, path = b + "/receipt/" + crypto.randomUUID() + ".jpg";
  const u = await c.storage.from("business-files").upload(path, new Blob(["not a real photo"], { type: "image/jpeg" }), { contentType: "image/jpeg" }); if (u.error) throw u.error;
  const r = await c.rpc("register_document", { p_business: b, p: { document_type: "receipt", file_path: path, file_name: "backup-test.jpg", mime_type: "image/jpeg", size_bytes: "16" } }); if (r.error) throw r.error; })().catch((e) => { console.error("FAIL", e.message ?? e); process.exit(1); });'
before="$(for t in journal_entries journal_entry_lines invoices payments inventory_items audit_logs; do q "$(printf "$SUM" $t)"; done)"
bash scripts/backup-db.sh "$DB" "$W/backup"; node scripts/files.mjs down "$W/files"
if bash scripts/restore-db.sh "$DB" "$W/backup" 2>/dev/null; then echo "FAIL: overwrote existing books"; exit 1; else echo "ok  a database with a business in it is refused"; fi
bash scripts/build-setup-sql.sh "$W/setup.sql" >/dev/null; bash tests/e2e/reset.sh "$W/setup.sql"
bash scripts/restore-db.sh "$DB" "$W/backup"; node scripts/files.mjs up "$W/files"
after="$(for t in journal_entries journal_entry_lines invoices payments inventory_items audit_logs; do q "$(printf "$SUM" $t)"; done)"
[ "$before" = "$after" ] && echo "ok  journals, invoices, payments, stock and the audit trail are identical" || { echo "FAIL: rows differ"; exit 1; }
node -e '
const { createClient } = require("@supabase/supabase-js"), c = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY, { auth: { persistSession: false } });
(async () => { const l = await c.auth.signInWithPassword({ email: "owner@demo.test", password: "Fairway12345" }); if (l.error) throw l.error; const b = (await c.from("businesses").select("id").single()).data.id;
  const r = await c.rpc("record_transaction", { p_business: b, p_key: crypto.randomUUID(), p: { type: "drawing", amount: "1", bank_account_id: (await c.from("bank_accounts").select("id").eq("kind", "bank").limit(1).single()).data.id, description: "after restore" } }); if (r.error) throw r.error;
  const doc = (await c.from("documents").select("file_path").eq("file_name", "backup-test.jpg").single()).data, f = await c.storage.from("business-files").download(doc.file_path); if (f.error) throw new Error("file: " + JSON.stringify(f.error)); if ((await f.data.text()) !== "not a real photo") throw new Error("file differs");
  console.log("ok  the owner can sign in, post a transaction and open the stored file"); })().catch((e) => { console.error("FAIL", e.message ?? e); process.exit(1); });'
echo "BACKUP AND RESTORE WORK"
