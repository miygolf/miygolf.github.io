import { useMemo } from 'react'
import { Link } from 'react-router-dom'
import { ClipboardList, Download, Flag, MapPin, Play, Sparkles } from 'lucide-react'
import { useProfile, useRounds } from '../hooks/useData'
import { useInstall } from '../hooks/useInstall'
import { usePro } from '../lib/pro'
import { playerStats } from '../lib/stats'
import { loadSampleRounds } from '../lib/sample'
import { nextGoal, roundInsights } from '../lib/insights'
import { useIndex } from '../components/RoundSetup'
import GoalCard from '../components/GoalCard'
import InsightList from '../components/Insights'
import RoundList from '../components/RoundList'
import StatsGrid from '../components/StatsGrid'
import Updates from '../components/Updates'
import { Button, ButtonLink, Card, EmptyState, SectionTitle, Spinner } from '../components/ui'

function greeting() {
  const h = new Date().getHours()
  return h < 12 ? 'Good morning' : h < 18 ? 'Good afternoon' : 'Good evening'
}

export default function Home() {
  const profile = useProfile()
  const rounds = useRounds()
  const install = useInstall()
  const first = profile.fullName.split(/\s+/)[0]
  const inPlay = rounds?.find(r => r.status === 'in_progress')
  const { worked } = useIndex()
  // The next goal and what stood out are part of Pro.
  const { open } = usePro()
  const goal = useMemo(() => (rounds ? nextGoal(rounds) : null), [rounds])
  // The latest finished round, for a week after it was played.
  const last = rounds?.find(r => r.status === 'complete' && !r.sample)
  const fresh = !!last && Date.now() - Date.parse(last.playedAt) < 7 * 86400_000
  const stood = useMemo(() => (last && fresh && rounds ? roundInsights(last, rounds).slice(0, 2) : []), [last, fresh, rounds])

  return (
    <>
      {/* Welcome */}
      <section className="chrome-dark relative overflow-hidden rounded-3xl border border-white/[0.08] bg-[radial-gradient(120%_90%_at_100%_0%,#2a2b31_0%,#141417_45%,#0d0d0f_100%)] p-5">
        <svg className="pointer-events-none absolute -right-12 -top-16 size-64 opacity-40" viewBox="0 0 200 200" aria-hidden>
          <circle cx="100" cy="100" r="86" fill="none" stroke="url(#g)" strokeWidth="1.5" />
          <circle cx="100" cy="100" r="62" fill="none" stroke="url(#g)" strokeWidth="1" />
          <path d="M20 150 C 70 170, 140 150, 185 70" fill="none" stroke="url(#g)" strokeWidth="2" strokeLinecap="round" />
          <defs>
            <linearGradient id="g" x1="0" x2="1">
              <stop offset="0" stopColor="#fff" stopOpacity=".1" />
              <stop offset="1" stopColor="#fff" />
            </linearGradient>
          </defs>
        </svg>
        <p className="text-[11px] font-semibold uppercase tracking-[0.3em] text-silver-400">Feel The Motion</p>
        <h1 className="text-silver mt-2 text-[30px] font-bold leading-[1.1] tracking-tight">
          {greeting()}
          {first ? `, ${first}` : ''}
        </h1>
        <p className="mt-2 max-w-sm text-sm text-silver-300">
          {inPlay ? `You have a round in play at ${inPlay.courseName}.` : 'Ready when you are. Start a round, check distances or review your game.'}
        </p>
        <div className="mt-5 flex flex-wrap gap-2.5">
          {inPlay ? (
            <ButtonLink to={`/rounds/${inPlay.id}/play`} variant="primary" className="flex-1 sm:flex-none">
              <Play className="size-4" aria-hidden /> Continue round
            </ButtonLink>
          ) : (
            <ButtonLink to="/round/new" variant="primary" className="flex-1 sm:flex-none">
              <Flag className="size-4" aria-hidden /> Start new round
            </ButtonLink>
          )}
        </div>
      </section>

      {/* Quick access */}
      <div className="mt-3 grid grid-cols-2 gap-3">
        <QuickTile to="/gps" icon={<MapPin className="size-5" />} title="GPS" body="Green distances" />
        <QuickTile to="/scorecard" icon={<ClipboardList className="size-5" />} title="Scorecard" body="Scores & stats" />
      </div>

      {install.canInstall && !install.installed && (
        <Card className="mt-3 flex items-center gap-3">
          <div className="grid size-10 shrink-0 place-items-center rounded-xl bg-white/[0.06]">
            <Download className="size-5 text-silver-200" aria-hidden />
          </div>
          <div className="min-w-0 flex-1">
            <div className="font-semibold text-white">Install the app</div>
            <div className="text-xs text-silver-400">Full screen, works offline on the course.</div>
          </div>
          <Button variant="primary" className="h-10 px-3.5" onClick={() => install.install()}>
            Install
          </Button>
        </Card>
      )}

      <Updates />

      {open && stood.length > 0 && !inPlay && (
        <>
          <SectionTitle action={<Link to={`/rounds/${last!.id}`} className="text-xs font-semibold text-silver-300">Open round</Link>}>Last round</SectionTitle>
          <Card><InsightList items={stood} /></Card>
        </>
      )}

      {open && goal && (
        <div className="mt-3">
          <Link to="/performance" className="block"><GoalCard goal={goal} /></Link>
        </div>
      )}

      <SectionTitle action={<Link to="/performance" className="text-xs font-semibold text-silver-300">Details</Link>}>Your statistics</SectionTitle>
      {rounds ? <StatsGrid stats={playerStats(rounds)} handicap={profile.handicap ?? worked?.index} handicapHint={profile.handicap == null && worked?.index != null ? 'Worked out here' : undefined} /> : <Spinner />}

      <SectionTitle action={rounds && rounds.length > 3 ? <Link to="/scorecard" className="text-xs font-semibold text-silver-300">See all</Link> : undefined}>Recent rounds</SectionTitle>
      {!rounds ? (
        <Spinner />
      ) : rounds.length ? (
        <RoundList rounds={rounds.slice(0, 3)} />
      ) : (
        <EmptyState
          icon={<Flag className="size-5" />}
          title="No rounds yet"
          body="Your rounds will show here. Want to see how it looks first? Load a few sample rounds — you can remove them in Settings."
          action={
            <Button onClick={() => loadSampleRounds()}>
              <Sparkles className="size-4" aria-hidden /> Load sample rounds
            </Button>
          }
        />
      )}
    </>
  )
}

function QuickTile({ to, icon, title, body }: { to: string; icon: React.ReactNode; title: string; body: string }) {
  return (
    <Link to={to} className="group flex items-center gap-3 rounded-2xl border border-white/[0.07] bg-ink-900 p-4 active:bg-ink-850">
      <span className="grid size-10 place-items-center rounded-xl bg-gradient-to-b from-ink-700 to-ink-800 text-silver-100">{icon}</span>
      <span>
        <span className="block font-semibold text-white">{title}</span>
        <span className="block text-xs text-silver-400">{body}</span>
      </span>
    </Link>
  )
}
