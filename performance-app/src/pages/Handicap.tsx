import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { ChevronRight, Gauge } from 'lucide-react'
import { useProfile, useRounds } from '../hooks/useData'
import { saveProfile } from '../lib/db'
import { countsFor, handicapFrom } from '../lib/handicap'
import { formatHandicap } from '../lib/stats'
import { shortDate } from '../components/RoundList'
import TrendChart, { type TrendPoint } from '../components/TrendChart'
import { Badge, Button, ButtonLink, Card, EmptyState, Notice, PageHeader, SectionTitle, Spinner, cx } from '../components/ui'

const show = (n: number) => (n < 0 ? `+${(-n).toFixed(1)}` : n.toFixed(1))

export default function Handicap() {
  const rounds = useRounds()
  const p = useProfile()
  const h = useMemo(() => (rounds ? handicapFrom(rounds) : null), [rounds])
  const [saved, setSaved] = useState(false)
  if (!h) return <Spinner />

  const recent = h.list.slice(-20).reverse()
  const rule = countsFor(recent.length)
  const trend: TrendPoint[] = h.list.slice(-20).filter(d => d.index != null).map(d => ({ key: d.rounds[d.rounds.length - 1].id, y: d.index, label: new Date(d.playedAt).toLocaleDateString(undefined, { day: 'numeric', month: 'short' }), tip: `${shortDate(d.playedAt)} · after ${d.gross}` }))

  return (
    <>
      <PageHeader title="Handicap" subtitle="Worked out from your finished rounds." />
      {h.list.length === 0 && !h.waitingNine && !h.skipped.length ? (
        <EmptyState icon={<Gauge className="size-5" />} title="No finished rounds yet" body="After three full rounds the app works out an index for you." action={<ButtonLink to="/round/new" variant="primary">Start a round</ButtonLink>} />
      ) : (
        <>
          <Card className="chrome-dark !border-white/[0.08] bg-[radial-gradient(120%_90%_at_100%_0%,#2a2b31_0%,#141417_45%,#0d0d0f_100%)]">
            <div className="flex items-end justify-between gap-4">
              <div>
                <div className="text-[11px] font-semibold uppercase tracking-[0.2em] text-silver-400">Your index in NGShot</div>
                <div className="tabular mt-1 text-6xl font-bold leading-none text-white" data-testid="index">{h.index == null ? '—' : show(h.index)}</div>
              </div>
              {h.sample && <Badge>Sample rounds</Badge>}
            </div>
            <p className="mt-3 text-sm text-silver-300">
              {h.index == null
                ? `${h.need} more full round${h.need === 1 ? '' : 's'} to go. Two 9-hole rounds count as one.`
                : `Best ${rule!.use} of your last ${recent.length} score${recent.length === 1 ? '' : 's'}${rule!.adjust ? `, then ${rule!.adjust} because there are only ${recent.length}` : ''}.`}
            </p>
          </Card>

          {h.index != null && !h.sample && p.handicap !== h.index && (
            <Card className="mt-3 flex items-center gap-3">
              <p className="flex-1 text-sm text-silver-400">{p.handicap == null ? 'Your profile has no handicap yet.' : <>Your profile says <b className="text-white">{formatHandicap(p.handicap)}</b>. If your club gave you that one, keep it.</>}</p>
              <Button className="!h-10 shrink-0 !px-3 text-sm" onClick={async () => (await saveProfile({ handicap: h.index }), setSaved(true))}>Use {show(h.index)}</Button>
            </Card>
          )}
          {saved && <div className="mt-3"><Notice tone="success">Saved to your profile.</Notice></div>}

          {h.skipped.length > 0 && (
            <div className="mt-3 rounded-2xl border border-warn/40 bg-warn/10 p-4 text-sm">
              <p className="font-semibold text-white">{h.skipped.length === 1 ? 'One finished round is' : `${h.skipped.length} finished rounds are`} not counted</p>
              <ul className="mt-1 space-y-1">
                {h.skipped.slice(0, 3).map(({ round: r, holes }) => (
                  <li key={r.id}>
                    <Link to={`/rounds/${r.id}/play?hole=${holes[0]}`} className="flex min-h-10 items-center gap-2 text-silver-200">
                      <span className="min-w-0 flex-1">{shortDate(r.playedAt)}: {holes.length === 1 ? `hole ${holes[0]} has` : `${holes.length} holes have`} no score</span>
                      <span className="shrink-0 font-semibold text-white underline underline-offset-2">Fix</span>
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          )}
          {h.waitingNine && <p className="mt-3 text-sm text-silver-400">Your 9 holes on {shortDate(h.waitingNine.playedAt)} wait for one more 9-hole round to make a full score.</p>}
          {h.estimated > 0 && (
            <div className="mt-3">
              <Notice>{h.estimated} of the scores that count {h.estimated === 1 ? 'has' : 'have'} no course rating, so par was used instead. Open the round → Details and add the tee's rating and slope from the scorecard.</Notice>
            </div>
          )}

          {trend.length > 1 && (
            <div className="mt-3">
              <TrendChart title="Index over time" note="Lower is better." points={trend} format={show} column="Index" />
            </div>
          )}

          <SectionTitle>Last {recent.length} score{recent.length === 1 ? '' : 's'}</SectionTitle>
          <ul className="divide-y divide-white/[0.06] overflow-hidden rounded-2xl border border-white/[0.07] bg-ink-900">
            {recent.map(d => {
              const r = d.rounds[d.rounds.length - 1]
              return (
                <li key={r.id}>
                  <Link to={`/rounds/${r.id}`} className="flex items-center gap-3 px-4 py-3 active:bg-white/[0.03]">
                    <span className={cx('tabular grid h-10 w-14 shrink-0 place-items-center rounded-lg text-sm font-bold', d.counting ? 'bg-white text-ink-950' : 'bg-ink-800 text-silver-300')}>{show(d.value)}</span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-medium text-white">{d.rounds.length > 1 ? `9 + 9 · ${r.courseName}` : r.courseName}</span>
                      <span className="block text-xs text-silver-400">
                        {shortDate(d.playedAt)} · {d.gross}{d.picked ? ` + ${d.picked} picked up` : ''}{d.adjusted !== d.gross ? ` (counts as ${d.adjusted})` : ''} · {d.estimated ? 'no rating' : `${d.rating.toFixed(1)} / ${Math.round(d.slope)}`}
                      </span>
                    </span>
                    {d.counting && <Badge tone="good">Counts</Badge>}
                    <ChevronRight className="size-4 text-silver-500" aria-hidden />
                  </Link>
                </li>
              )
            })}
          </ul>
        </>
      )}

      <SectionTitle>How it works</SectionTitle>
      <Card className="space-y-2 text-sm text-silver-400">
        <p>Each score becomes a number: (113 ÷ slope) × (your score − course rating). A very bad hole, or one you picked up on, counts as net double bogey. The index is the average of your best ones: 8 of the last 20 once you have 20.</p>
        <p><b className="text-silver-200">This is not an official handicap.</b> It follows the World Handicap System sums, without the caps and daily course adjustments. For competitions, use the index from your club or golf association.</p>
      </Card>
    </>
  )
}
