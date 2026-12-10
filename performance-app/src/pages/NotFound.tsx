import { Flag } from 'lucide-react'
import { ButtonLink, EmptyState } from '../components/ui'

export default function NotFound() {
  return <EmptyState icon={<Flag className="size-5" />} title="Out of bounds" body="That page doesn't exist." action={<ButtonLink to="/">Back to Home</ButtonLink>} />
}
