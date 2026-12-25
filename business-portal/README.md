# Business portal

Accounting and daily business management for **one Malaysian sole-proprietor enterprise** with three activities in one set of books: Golf Coaching, New Golf Equipment, Preloved Golf Equipment. A fourth tag, **Shared Overheads**, holds costs that belong to no single activity, so that they are visible instead of being hidden in one of the three.

Mobile first, installable on a phone, English, Ringgit, Malaysian time.

> **Status.** In use since December 2026. It is an accounting tool, not a certified one: it does not make the business LHDN- or SST-compliant by itself, and an internal invoice is never a validated e-Invoice.

## Guides

| Guide | For |
|---|---|
| [docs/INSTALL-DEPLOY.md](docs/INSTALL-DEPLOY.md) | Setting up Supabase and Vercel, first run, going live, running it on a computer |
| [docs/USERS.md](docs/USERS.md) | Daily use, roles and permissions, invitations, drafts without internet |
| [docs/ACCOUNTING.md](docs/ACCOUNTING.md) | What each action posts, corrections, month end, reports (show this to your accountant) |
| [docs/BACKUP.md](docs/BACKUP.md) | Backup, restore, what to do when something is lost |

## What is in it

| Module | Works |
|---|---|
| Dashboard | A **To do** list first (overdue customers, bills to pay, regular bills, lessons to complete, month end), then figures from posted entries only, charts with a table view |
| Money owed | Who owes what and how late, a ready reminder in Malay or English for WhatsApp, payment recorded from the list |
| Plan ahead | What is safe to take out, money in the next 3 months, a reserve for tax and running costs, monthly targets |
| Month end | A checklist that checks itself, then closes the month |
| Transactions | Owner money in and out, transfers, other income, SST payment, reversal with a reason |
| Accounting | Chart of accounts, manual journals with approval, closing months, a check that the books agree |
| Coaching | Students, coaches, packages, lessons, prepaid balances, progress notes; a coach sees only their own students |
| Inventory | Products, individual preloved items, movements, stock counts, transfers, write-offs, low stock |
| Sales, Invoices | Quotation > order > invoice, cash sales, part payments, deposits, returns, credit and debit notes, PDF |
| Purchases, Expenses | Orders, goods in parts, returns; expenses with photo, approval, "paid by owner"; regular bills that wait for one tap |
| Customers, Suppliers | Balances, history, credit, statements |
| Banking | Statement import (CSV, or a scanned PDF or photo) without duplicates, matching, reconciliation, receipts scanned and filed with their payments, a receipt check |
| Reports | 17 reports as screen, PDF, Excel and CSV, a comparison with an earlier period, and one accounts pack for the accountant |
| Search | People, documents, serial numbers, amounts and pages (`/` on a computer) |
| Tax & Compliance | SST settings, assets and depreciation, tax summary, e-Invoice records, rules with source and date |
| User Management | Five roles, single permissions on top, invitations, activity log, audit trail |
| Business Settings | Details, numbering, logo and terms, lists, accounting rules |

## Scanning (Banking > account > Reconcile)

Statements, receipts and invoices are read **on the device** (Tesseract for photos, PDF.js for PDFs); no outside reading service is used. `npm install` copies the reader files into `public/scanner/`. What is read is only a suggestion: a person checks it before anything is saved. Photos are read less well than a bank's own PDF, and only Latin letters are read.

## Prepared but not connected

Nothing in the app pretends that these work:

- **MyInvois (e-Invoice).** Records, statuses and missing details are kept. No document is sent. Only a server-side answer from the authority can mark one as valid. The connection point is `src/lib/integrations.ts`.
- **Live bank feed.** Statements are imported from a file you choose.
- **E-mailing documents.** Invoices are downloaded or shared as PDF from the phone.

## How it is made

Next.js (App Router, strict TypeScript), Tailwind, Recharts, Supabase (PostgreSQL, Auth, private Storage), Vercel.

```
src/app/(portal)/      one folder per module          src/lib/ops.ts      every write the browser may ask for
src/app/api/           PDF, exports, health check     src/lib/reports.ts  the 17 reports
src/components/        ui, form, data                 src/lib/            money, dates, csv, pdf, xlsx, drafts
supabase/migrations/   tables, rules, posting engine, security   (setup_all.sql = all of them in one file)
supabase/tests/        database tests                 tests/              unit tests and browser tests
```

- **The database keeps the books right.** Every write is one database function that checks the permission, posts a balanced journal and saves the business record in one transaction. Debits must equal credits, posted entries cannot be changed or deleted, a closed month takes no entries, and stock cannot go below zero, whichever program connects.
- **Nothing posts twice.** Every form carries a one-time key, so a double tap or a retry after a lost connection returns the first result.
- **Row Level Security on every table.** The menu follows permissions, but the database decides.
- **Money** is `numeric(14,2)` in the database and whole sen in the app, never a floating-point number.

- **The look.** Earth (paper, green, gold) with the MIY logo, or Navy, each in light and dark. The colours are variables in `src/app/globals.css`; the choice is kept on the device. The logo is on every screen, invoice and report; `npm run icons` rebuilds all sizes from the master file.

## Commands

| | |
|---|---|
| `npm run dev` | start on this computer (needs `.env.local`, see the install guide) |
| `npm run typecheck`, `npm run lint`, `npm test` | types, code rules, unit tests |
| `npm run test:db` | migrations and accounting rules on a throw-away PostgreSQL |
| `npm run test:e2e` | browser tests: first set-up, the 14 acceptance tests at Android and iPhone size, daily work, planning and month end, every page (needs Docker and Playwright) |
| `npm run test:backup` | backup, restore into an empty database, compare (needs the local stack: `bash tests/e2e/stack.sh up`) |
| `npm run sql` | rebuild `supabase/setup_all.sql` after a new migration |
| `npm run check:env` | check the settings before a deploy |

The iPhone tests use an iPhone-sized touch screen in Chromium, not Safari itself. Try the installed app once on a real iPhone before relying on it there.
