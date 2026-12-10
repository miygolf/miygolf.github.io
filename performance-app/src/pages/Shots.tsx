import { Link } from 'react-router-dom'
import { ChevronRight, Crosshair } from 'lucide-react'
import { useProfile } from '../hooks/useData'
import { useBag, useClubData } from '../hooks/useBag'
import { MAX_ACCURACY } from '../lib/clubs'
import { fromMetres, unitShort } from '../lib/units'
import { shortDate } from '../components/RoundList'
import ClubRange from '../components/ClubRange'
import { ButtonLink, Card, EmptyState, PageHeader, SectionTitle, Spinner } from '../components/ui'

export default function Shots() {
  const data = useClubData()
  const bag = useBag()
  const { units } = useProfile()
  if (!data) return <Spinner />
  const u = (m: number) => Math.round(fromMetres(m, units))
  const unit = unitShort(units)

  const known = bag.filter(c => data.stats.has(c.id))
  // Clubs no longer in the bag can still have history.
  const orphan = [...data.stats.keys()].filter(id => !bag.some(c => c.id === id))
  const max = Math.max(1, ...[...data.stats.values()].map(s => s.longest))
  const weak = data.shots.filter(s => !s.reliable).length
  const unclubbed = data.rounds.reduce((n, r) => n + r.holes.reduce((m, h) => m + (h.shots ?? []).filter(s => !s.club).length, 0), 0)

  const tracked = data.rounds
    .map(r => ({ r, n: r.holes.reduce((s, h) => s + (h.shots?.length ?? 0), 0) }))
    .filter(x => x.n > 0)
    .sort((a, b) => b.r.playedAt.localeCompare(a.r.playedAt))

  return (
    <>
      <PageHeader title="Shot Tracker" subtitle="How far each club really goes, from shots you marked with GPS." />

      {known.length === 0 && orphan.length === 0 ? (
        <EmptyState
          icon={<Crosshair className="size-5" />}
          title="No measured shots yet"
          body="During a round, open the GPS map. Tap “Mark shot here” where you hit from and pick the club. Mark your next shot too — the distance between the two marks is how far that club went."
          action={<ButtonLink to="/round/new" variant="primary">Start a round</ButtonLink>}
        />
      ) : (
        <>
          <SectionTitle>Club distances</SectionTitle>
          <Card>
            <ul className="space-y-4">
              {[...known.map(c => ({ id: c.id, name: c.name, mine: c.distance })), ...orphan.map(id => ({ id, name: id, mine: null }))].map(c => {
                const st = data.stats.get(c.id)!
                return (
                  <li key={c.id}>
                    <div className="mb-1.5 flex items-baseline justify-between gap-3">
                      <span className="font-medium text-white">{c.name}</span>
                      <span className="tabular text-sm text-silver-300">
                        <b className="text-lg text-white">{u(st.median)}</b> {unit}
                        <span className="text-silver-500"> · {st.count} shot{st.count === 1 ? '' : 's'}</span>
                      </span>
                    </div>
                    <ClubRange stat={st} max={max} units={units} name={c.name} />
                    <div className="tabular mt-1 flex justify-between text-[11px] text-silver-500">
                      <span>Short {u(st.shortest)} · Long {u(st.longest)}</span>
                      <span>{c.mine != null ? `My Bag: ${u(c.mine)} ${unit}` : 'No My Bag distance'}</span>
                    </div>
                  </li>
                )
              })}
            </ul>
            <p className="mt-4 border-t border-white/[0.06] pt-3 text-xs text-silver-500">
              Dot = typical distance (median). Thick bar = the middle half of your shots. Line = shortest to longest. All clubs use the same scale.
            </p>
          </Card>
          {(weak > 0 || unclubbed > 0) && (
            <p className="mt-3 text-xs text-silver-400">
              {weak > 0 && `${weak} shot${weak === 1 ? ' is' : 's are'} left out because the GPS was weaker than ±${MAX_ACCURACY} m. `}
              {unclubbed > 0 && `${unclubbed} marked shot${unclubbed === 1 ? ' has' : 's have'} no club — add it on the GPS screen to count it.`}
            </p>
          )}
        </>
      )}

      <SectionTitle>Shot history</SectionTitle>
      {tracked.length ? (
        <ul className="divide-y divide-white/[0.06] overflow-hidden rounded-2xl border border-white/[0.07] bg-ink-900">
          {tracked.map(({ r, n }) => (
            <li key={r.id}>
              <Link to={`/rounds/${r.id}#shots`} className="flex items-center gap-3 px-4 py-3.5 active:bg-white/[0.03]">
                <div className="min-w-0 flex-1">
                  <div className="truncate font-semibold text-white">{r.courseName}</div>
                  <div className="text-xs text-silver-400">{shortDate(r.playedAt)} · {n} marked shot{n === 1 ? '' : 's'}</div>
                </div>
                <ChevronRight className="size-4 text-silver-500" aria-hidden />
              </Link>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-sm text-silver-400">Rounds with marked shots will be listed here.</p>
      )}
    </>
  )
}
