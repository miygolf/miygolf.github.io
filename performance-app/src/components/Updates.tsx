import { Link } from 'react-router-dom'
import { ClipboardCheck, ClipboardList, Dumbbell, Flag, GraduationCap, MessageSquare, UserPlus } from 'lucide-react'
import { useAuth } from '../lib/auth'
import { markSeen, useNotices, type NoticeKind } from '../lib/notices'
import { SectionTitle } from './ui'

const icons: Record<NoticeKind, typeof Flag> = { lesson: ClipboardList, comment: MessageSquare, student: UserPlus, round: Flag, drill: Dumbbell, review: ClipboardCheck, assessment: GraduationCap, practice: Dumbbell }

export function ago(iso: string) {
  const m = Math.round((Date.now() - new Date(iso).getTime()) / 60000)
  if (m < 1) return 'just now'
  if (m < 60) return `${m} min ago`
  const h = Math.round(m / 60)
  if (h < 24) return `${h} h ago`
  const d = Math.round(h / 24)
  return d === 1 ? 'yesterday' : `${d} days ago`
}

/** New coaching items for the signed-in person (Home). Hidden when there is nothing new. */
export default function Updates() {
  const { session } = useAuth()
  const { items } = useNotices()
  if (!items.length) return null
  const shown = items.slice(0, 4)
  return (
    <>
      <SectionTitle
        action={
          <button type="button" className="text-xs font-semibold text-silver-300" onClick={() => markSeen(session?.user.id ?? null, { all: true })}>
            Mark all as read
          </button>
        }
      >
        New for you
      </SectionTitle>
      <ul className="divide-y divide-white/[0.06] overflow-hidden rounded-2xl border border-white/[0.07] bg-ink-900" aria-live="polite">
        {shown.map(i => {
          const Icon = icons[i.kind]
          return (
            <li key={i.id}>
              <Link to={i.to} className="flex items-start gap-3 px-4 py-3.5 active:bg-white/[0.03]">
                <span className="mt-0.5 grid size-9 shrink-0 place-items-center rounded-xl bg-white/[0.07] text-silver-100">
                  <Icon className="size-[18px]" aria-hidden />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="flex items-baseline justify-between gap-2">
                    <span className="truncate font-semibold text-white">{i.title}</span>
                    <span className="shrink-0 text-[11px] text-silver-500">{ago(i.at)}</span>
                  </span>
                  {i.body && <span className="mt-0.5 line-clamp-2 block text-sm text-silver-300">{i.body}</span>}
                </span>
              </Link>
            </li>
          )
        })}
      </ul>
      {items.length > shown.length && (
        <Link to="/coaching" className="mt-2 block text-xs font-semibold text-silver-300">
          {items.length - shown.length} more in Coaching
        </Link>
      )}
    </>
  )
}
