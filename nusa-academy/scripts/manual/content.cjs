// The words of the user manuals, one per portal. Each section shows one or more
// screenshots (ids from shots.cjs) next to what the screen is for and how to use it.
// Keep it in step with the app: names in **bold** are the app's own labels.
// The Chinese manuals (content.zh.cjs) follow the same sections and pictures.
// B: the academy (brands.cjs).

module.exports = (B) => {
const SITE = B.site;
const N = B.stages.length === 5 ? 'five' : 'four';

const start = (who, home, shots = ['more']) => ({
  title: 'Getting started',
  shots,
  lead: `${who} Open **${SITE}** on your phone or computer and sign in with your email and password.`,
  steps: [
    'Forgot your password? Tap **Forgot password?** on the sign-in page and follow the link in the email.',
    'Put the app on your phone: in Chrome, open the menu (⋮) and choose **Install app** or **Add to Home screen**. On an iPhone, use Share → **Add to Home Screen** in Safari.',
    `**${home}** is your home page. The bar at the bottom of the phone takes you to the main pages; **More** opens the rest. On a computer, every page is listed on the left.`,
    'At the top: **?** replays the short guide of your home page, the **bell** shows your notifications, and the arrow signs you out.',
  ],
  tip: 'The first time you open your home page, a short guide shows what each part is for. Tap **?** any time to see it again.',
});

const account = (extra = []) => ({
  title: 'My account',
  shots: ['account'],
  lead: 'Open **More → Account** for your own details and how the app reaches you.',
  steps: [
    '**Profile**: your name, mobile number and language. Tap **Save profile**. To change your sign-in email, contact the academy.',
    '**App & phone notifications**: install the app and turn on notifications for this phone.',
    ...extra,
    'In **Notifications → Email & WhatsApp choices** you choose which messages also come by email or WhatsApp.',
  ],
});

const bell = {
  title: 'Notifications',
  shots: ['notifications'],
  lead: 'Everything the academy sends you arrives under the bell: booking answers, reminders, coach notes, new drills, payments and academy news.',
  steps: [
    'Tap **Open** to go straight to what the message is about, or **Mark read** / **Remove**.',
    '**Mark all as read** clears the red number on the bell.',
    '**Email & WhatsApp choices**: pick which messages also come by email or WhatsApp.',
  ],
};

const TICK = 'Tick **I have read and agree to the Terms & Conditions**. The box is required. Tap **Terms & Conditions** to read them first, or **Download PDF** to keep a copy.';
const LATE = 'Cancelling later than 24 hours before the lesson is a late cancellation. For a single lesson (paid per lesson, not from a package), 50% of the lesson price is charged, and the cancel box shows the amount before you confirm. For a package lesson, one credit is used instead.';

const terms = (who) => ({
  title: 'Terms & Conditions',
  shots: ['terms', 'account-terms'],
  lead: `The academy’s terms for booking lessons and buying packages, including the late cancellation charge. ${who} agree to them with a tick each time you book or buy.`,
  steps: [
    'Read them any time at **' + SITE + '/terms** (signed in), or tap the **Terms & Conditions** link next to the tick.',
    '**Download PDF** saves a copy to your phone.',
    '**My account → Privacy & consent** shows the version you last agreed to and when, with **Read** and **PDF** links.',
    'When the academy updates the terms, your next booking or purchase asks you to tick the new version. Lessons and packages you already have keep the version you agreed to.',
  ],
});

const VIDEO_APP = 'If your coach uses a video app such as CoachNow or Skillest, the menu has a tab with its name (under **More** on a phone). It opens your coach’s page in that app in a new tab; this app stays open. With more than one coach, the tab lists each coach’s link.';
const COACH_VIDEO_APP = 'If you use a video app such as CoachNow or Skillest, the menu has a tab to it (under **More** on a phone). Put your own profile link in **My account → Swing video app** and your students get a tab to your page.';

const calendar = '**Lessons in my calendar**: turn it on and each lesson you book is emailed as a calendar invitation, so it appears in Google Calendar (or any calendar) by itself. Moved lessons move and cancelled ones disappear. If nothing arrives, look in your Spam folder and mark the email as not spam.';

// ------------------------------------------------------------------ student
const student = {
  title: 'Student guide',
  intro:
    `Book lessons, follow your ${B.short} Journey, practise what your coach sets and pay for packages, all from your phone. This guide walks through every page of the student app.`,
  sections: [
    start('Your account is created when you sign up on the website (or the academy creates it for you).', 'My journey', ['home', 'more']),
    {
      title: 'My journey (home)',
      shots: ['home-full'],
      lead: `Your home page shows where you are on the ${B.short} Journey and what is coming up.`,
      steps: [
        `The ${N} stages, **${B.stages.join(', ')}**, show your stage. Your coach moves you up as your game grows.`,
        '**Upcoming lessons**, **Lesson credits left** and **Drills to practise** are counted live.',
        '**Upcoming lessons**: “Confirmed” is booked; “Awaiting approval” means the coach still has to accept the time.',
        '**Latest coaching feedback**: what your coach wrote after your last lesson and what to practise. **All notes** opens the full list.',
      ],
    },
    {
      title: 'Book a lesson',
      shots: ['book', 'book-time', 'book-confirm'],
      lead: 'Tap **Book** in the bottom bar. Four short steps, and the top of the page always shows what you picked so far.',
      steps: [
        '**Where?**: choose the location.',
        '**Which lesson?**: choose the lesson type, for example Private Lesson.',
        '**Choose a coach**: each coach shows the next free time.',
        'Pick a free time in the week. Use the arrows to see other weeks.',
        'Check the details and add a note for your coach if you like. The price is shown; if you hold a package for this lesson, one credit is used instead.',
        TICK + ' Then tap **Confirm booking**.',
      ],
      tip: 'Most times are confirmed straight away. Some coaches approve each booking: you then see “Awaiting approval” until they answer, and a notification when they do. The top of the page says how far ahead you can book.',
    },
    {
      title: 'My bookings',
      shots: ['bookings'],
      lead: 'All your lessons: upcoming at the top, history below.',
      steps: [
        '**Change time** moves a lesson to another free time with the same coach.',
        '**Cancel** asks for a reason. Up to 24 hours before the lesson this is free.',
        LATE + ' The fee then shows under **Packages → To pay**.',
        '**Add to my calendar** saves one lesson to your phone’s calendar.',
        '**History** keeps declined, cancelled and past lessons, with the reason.',
      ],
    },
    {
      title: 'Practice',
      shots: ['practice'],
      lead: 'Drills your coach assigns you, with how many repetitions and by when.',
      steps: [
        'Open **How to do the drill** for the steps (and a video, if the coach added one).',
        '**Log practice** after each session: date, repetitions, minutes, success % and how it went. Your coach sees it.',
        'When you are done with a drill, tick **I’ve finished this drill — send it to my coach for review**.',
      ],
    },
    {
      title: 'Progress & videos',
      shots: ['progress'],
      lead: 'Open **More → Progress & videos** for your whole coaching record.',
      steps: [
        `**Journey**: your ${B.short} stage and milestones. A tick means the milestone is reached.`,
        '**Lesson notes**: objectives, what the coach saw, technical feedback, what to practise and your progress, lesson by lesson.',
        '**Assessments**: your scores per skill, strengths, what to work on and your goals.',
        '**Videos**: swing videos from your lessons, to watch on your phone.',
        VIDEO_APP,
      ],
    },
    {
      title: 'Packages & payments',
      shots: ['packages', 'buy', 'buy-terms'],
      lead: 'A package gives you lesson credits at a better price. Each lesson you attend uses one credit.',
      steps: [
        'Tap **Buy a package** and choose one. It shows the price, the number of lessons, how long it is valid and which lessons it covers.',
        'Tap **Buy**, then ' + TICK.charAt(0).toLowerCase() + TICK.slice(1) + ' Tap **Continue**.',
        'Pay as shown (for example bank transfer or DuitNow to the account in the instructions), then tap **Pay**, enter the reference and upload a photo of your receipt.',
        'The academy checks the money arrived. Your credits are added then, and you get a notification. Until then it shows “Waiting for verification”.',
        '**To pay** lists what is still open, for example a lesson booked without a package or a late cancellation fee. **Payments & receipts** keeps your receipts.',
        '**Credit history** under a package shows every credit used or added.',
      ],
    },
    {
      title: 'Golf profile',
      shots: ['profile'],
      lead: 'Open **More → Golf profile** to tell your coach about your game.',
      steps: [
        'Experience, handicap, home range, golf goals and how you learn best.',
        '**Health notes for the coach**: anything your coach should know to coach you safely.',
        'Saving updates the academy record straight away.',
      ],
    },
    terms('You'),
    account([calendar]),
    bell,
  ],
};

// ------------------------------------------------------------------ parent
const parent = {
  title: 'Parent & guardian guide',
  intro:
    'Register your juniors, book their lessons, follow their progress and pay for packages from one account. Your juniors do not need their own login.',
  sections: [
    start('Create your account on the website: choose **Parent / Guardian** when you sign up.', 'My family'),
    {
      title: 'My family (home)',
      shots: ['home'],
      lead: `Each junior linked to your account has a card with their ${B.short} stage and next lesson.`,
      steps: [
        '**Progress** and **Practice** on the card open that child’s record.',
        'Only juniors linked to your account are visible to you.',
      ],
    },
    {
      title: 'Add a junior',
      shots: ['register'],
      lead: 'Tap **Add a junior** on your home page.',
      steps: [
        'Fill in their first and last name, date of birth and your relationship (gender is optional).',
        'Tick the **guardian consent** (required by PDPA 2010). Video consent is optional: it lets coaches record swing videos of your child, and you can withdraw it later.',
        'Tap **Register junior**. The junior appears on your home page straight away.',
      ],
    },
    {
      title: 'Book a lesson',
      shots: ['book', 'book-confirm'],
      lead: 'Tap **Book** in the bottom bar. With more than one junior, first choose **who the lesson is for**.',
      steps: [
        '**Where?** → **Which lesson?** → **Choose a coach** → pick a free time.',
        'Check the details. One package credit is used if your child holds a package for this lesson.',
        TICK + ' You agree on behalf of your child. Then tap **Confirm booking**.',
      ],
      tip: 'Some coaches approve each booking: you see “Awaiting approval” until they answer, and a notification when they do.',
    },
    {
      title: 'Bookings',
      shots: ['bookings'],
      lead: 'Every lesson in your family: upcoming at the top, history below.',
      steps: [
        '**Change time** or **Cancel** up to 24 hours before the lesson, free of charge.',
        LATE + ' The fee then shows under **Packages → To pay**.',
        '**History** shows declined, cancelled and past lessons with the reason.',
      ],
    },
    {
      title: 'Progress',
      shots: ['progress'],
      lead: 'Your child’s coaching record. With several juniors, pick the child at the top.',
      steps: [
        `**Journey**: their ${B.short} stage and milestones.`,
        '**Lesson notes**, **Assessments** and **Videos** from their coach.',
        VIDEO_APP,
      ],
    },
    {
      title: 'Practice',
      shots: ['practice'],
      lead: 'Open **More → Practice**: the drills the coach set for your child.',
      steps: [
        'Log each practice (date, repetitions, minutes, how it went) so the coach sees the work between lessons.',
        'Tick that the drill is finished to send it to the coach for review.',
      ],
    },
    {
      title: 'Packages & payments',
      shots: ['packages', 'buy', 'buy-terms'],
      lead: 'Open **More → Packages**. Packages are bought per child.',
      steps: [
        'Tap **Buy a package**, choose the child, then the package.',
        'Tap **Buy**, then ' + TICK.charAt(0).toLowerCase() + TICK.slice(1) + ' Tap **Continue**.',
        'Pay as the instructions show, then tap **Pay**, add the reference and upload a photo of the receipt.',
        'It shows “Waiting for verification” until the academy checks the money arrived; the credits are then added and you get a notification.',
        '**To pay** lists what is still open, including late cancellation fees. **Payments & receipts** keeps your receipts.',
      ],
    },
    {
      title: 'Golf profiles',
      shots: ['profile'],
      lead: 'Open **More → Golf profile** to keep each junior’s details up to date for their coach: experience, handicap, home range, goals, how they learn best and health notes.',
      steps: [],
    },
    terms('You (as the parent or guardian)'),
    account([calendar]),
    bell,
  ],
};

// ------------------------------------------------------------------ coach
const coach = {
  title: 'Coach guide',
  intro:
    'Your day, your bookings and your students’ coaching records in one place: accept lessons, write notes, set drills, mark attendance and see your earnings.',
  sections: [
    start('The academy invites you by email: open the link and choose your password.', 'Today'),
    {
      title: 'Today (home)',
      shots: ['home'],
      lead: 'What your coaching day looks like.',
      steps: [
        '**Lessons today**, **Next 7 days** and **Assigned students** are counted live.',
        '**Today’s schedule**: each lesson, where it is and who is booked.',
        '**My students**: students the academy assigned to you.',
      ],
    },
    {
      title: 'Bookings',
      shots: ['bookings'],
      lead: 'Lesson requests waiting for you, and everything booked in the next 60 days.',
      steps: [
        '**Requests**: tap **Approve** to confirm the lesson, or **Decline** with a reason the student will see.',
        '**Upcoming lessons**: every confirmed lesson with you.',
        '**Google Calendar** connects your calendar (see My account). **My availability** sets your teaching hours.',
      ],
      tip: 'Whether your lessons are confirmed straight away or need your approval is set by the academy for you, the location and the programme.',
    },
    {
      title: 'Students and their coaching record',
      shots: ['students', 'student', 'student-drills'],
      lead: 'Tap **Students** and open a student. Everything you record here is saved to the academy database.',
      steps: [
        `**${B.short} stage**: choose the stage and tap **Set**. Moving up notifies the student.`,
        '**Lesson notes**: tap **Write lesson notes** after a lesson: objectives, what you saw, technical feedback, practice and progress. Share it with the student, or keep it as a draft. **Coach-only notes** are never shown to the student or parents.',
        '**Assessments**: **New assessment** with scores per skill, strengths, weaknesses and goals.',
        '**Milestones**: **Add a milestone** with a target date; tick it when reached (the student is told).',
        '**Drills**: **Assign a drill** from the library with instructions, repetitions and a due date. You see each practice the student logs and can review it.',
        '**Videos**: **Upload a swing video** (only for students with video consent). Videos play in the app only.',
        COACH_VIDEO_APP,
      ],
    },
    {
      title: 'Attendance',
      shots: ['attendance'],
      lead: 'After each lesson, mark every golfer.',
      steps: [
        '**Present** and **Late** use one package credit. **No-show** uses one only if the academy charges no-shows. **Excused** never does.',
        'Add a note if needed. You can correct a mark until your pay for that lesson is approved.',
        'Lessons from the last 7 days appear here once they start.',
      ],
    },
    {
      title: 'Availability',
      shots: ['availability'],
      lead: 'Open **More → Availability**: the weekly hours students can book you, per location.',
      steps: [
        'Tick the days you teach and set the times. **+ Add second block** for a split day (for example a lunch break).',
        'Tap **Save availability**. Students can only book inside these times, the location’s opening hours and the academy’s booking notice.',
        '**Time off**: add leave, tournaments or appointments. No one can book you then.',
      ],
    },
    {
      title: 'Earnings',
      shots: ['earnings'],
      lead: 'Open **More → Earnings**: your pay, worked out from attended lessons and your pay rules.',
      steps: [
        'Use the arrows to change month. Each lesson shows what it pays.',
        '**Statements**: the academy builds and approves a statement each month, then marks it paid.',
        '**My pay rules** are set by the academy. Ask them if something looks wrong.',
      ],
    },
    {
      title: 'Drill library',
      shots: ['drills'],
      lead: 'Open **More → Drill library**: the academy’s drills plus your own.',
      steps: [
        'Filter by category (full swing, driving, putting…).',
        `**Add drill** to save your own: steps, difficulty, repetitions, minutes, ${B.short} stage and an optional video link.`,
        'Assign drills from a student’s **Drills** tab.',
      ],
    },
    account([
      '**Google Calendar**: turn it on and every lesson booked with you arrives as a calendar invitation, so it sits in your calendar by itself. If invitations do not arrive, look in Spam and mark them as not spam.',
      '**No double booking**: paste your own calendar’s secret address, and times you are busy there can no longer be booked in the app.',
      '**Swing video app**: your own profile link in CoachNow, Skillest or a similar app (full https:// link) and its name, then **Save link**. Your students and their parents get a menu tab to it. Leave it empty to use the academy’s link.',
    ]),
  ],
};

// ------------------------------------------------------------------ staff (manager and super admin)
const staffSections = (role) => {
  const admin = role === 'admin';
  const list = [
    {
      title: 'Overview (home)',
      shots: ['home'],
      lead: 'Live figures from the academy database.',
      steps: [
        'Students (and how many are new in 30 days), active coaches, locations, programmes and user accounts.',
        ...(admin ? ['**Academy setup**: a checklist of what is needed before bookings open. Tap a line to go there.'] : ['**Your permissions**: what the Super Admin lets you do. Pages you have no permission for are hidden.']),
        '**By location**: coaches, students and programmes per location.',
      ],
    },
    {
      title: 'Schedule',
      shots: ['schedule'],
      lead: 'Every lesson by day or week. Filter by location and coach, then tap **Show**.',
      steps: [
        '**Day** / **Week** and the arrows move through the calendar; **Today** jumps back.',
        '**Move** gives a lesson a new date and time; **Cancel** asks for a reason. The student is told.',
        '**Requests (n)** opens the lessons waiting for approval.',
      ],
    },
    {
      title: 'Booking requests',
      shots: ['requests'],
      lead: 'Requests for coaches and programmes that need approval.',
      steps: ['**Approve** creates the lesson. **Decline** asks for a reason, which the student sees.'],
    },
    {
      title: 'New booking (phone call or counter)',
      shots: ['book'],
      lead: 'Tap **New booking** on the Schedule to book for a student.',
      steps: [
        'Choose the student, location, coach and programme, then the date and start time. Leave **Length** empty for the programme’s length.',
        'Tap **Book lesson**. Staff bookings are confirmed at once and may be outside the coach’s published hours; opening hours, closures, time off, capacity and double-booking are still checked.',
      ],
    },
    {
      title: 'Students',
      shots: ['students', 'student'],
      lead: 'Every golfer: adults and juniors, with or without their own login.',
      steps: [
        'Search by name or email, or filter by status, age and location.',
        '**Add student** for walk-ins and golfers without an app login. People who sign up, and juniors registered by a parent, appear by themselves.',
        'Open a student for their profile, **Parents & guardians**, **Coaches**, consent records and status. **Coaching record** opens their notes, assessments, milestones, drills and videos.',
        'Archive a student to hide them from lists (history is kept). For a PDPA erasure request, archive first, then choose **Erase data**.',
      ],
    },
    {
      title: 'A student’s packages & payments',
      shots: ['student-packages'],
      lead: 'From a student, open **Packages & payments**.',
      steps: [
        '**Sell a package** at the counter: choose it, change the price if needed (with a note), and start it now or when paid.',
        '**Record a payment** for a package or a lesson paid per lesson (cash, transfer…).',
        '**Adjust credits** (+2 or −1, with a reason) and **Extend expiry**. Every change is kept in the **Credit history**.',
        'Refunds and cancelled sales are recorded here too.',
        '**Late cancellation fees**: a single lesson cancelled late shows **Late cancellation fee (50%)** and is paid like a lesson. **Waive fee** (with a reason) cancels it, as long as nothing has been paid towards it yet. The student is told.',
      ],
    },
    {
      title: 'Payments',
      shots: ['payments', 'payment'],
      lead: 'Receipts sent by students and parents wait under **To check**.',
      steps: [
        'Open a payment, compare the receipt and reference with your bank, then tap **Verify — money received**: the credits are added and the payer gets a receipt. Or tap **Not accepted** with a reason; the payer sees it and can send it again.',
        '**Checked** lists payments already verified or rejected.',
      ],
    },
    {
      title: 'Payment methods',
      shots: ['methods'],
      lead: 'Tap **Payment methods** on the Payments page: what payers see when they pay.',
      steps: [
        'Put the bank account and DuitNow details in **Instructions for payers**.',
        'Choose whether a reference and a receipt upload are needed, and turn methods on or off.',
      ],
    },
    {
      title: 'Attendance',
      shots: ['attendance'],
      lead: 'Lessons to mark, for any day and coach.',
      steps: [
        '**Present** and **Late** use one credit; **No-show** only if the academy charges no-shows; **Excused** never does.',
        'Marks can be corrected until the coach’s pay for that lesson is approved.',
      ],
    },
    {
      title: 'Lesson packages',
      shots: ['packages'],
      lead: 'The packages students can buy.',
      steps: [
        '**Add package**: name, price, number of lessons, how many days it is valid and who it is for. Then choose which lessons and locations it covers.',
        'Price and lessons are copied into each sale, so changing a package never changes what was already sold.',
        '**Expire due packages** tidies every balance now (it also runs by itself when lessons are marked).',
      ],
    },
    {
      title: 'Coach pay',
      shots: ['coach-pay'],
      lead: 'Earnings are worked out from each attended lesson and the pay rules.',
      steps: [
        '**Pay rules**: per lesson, hourly, percentage, group per session or per student, by coach, programme, location and dates.',
        '**Without a pay rule** counts lessons no rule matches: add a rule, then recalculate.',
        '**Build statement** for a coach and month, check it (**Recalculate** after changes), **Approve** it, then **Mark paid**. The coach sees it in Earnings.',
      ],
    },
    {
      title: 'Coaches',
      shots: ['coaches'],
      lead: 'Coach profiles, where each coach teaches and how many students they look after.',
      steps: [
        '**Invite a coach** by email. Open a coach for their profile, locations, whether their bookings are automatic or need approval, and their availability.',
        '**Swing video app**: on the coach’s page you can set their own CoachNow or Skillest profile link (coaches can also set it themselves in My account). Their students get a tab to it; coaches without one use the academy’s link from Settings.',
      ],
    },
    {
      title: 'Drill library',
      shots: ['drills'],
      lead: 'Drills every coach can assign. **Add drill** to grow the academy library; coaches’ own drills are listed below it.',
      steps: [],
    },
    {
      title: 'Reports',
      shots: ['reports'],
      lead: 'Choose a period (or **This month**, **Last month**, **Last 90 days**, **This year**) and a location, then **Show**.',
      steps: [
        'Lessons delivered, attendance, new students, money received and packages sold, with weekly charts.',
        `Breakdowns by coach, location and programme, and students by ${B.short} stage.`,
        '**Export (CSV)** opens in Excel or Google Sheets.',
      ],
    },
    {
      title: 'Messages',
      shots: ['messages'],
      lead: 'Send an announcement and see how email, WhatsApp and phone delivery is doing.',
      steps: [
        'Write a title and message, choose who it goes to (everyone, students, parents, coaches or staff) and optionally a location and a link to a page in the app.',
        'Tick the box to also send it by email, WhatsApp and phone notification to people who allow it.',
        '**Sent announcements** and the delivery list show what went out and what failed.',
      ],
    },
    {
      title: 'Locations',
      shots: ['locations'],
      lead: 'Where lessons happen.',
      steps: ['**Add location**, then set its address, opening hours, closures (holidays), facilities and how many lessons can run at once.'],
    },
  ];
  if (admin) {
    list.push(
      {
        title: 'Programmes & pricing',
        shots: ['programmes'],
        lead: 'What the academy teaches: lesson length, group size and the price at each location.',
        steps: ['**Add programme**, then choose the locations where it runs and their prices.'],
      },
      {
        title: 'Users & roles',
        shots: ['users'],
        lead: 'Everyone with an account. Roles decide which portal and data a person can reach.',
        steps: [
          '**Invite user** sends an email invitation for a manager, coach or other staff.',
          'Open a person to grant or remove roles, resend an invitation or suspend the account.',
          '**Owner** is for the academy’s owner: the same portal and every power in it, including managers and permissions, but an Owner cannot grant or remove the Super Admin or Owner role, or change a Super Admin’s account. Only a Super Admin makes someone Owner, and after that nobody, not even a Super Admin, can change or suspend the Owner’s account in the app.',
        ],
      },
      {
        title: 'Role permissions',
        shots: ['access'],
        lead: 'Decide what managers (and other roles) may do. Changes apply at once; the database enforces them on every request.',
        steps: ['Students, parents and coaches always see only their own records. Giving finance or audit permissions to coaches is not recommended.'],
      },
      {
        title: 'Settings',
        shots: ['settings'],
        lead: 'Academy-wide rules: the academy name, booking notice and how far ahead people can book, cancellation and no-show rules, the privacy notice version and data clean-up. Every change is recorded in the audit log.',
        steps: [
          '**Swing videos → video app**: to give coaches, students and parents a menu tab for an outside video app (for example CoachNow), enter its name and its full https:// link and tap **Save**. A coach’s own profile link (on the coach’s page) is used instead for their students. Empty the link to remove the tab. Videos uploaded in this app are not affected.',
        ],
      },
      {
        title: 'Terms & Conditions',
        shots: ['terms'],
        lead: 'Open **More → Terms & Conditions**: what students and parents agree to with a tick when they book a lesson or buy a package.',
        steps: [
          '**Fee and notice**: the late cancellation fee for a single lesson (50% to start), the cancellation and reschedule notice in hours, and whether package lessons use a credit. The terms quote these numbers, so a change here shows in the text at once. Tap **Save**.',
          '**Terms text**: edit the wording. “## ” starts a heading and “- ” a bullet point; words in braces such as {late_fee_percent} are filled in from the settings.',
          'Tap **Preview** to read it as students will, then **Publish as version N**. Everyone ticks the new version at their next booking or purchase; earlier agreements keep their version. **Discard changes** goes back to the published text.',
          '**Versions**: who published each version, when, its PDF and how many people agreed to it.',
        ],
        tip: 'The starting text is a template. Check it with the academy (and a lawyer if needed) before relying on it.',
      },
      {
        title: 'Audit log',
        shots: ['audit'],
        lead: 'Every change to roles, money, bookings and settings: who, what and when. Read-only. Filter by record type.',
        steps: [],
      },
    );
  }
  return list;
};

const manager = {
  title: 'Manager guide',
  intro:
    'Run the academy day to day: the schedule, students, payments, attendance, packages, coach pay, reports and messages. The Super Admin decides which of these pages you can open.',
  sections: [start('The academy invites you by email: open the link and choose your password.', 'Overview'), ...staffSections('manager'), account()],
};

const admin = {
  title: 'Super Admin guide',
  intro:
    'Everything a manager does, plus the academy’s set-up: programmes and prices, users and roles, permissions, settings and the audit log. The academy’s Owner uses this guide too.',
  sections: [start('Sign in with the Super Admin account.', 'Overview'), ...staffSections('admin'), account()],
};

return { MANUALS: { student, parent, coach, manager, admin }, SITE };
};
