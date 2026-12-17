# Deployment checklist

- [ ] Supabase project created in Singapore; all migrations applied in order
- [ ] Auth: Site URL and Redirect URLs set; email templates from `supabase/templates/README.md`; email confirmation ON
- [ ] Custom SMTP configured (Supabase default mail is rate limited and goes to spam)
- [ ] Vercel project: root directory `coach-portal`, env vars from `.env.example` (`SUPABASE_SECRET_KEY` as a server-side variable only)
- [ ] `NEXT_PUBLIC_SUPABASE_URL` is the bare origin (no `/rest/v1/`)
- [ ] Coach account created with `app_private.promote_to_coach(...)`
- [ ] Register a test student, approve it from the coach dashboard, sign in as that student
- [ ] Confirm a pending/suspended student cannot open `/app/*`
- [ ] `npm run typecheck && npm run lint && npm test && npm run test:db` pass
- [ ] Never commit `.env*` files
