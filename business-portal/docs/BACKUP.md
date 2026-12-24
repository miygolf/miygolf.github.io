# Backup and recovery

Business records normally have to be kept for seven years. The portal never deletes a posted record, but a lost Supabase project is lost with everything in it, so keep copies outside Supabase.

| What | Where | How often |
|---|---|---|
| Database, logins, files | GitHub Actions, encrypted, kept 30 days | every night at 02:43 |
| The same file | downloaded to your own drive | once a month, and after each year end |
| Supabase's own backups | Supabase, paid plans only | daily |

## Turn on the nightly backup

GitHub > repository > Settings > Secrets and variables > Actions, add:

| Secret | Value |
|---|---|
| `BUSINESS_DB_URL` | Supabase > Connect > **Session pooler**, with the database password filled in |
| `BUSINESS_SUPABASE_URL` | `https://xxxx.supabase.co` |
| `BUSINESS_SUPABASE_SECRET` | the secret key |
| `BUSINESS_BACKUP_PASSPHRASE` | 20 or more random characters. **Keep a copy outside GitHub**: without it no backup can be opened |

Then Actions > *Business portal backup* > Run workflow, and check that a file appears. Until the four secrets exist, the job does nothing. The schedule runs only once the workflow is on the main branch.

The repository is public, so other people can download the file. It is encrypted with AES-256; the passphrase is what protects it.

## Open a backup

```bash
unzip business-backup-*.zip
gpg --decrypt business-backup-*.tar.gz.gpg | tar xz      # asks for the passphrase
```

`data.sql` (all tables), `auth.sql` (logins, passwords hashed), `manifest.txt` (rows per table), `files/` (receipts, photos, logo). Delete the opened copy afterwards: it holds the whole books.

## Restore

Always into a **new, empty** project. The script refuses a project that holds a business or logins.

1. New Supabase project, run `supabase/setup_all.sql` from the code version of the backup date ([INSTALL-DEPLOY.md](INSTALL-DEPLOY.md), step 1).
2. ```bash
   cd business-portal && npm ci
   bash scripts/restore-db.sh "<session pooler address of the NEW project>" business-backup
   NEXT_PUBLIC_SUPABASE_URL=https://NEW.supabase.co SUPABASE_SECRET_KEY=sb_secret_NEW node scripts/files.mjs up business-backup/files
   ```
   It compares the number of rows in every table with the backup and ends with "books agree after the restore".
3. Change the Supabase settings in Vercel, redeploy, sign in, look at the last transactions and the Balance Sheet.
4. Enter what happened after the backup again. At most one day is missing.

People sign in with their old passwords.

## Practise

Restore into a spare project twice a year. A backup that has never been restored is only a hope. `npm run test:backup` does the same on the local test stack with invented data: it backs up, restores into a database made from `setup_all.sql`, compares journals, invoices, payments, stock and the audit trail, then signs in, posts a transaction and opens a stored file.

## Smaller accidents

| Problem | Do |
|---|---|
| Wrong transaction | Reverse it with a reason. Never repair it in the database |
| Wrong month closed | Accounting > Months > Reopen, with a reason |
| Someone left, or a phone was lost | User Management > the person > Deactivate. It takes effect at the next page. Drafts on that phone stay on that phone |
| Books check shows a difference | Post nothing more, take a backup, ask whoever maintains the code. The app cannot cause it by itself; something changed the database directly |
