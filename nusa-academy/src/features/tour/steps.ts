/**
 * Guided tour content per portal home page. `targets` are CSS selectors tried
 * in order; the first one visible on this screen is highlighted (the phone
 * bottom bar or the desktop sidebar). No target: a centred card.
 */
export type TourKey = "student" | "parent" | "coach";
export type TourStep = { targets?: string[]; title: string; body: string };

export const TOUR_KEYS: readonly TourKey[] = ["student", "parent", "coach"];
export const isTourKey = (v: unknown): v is TourKey => typeof v === "string" && (TOUR_KEYS as readonly string[]).includes(v);

const nav = (href: string) => `[data-tour="nav:${href}"]`;
const common = (morePages: string): TourStep[] => [
  { targets: ['[data-tour="more"]'], title: "More pages", body: morePages },
  { targets: ['[data-tour="bell"]'], title: "Notifications", body: "Booking confirmations, lesson reminders and messages from the academy arrive here." },
  { targets: ['[data-tour="help"]'], title: "Need this again?", body: "Tap ? at any time to replay this guide." },
];

export function tourSteps(tour: TourKey, academy: string, firstName: string): TourStep[] {
  const hi = firstName ? `Welcome to ${academy}, ${firstName}` : `Welcome to ${academy}`;
  const intro: TourStep = { title: hi, body: "Here is a quick tour of what each part of the app is for. It takes under a minute." };

  if (tour === "student")
    return [
      intro,
      {
        targets: ['[data-tour="journey"]'],
        title: "Your NUSA Journey",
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
      { targets: ['[data-tour="family"]'], title: "Your juniors", body: "Each card shows your child’s NUSA stage and next lesson, with shortcuts to Progress and Practice." },
      { targets: [nav("/parent/book")], title: "Book", body: "Book a lesson for any of your juniors: the place, the lesson, the coach and a free time." },
      { targets: [nav("/parent/bookings")], title: "Bookings", body: "Every lesson in your family. Move or cancel up to 24 hours before." },
      { targets: [nav("/parent/progress")], title: "Progress", body: "Coach notes, assessments, milestones and swing videos for each child." },
      ...withDesktop(
        common("Practice logs, Packages (buy lesson credits and send your payment), Golf profiles, Add a junior, and Account for notifications and your calendar."),
        nav("/parent/packages"),
      ),
    ];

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
function withDesktop(steps: TourStep[], desktopTarget: string): TourStep[] {
  return steps.map((s) => (s.title === "More pages" ? { ...s, targets: [...(s.targets ?? []), desktopTarget] } : s));
}
