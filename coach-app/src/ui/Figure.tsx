import { useEffect, useRef, useState } from 'react'
import { Pause, Play } from 'lucide-react'
import { drawFigure } from '../figure/draw.ts'
import { at, flat, joints, TIMES } from '../figure/rig.ts'
import type { Scene } from '../figure/scenes.ts'
import { cx } from './bits.tsx'

const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches
/** The illustrated golfer. Moves on its own; tap to hold it on the key moment. */
export function Figure({ scene, label, className, still }: { scene: Scene; label: string; className?: string; still?: boolean }) {
  const ref = useRef<HTMLCanvasElement>(null), [run, setRun] = useState(() => !still && !calm())
  useEffect(() => {
    const cv = ref.current!, c = cv.getContext('2d')!; let id = 0, t0 = 0, seen = true
    const paint = (t: number) => {
      const w = cv.clientWidth, h = cv.clientHeight, d = Math.min(devicePixelRatio, 2); if (!w) return
      if (cv.width !== Math.round(w * d)) { cv.width = Math.round(w * d); cv.height = Math.round(h * d) }
      c.setTransform(d, 0, 0, d, 0, 0); c.clearRect(0, 0, w, h); drawFigure(c, joints(at(scene.track, t), scene.stance), w, h, scene.look)
      if (scene.trail) { c.strokeStyle = '#c6f135'; c.lineWidth = 3; c.lineCap = c.lineJoin = 'round'; c.beginPath(); for (let q = Math.max(TIMES.top, t - 0.42); q <= t; q += 0.008) { const [x, y] = flat(joints(at(scene.track, q)).club, scene.look.view, w / h, scene.look.tall); c.lineTo(x * h, y * h) } c.stroke() }
      const word = scene.count?.filter(k => k[0] <= t).pop()?.[1]; if (word && w > 120) { c.fillStyle = '#c6f135'; c.font = '700 28px "Archivo Variable", sans-serif'; c.fillText(word, 18, 40) }
    }
    const len = scene.to - scene.from, sp = scene.speed ?? 0.75, key = (scene.still ?? 0) - scene.from, hold = scene.look.mark ? 1.1 * sp : 0   // stops at the moment that matters
    const loop = (n: number) => { t0 ||= n; if (seen) { const x = ((n - t0) / 1000 * sp) % (len + hold + 0.4 * sp); paint(scene.from + Math.min(x < key ? x : Math.max(key, x - hold), len)) }; id = requestAnimationFrame(loop) }
    const ro = new ResizeObserver(() => { if (!run) paint(scene.still ?? scene.from) }), io = new IntersectionObserver(e => { seen = e[0].isIntersecting })
    ro.observe(cv); io.observe(cv)
    if (run) id = requestAnimationFrame(loop); else paint(scene.still ?? scene.from)
    return () => { cancelAnimationFrame(id); ro.disconnect(); io.disconnect() }
  }, [scene, run])
  const pic = <canvas ref={ref} role="img" aria-label={label} className="block size-full" />
  if (still) return <div className={className}>{pic}</div>
  return <button type="button" onClick={() => setRun(!run)} aria-label={`${label}. ${run ? 'Pause' : 'Play'}`} className={cx('relative block', className)}>{pic}<span aria-hidden className="absolute right-2 bottom-2 rounded-full bg-black/50 p-1.5 text-silver">{run ? <Pause size={14} /> : <Play size={14} />}</span></button>
}
