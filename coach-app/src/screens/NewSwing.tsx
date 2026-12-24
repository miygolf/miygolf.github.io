import { useEffect, useRef, useState } from 'react'
import { Film, Video } from 'lucide-react'
import { CLUBS, LEVELS, MISSES, VIEWS } from '../analysis/measures.ts'
import { pose } from '../analysis/provider.ts'
import type { Club, Level, Miss, View } from '../analysis/types.ts'
import { swing, TIMES } from '../figure/rig.ts'
import { profileAnswered, saveMe, set, useStore } from '../lib/store.ts'
import { Btn, cx, Head, More, Pick } from '../ui/bits.tsx'
import { Figure } from '../ui/Figure.tsx'

const still = (view: View) => ({ track: swing(), from: 0.5, to: TIMES.end, still: TIMES.top, look: { view, tall: 2.6 } })
const SCENES = { face: still('face'), line: still('line') }
export function NewSwing() {
  const st = useStore(), [file, setFile] = useState<File | null>(null), [view, setView] = useState<View | null>(null), [club, setClub] = useState<Club | null>(null), [level, setLevel] = useState<Level | null>(profileAnswered() || st.demo ? st.me.level : null)
  const [url, setUrl] = useState(''), rec = useRef<HTMLInputElement>(null), pick = useRef<HTMLInputElement>(null)
  useEffect(() => { if (!file) return; const u = URL.createObjectURL(file); setUrl(u); pose.ready(() => undefined).catch(() => undefined); return () => URL.revokeObjectURL(u) }, [file])
  const got = (f?: File) => { if (f) { setFile(f); scrollTo(0, 0) } }
  const inputs = <><input ref={rec} type="file" accept="video/*" capture="environment" hidden data-kind="record" onChange={e => { got(e.target.files?.[0]); e.target.value = '' }} /><input ref={pick} type="file" accept="video/*" hidden data-kind="pick" onChange={e => { got(e.target.files?.[0]); e.target.value = '' }} /></>
  if (st.demo) return <><Head title="New swing" back="#/" /><p className="text-silver">You are looking at sample data. Leave it to check your own swing.</p><Btn look="main" className="mt-4 w-full" onClick={() => location.reload()}>Leave the sample</Btn></>
  if (!file) return <><Head title="New swing" back="#/" />{inputs}
    <div className="grid gap-3">
      <button type="button" onClick={() => rec.current!.click()} className="flex min-h-28 items-center gap-5 rounded-2xl bg-lime px-6 text-left text-black transition-transform active:scale-[.99]"><Video size={36} /><span><span className="block text-2xl font-bold">Film now</span><span className="block">Opens your camera</span></span></button>
      <button type="button" onClick={() => pick.current!.click()} className="flex min-h-28 items-center gap-5 rounded-2xl border border-edge px-6 text-left transition-colors hover:bg-panel"><Film size={36} className="text-silver" /><span><span className="block text-2xl font-bold">Choose a video</span><span className="block text-silver">Slow motion works best</span></span></button>
    </div>
    <h2 className="mt-9 mb-3 text-lg">How to film it</h2>
    <div className="grid grid-cols-2 gap-2">{(['face', 'line'] as View[]).map(v => <div key={v} className="rounded-xl bg-panel"><Figure scene={SCENES[v]} still label={VIEWS[v]} className="aspect-square w-full" /><p className="px-3 pb-3 text-sm"><b className="block text-base font-semibold">{VIEWS[v]}</b><span className="text-silver">{v === 'face' ? 'Camera in front of your chest' : 'Camera behind your hands, pointing at the target'}</span></p></div>)}</div>
    <ul className="mt-4 space-y-2 text-silver"><li>Phone upright and still, at hand height, about 4 steps away.</li><li>Your whole body and the club in the picture, from setup to finish.</li><li>One swing, under 45 seconds, with sound on. Good light, nobody walking in front.</li></ul>
    <p className="mt-5 text-sm text-dim">Your video stays on this phone. It is checked here, not on a server.</p></>
  const ready = view && club && level
  return <><Head title="Your swing" back={() => setFile(null)}><Btn look="quiet" onClick={() => pick.current!.click()}>Change</Btn></Head>{inputs}
    <video src={url} controls muted playsInline preload="metadata" className="mx-auto max-h-64 rounded-xl bg-black" />
    <div className="mt-6 space-y-7">
      <fieldset><legend className="mb-2 font-semibold">Where was the camera?</legend><div className="grid grid-cols-2 gap-2">{(['face', 'line'] as View[]).map(v => <button key={v} type="button" aria-pressed={view === v} onClick={() => setView(v)} className={cx('rounded-xl border-2 bg-panel pb-3 text-center transition-colors', view === v ? 'border-lime' : 'border-transparent')}><Figure scene={SCENES[v]} still label="" className="aspect-[4/3] w-full" /><b className="font-semibold">{VIEWS[v]}</b></button>)}</div>{view === 'line' && club === 'putter' && <p className="mt-2 text-sm text-amber">Putting is checked from face-on only.</p>}</fieldset>
      <Pick label="Club" value={club} options={CLUBS} onPick={setClub} cols={3} />
      <Pick label="Your level" value={level} options={LEVELS} onPick={l => { setLevel(l); saveMe({ level: l }) }} />
      <More title="Your usual miss and movement" right={<span className="text-sm text-dim">Optional</span>}><div className="space-y-5"><Pick<Miss | 'none'> label="Usual miss" value={st.me.miss ?? 'none'} options={{ none: 'Not sure', ...MISSES }} onPick={m => saveMe({ miss: m === 'none' ? null : m })} cols={4} /><Pick label="How easily do you turn?" value={st.me.mobility} options={{ normal: 'Fine', limited: 'Stiff or injured' }} onPick={m => saveMe({ mobility: m })} /></div></More>
    </div>
    <div className="sticky bottom-0 -mx-4 mt-6 bg-gradient-to-t from-bg from-70% px-4 pt-6 pb-4"><Btn look="main" className="w-full text-lg" disabled={!ready || club === 'putter' && view === 'line'} onClick={() => { const { mobility, miss } = st.me; set({ job: { file, view: view!, club: club!, player: { level: level!, mobility, miss } } }) }}>{ready ? 'Check my swing' : !view ? 'Choose the camera angle' : !club ? 'Choose the club' : 'Choose your level'}</Btn></div></>
}
