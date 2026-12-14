// Coach calendar feed end-to-end test: a coach makes a private calendar link,
// the feed serves their confirmed lessons as iCalendar (first name + initial
// only), a new link or "Turn off" kills the old one, students get no card.
// Needs: the database state left by tests/e2e/phase3.e2e.cjs (its users and
// bookings), the app on http://localhost:3000, and Playwright.
// Run: node tests/e2e/calendar-feed.e2e.cjs
const { chromium, devices } = require('playwright');
const { execSync } = require('child_process');
const psql = (sql) => execSync(`PGPASSWORD=postgres psql -h 127.0.0.1 -p 54322 -U postgres -d postgres -tAc "${sql.replace(/"/g, '\\"')}"`).toString().trim();
const BASE='http://localhost:3000', SH=process.env.SHOTS_DIR || require('os').tmpdir();
const ok=(n,c,x='')=>{console.log(`${c?'PASS':'FAIL'} ${n}${x?' ('+x+')':''}`); if(!c) process.exitCode=1;};
const get=async(u)=>{const r=await fetch(u.replace(/^https?:\/\/[^/]+/,BASE));return {status:r.status,type:r.headers.get('content-type'),body:await r.text()};};
(async()=>{
 psql('delete from coach_calendar_feeds'); // start clean, so the test can run again
 // a confirmed upcoming lesson for Aiman Coach with Sara (staff booking at his next free time)
 psql(`begin; select set_config('request.jwt.claims', json_build_object('sub',(select id from profiles where email='p3owner@nusa.test'),'role','authenticated')::text, true);
   set local role authenticated;
   select public.staff_book((select id from students where first_name='Sara'), (select id from coaches where display_name='Aiman Coach'),
     '5eed0000-0000-0000-0000-000000000001', '5eed1000-0000-0000-0000-000000000001',
     (select starts_at from public.get_available_slots((select id from coaches where display_name='Aiman Coach'), '5eed0000-0000-0000-0000-000000000001',
        '5eed1000-0000-0000-0000-000000000001', current_date + 3, current_date + 20) offset 3 limit 1));
   commit;`);
 const expected = psql(`select count(distinct s.id) from lesson_sessions s join bookings b on b.session_id=s.id and b.status in ('confirmed','completed','no_show')
   join coaches c on c.id=s.coach_id where c.display_name='Aiman Coach' and s.status<>'cancelled' and s.starts_at >= now()-interval '30 days'`);
 ok('Aiman has lessons to show', +expected>0, expected);
 const b=await chromium.launch();
 const login=async(email)=>{psql(`insert into guided_tours_seen (profile_id, tour) select p.id, t from profiles p, unnest(array['student','parent','coach','manager','admin']) t where lower(p.email) = lower('${email}') on conflict do nothing`);const ctx=await b.newContext(devices['Pixel 7']);await ctx.grantPermissions(['clipboard-read','clipboard-write'],{origin:BASE});const p=await ctx.newPage();
  await p.goto(BASE+'/login');await p.fill('input[name=email]',email);await p.fill('input[name=password]','Test-pass-2026');
  await Promise.all([p.waitForURL(u=>!u.pathname.startsWith('/login')),p.click('button[type=submit]')]);return p;};
 const c=await login('p3coacha@nusa.test');
 await c.goto(BASE+'/coach/bookings',{waitUntil:'networkidle'});
 await c.click('a:has-text("Google Calendar")'); await c.waitForURL(/account/); await c.waitForLoadState('networkidle');
 ok('bookings page leads to the calendar card', await c.locator('#calendar').count()===1);
 await c.click('button:has-text("Create my calendar link")');
 await c.locator('[data-testid=calendar-feed-url]').waitFor();
 const url1=await c.inputValue('[data-testid=calendar-feed-url]');
 ok('link made', /\/api\/calendar\/feed\/[0-9a-f]{64}\.ics$/.test(url1), url1.replace(/[0-9a-f]{64}/,'<secret>'));
 const g=await c.getAttribute('a:has-text("Add to Google Calendar")','href');
 ok('Google button pre-fills webcal link', g.startsWith('https://calendar.google.com/calendar/r?cid=webcal%3A%2F%2F'));
 await c.click('button:has-text("Copy")'); ok('copy works', (await c.evaluate(()=>navigator.clipboard.readText()))===url1);
 await c.screenshot({path:SH+'/feed-new.png',fullPage:false});
 const secret=url1.match(/[0-9a-f]{64}/)[0];
 ok('secret not stored in DB', psql(`select count(*) from coach_calendar_feeds where token_hash='${secret}'`)==='0');
 let f=await get(url1);
 ok('feed served as calendar', f.status===200 && /text\/calendar/.test(f.type), f.status+' '+f.type);
 const ev=(f.body.match(/BEGIN:VEVENT/g)||[]).length;
 ok('feed lists the coach\'s lessons', ev===+expected, `${ev} events`);
 ok('lines end with CRLF and are folded', f.body.split('\r\n').every(l=>Buffer.byteLength(l)<=75) && !/[^\r]\n/.test(f.body));
 ok('calendar name set', /X-WR-CALNAME:NUSA lessons · Aiman Coach/.test(f.body));
 ok('students as first name + initial only', /SUMMARY:.* · Sara S\./.test(f.body) && !/Student\b(?!s)/.test(f.body.replace(/SUMMARY:[^\r]*/g,'')) , (f.body.match(/SUMMARY:[^\r]*/g)||[]).slice(0,2).join(' / '));
 ok('no surname in feed', !/Sara Student/.test(f.body));
 ok('bad link 404', (await get(BASE+'/api/calendar/feed/'+'0'.repeat(64)+'.ics')).status===404 && (await get(BASE+'/api/calendar/feed/xyz')).status===404);
 // status after a read
 await c.goto(BASE+'/account',{waitUntil:'networkidle'});
 ok('card shows link is on and was read', /Last read by your calendar/.test(await c.locator('[data-testid=calendar-feed-on]').textContent()));
 // make a new link
 await c.click('button:has-text("Make a new link")'); await c.locator('dialog[open] button[type=submit]').click();
 await c.locator('[data-testid=calendar-feed-url]').waitFor();
 const url2=await c.inputValue('[data-testid=calendar-feed-url]');
 ok('new link differs', url2!==url1);
 ok('old link stops working', (await get(url1)).status===404);
 ok('new link works', (await get(url2)).status===200);
 // turn off
 await c.goto(BASE+'/account',{waitUntil:'networkidle'});
 await c.click('button:has-text("Turn off")'); await c.locator('dialog[open] button[type=submit]').click();
 await c.waitForLoadState('networkidle'); await c.locator('button:has-text("Create my calendar link")').waitFor();
 ok('turned off link stops working', (await get(url2)).status===404);
 // other roles
 const s=await login('p3student@nusa.test'); await s.goto(BASE+'/account',{waitUntil:'networkidle'});
 ok('students have no calendar card', await s.locator('#calendar').count()===0);
 // a coach with no lessons gets a valid empty calendar
 const cb=await login('p3coachb@nusa.test'); await cb.goto(BASE+'/account',{waitUntil:'networkidle'});
 await cb.click('button:has-text("Create my calendar link")'); await cb.locator('[data-testid=calendar-feed-url]').waitFor();
 const ub=await cb.inputValue('[data-testid=calendar-feed-url]'); const fb=await get(ub);
 ok('coach B feed is a valid calendar', fb.status===200 && /BEGIN:VCALENDAR/.test(fb.body) && /END:VCALENDAR\r\n$/.test(fb.body));
 await b.close();
})().catch(e=>{console.error(e);process.exit(1)});
