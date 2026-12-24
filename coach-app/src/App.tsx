import { useEffect, useRef, useState } from 'react'
import { BookOpen, Dumbbell, House, Plus, User } from 'lucide-react'
import { set, useStore } from './lib/store.ts'
import { cx } from './ui/bits.tsx'
import { CoachApp } from './screens/Coach.tsx'
import { CompareScreen } from './screens/Compare.tsx'
import { Home } from './screens/Home.tsx'
import { Me } from './screens/Me.tsx'
import { NewSwing } from './screens/NewSwing.tsx'
import { Processing } from './screens/Processing.tsx'
import { ReportScreen } from './screens/Report.tsx'
import { DrillScreen, FaultScreen, Library, Train } from './screens/Train.tsx'

const parse = () => location.hash.startsWith('#/') ? location.hash.slice(2).split('/').filter(Boolean).map(s => { try { return decodeURIComponent(s) } catch { return s } }) : []
const TABS = [['', 'Home', House], ['train', 'Train', Dumbbell], ['new', 'New swing', Plus], ['library', 'Learn', BookOpen], ['me', 'My golf', User]] as const
export function App() {
  const st = useStore(), [path, setPath] = useState(parse), [update, setUpdate] = useState<(() => void) | null>(null), coach = useRef(new URLSearchParams(location.search).has('coach')).current
  useEffect(() => { let was = location.hash; const f = () => { setPath(parse()); if (location.hash.split('/')[1] !== was.split('/')[1] || location.hash.split('/')[2] !== was.split('/')[2]) scrollTo(0, 0); was = location.hash }; addEventListener('hashchange', f); return () => removeEventListener('hashchange', f) }, [])
  useEffect(() => { const f = (e: Event) => setUpdate(() => (e as CustomEvent<() => void>).detail); addEventListener('app-update', f); return () => removeEventListener('app-update', f) }, [])
  const [a = '', b, c] = path, tab = a === 'swing' || a === 'compare' ? '' : a === 'drill' || a === 'fault' ? (b && a === 'drill' && c ? 'train' : 'library') : a
  if (!st.ready) return <div className="grid min-h-dvh place-items-center" aria-label="Loading"><i className="block h-1 w-24 overflow-hidden rounded-full bg-raised"><i className="block h-full w-1/2 animate-pulse bg-lime" /></i></div>
  const page = coach ? <CoachApp path={path} /> : a === 'new' ? <NewSwing /> : a === 'swing' && b ? <ReportScreen key={b} id={b} /> : a === 'compare' ? <CompareScreen a={b} b={c} /> : a === 'train' ? <Train /> : a === 'library' ? <Library /> : a === 'drill' && b ? <DrillScreen key={b} id={b} task={c} /> : a === 'fault' && b ? <FaultScreen id={b} /> : a === 'me' ? <Me sub={b} /> : <Home />
  return <>
    {st.demo && <div className="flex items-center justify-between gap-3 bg-amber px-4 pt-[env(safe-area-inset-top)] text-sm font-semibold text-black"><span className="py-2">Sample data. An illustrated golfer, not a real person.</span><button type="button" className="min-h-11 shrink-0 underline underline-offset-4" onClick={() => { location.hash = '#/'; location.reload() }}>Leave</button></div>}
    <main className={cx('mx-auto w-full max-w-xl px-4 pt-[env(safe-area-inset-top)]', coach ? 'pb-16' : 'pb-28')}>
      {update && <button type="button" onClick={update} className="mt-3 min-h-12 w-full rounded-xl bg-raised px-4 font-semibold">A new version is ready. Tap to update.</button>}
      {coach ? page : <div key={a + (b ?? '')} className="rise">{page}</div>}</main>
    {!coach && !(a === 'new') && <nav aria-label="Main" className="fixed inset-x-0 bottom-0 z-40 border-t border-line bg-bg/95 pb-[env(safe-area-inset-bottom)] backdrop-blur"><ul className="mx-auto grid max-w-xl grid-cols-5">{TABS.map(([k, t, I]) => <li key={k}><a href={`#/${k}`} aria-current={tab === k ? 'page' : undefined} className={cx('flex h-16 flex-col items-center justify-center gap-1 text-xs font-medium', tab === k ? 'text-ink' : 'text-dim')}>{k === 'new' ? <span className="grid size-12 place-items-center rounded-full bg-lime text-black"><I size={26} strokeWidth={2.5} /><span className="sr-only">{t}</span></span> : <><I size={22} strokeWidth={tab === k ? 2.4 : 1.9} className={cx(tab === k && 'text-lime')} />{t}</>}</a></li>)}</ul></nav>}
    {st.job && <Processing job={st.job} />}
    <div role="status" aria-live="polite" className="pointer-events-none fixed inset-x-4 bottom-24 z-50 flex justify-center">{st.toast && <p className="rise pointer-events-auto rounded-xl bg-ink px-4 py-3 font-medium text-black" onClick={() => set({ toast: '' })}>{st.toast}</p>}</div>
  </>
}
