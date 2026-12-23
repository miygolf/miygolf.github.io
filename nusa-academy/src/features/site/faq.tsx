import { hasTimes, hoursText, listText } from "./format";
import type { Site } from "./data";

/** Questions people ask before booking, answered from the academy's own settings. */
export function faqItems(site: Site): { q: string; a: string }[] {
  const s = site.settings;
  const pay = s.payMethods.map((m) => (m === m.toUpperCase() ? m : m.charAt(0).toLowerCase() + m.slice(1)));
  const late = [
    s.lateFeePercent > 0 && `a single lesson is charged ${s.lateFeePercent}%`,
    s.lateUsesCredit && "a package lesson uses one credit",
  ].filter(Boolean);
  const c = hoursText(s.cancelHours);
  const m = hoursText(s.rescheduleHours);
  const items = [
    // The academy's own answers first: what a beginner asks before how booking works.
    ...site.faq,
    {
      q: "How do I book a lesson?",
      a: `${hasTimes(site) ? "Choose a free time on this website, then create an account or sign in to book it." : "Create an account, then choose a place, a lesson, a coach and a free time."} Some coaches' lessons are confirmed at once. Others confirm each booking themselves, and you are told as soon as they answer.`,
    },
    {
      q: "How far ahead can I book?",
      a: `From ${hoursText(s.leadHours)} before the lesson, up to ${s.advanceDays} days ahead.`,
    },
    {
      q: "What if I need to cancel or move a lesson?",
      a: `${s.cancelHours === s.rescheduleHours ? `You can cancel or move a lesson in your account at no cost until ${c} before it starts.` : `You can cancel in your account at no cost until ${c} before the lesson. To move it to another time, do it at least ${m} before.`}${late.length ? ` If you cancel later than ${c} before, ${late.join(" and ")}.` : ""}`,
    },
    pay.length > 0 && {
      q: "How do I pay?",
      a: `By ${listText(pay, "or")}. Your account shows what to pay and keeps your receipts.${s.payWithinMinutes > 0 ? ` A single lesson is held for ${s.payWithinMinutes % 60 === 0 ? hoursText(s.payWithinMinutes / 60) : `${s.payWithinMinutes} minutes`} while you pay.` : ""}`,
    },
    {
      q: "Can my child join?",
      a: "Yes. Golfers under 18 are registered by a parent or guardian, who books, pays and follows their progress from one account. Add as many children as you like.",
    },
  ];
  return items.filter((x): x is { q: string; a: string } => Boolean(x));
}

export function Faq({ site }: { site: Site }) {
  return (
    <div className="border-b border-silver-light">
      {faqItems(site).map((f) => (
        <details key={f.q} className="group border-t border-silver-light">
          <summary className="flex cursor-pointer list-none items-center justify-between gap-6 py-5 text-lg font-medium tracking-tight [&::-webkit-details-marker]:hidden">
            {f.q}
            <svg viewBox="0 0 16 16" className="h-4 w-4 shrink-0 transition-transform group-open:rotate-45 motion-reduce:transition-none" aria-hidden="true">
              <path d="M8 1v14M1 8h14" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
            </svg>
          </summary>
          <p className="max-w-2xl whitespace-pre-line pb-6 text-[1.05rem] leading-relaxed text-pretty text-slate">{f.a}</p>
        </details>
      ))}
    </div>
  );
}
