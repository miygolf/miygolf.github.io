import { useRouteError } from 'react-router-dom'
import { Button } from '../components/ui'

/** Shown instead of a blank page when a screen fails. Rounds are saved as they are typed, so nothing is lost. */
export default function Oops() {
  const e = useRouteError()
  const text = e instanceof Error ? e.message : String((e as { statusText?: string })?.statusText ?? e)
  // After an update the old files are gone: the new version loads on refresh.
  const old = /dynamically imported module|Importing a module|Failed to fetch/i.test(text)
  return (
    <div className="grid min-h-[70dvh] place-content-center justify-items-center gap-3 px-6 text-center" role="alert">
      <h1 className="text-2xl font-semibold text-white">{old ? (navigator.onLine ? 'NGShot was updated' : 'This screen needs internet once') : 'This screen had a problem'}</h1>
      <p className="max-w-xs text-sm text-silver-400">Reload to carry on. Your rounds are safe on this phone.</p>
      <div className="mt-2 flex gap-2">
        <Button onClick={() => location.assign(import.meta.env.BASE_URL)}>Home</Button>
        <Button variant="primary" onClick={() => location.reload()}>Reload</Button>
      </div>
      {!old && <p className="mt-4 max-w-xs break-words text-xs text-silver-500">{text}</p>}
    </div>
  )
}
