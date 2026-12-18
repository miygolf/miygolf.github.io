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
- [ ] Storage: the migrations create the private buckets `swing-media` (500 MB per file), `drill-media` (200 MB) and `avatars` (2 MB). Supabase also has a **project-wide upload limit** (Storage settings; the free plan caps files at 50 MB). Raise it to 500 MB (paid plan) or lower the bucket limit and `VIDEO_MAX_BYTES` in `src/lib/lessons/media.ts` to match, otherwise large swing videos are refused with "The upload was refused"
- [ ] Storage: all three buckets are NOT public; upload a swing photo as the coach, publish the lesson, and confirm the student can see it but another student cannot
- [ ] Optional: schedule a clean-up of storage objects with no matching `lesson_media` row / `drills.video_path` (abandoned uploads)
- [ ] Drills: create a drill with a demo video, assign it to a test student, and confirm only that student (not another) can watch the video and that completing it notifies the coach
