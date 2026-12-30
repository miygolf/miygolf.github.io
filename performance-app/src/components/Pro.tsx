import type { ReactNode } from 'react'
import { Lock } from 'lucide-react'
import { PRICE, PRO_TOOLS, refreshPro, usePro, type ProTool } from '../lib/pro'
import { sampleOn } from '../hooks/useCoach'
import { Button, ButtonLink, Card, PageHeader, Spinner, cx } from './ui'

/** The small "Pro" mark beside something that is locked. */
export const ProTag = ({ className }: { className?: string }) => (
  <span className={cx('inline-flex shrink-0 items-center gap-1 rounded-full border border-white/15 px-2 py-0.5 text-[11px] font-semibold text-silver-200', className)}>
    <Lock className="size-3" aria-hidden /> Pro
  </span>
)

/** Stands in place of a tool that is locked now. `note` says what is already waiting there. */
export function ProWall({ tool, note, children }: { tool: ProTool; note?: ReactNode; children?: ReactNode }) {
  const { uid, known, error } = usePro()
  const t = PRO_TOOLS.find(x => x.id === tool)!
  if (!known && !error) return <Spinner label="Checking Pro" />
  if (!known)
    return (
      <Card>
        <p className="font-semibold text-white">Could not check if you have Pro</p>
        <p className="mt-1 text-sm text-silver-400">This needs internet once. After that Pro also works without signal.</p>
        <Button className="mt-3 w-full" onClick={() => refreshPro(uid, true)}>Try again</Button>
      </Card>
    )
  return (
    <Card>
      <div className="flex items-start justify-between gap-3">
        <h2 className="text-lg font-semibold text-white">{t.name}</h2>
        <ProTag className="mt-1" />
      </div>
      <p className="mt-1 text-sm text-silver-300">{t.what}</p>
      {note && <p className="mt-3 rounded-xl bg-ink-850 px-3 py-2.5 text-sm text-silver-200">{note}</p>}
      <ButtonLink to="/pro" variant="primary" className="mt-4 w-full">See NGShot Pro</ButtonLink>
      <p className="mt-2 text-center text-xs text-silver-500">RM {PRICE} a year. {tool === 'coaching' ? 'Your students use Coaching with you for free.' : 'Free for our golf students.'}</p>
      {children}
    </Card>
  )
}

/** The coach's screens. The sample preview stays open, so coaches can look before they buy. */
export function CoachGate({ children }: { children: ReactNode }) {
  const { uid, canCoach } = usePro()
  if (canCoach || !uid || sampleOn()) return children
  return (
    <>
      <PageHeader title="Coaching" />
      <ProWall tool="coaching" />
    </>
  )
}
