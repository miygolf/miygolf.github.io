import { useEffect, useState } from 'react'
import { ExternalLink } from 'lucide-react'
import { LEVELS, MISSES } from '../analysis/measures.ts'
import type { Miss } from '../analysis/types.ts'
import { say, sb, signOut } from '../lib/cloud.ts'
import { linkCoach, saveMe, setShare, sync, toast, useStore, wipe } from '../lib/store.ts'
import { Btn, Field, Head, More, Note, Pick, Sample, Sheet, Switch } from '../ui/bits.tsx'
import { NewPassword, SignIn } from './Account.tsx'

export function Me({ sub }: { sub?: string }) {
  const st = useStore(), [code, setCode] = useState(''), [err, setErr] = useState(''), [ask, setAsk] = useState(false), [name, setName] = useState(st.me.name), [goal, setGoal] = useState(st.me.goal)
  useEffect(() => { setName(st.me.name); setGoal(st.me.goal) }, [st.me.name, st.me.goal])
  if (sub === 'password') return <><Head title="New password" back="#/me" /><NewPassword /></>
  const best = Math.max(...st.swings.map(s => s.report.score ?? 0)), wa = 'https://wa.me/60198728829?text=' + encodeURIComponent('Hi Coach Iqbal, I use your AI golf coach. Can I book a lesson?')
  return <><Head title="My golf">{st.demo && <Sample />}</Head>
    {!!st.swings.length && <dl className="mb-6 grid grid-cols-3 divide-x divide-line border-y border-line py-4 text-center">{([[st.swings.length, 'swings'], [best || '–', 'best score'], [st.practice.length, 'drills done']] as const).map(([n, t]) => <div key={t} className="flex flex-col-reverse"><dt className="text-sm text-silver">{t}</dt><dd className="num text-4xl font-bold">{n}</dd></div>)}</dl>}
    <div className="space-y-6">
      <Pick label="Level" value={st.me.level} options={LEVELS} onPick={level => saveMe({ level })} />
      <Pick<Miss | 'none'> label="Usual miss" value={st.me.miss ?? 'none'} options={{ none: 'Not sure', ...MISSES }} onPick={m => saveMe({ miss: m === 'none' ? null : m })} cols={4} />
      <Pick label="How easily do you turn?" value={st.me.mobility} options={{ normal: 'Fine', limited: 'Stiff or injured' }} onPick={mobility => saveMe({ mobility })} />
      <Field label="Name"><input className="field" maxLength={80} autoComplete="name" value={name} onChange={e => setName(e.target.value)} onBlur={() => name !== st.me.name && saveMe({ name: name.trim() })} /></Field>
      <Field label="My goal"><textarea className="field" rows={2} maxLength={300} placeholder="Example: stop hitting it fat" value={goal} onChange={e => setGoal(e.target.value)} onBlur={() => goal !== st.me.goal && saveMe({ goal: goal.trim() })} /></Field>
    </div>
    {!st.demo && <section className="mt-9"><h2 className="mb-3 text-xl">Account and coach</h2>
      {!sb ? <Note>Everything is kept on this phone.</Note> : !st.session ? <><p className="mb-4 text-silver">You don't need an account. Sign in only if you want your coach to review swings in the app, or your history on another phone.</p><SignIn /></>
        : <div className="space-y-4"><p className="break-all text-silver">{st.session.user.email}</p>
          {st.sync === 'off' ? <Note tone="amber">Cloud saving is not switched on yet. Your swings are safe on this phone.</Note> : <>
            <div className="rounded-xl bg-panel px-4 py-1"><Switch on={st.share} onChange={setShare}><b className="block font-semibold">Save online and share with my coach</b><span className="block text-sm text-silver">Sends the still pictures of each swing and the result. Your coach sees them only after they approve you. Off: everything stays on this phone.</span></Switch></div>
            {st.sync === 'error' && <Note tone="amber">{st.syncNote} <button type="button" className="min-h-11 underline underline-offset-4" onClick={() => void sync()}>Try again</button></Note>}
            {st.coaches.length ? <ul>{st.coaches.map(c => <li key={c.coach_id} className="flex min-h-12 items-center justify-between border-b border-line"><span>{c.full_name || 'Your coach'}</span><span className="text-sm text-silver">{c.status === 'approved' ? 'Can see shared swings' : c.status === 'pending' ? 'Waiting for approval' : 'Paused'}</span></li>)}</ul>
              : <form className="space-y-3" onSubmit={async e => { e.preventDefault(); setErr(''); try { await linkCoach(code); toast('Request sent to your coach.') } catch (x) { setErr(say(x)) } }}><Field label="Coach code" hint="Six letters and numbers. Ask your coach."><input className="field uppercase" required maxLength={12} autoCapitalize="characters" autoComplete="off" value={code} onChange={e => setCode(e.target.value)} /></Field>{err && <p role="alert" className="text-coral">{err}</p>}<Btn type="submit" className="w-full">Connect to my coach</Btn></form>}</>}
          <Btn look="quiet" className="-ml-3" onClick={() => void signOut()}>Sign out (also from NGShot on this phone)</Btn></div>}</section>}
    <section className="mt-9 grid gap-2"><h2 className="mb-1 text-xl">Coach Iqbal</h2>{([[wa, 'WhatsApp'], ['https://tidycal.com/miygolf/private-lesson-with-coach-iqbal', 'Book a lesson'], ['https://miygolf.github.io/', 'Website']] as const).map(([h, t]) => <a key={t} href={h} target="_blank" rel="noreferrer" className="flex min-h-14 items-center justify-between rounded-xl bg-panel px-4 font-semibold">{t}<ExternalLink size={18} className="text-silver" /></a>)}</section>
    <section className="mt-9"><More title="Privacy"><div className="space-y-3 text-[.95rem] text-silver"><p>Your video is checked on this phone. It is never uploaded.</p><p>If you switch on saving, still pictures of the swing, the body points and the result go to a private store that only you and your approved coach can open. You can delete any swing, or all of them.</p><p>There are no ads and no tracking.</p></div></More>
      <More title="How accurate is it?"><div className="space-y-3 text-[.95rem] text-silver"><p>It follows 33 points on your body and compares simple distances and angles with guide ranges for your level and club. Loose clothes, poor light and a tilted phone make it less sure, and it tells you when.</p><p>It cannot see the club face, the path, or how the ball flew. Use it to choose what to practise, not as a final judgement. If something hurts, stop and see a professional.</p></div></More>
      <More title="Put it on your home screen"><p className="text-[.95rem] text-silver">Android: Chrome menu, then Install app. iPhone: Safari share button, then Add to Home Screen. After the first check it works without internet.</p></More></section>
    {!st.demo && <Btn look="danger" className="mt-8 w-full" onClick={() => setAsk(true)}>Delete all my swings</Btn>}
    <p className="mt-6 text-center text-sm text-dim">Body tracking: MediaPipe Pose, Apache 2.0</p>
    {ask && <Sheet title="Delete everything?" onClose={() => setAsk(false)}><p className="text-silver">All swings, scores, practice and your golf profile go from this phone{st.session ? ' and from the cloud' : ''}. This can't be undone.</p><Btn look="danger" className="mt-4 w-full" onClick={async () => { try { await wipe(); setAsk(false); toast('Everything is deleted.') } catch (e) { toast(say(e)) } }}>Delete everything</Btn></Sheet>}
  </>
}
