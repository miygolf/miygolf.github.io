import { useEffect, useRef, type ReactNode } from 'react'
import { X } from 'lucide-react'

/** A panel from the bottom of the screen (centred on larger screens). Esc, the X and a tap outside close it. */
export default function Sheet({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const d = ref.current!
    if (!d.open) d.showModal()
    const before = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => {
      document.body.style.overflow = before
    }
  }, [])
  return (
    <dialog
      ref={ref}
      aria-label={title}
      onCancel={e => {
        e.preventDefault()
        onClose()
      }}
      onClick={e => e.target === ref.current && onClose()}
      className="sheet m-0 mx-auto mt-auto max-h-[92dvh] w-full max-w-lg overflow-y-auto overscroll-contain rounded-t-3xl border border-white/10 bg-ink-950 p-0 text-silver-100 md:mb-auto md:rounded-3xl"
    >
      <div className="sticky top-0 z-10 flex items-center justify-between gap-3 border-b border-white/[0.06] bg-ink-950 px-4 py-3">
        <h2 className="text-lg font-semibold text-white">{title}</h2>
        <button type="button" onClick={onClose} aria-label="Close" className="grid size-10 place-items-center rounded-full bg-ink-800 text-silver-200">
          <X className="size-5" aria-hidden />
        </button>
      </div>
      <div className="px-4 pb-[calc(1.5rem+env(safe-area-inset-bottom))] pt-4">{children}</div>
    </dialog>
  )
}
