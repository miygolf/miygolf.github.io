import { useEffect, useRef, useState } from 'react'
import { believable } from '../analysis/engine.ts'
import { buildReport } from '../analysis/index.ts'
import { VIEWS } from '../analysis/measures.ts'
import { pose } from '../analysis/provider.ts'
import type { View } from '../analysis/types.ts'
import { analyse, Oops, openVideo, Stopped, type Analysed } from '../analysis/video.ts'
import type { Saved } from '../lib/db.ts'
import { get, remove, save, set, uid, type Job } from '../lib/store.ts'
import { Btn } from '../ui/bits.tsx'

const BONES = [[11, 13], [13, 15], [12, 14], [14, 16], [11, 12], [11, 23], [12, 24], [23, 24], [23, 25], [25, 27], [24, 26], [26, 28]]
/** Full screen while a swing is being checked. The picture shows what is really being read at that moment. */
export function Processing({ job }: { job: Job }) {
  const cv = useRef<HTMLCanvasElement>(null), vid = useRef<HTMLVideoElement>(null), stop = useRef(false)
  const [step, setStep] = useState('Opening your video'), [p, setP] = useState(0), [err, setErr] = useState<string | null>(null), [asking, setAsking] = useState<Analysed | null>(null)
  const finish = async (a: Analysed, view: View) => {
    if (!believable(a.frames, a.anchors, view)) { setAsking(null); setErr('I could not follow your body well enough to be fair. Film in brighter light, with clothes that stand out from the background and nothing in front of you.'); return }
    const { pos, report } = buildReport(a.frames, a.anchors, view, job.club, job.player, a.heard), st = get()
    const s: Saved = { id: uid(), at: Date.now(), view, club: job.club, ar: a.ar, anchors: a.anchors, pos, frames: a.frames, heard: a.heard, report, note: '', shared: st.share, upload: st.share ? 'waiting' : 'local' }
    await save(s); const old = st.swings.find(x => x.id === job.replaces); if (old) await remove(old).catch(() => undefined)
    void navigator.storage?.persist?.()
    set({ job: null, recent: { id: s.id, job, found: a.found, picked: a.picked } }); location.hash = `#/swing/${s.id}`; scrollTo(0, 0)
  }
  useEffect(() => {
    let lock: { release(): Promise<void> } | null = null, off = false; stop.current = false
    const v = vid.current!
    void (async () => {
      try {
        lock = await (navigator as unknown as { wakeLock?: { request(t: string): Promise<typeof lock> } }).wakeLock?.request('screen').catch(() => null) ?? null
        await openVideo(v, job.file); if (off) return
        const a = await analyse(v, job.file, job.club, pose, {
          stopped: () => off || stop.current, say: (t, n) => { setStep(t); setP(n) },
          draw: (img, q) => {
            const el = cv.current; if (!el) return; if (el.width !== img.width) { el.width = img.width; el.height = img.height }
            const c = el.getContext('2d')!, H = img.height; c.drawImage(img, 0, 0); if (!q) return
            c.strokeStyle = '#c6f135'; c.lineWidth = 4; c.lineCap = 'round'
            for (const [i, j] of BONES) { if (Math.min(q.p[i][2], q.p[j][2]) < 0.3) continue; c.beginPath(); c.moveTo(q.p[i][0] * H, q.p[i][1] * H); c.lineTo(q.p[j][0] * H, q.p[j][1] * H); c.stroke() }
          },
        }, job.again)
        if (off) return; setP(1); setStep('Working out your score')
        if (job.club !== 'putter' && a.seenView !== job.view) setAsking(a); else await finish(a, job.view)
      } catch (e) {
        if (off || e instanceof Stopped) return
        if (!(e instanceof Oops)) console.error(e)
        setErr(e instanceof Oops ? e.message : /fetch|load/i.test((e as Error).message ?? '') ? 'The coach could not load. The first time needs internet (about 19 MB). Check your connection and try again.' : 'Something went wrong while reading that video. Try again, or try another clip.')
      }
    })()
    return () => { off = true; void lock?.release(); if (v.src) { URL.revokeObjectURL(v.src); v.removeAttribute('src'); v.load() } }
  }, [job])   // eslint-disable-line
  const close = () => { stop.current = true; set({ job: null }) }
  return <div role="dialog" aria-modal="true" aria-label="Checking your swing" className="fixed inset-0 z-50 flex flex-col bg-bg px-5 pt-[max(1.25rem,env(safe-area-inset-top))] pb-[max(1.25rem,env(safe-area-inset-bottom))]">
    <video ref={vid} muted playsInline className="pointer-events-none absolute size-px opacity-0" />
    {err ? <div className="m-auto max-w-md"><h2 className="text-2xl">I need another video</h2><p className="mt-3 text-lg text-silver" role="alert">{err}</p><div className="mt-7 grid gap-2"><Btn look="main" onClick={close}>Choose another video</Btn></div></div>
      : asking ? <div className="m-auto max-w-md"><h2 className="text-2xl">Check the camera angle</h2><p className="mt-3 text-lg text-silver">You chose {VIEWS[job.view].toLowerCase()}, but this looks like a {VIEWS[asking.seenView].toLowerCase()} video. The wrong angle gives wrong advice.</p><div className="mt-7 grid gap-2"><Btn look="main" onClick={() => void finish(asking, asking.seenView)}>It is {VIEWS[asking.seenView].toLowerCase()}</Btn><Btn onClick={() => void finish(asking, job.view)}>No, it is {VIEWS[job.view].toLowerCase()}</Btn></div></div>
      : <><div className="flex min-h-0 flex-1 items-center justify-center py-3"><canvas ref={cv} className="max-h-full max-w-full rounded-xl" width={360} height={640} aria-hidden /></div>
        <div className="mx-auto w-full max-w-md"><p className="flex items-baseline justify-between text-lg font-semibold" aria-live="polite"><span>{step}</span><span className="num text-3xl">{Math.round(p * 100)}%</span></p>
          <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-raised" role="progressbar" aria-valuenow={Math.round(p * 100)} aria-valuemin={0} aria-valuemax={100} aria-label="Progress"><i className="block h-full rounded-full bg-lime transition-[width] duration-300" style={{ width: `${p * 100}%` }} /></div>
          <p className="mt-3 text-sm text-silver">Keep this screen open. A longer or slow-motion clip takes a little more time.</p><Btn look="quiet" className="mt-1 -ml-3" onClick={close}>Cancel</Btn></div></>}
  </div>
}
