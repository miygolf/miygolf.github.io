/**
 * A driving range at night, seen from the bay: the top of the home page until
 * the academy adds its own picture. Everything stands on one flat ground in
 * perspective (metres in, picture units out), so boards, flags and balls keep
 * their true sizes and distances.
 */
const W = 1200;
const H = 900;
const HORIZON = 372;
const EYE = 2.1; // metres above the grass: a raised bay
const F = 1150;
const px = (x: number, z: number) => W / 2 + (x * F) / z;
const py = (y: number, z: number) => HORIZON + ((EYE - y) * F) / z;
const r1 = (n: number) => Math.round(n * 10) / 10;
const pt = (x: number, y: number, z: number) => `${r1(px(x, z))} ${r1(py(y, z))}`;

const quad = (x1: number, x2: number, z1: number, z2: number) => `M${pt(x1, 0, z1)}L${pt(x2, 0, z1)}L${pt(x2, 0, z2)}L${pt(x1, 0, z2)}Z`;
const FAR = 230;
/** Mown bands across the range, wider ones nearer. */
const BANDS = [6, 11, 17, 24, 32, 42, 54, 68, 86, 108, 135, 170, FAR];
const BOARDS = [
  { x: -15, z: 50, t: "50" },
  { x: 18, z: 100, t: "100" },
  { x: -25, z: 150, t: "150" },
];
const GREENS = [
  { x: 1.5, z: 62, r: 6 },
  { x: -9, z: 104, r: 9 },
  { x: 15, z: 148, r: 11 },
];
/** Balls lying on the grass: spread by a fixed rule, so the picture is always the same. */
const BALLS = Array.from({ length: 74 }, (_, i) => {
  const a = (Math.abs(Math.sin(i * 12.9898 + 4.1)) * 4375.85) % 1;
  const b = (Math.abs(Math.sin(i * 78.233 + 1.7)) * 4375.85) % 1;
  const z = 9 + 120 * b * b;
  return { x: (a - 0.5) * Math.min(66, z * 1.25), z };
});
/** The shot: struck from the mat and falling back to the far green with a little draw. */
const SHOT = Array.from({ length: 40 }, (_, i) => {
  const t = i / 39;
  const z = 5.2 + 143 * t;
  return `${i ? "L" : "M"}${pt(-0.55 + 15.55 * t + 9 * t * (1 - t), 0.05 + 4 * 13 * t * (1 - t), z)}`;
}).join("");
const POLES = [-1, 1].flatMap((side) => [34, 52, 78, 116, 172].map((z) => ({ x: side * 37, z })));

