# Install and deploy

Hosting: **Supabase** (database, logins, private files; Singapore) and **Vercel** (the app; region `sin1`). Give the portal its **own** Supabase project. Do not share one with another app: the set-up creates tables with common names such as `customers`.

The steps below were rehearsed on a local copy of Supabase, not on a real project. Tick the check list at the end after the first deployment.

## 1. Supabase

1. New project, region **Southeast Asia (Singapore)**. Keep the database password somewhere safe.
2. SQL Editor: paste the whole of [`supabase/setup_all.sql`](../supabase/setup_all.sql) and press **Run**. Once, on the empty project. If it reports an error, nothing useful is lost: make a new project and tell whoever maintains the code.
3. Authentication > Sign In / Providers: Email **on**, "Allow new users to sign up" **off**. People join only by invitation.
4. Authentication > URL Configuration: Site URL = the address of the portal; Redirect URLs = the same address followed by `/**`.
5. Authentication > Email Templates > **Reset password**: use this link, so that a mail scanner cannot use up the one-time link:
   ```
   {{ .SiteURL }}/auth/confirm?token_hash={{ .TokenHash }}&type=recovery
   ```
6. Authentication > SMTP: your own mail sender. Supabase's built-in one allows only a few messages an hour. Only password resets use e-mail; invitations are a link that you send yourself, for example by WhatsApp.
7. Settings > API: copy the project address, the **publishable** key and the **secret** key.

## 2. Vercel

1. Import the repository. **Root Directory: `business-portal`**. Framework: Next.js.
2. Environment variables ([`.env.example`](../.env.example) explains each):

| Name | Value |
|---|---|
| `NEXT_PUBLIC_SITE_URL` | public https address, no slash at the end |
| `NEXT_PUBLIC_SUPABASE_URL` | `https://xxxx.supabase.co` |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | publishable key |
| `SUPABASE_SECRET_KEY` | secret key; **server only**, never with a `NEXT_PUBLIC_` name |
| `SETUP_CODE` | 12 or more random characters, only for step 3 |
| `ERROR_WEBHOOK_URL` | optional |

3. Deploy. The build stops on purpose when a setting is missing or a secret key is in a public variable.

## 3. First run

1. Open `<address>/api/health`: it must say `{"ok":true}`.
2. Open `<address>/setup`, enter the set-up code, the business and your own login. This works once; you become the Business Owner.
3. **Delete `SETUP_CODE`** in Vercel and redeploy.
4. Business Settings: SSM number, TIN, address, logo, financial year, numbering. Ask your accountant about the accounting rules **before** the first transaction.
5. Banking: add each bank account and the cash box with the balance on your starting day.
6. Opening figures (stock, unpaid invoices, lessons already paid for, equipment): decide on a starting date with your accountant and read "Starting from an older system" in [ACCOUNTING.md](ACCOUNTING.md).
7. User Management: invite people.
8. Set up the nightly backup ([BACKUP.md](BACKUP.md)) before real data goes in.

## 4. Check list for the real deployment

- [ ] A sales login cannot open `/accounting` or `/reports`; a coach sees only their own students.
- [ ] RM 1 expense: it appears in the Profit and Loss; reverse it, and both entries remain.
- [ ] An invoice downloads as PDF with your logo and says that it is not a validated e-Invoice.
- [ ] A photo added to an expense opens again; its address does not open in a private window after some minutes.
- [ ] Password reset arrives by e-mail and works.
- [ ] Android: "Install app" in Chrome. iPhone: Safari > Share > Add to Home Screen. Both open full screen.
- [ ] Airplane mode: a draft can be written, and is saved after the connection returns.
- [ ] Accounting > Books check says that everything agrees.
- [ ] The backup workflow ran once and the file can be decrypted.

## 5. Running it on a computer

Node 20.9 or later.

```bash
cd business-portal
npm ci
cp .env.example .env.local     # fill in a TEST project, never the live one
npm run dev                    # http://localhost:3000
```

Without a Supabase account, using Docker, PostgreSQL and invented data:

```bash
bash tests/e2e/stack.sh up
set -a; . /tmp/business-portal-e2e/env; set +a
node tests/e2e/seed.mjs        # logins owner@, manager@, coach@, sales@, accountant@demo.test, password Fairway12345
npm run dev
bash tests/e2e/stack.sh down   # removes everything again
```

## 6. Later changes

- **Database:** add a new numbered file in `supabase/migrations/`, never edit one that has run on the live project. Take a backup, run the new file in the SQL Editor, then deploy the code. Run `npm run sql`, so that new projects get it too.
- **A bad deployment:** Vercel > Deployments > promote the previous one. Database changes only go forward.
- **A leaked secret key:** make a new one in Supabase, change it in Vercel (and in the backup secrets), redeploy, revoke the old one.
