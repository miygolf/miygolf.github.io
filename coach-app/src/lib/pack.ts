/* One swing as one small file: a JSON header, then the JPEG pictures. This is the compressed video the coach replays. */
import type { Frame } from '../analysis/types.ts'
const MAGIC = 'SWG1'

export async function packFrames(frames: Frame[], ar: number): Promise<Blob> {
  const blobs = frames.map(f => f.b ?? new Blob([]))
  const head = new TextEncoder().encode(JSON.stringify({ ar, f: frames.map((f, i) => ({ t: f.t, p: f.p, w: f.w, n: blobs[i].size })) }))
  const len = new Uint8Array(4); new DataView(len.buffer).setUint32(0, head.length)
  return new Blob([MAGIC, len, head, ...blobs], { type: 'application/octet-stream' })
}
export async function unpackFrames(file: Blob): Promise<{ frames: Frame[]; ar: number }> {
  const lead = new Uint8Array(await file.slice(0, 8).arrayBuffer())
  if (new TextDecoder().decode(lead.slice(0, 4)) !== MAGIC) throw new Error('This is not a saved swing.')
  const n = new DataView(lead.buffer).getUint32(4), head = JSON.parse(await file.slice(8, 8 + n).text()) as { ar: number; f: (Omit<Frame, 'b'> & { n: number })[] }
  let o = 8 + n
  return { ar: head.ar, frames: head.f.map(({ n: size, ...f }) => { const b = file.slice(o, o + size, 'image/jpeg'); o += size; return size ? { ...f, b } : f }) }
}
