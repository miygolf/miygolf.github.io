import { Printer, Share2 } from 'lucide-react'
import { type CoachingFile } from '../../lib/coach'
import {
  activePackage, assessmentPair, avgScore, consistency, doneLessons, drillStats, lessonNumbers, longDate, packageState, scoringChange, skillsCovered, SKILLS, upcoming,
} from '../../lib/programme'
import { formatHandicap } from '../../lib/stats'
import type { Round } from '../../lib/types'
import { Button, Card } from '../ui'
import { SkillCompare } from './parts'

const Section = ({ title, children }: { title: string; children: React.ReactNode }) => (
  <Card as="section" className="avoid-break">
    <h2 className="font-semibold text-white">{title}</h2>
    <div className="mt-2 text-sm text-silver-200">{children}</div>
  </Card>
)
const Para = ({ text, empty }: { text: string; empty: string }) => (text ? <p className="whitespace-pre-line">{text}</p> : <p className="text-silver-500">{empty}</p>)

/**
 * The student progress report: lessons, practice, skills, strengths, areas to
 * improve, recommendations and next objectives. Prints cleanly (Print / Save as PDF).
 */
export default function ProgressReport({ studentId, name, handicap, homeClub, since, rounds, file, coachName }: {
  studentId: string; name: string; handicap: number | null; homeClub: string; since: string | null; rounds: Round[]; file: CoachingFile; coachName: string
}) {
  const of = <T extends { studentId: string }>(l: T[]) => l.filter(x => x.studentId === studentId)
  const notes = of(file.notes)
  const drills = of(file.drills)
  const logs = of(file.logs)
  const done = doneLessons(notes)
  const nums = lessonNumbers(notes)
  const last = done[0]
  const next = upcoming(notes)[0]
  const pkg = activePackage(of(file.packages), notes) ?? of(file.packages)[0]
  const ps = pkg ? packageState(pkg, notes) : null
  const { first, latest } = assessmentPair(of(file.assessments))
  const cur = latest ?? first
  const skills = skillsCovered(notes)
  const cons = consistency(drills, logs)
  const sc = scoringChange(rounds)
  const hours = Math.round(done.reduce((n, l) => n + (l.durationMin ?? 0), 0) / 6) / 10
  const reviewed = logs.filter(l => l.reviewedAt).length
  const strengths = cur?.strengths ?? ''
  const improve = cur?.improvements ?? ''
  const recs = cur?.recommendations ?? ''
  const objectives = [last?.objectives, next?.objectives].filter(Boolean).join('\n')
  const improvedSkills = first && latest ? SKILLS.filter(s => (latest.scores[s.id] ?? 0) > (first.scores[s.id] ?? 0)).map(s => `${s.name} ${first.scores[s.id] ?? '–'} → ${latest.scores[s.id]}`) : []

  const share = async () => {
    const text = [
      `${name} — progress report (${longDate(new Date().toISOString())})`,
      `Lessons completed: ${done.length}${ps && pkg ? ` (${pkg.name}: ${ps.left} left)` : ''}`,
      `Practice sessions: ${logs.length}${cons != null ? ` · consistency ${cons}%` : ''}`,
      skills.length ? `Skills worked on: ${skills.map(s => s.name).join(', ')}` : '',
      improvedSkills.length ? `Improved: ${improvedSkills.join('; ')}` : '',
      strengths ? `Strengths: ${strengths}` : '',
      improve ? `To improve: ${improve}` : '',
      recs ? `Coach recommendations: ${recs}` : '',
      objectives ? `Next objectives: ${objectives}` : '',
    ].filter(Boolean).join('\n')
    if (navigator.share) await navigator.share({ title: `${name} — progress report`, text }).catch(() => {})
    else {
      await navigator.clipboard?.writeText(text)
      alert('Report summary copied.')
    }
  }

  return (
    <>
      <div className="no-print mb-4 grid grid-cols-2 gap-2">
        <Button variant="primary" onClick={() => window.print()}>
          <Printer className="size-4" aria-hidden /> Print / PDF
        </Button>
        <Button onClick={share}>
          <Share2 className="size-4" aria-hidden /> Share summary
        </Button>
      </div>

      <article className="report space-y-4">
        <div>
          <div className="text-[11px] font-semibold uppercase tracking-[0.22em] text-silver-400">PinOrbit · Student progress report</div>
          <h1 className="text-silver mt-1 text-[26px] font-bold leading-tight tracking-tight">{name}</h1>
          <p className="mt-1 text-sm text-silver-400">
            {[handicap != null ? `Handicap ${formatHandicap(handicap)}` : null, homeClub || null, `Coach: ${coachName}`].filter(Boolean).join(' · ')}
          </p>
          <p className="mt-0.5 text-xs text-silver-500">
            {since ? `Coached since ${longDate(since)} · ` : ''}Made {longDate(new Date().toISOString())}
          </p>
        </div>

        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          {[
            ['Lessons completed', String(done.length), hours ? `${hours} h of coaching` : ''],
            ['Practice sessions', String(logs.length), `${reviewed} reviewed`],
            ['Practice consistency', cons != null ? `${cons}%` : '–', 'targets met, 4 weeks'],
            ['Average skill', cur ? `${avgScore(cur) ?? '–'}/10` : '–', first && latest ? `was ${avgScore(first)} at the start` : cur ? 'one assessment so far' : 'not assessed'],
          ].map(([l, v, h]) => (
            <div key={l} className="rounded-2xl border border-white/[0.07] bg-ink-900 px-3.5 py-3">
              <div className="text-[11px] font-medium uppercase tracking-[0.12em] text-silver-400">{l}</div>
              <div className="tabular mt-1 text-2xl font-semibold text-white">{v}</div>
              {h && <div className="mt-0.5 text-xs text-silver-500">{h}</div>}
            </div>
          ))}
        </div>

        {pkg && ps && (
          <Section title="Programme">
            <p>
              <b className="text-white">{pkg.name}</b> · {ps.used} of {pkg.sessions} lessons done · {ps.left} left
              {pkg.expiresOn ? ` · expires ${longDate(pkg.expiresOn)}` : ''}
            </p>
            {pkg.focus && <p className="mt-1">Focus: {pkg.focus}</p>}
          </Section>
        )}

        {cur && (
          <Section title="Skill assessment">
            <SkillCompare list={of(file.assessments)} />
          </Section>
        )}

        <Section title="Skills developed">
          {skills.length ? (
            <p>{skills.map(s => `${s.name}${s.count > 1 ? ` (${s.count} lessons)` : ''}`).join(' · ')}</p>
          ) : (
            <p className="text-silver-500">No skills recorded on lessons yet.</p>
          )}
          {improvedSkills.length > 0 && <p className="mt-1">Improved scores: {improvedSkills.join(' · ')}</p>}
          {sc && (
            <p className="mt-1">
              Score to par{sc.mixed ? ' (per 18)' : ''}: first 5 rounds {sc.first.toFixed(1)}, latest 5 {sc.latest.toFixed(1)} ({sc.better >= 0 ? `${sc.better.toFixed(1)} better` : `${(-sc.better).toFixed(1)} worse`}).
            </p>
          )}
        </Section>

        <div className="grid gap-4 sm:grid-cols-2">
          <Section title="Strengths"><Para text={strengths} empty="Added with the next assessment." /></Section>
          <Section title="Areas requiring improvement"><Para text={improve} empty="Added with the next assessment." /></Section>
        </div>
        <Section title="Coach recommendations"><Para text={recs} empty="Added with the next assessment." /></Section>
        <Section title="Next training objectives">
          <Para text={objectives} empty="Set on the next lesson." />
          {next && <p className="mt-1 text-silver-400">Next lesson: {longDate(next.date)}{next.time ? ` at ${next.time}` : ''}{next.title ? ` · ${next.title}` : ''}</p>}
        </Section>

        {done.length > 0 && (
          <Section title="Lesson history">
            <table className="w-full text-left text-sm">
              <tbody>
                {done.slice(0, 12).map(l => (
                  <tr key={l.id} className="border-t border-white/[0.05] first:border-0 align-top">
                    <td className="tabular py-1.5 pr-2 text-silver-400">{nums.get(l.id)}</td>
                    <td className="whitespace-nowrap py-1.5 pr-3 text-silver-400">{longDate(l.date)}</td>
                    <td className="py-1.5">{l.title || 'Lesson'}{l.skills.length ? <span className="text-silver-500"> · {l.skills.join(', ')}</span> : null}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Section>
        )}

        {drills.length > 0 && (
          <Section title="Practice">
            <table className="tabular w-full text-left text-sm">
              <thead className="text-xs text-silver-500">
                <tr><th className="py-1 font-medium">Drill</th><th className="py-1 text-right font-medium">Sessions</th><th className="py-1 text-right font-medium">Average</th><th className="py-1 text-right font-medium">Best</th></tr>
              </thead>
              <tbody>
                {drills.map(d => {
                  const st = drillStats(d, logs)
                  return (
                    <tr key={d.id} className="border-t border-white/[0.05]">
                      <td className="py-1.5">{d.title}{d.done ? <span className="text-silver-500"> · finished</span> : ''}</td>
                      <td className="py-1.5 text-right">{st.total}</td>
                      <td className="py-1.5 text-right">{st.avg != null ? `${st.avg}%` : '–'}</td>
                      <td className="py-1.5 text-right">{st.best != null ? `${st.best}%` : '–'}</td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </Section>
        )}
        <p className="text-xs text-silver-500">Built from the lessons, assessments and practice recorded in PinOrbit, and the rounds the player finished.</p>
      </article>
    </>
  )
}
