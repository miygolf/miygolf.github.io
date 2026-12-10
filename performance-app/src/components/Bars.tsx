/** Horizontal bars in one neutral colour, each with its name and value as text. */
export default function Bars({ rows, label }: { rows: { label: string; value: number; text: string }[]; label: string }) {
  const max = Math.max(1, ...rows.map(r => r.value))
  return (
    <ul className="space-y-2.5" aria-label={label}>
      {rows.map(r => (
        <li key={r.label} className="grid grid-cols-[7.5rem_1fr_auto] items-center gap-3 text-sm" title={`${r.label}: ${r.text}`}>
          <span className="truncate text-silver-300">{r.label}</span>
          <span className="bar-track h-2 rounded-r bg-white/[0.04]">
            <span className="bar-fill block h-2 rounded-r bg-silver-300" style={{ width: `${(r.value / max) * 100}%`, minWidth: r.value > 0 ? 3 : 0 }} />
          </span>
          <span className="tabular w-[4.5rem] text-right text-silver-200">{r.text}</span>
        </li>
      ))}
    </ul>
  )
}
