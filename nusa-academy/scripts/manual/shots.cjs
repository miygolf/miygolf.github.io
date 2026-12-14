// Which screens each manual shows. `id` names the picture used in content.cjs.
// path: a page, or a function finding one (e.g. a student's own record).
const firstLink = (sel) => async (page) => {
  await page.goto(`${process.env.BASE_URL || 'http://localhost:3000'}${sel.from}`, { waitUntil: 'networkidle' });
  return new URL(await page.locator(sel.link).first().getAttribute('href'), 'http://x').pathname;
};
const openMore = async (page) => {
  await page.click('nav[aria-label=Main] [data-tour=more]');
  await page.waitForTimeout(400);
};

/** The booking steps: place, lesson, coach, then the week's free times (and, with `confirm`, the first time). */
const bookTo = (who, confirm) => async (page) => {
  if (who) await page.click(`main a:has-text("${who}")`);
  await page.click('main a:has-text("NUSA Range")');
  await page.click('main a:has-text("Private Lesson")');
  await page.click('main a:has-text("Aiman Rashid")');
  await page.waitForLoadState('networkidle');
  if (confirm) {
    await page.locator('main a[href*="at="]').first().click();
    await page.waitForLoadState('networkidle');
  }
};

const staff = (base) => [
  { id: 'home', path: base, viewport: true },
  { id: 'more', path: base, viewport: true, before: openMore },
  { id: 'schedule', path: `${base}/schedule` },
  { id: 'requests', path: `${base}/schedule/requests` },
  { id: 'book', path: `${base}/schedule/new` },
  { id: 'students', path: `${base}/students` },
  { id: 'student', path: firstLink({ from: `${base}/students`, link: 'main a[href*="/students/"]:has-text("Sara")' }) },
  { id: 'student-packages', path: async (p) => `${await firstLink({ from: `${base}/students`, link: 'main a[href*="/students/"]:has-text("Sara")' })(p)}/packages` },
  { id: 'payments', path: `${base}/payments` },
  { id: 'payment', path: firstLink({ from: `${base}/payments`, link: 'main a[href*="/payments/"]:not([href$="/methods"])' }) },
  { id: 'methods', path: `${base}/payments/methods` },
  { id: 'attendance', path: `${base}/attendance` },
  { id: 'packages', path: `${base}/packages` },
  { id: 'coach-pay', path: `${base}/coach-pay` },
  { id: 'coaches', path: `${base}/coaches` },
  { id: 'drills', path: `${base}/drills` },
  { id: 'reports', path: `${base}/reports` },
  { id: 'messages', path: `${base}/messages` },
  { id: 'locations', path: `${base}/locations` },
  { id: 'programmes', path: `${base}/programmes` },
  { id: 'users', path: `${base}/users` },
  { id: 'settings', path: `${base}/settings` },
  { id: 'audit', path: `${base}/audit` },
  { id: 'account', path: '/account' },
];

exports.SHOTS = {
  student: {
    email: 'sara.lim@example.com',
    shots: [
      { id: 'home', path: '/student', viewport: true },
      { id: 'home-full', path: '/student' },
      { id: 'more', path: '/student', viewport: true, before: openMore },
      { id: 'book', path: '/student/book' },
      { id: 'book-time', path: '/student/book', before: bookTo(null, false) },
      { id: 'book-confirm', path: '/student/book', before: bookTo(null, true) },
      { id: 'bookings', path: '/student/bookings' },
      { id: 'practice', path: '/student/practice' },
      { id: 'progress', path: '/student/progress' },
      { id: 'packages', path: '/student/packages' },
      { id: 'buy', path: '/student/packages/buy' },
      { id: 'profile', path: '/student/profile' },
      { id: 'account', path: '/account' },
      { id: 'notifications', path: '/notifications' },
    ],
  },
  parent: {
    email: 'nurul.huda@example.com',
    shots: [
      { id: 'home', path: '/parent', viewport: true },
      { id: 'more', path: '/parent', viewport: true, before: openMore },
      { id: 'register', path: '/parent/register-junior' },
      { id: 'book', path: '/parent/book' },
      { id: 'book-confirm', path: '/parent/book', before: bookTo(null, true) },
      { id: 'buy', path: '/parent/packages/buy' },
      { id: 'notifications', path: '/notifications' },
      { id: 'bookings', path: '/parent/bookings' },
      { id: 'progress', path: '/parent/progress' },
      { id: 'practice', path: '/parent/practice' },
      { id: 'packages', path: '/parent/packages' },
      { id: 'profile', path: '/parent/profile' },
      { id: 'account', path: '/account' },
    ],
  },
  coach: {
    email: 'aiman@example.com',
    shots: [
      { id: 'home', path: '/coach', viewport: true },
      { id: 'more', path: '/coach', viewport: true, before: openMore },
      { id: 'bookings', path: '/coach/bookings' },
      { id: 'students', path: '/coach/students' },
      { id: 'student', path: firstLink({ from: '/coach/students', link: 'main a[href*="/coach/students/"]:has-text("Sara")' }) },
      { id: 'student-drills', path: async (p) => `${await firstLink({ from: '/coach/students', link: 'main a[href*="/coach/students/"]:has-text("Sara")' })(p)}?tab=drills` },
      { id: 'attendance', path: '/coach/attendance' },
      { id: 'availability', path: '/coach/availability' },
      { id: 'earnings', path: '/coach/earnings' },
      { id: 'drills', path: '/coach/drills' },
      { id: 'account', path: '/account' },
    ],
  },
  manager: { email: 'mira@example.com', shots: staff('/manager').filter((s) => !['users', 'settings', 'audit', 'programmes'].includes(s.id)) },
  admin: {
    email: 'ain@example.com',
    shots: [...staff('/admin'), { id: 'access', path: '/admin/access' }],
  },
};
