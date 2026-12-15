import { BRAND } from "@/lib/brand";
/**
 * Guided tour content per portal home page. `targets` are CSS selectors tried
 * in order; the first one visible on this screen is highlighted (the phone
 * bottom bar or the desktop sidebar). No target: a centred card.
 */
export type TourKey = "student" | "parent" | "coach" | "manager" | "admin";
export type TourStep = { targets?: string[]; title: string; body: string };

export const TOUR_KEYS: readonly TourKey[] = ["student", "parent", "coach", "manager", "admin"];
export const isTourKey = (v: unknown): v is TourKey => typeof v === "string" && (TOUR_KEYS as readonly string[]).includes(v);

const nav = (href: string) => `[data-tour="nav:${href}"]`;
const common = (morePages: string): TourStep[] => [
  { targets: ['[data-tour="more"]'], title: "More pages", body: morePages },
  { targets: ['[data-tour="bell"]'], title: "Notifications", body: "Booking confirmations, lesson reminders and messages from the academy arrive here." },
  { targets: ['[data-tour="help"]'], title: "Need this again?", body: "Tap ? at any time to replay this guide." },
];

/**
 * `morePages`: names of this person's pages outside the phone bottom bar, for
 * the staff portals, where they depend on the permissions held.
 */
export function tourSteps(tour: TourKey, academy: string, firstName: string, morePages: string[] = []): TourStep[] {
  const hi = firstName ? `Welcome to ${academy}, ${firstName}` : `Welcome to ${academy}`;
  const intro: TourStep = { title: hi, body: "Here is a quick tour of what each part of the app is for. It takes under a minute." };

  if (tour === "student")
    return [
      intro,
      {
        targets: ['[data-tour="journey"]'],
        title: `Your ${BRAND.journey}`,
        body: "Four stages: Nurture, Understand, Strengthen, Achieve. Your coach moves you on as your game grows. Progress & videos holds your notes, assessments and swing videos.",
      },
      { targets: ['[data-tour="stats"]'], title: "At a glance", body: "Lessons coming up, lesson credits left in your packages, and drills your coach wants you to practise." },
      { targets: ['[data-tour="upcoming"]'], title: "Upcoming lessons", body: "Your next lessons. “Awaiting approval” means the coach still has to accept that time." },
      { targets: ['[data-tour="feedback"]'], title: "Coach feedback", body: "After each lesson, your coach’s notes and what to practise appear here." },
      { targets: [nav("/student/book")], title: "Book a lesson", body: "Choose the place, the lesson, your coach and a free time. Most times are confirmed straight away." },
      { targets: [nav("/student/bookings")], title: "My bookings", body: "All your lessons. Move or cancel up to 24 hours before, and add them to your phone’s calendar." },
      { targets: [nav("/student/practice")], title: "Practice", body: "Drills from your coach. Log each practice so your coach can see your work between lessons." },
      ...withDesktop(
        common("Progress & videos, Packages (buy lesson credits and send your payment), your Golf profile, and Account for notifications and your calendar."),
        nav("/student/packages"),
      ),
    ];

  if (tour === "parent")
    return [
      intro,
      { targets: ['[data-tour="add-junior"]'], title: "Add a junior", body: "Register each child you look after. They don’t need their own login: you book and follow their lessons from your account." },
      { targets: ['[data-tour="family"]'], title: "Your juniors", body: `Each card shows your child’s ${BRAND.short} stage and next lesson, with shortcuts to Progress and Practice.` },
      { targets: [nav("/parent/book")], title: "Book", body: "Book a lesson for any of your juniors: the place, the lesson, the coach and a free time." },
      { targets: [nav("/parent/bookings")], title: "Bookings", body: "Every lesson in your family. Move or cancel up to 24 hours before." },
      { targets: [nav("/parent/progress")], title: "Progress", body: "Coach notes, assessments, milestones and swing videos for each child." },
      ...withDesktop(
        common("Practice logs, Packages (buy lesson credits and send your payment), Golf profiles, Add a junior, and Account for notifications and your calendar."),
        nav("/parent/packages"),
      ),
    ];

  if (tour === "admin" || tour === "manager") return staffSteps(tour, hi, nav, common, morePages);

  return [
    intro,
    { targets: ['[data-tour="stats"]'], title: "Your numbers", body: "Lessons today, lessons in the next 7 days, and the students assigned to you." },
    { targets: ['[data-tour="today"]'], title: "Today’s schedule", body: "Each lesson today, where it is, and how many golfers are booked." },
    { targets: ['[data-tour="students"]'], title: "My students", body: "Students the academy assigned to you, and students who book you." },
    { targets: [nav("/coach/bookings")], title: "Bookings", body: "Accept or decline lesson requests, and see every lesson booked with you." },
    { targets: [nav("/coach/students")], title: "Students", body: "Open a student to write lesson notes, assessments and milestones, upload swing videos and assign drills." },
    { targets: [nav("/coach/attendance")], title: "Attendance", body: "After each lesson, mark every golfer attended or no-show. This uses their package credits." },
    ...withDesktop(
      common("Availability (your weekly hours), Earnings, the Drill library, and Account, where you connect your Google Calendar."),
      nav("/coach/availability"),
    ),
  ];
}