export function Range({ className }: { className?: string }) {
  return (
    <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="xMidYMid slice" className={className} aria-hidden="true">
      <defs>
        <linearGradient id="r-sky" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#0a0a0b" />
          <stop offset="0.7" stopColor="#0e1a17" />
          <stop offset="1" stopColor="#1d3a2d" />
        </linearGradient>
        <linearGradient id="r-turf" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#5f9a5b" />
          <stop offset="0.16" stopColor="#3f8046" />
          <stop offset="0.55" stopColor="#1f5130" />
          <stop offset="1" stopColor="#0d2417" />
        </linearGradient>
        <radialGradient id="r-lamp">
          <stop offset="0" stopColor="#fff" stopOpacity="0.95" />
          <stop offset="0.08" stopColor="#f1fbe9" stopOpacity="0.5" />
          <stop offset="0.35" stopColor="#d6f0cf" stopOpacity="0.13" />
          <stop offset="1" stopColor="#d6f0cf" stopOpacity="0" />
        </radialGradient>
        <linearGradient id="r-shot" gradientUnits="userSpaceOnUse" x1="470" y1="860" x2="720" y2="380">
          <stop offset="0" stopColor="#fff" stopOpacity="0.15" />
          <stop offset="0.35" stopColor="#fff" stopOpacity="0.9" />
          <stop offset="1" stopColor="#fff" />
        </linearGradient>
      </defs>
      <rect width={W} height={HORIZON + 4} fill="url(#r-sky)" />
      {/* trees behind the back net */}
      <path d={`M0 ${HORIZON}V338q30-22 62-8 26-26 66-6 34-22 70 2 30-20 72 0 40-24 82 4 30-16 66 2 34-20 74 0 30-18 70-2 36-20 78 2 34-20 74-2 36-22 80 4 30-18 70 0 34-22 80 2 30-16 70 0 26-14 76-6 40-18 80 6 30-10 60 2V${HORIZON}Z`} fill="#0b1512" />
      <rect y={HORIZON} width={W} height={H - HORIZON} fill="url(#r-turf)" />
      {BANDS.slice(0, -1).map((z, i) => (i % 2 ? null : <path key={z} d={quad(-400, 400, z, BANDS[i + 1]!)} fill="#fff" opacity="0.045" />))}

      {/* side nets: poles and the ropes between them */}
      {[-1, 1].map((side) => {
        const p = POLES.filter((q) => Math.sign(q.x) === side);
        return (
          <g key={side} stroke="#cfe3d2" fill="none">
            {[24, 18, 12, 6].map((y) => (
              <path key={y} d={`M${pt(side * 37, y, 26)}${p.map((q) => `L${pt(q.x, y, q.z)}`).join("")}`} strokeWidth="1" opacity="0.13" />
            ))}
            {p.map((q) => (
              <path key={q.z} d={`M${pt(q.x, 0, q.z)}L${pt(q.x, 24, q.z)}`} strokeWidth={r1(260 / q.z)} opacity="0.42" />
            ))}
          </g>
        );
      })}
      {POLES.filter((p) => p.z > 40).map((p) => (
        <circle key={`${p.x}${p.z}`} cx={r1(px(p.x, p.z))} cy={r1(py(24, p.z))} r={r1(9500 / p.z)} fill="url(#r-lamp)" />
      ))}

      {GREENS.map((g) => (
        <g key={g.z}>
          <ellipse cx={r1(px(g.x, g.z))} cy={r1(py(0, g.z))} rx={r1((g.r * F) / g.z)} ry={r1((g.r * EYE * F) / (g.z * g.z) + 2.5)} fill="#9fd08a" opacity="0.85" />
          <path d={`M${pt(g.x, 0, g.z)}L${pt(g.x, 3.4, g.z)}`} stroke="#fff" strokeWidth={r1(190 / g.z)} />
          <path d={`M${pt(g.x, 3.4, g.z)}L${pt(g.x + 2.3, 2.85, g.z)}L${pt(g.x, 2.3, g.z)}Z`} fill="#ff5a2b" />
        </g>
      ))}
      {BOARDS.map((b) => {
        const s = F / b.z;
        const w = 6.4 * s;
        const h = 3.4 * s;
        return (
          <g key={b.t} transform={`translate(${r1(px(b.x, b.z) - w / 2)} ${r1(py(0, b.z) - h - 0.7 * s)})`}>
            <path d={`M${r1(w * 0.2)} ${r1(h)}v${r1(0.7 * s)}M${r1(w * 0.8)} ${r1(h)}v${r1(0.7 * s)}`} stroke="#dfe9e0" strokeWidth={r1(0.16 * s)} />
            <rect width={r1(w)} height={r1(h)} rx={r1(0.2 * s)} fill="#f4f7f2" />
            <text x={r1(w / 2)} y={r1(h * 0.79)} textAnchor="middle" fontSize={r1(h * 0.82)} fontWeight="700" letterSpacing="-0.03em" fill="#0a0a0b">{b.t}</text>
          </g>
        );
      })}
      {BALLS.map((b, i) => (
        <circle key={i} cx={r1(px(b.x, b.z))} cy={r1(py(0.05, b.z))} r={r1(Math.max(1.1, 46 / b.z))} fill="#fff" opacity={r1(0.95 - b.z / 260)} />
      ))}

      {/* the mat you stand on */}
      <path d={quad(-2.3, 1.1, 3.6, 6.2)} fill="#14331f" stroke="#e9f3e6" strokeOpacity="0.55" strokeWidth="3" />
      <path className="flight-line" pathLength={1} d={SHOT} fill="none" stroke="url(#r-shot)" strokeWidth="5" strokeLinecap="round" />
    </svg>
  );
}
