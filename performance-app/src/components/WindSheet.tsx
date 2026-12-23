import { useState } from 'react'
import { ArrowUp, Navigation } from 'lucide-react'
import { WIND_STEPS, type Wind } from '../lib/wind'
import Sheet from './Sheet'
import { Button, cx } from './ui'

const FROM = [
  { a: 315, label: 'From the front left' }, { a: 0, label: 'Straight into you' }, { a: 45, label: 'From the front right' },
  { a: 270, label: 'From the left' }, null, { a: 90, label: 'From the right' },
  { a: 225, label: 'From behind left' }, { a: 180, label: 'From straight behind' }, { a: 135, label: 'From behind right' },
]
const near = (a: number, b: number) => Math.abs(((a - b + 540) % 360) - 180) <= 22.5

/** `up` = compass bearing of the hole, so the dial matches what the player sees standing on the tee. */
export default function WindSheet({ wind, up, onSave, onClose }: { wind: Wind | null; up: number; onSave: (w: Wind | null) => void; onClose: () => void }) {
  const [mph, setMph] = useState(wind?.mph || 10)
  const [rel, setRel] = useState<number | null>(wind?.mph ? (wind.from - up + 360) % 360 : null)
  return (
    <Sheet title="Wind" onClose={onClose}>
      <p className="text-sm text-silver-400">Face the green. Where does the wind come from? You set it once: the app turns it for you on every hole.</p>
      <div className="mx-auto mt-4 grid w-fit grid-cols-3 gap-2" role="radiogroup" aria-label="Wind direction">
        {FROM.map((f, i) =>
          f ? (
            <button key={i} type="button" role="radio" aria-checked={rel != null && near(rel, f.a)} aria-label={f.label} onClick={() => setRel(f.a)} className={cx('grid size-[72px] place-items-center rounded-2xl border', rel != null && near(rel, f.a) ? 'border-white bg-white text-ink-950' : 'border-white/10 bg-ink-900 text-silver-200 active:bg-ink-700')}>
              <ArrowUp className="size-7" style={{ transform: `rotate(${f.a + 180}deg)` }} aria-hidden />
            </button>
          ) : (
            <div key={i} className="grid size-[72px] place-items-center text-center text-[11px] font-medium text-silver-400">
              <span><Navigation className="mx-auto mb-1 size-5 -rotate-45" aria-hidden />You</span>
            </div>
          ),
        )}
      </div>
      <div className="mt-5 grid grid-cols-4 gap-1.5" role="radiogroup" aria-label="Wind strength">
        {WIND_STEPS.slice(1).map(s => (
          <button key={s.mph} type="button" role="radio" aria-checked={mph === s.mph} onClick={() => setMph(s.mph)} className={cx('h-14 rounded-xl border text-sm font-semibold leading-tight', mph === s.mph ? 'border-white bg-white text-ink-950' : 'border-white/10 bg-ink-900 text-silver-100')}>
            {s.label}
            <span className="block text-[10px] font-medium opacity-70">{Math.round(s.mph * 1.609)} km/h</span>
          </button>
        ))}
      </div>
      <div className="mt-5 grid grid-cols-2 gap-3">
        <Button onClick={() => (onSave(null), onClose())}>No wind</Button>
        <Button variant="primary" disabled={rel == null} onClick={() => (onSave({ mph, from: (up + rel!) % 360, at: Date.now() }), onClose())}>Set wind</Button>
      </div>
      <p className="mt-4 text-xs text-silver-500">“Plays like” uses a common rule of thumb: about 1% longer per mph into the wind, 0.5% shorter per mph behind. A guide, not a measurement. It clears itself after 5 hours.</p>
    </Sheet>
  )
}
