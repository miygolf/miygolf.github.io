/* Optional: an AI vision model looks at five pictures. Only shown when Coach Iqbal has switched it on, and only runs when the player asks. */
import { useEffect, useState } from 'react'
import { POSITIONS } from '../analysis/measures.ts'
import type { PosKey } from '../analysis/types.ts'
import { say, sb } from '../lib/cloud.ts'
import type { Saved } from '../lib/db.ts'
import { Btn, Note } from '../ui/bits.tsx'

export interface Insight { summary: string; agrees: 'yes' | 'partly' | 'no'; notes: { position: string; seen: string; matters: string; sure: 'high' | 'medium' | 'low' }[]; limits: string }
const KEYS: PosKey[] = ['address', 'top', 'downswing', 'impact', 'finish']
const toB64 = (b: Blob) => new Promise<string>((ok, no) => { const r = new FileReader(); r.onload = () => ok((r.result as string).split(',')[1]); r.onerror = no; r.readAsDataURL(b) })
export function InsightView({ out }: { out: Insight }) {
  return <div className="space-y-3"><p>{out.summary}</p><ul className="space-y-3">{out.notes.map((n, i) => <li key={i}><b className="font-semibold">{POSITIONS[n.position as PosKey] ?? n.position}</b><p className="text-silver">{n.seen} {n.matters}</p></li>)}</ul><p className="text-sm text-dim">{out.limits} This is an AI opinion from still pictures. It does not change your score.</p></div>
}
export function SecondLook({ s }: { s: Saved }) {
  const [out, setOut] = useState<Insight | null>(null), [busy, setBusy] = useState(false), [err, setErr] = useState('')
  useEffect(() => { void sb!.from('swing_insights').select('status,output').eq('analysis_id', s.id).maybeSingle().then(({ data }) => { if (data?.status === 'done') setOut(data.output as Insight) }) }, [s.id])
  const run = async () => {
    setBusy(true); setErr('')
    try {
      const images = await Promise.all(KEYS.map(async k => ({ position: k, jpeg: await toB64(s.frames[s.pos[k]].b!) })))
      const { data, error } = await sb!.functions.invoke('swing-insight', { body: { analysis: s.id, images } })
      if (error) throw error; if (data.error) setErr(data.error); else setOut(data.output)
    } catch (e) { setErr(say(e)) }
    setBusy(false)
  }
  return <section className="mt-8"><h2 className="mb-2 text-lg">A second look</h2>{out ? <InsightView out={out} /> : <><p className="mb-3 text-silver">An AI model can look at five still pictures from this swing and describe what it sees. The pictures are sent to Anthropic for this. Up to 5 a day.</p><Btn onClick={run} disabled={busy || !s.frames.length}>{busy ? 'Looking, about half a minute...' : 'Send five pictures'}</Btn>{err && <div className="mt-3"><Note tone="amber">{err}</Note></div>}</>}</section>
}