// On a computer the sidebar shows every page: "More pages" points at the first of them instead.
function withDesktop(steps: TourStep[], ...desktopTargets: string[]): TourStep[] {
  return steps.map((s) => (s.title === "More pages" ? { ...s, targets: [...(s.targets ?? []), ...desktopTargets] } : s));
}

/** Names joined as "A, B and C". */
function list(names: string[]): string {
  return names.length < 2 ? (names[0] ?? "") : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`;
}

// Steps whose part is not on the page (a page this manager has no permission for) are left out when the tour starts.
function staffSteps(
  tour: "admin" | "manager",
  hi: string,
  nav: (href: string) => string,
  common: (morePages: string) => TourStep[],
  morePages: string[],
): TourStep[] {
  const base = `/${tour}`;
  // On a computer: the first sidebar page after Payments that this person can open.
  const desktopMore = ["attendance", "packages", "coach-pay", "coaches", "drills", "reports", "messages", "locations", "programmes", "users", "settings", "terms", "audit"];
  const intro: TourStep =
    tour === "admin"
      ? { title: hi, body: "This is the academy command centre. Here is a quick tour of what each part is for. It takes under a minute." }
      : { title: hi, body: "This is where you run the academy day to day. Here is a quick tour of what each part is for. It takes under a minute." };
  const more = morePages.length
    ? `Everything else you can open: ${list(morePages)}. My account is there too.`
    : "My account: your details, notifications and calendar.";
  return [
    intro,
    {
      targets: ['[data-tour="stats"]'],
      title: "Academy at a glance",
      body: "Live figures from the database: students (and how many are new this month), active coaches, locations, programmes and user accounts.",
    },
    ...(tour === "admin"
      ? [{ targets: ['[data-tour="setup"]'], title: "Academy setup", body: "A checklist of what the academy needs before bookings open: locations, programmes, coaches, packages and settings. Tap a line to go there." }]
      : []),
    { targets: ['[data-tour="locations"]'], title: "By location", body: "Students, coaches and lessons per location, so you can see where the academy is busy." },
    ...(tour === "manager"
      ? [{ targets: ['[data-tour="permissions"]'], title: "Your permissions", body: "What the Super Admin lets you do. Pages you have no permission for are hidden. Ask the Super Admin if you need more." }]
      : []),
    { targets: [nav(`${base}/schedule`)], title: "Schedule", body: "Every lesson across coaches and locations. Accept or decline requests, and book a lesson for a student who calls or walks in." },
    { targets: [nav(`${base}/students`)], title: "Students", body: `Every student and junior: details, coach, ${BRAND.short} stage, packages and lesson credits, and their progress.` },
    { targets: [nav(`${base}/payments`)], title: "Payments", body: "Check the payments students send for packages: approve to add their lesson credits, or reject with a reason." },
    ...withDesktop(common(more), ...desktopMore.map((p) => nav(`${base}/${p}`))).map((s) =>
      s.title === "Notifications" ? { ...s, body: "Announcements for staff and messages from the academy arrive here." } : s,
    ),
  ];
}
