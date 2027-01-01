# What the portal posts

For the owner and the accountant. Accrual basis, double entry, Ringgit. Every entry carries one activity: `COACH`, `NEW`, `PRE` or `GEN` (Shared Overheads). Amounts are examples.

## Coaching

| Event | Debit | Credit |
|---|---|---|
| Invoice for a lesson already given, RM 250 | Accounts receivable 250 | Coaching revenue 250 |
| Customer pays | Bank 250 | Accounts receivable 250 |
| 10-lesson package sold, RM 2,200 | Accounts receivable 2,200 | **Unearned coaching revenue** 2,200 |
| Lesson 1 completed | Unearned coaching revenue 220 | Coaching revenue 220 |
| Deposit for a lesson still to come | Bank | Customer deposits |

A package is a liability until the lessons are given. The last lesson takes the remaining sen, so that the total is exact. Business Settings can count the whole package at the last lesson instead.

## Goods

| Event | Debit | Credit |
|---|---|---|
| Goods received | Inventory (New or Preloved) | Accounts payable |
| Supplier paid | Accounts payable | Bank |
| Refurbishing a preloved item | Inventory - Preloved (added to that item's cost) | Bank |
| Sale of a new product, RM 1,500, cost RM 1,000 | Accounts receivable 1,500; New product COGS 1,000 | New equipment revenue 1,500; Inventory - New 1,000 |
| Return, back in stock | Revenue; Inventory | Accounts receivable or customer credit; COGS |
| Stock count finds less | Stock adjustments and write-offs | Inventory |

- **New goods:** weighted average cost by default, or first in first out. The method can only change before there is stock.
- **Preloved goods:** each item has its own cost: purchase + repairs. Bought for 500, regripped for 50, sold for 800 gives 250 gross profit.
- Stock cannot go below zero. Quotations and orders post nothing; an order can reserve an item.

## Costs, owner, equipment

| Event | Debit | Credit |
|---|---|---|
| Petrol RM 100 | Petrol 100 | Bank 100 |
| Cost paid from the owner's own pocket | Expense | Owner capital |
| Cost to be paid later | Expense | Accounts payable |
| Owner takes RM 500 | Owner drawings 500 | Bank 500 |
| Owner puts money in | Bank | Owner capital |
| Equipment bought | Equipment | Bank or Accounts payable |
| Depreciation, straight line, per month | Depreciation | Accumulated depreciation |

If expenses need approval, nothing is posted until somebody approves.

## SST

Off by default. With "Registered for SST" on, tax on sales goes to SST payable, never to revenue. Rates and the date from which they apply are data that you enter under Tax & Compliance, not fixed in the code. Whether you must register and which rate applies is for Customs or your tax agent to say. **The portal does not decide it and is not certified by any authority.**

## Rules the database enforces

1. Debits equal credits in every entry, and an entry has at least two lines.
2. A posted entry is never changed or deleted. A correction is a reversal that points to the original, with a reason.
3. No entry in a closed month. Reopening needs the owner and a reason, and is logged.
4. Customer, supplier, stock, prepaid, equipment and SST accounts move only through their own pages, so the lists always match the ledger. Manual journals cannot touch them.
5. Manual journals prepared by the accountant wait for the owner's approval.

**Accounting > Books check** compares the ledger with customers, suppliers, stock, prepaid lessons and deposits.

## Month end

**More > Month end** shows this list for the month, ticks what is done by itself, and closes the month.

1. Enter the last expenses and supplier invoices; approve what is waiting.
2. Mark given lessons as completed.
3. Banking: import the statement (CSV). A line that was imported before is skipped. Match lines to records that exist; record only what is missing, such as bank charges. Importing never posts by itself.
4. Reconcile to the closing balance of the statement.
5. Count stock, at least for expensive items.
6. Tax & Compliance > Assets: post the month's depreciation.
7. Books check, then Profit and Loss, Balance Sheet, Receivables Ageing.
8. Accounting > Months: close the month.

## Plan ahead

**Safe to take out** = money in bank and cash - unpaid bills - SST to pay - money received for lessons still to be given - customer deposits and credit - tax put aside (your percentage of this year's profit) - the reserve (months of normal running costs). It is a guide, not an entry: nothing is posted, and drawings are never blocked by it. The percentage for tax is your own choice, to agree with your tax agent.

The forecast counts invoices on their due date, unpaid bills and regular bills. It does not guess new sales, and overdue invoices are left out because nobody knows when they are paid.

## Reports

Profit and Loss, Profit by activity, Balance Sheet, Cash Flow, Owner Equity, Trial Balance, General Ledger, Receivables and Payables Ageing, Coaching revenue, Product sales and margin, Inventory Valuation, Expenses by category, Tax preparation summary, Profit by month, Targets, Customers. As screen, PDF, Excel and CSV, from posted entries only.

- One activity's Profit and Loss shows only entries with that tag. Shared Overheads are **not** divided between activities: any key would be an assumption. The three activities + Shared Overheads = the whole business.
- Profit and Loss can be compared with the period before or a year ago. A month that is not over is compared with the same days of the earlier month.
- **Accounts pack** (Reports): Profit and Loss, Profit by activity, Balance Sheet, Cash Flow, Owner Equity, Trial Balance, ageing and Expenses by category of last month in one PDF or Excel file. The Balance Sheet and Trial Balance are those of the last day of the month.
- Profit of earlier years is added to equity in the Balance Sheet by calculation. There is no year-end closing entry to make.
- The tax summary prepares figures for your tax agent. It is not a tax computation: it does not decide which expenses are deductible, and capital allowances are not the same as depreciation.

## e-Invoice

The portal keeps the record: number, status, missing seller and buyer details, reference from the authority. It does not send documents to MyInvois. Until the authority has confirmed a document, every PDF says that it is an internal invoice and not a validated e-Invoice. Start dates, thresholds and exemptions change; keep them under Tax & Compliance > Rules with the official source and the date you checked.

## Starting from an older system

Choose a starting date, best the first day of a financial year, and let your accountant confirm the figures.

The steps below are tried out by the database tests (`supabase/tests/40_opening.sql`).

| Opening figure | How |
|---|---|
| Bank and cash | Banking > Add account, with the opening balance |
| Stock | Inventory > the product > Adjust stock > "Stock I had before using this portal", with its cost |
| Unpaid customer invoices | Enter them with their **original dates**. The income stays in the year it belongs to, and ageing is right |
| Unpaid supplier invoices | As expenses "to be paid later", or as purchases, with their original dates |
| Lessons left, paid ahead and owed (MIY coach portal) | Coaching > Students > **Import from MIY portal**, then **Add opening balances** (owner, from the first day of the financial year). See below |
| Lessons already paid for (any other system) | 1. Banking: add a cash account called "Opening figures", balance 0. 2. Coaching > Packages: make a package for the remaining lessons at their remaining value. 3. Sell it to the student, paid into "Opening figures". 4. A journal: debit Opening balance equity, credit "Opening figures", for the total, so that this account is empty again. Then make it inactive |
| Equipment | Tax & Compliance > Assets > Add asset, at today's book value, for the remaining months, paid from "the owner's own money" |
| Loans and other balances | Manual journal against Opening balance equity (3900) |

At the end move the balance of 3900 to Owner capital with a journal.

### Opening balances from the MIY coach portal

`public.add_opening_lessons` makes one opening invoice (numbers OB-...) per package with lessons left and per amount owed, dated the first day of the financial year:

| | Debit | Credit |
|---|---|---|
| Lessons left | Accounts receivable: still to pay. Opening balance equity (3900): paid before | Lessons still to be given: their value |
| Lessons given, not paid | Accounts receivable | Opening balance equity (3900) |

- No income and no bank movement. Each lesson given from then on becomes income, as with a package sold here.
- The figures are those of the evening before: later lessons and payments in the file do not count. A file saved before that evening is refused.
- Each record of the MIY portal can be added once. A mistake: void the opening invoice, then add it again.
- Opening invoices are left out of the SST summary and of e-Invoice records, because the sale was not made in these books. Ask your tax agent about e-Invoices for sales of before.
- Not added, because there is nothing to post: free lessons (record them with price 0). By hand: money paid too much.
- Unpaid lessons of last year entered this way are income of the OLD books. Do not also enter them with their original dates.

### The link with the MIY coach portal

Coaching > **MIY portal link**, owner only. It goes one way: the MIY portal is read and never written. `src/lib/coach/plan.ts` turns its records into postings, `public.coach_sync` posts them with the same functions as the forms.

| In MIY portal | Here |
|---|---|
| Package sold | Package and invoice on that day. Not income yet |
| Lesson marked done or no-show, on a package | Its part of the package price becomes income. No second charge |
| Single lesson marked done or no-show | Invoice and income |
| Payment | Receipt on the invoice. Paid before the lesson: a deposit until the lesson is given |
| Package stopped early, money given back | Ended here too: what was kept is income, the rest is a refund |
| Expense | Approved, paid expense in the chosen category and account |
| My pay (the owner's own pay) | Owner drawing from the named account. Never an expense, so profit does not change |

- The Accounts page of the MIY portal counts money on the day it is **paid**. The books here count income when the lesson is **given**. Both are right, and the months can differ.
- Every record is remembered by its MIY portal number (`coach_records`), so it is posted once, however often the link runs.
- Changed or deleted there: the old entry is reversed and the new one posted. Nothing is erased. A closed month refuses it, and it is listed under Please check.
- More than 10 posted records changed or deleted at once wait for the owner's OK.
- Lessons and payments count from the first day of the financial year. Packages from before need their opening balance first (above).
- These lessons are changed in MIY portal, not here. The link does not work while SST is on.
- The password is not stored. The sign-in is stored encrypted with a key made from `SUPABASE_SECRET_KEY`, in a table no browser can read. After a change of that key, or a restore into a new project, sign in again on the link page; nothing is posted twice.
