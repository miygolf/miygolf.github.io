import type { Stage } from "@/lib/brand";

/**
 * A 7-iron's flight, simulated with drag and lift and drawn to scale (about
 * 166 yards long and 31 high). The stages sit on it at thirds: off the club,
 * climbing, near the top, landed. 1000 × 200 units; the ground is y = 200.
 */
const PATH =
  "M0 200L55.6 183L104.6 167L153.6 150.1L199.7 133.7L240.6 118.8L281.8 103.7L320.7 89.6L355.4 77.2L390.6 65.1L424.1 54.2L454.2 45.1L484.9 36.5L514.3 29.3L540.9 23.7L568.2 19L594.5 15.7L618.5 13.8L643.1 13L667.1 13.6L689 15.4L711.7 18.5L733.8 22.9L754.1 28.3L775.2 35.2L795.9 43.3L815 52L834.9 62.4L854.5 74L872.6 85.9L891.7 99.6L910.5 114.4L928 129.2L946.4 145.9L964.7 163.6L981.9 181L1000 200";
const POINTS = [
  [0, 200],
  [333.3, 85],
  [666.7, 13.6],
  [1000, 200],
] as const;

export function Flight({ stages, details }: { stages: readonly Stage[]; details: Record<string, string> }) {
  return (
    <div>
      {/* The drawing spans from the first column's left edge to the last one's, so each point stands above its text. */}
      <div className="w-[93%] lg:w-[calc(75%+0.5rem)]">
        <svg viewBox="-7 -60 1000 268" className="flight w-full overflow-visible" aria-hidden="true">
          <path d="M-7 200H1330" stroke="var(--color-steel)" strokeWidth="1" vectorEffect="non-scaling-stroke" />
          {POINTS.slice(1, 3).map(([x, y]) => (
            <path key={x} d={`M${x} ${y}V200`} stroke="var(--color-steel)" strokeWidth="1" strokeDasharray="3 5" vectorEffect="non-scaling-stroke" />
          ))}
          <path className="flight-line" pathLength={1} d={PATH} fill="none" stroke="var(--color-silver-light)" strokeWidth="2.5" strokeLinecap="round" vectorEffect="non-scaling-stroke" />
          <path d="M1018 200V118L1062 133L1018 148" fill="none" stroke="var(--color-silver)" strokeWidth="1.5" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
          {POINTS.map(([x, y], i) => (
            <circle key={x} cx={x} cy={y - (i === 0 || i === 3 ? 7 : 0)} r="7" fill={i === 3 ? "#fff" : "var(--color-ink)"} stroke={i === 3 ? "#fff" : "var(--color-silver)"} strokeWidth="1.5" vectorEffect="non-scaling-stroke" />
          ))}
        </svg>
      </div>
      <ol className="mt-7 grid grid-cols-2 gap-x-6 gap-y-7 lg:grid-cols-4 lg:gap-x-8">
        {stages.map((s) => (
          <li key={s.key} className="lg:pr-4">
            <h3 className="text-lg font-semibold sm:text-xl tracking-tight text-white">{s.name}</h3>
            <p className="mt-2 text-[0.95rem] leading-relaxed text-silver">{details[s.key] ?? s.line}</p>
          </li>
        ))}
      </ol>
    </div>
  );
}
