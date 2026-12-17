import { Link } from 'react-router-dom'
import { ChevronRight } from 'lucide-react'
import { moreNav } from '../components/nav'
import { NewBadge, PageHeader } from '../components/ui'
import { useNotices } from '../lib/notices'
import { useGolfkitOn } from '../hooks/useGolfkitOn'

export default function More() {
  const { count } = useNotices()
  const guideOn = useGolfkitOn()
  return (
    <>
      <PageHeader title="More" />
      <ul className="divide-y divide-white/[0.06] overflow-hidden rounded-2xl border border-white/[0.07] bg-ink-900">
        {moreNav.filter(n => n.to !== '/guide' || guideOn).map(n => (
          <li key={n.to}>
            <Link to={n.to} className="flex h-16 items-center gap-4 px-4 active:bg-white/[0.03]">
              <span className="grid size-10 place-items-center rounded-xl bg-ink-800 text-silver-200">
                <n.icon className="size-5" aria-hidden />
              </span>
              <span className="flex-1 font-medium text-white">{n.label}</span>
              {n.to === '/coaching' && <NewBadge count={count} />}
              <ChevronRight className="size-4 text-silver-500" aria-hidden />
            </Link>
          </li>
        ))}
      </ul>
      <p className="mt-8 text-center text-[11px] uppercase tracking-[0.3em] text-silver-500">NGShot · Feel The Motion</p>
    </>
  )
}
