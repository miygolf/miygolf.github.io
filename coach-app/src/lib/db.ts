/* Swings live in this phone's own database. Cloud copies are made only for signed-in players. */
import type { Swing } from '../analysis/types.ts'
export type Upload = 'local' | 'waiting' | 'saved' | 'failed'
export interface Saved extends Swing { upload: Upload; owner?: string; note: string; shared: boolean; mediaPath?: string; asked?: number; reviewed?: number }

let db: Promise<IDBDatabase> | null = null
const open = () => db ??= new Promise((ok, no) => {
  const r = indexedDB.open('iqbal-ai-coach', 1)
  r.onupgradeneeded = () => r.result.createObjectStore('swings', { keyPath: 'id' })
  r.onsuccess = () => ok(r.result)
  r.onerror = () => { db = null; no(r.error) }
})
async function tx<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const d = await open()
  return new Promise((ok, no) => {
    const t = d.transaction('swings', mode), r = fn(t.objectStore('swings'))
    t.oncomplete = () => ok(r.result)
    t.onerror = t.onabort = () => no(t.error)
  })
}
export const putSwing = (s: Saved) => tx('readwrite', o => o.put(s))
export const getSwing = (id: string) => tx<Saved | undefined>('readonly', o => o.get(id))
export const allSwings = async () => (await tx<Saved[]>('readonly', o => o.getAll())).sort((a, b) => b.at - a.at)
export const deleteSwing = (id: string) => tx('readwrite', o => o.delete(id))
export const wipeSwings = () => tx('readwrite', o => o.clear())
