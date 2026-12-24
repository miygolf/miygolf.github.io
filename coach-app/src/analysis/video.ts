/* Reads a swing video picture by picture on the phone and follows the body through the swing. */
import { detectView, findStrike, findSwings, locate, locatePutt, type Found } from './engine.ts'
import type { PoseProvider } from './provider.ts'
import type { Anchors, Club, Frame, Pose, View } from './types.ts'

export const MAX_SECONDS = 45
const H = 640
/** A problem the golfer can fix. The message is shown as written. */
export class Oops extends Error {}
export class Stopped extends Error {}

const wait = (ms: number) => new Promise<void>(r => setTimeout(r, ms))

export async function openVideo(video: HTMLVideoElement, file: Blob) {
  if (video.src) URL.revokeObjectURL(video.src)
  video.src = URL.createObjectURL(file)
  const bad = new Oops("This phone can't open that video. Record it with this phone's camera, or save it as MP4 first.")
  await new Promise<void>((ok, no) => {
    const t = setTimeout(() => no(bad), 20000)
    video.onloadeddata = () => { clearTimeout(t); ok() }
    video.onerror = () => { clearTimeout(t); no(bad) }
    video.load()
  })
  if (!video.videoWidth) throw bad
  if (!Number.isFinite(video.duration)) {              // some recordings only know their length after a jump to the end
    video.currentTime = 1e6
    for (let i = 0; i < 40 && !Number.isFinite(video.duration); i++) await wait(50)
  }
  if (!Number.isFinite(video.duration)) throw bad
  if (video.duration > MAX_SECONDS) throw new Oops(`That video is ${Math.round(video.duration)} seconds long. Trim it to one swing (under ${MAX_SECONDS} seconds) and try again.`)
  if (video.duration < 0.8) throw new Oops('That video is too short to hold a full swing.')
  if (Math.min(video.videoWidth, video.videoHeight) < 240) throw new Oops('That video is too small to see the body clearly. Use the original from your camera, not a forwarded copy.')
  try { await video.play(); video.pause() } catch { /* iPhones need one play before they draw; others may refuse, which is fine */ }
}

/** Jump to a time and give back the real time of the picture now showing. */
async function seek(video: HTMLVideoElement, t: number) {
  let shown: number | null = null
  const painted = 'requestVideoFrameCallback' in video
    ? new Promise<void>(r => video.requestVideoFrameCallback((_, m) => { shown = m.mediaTime; r() })) : null
  await new Promise<void>(r => {
    const end = () => { video.removeEventListener('seeked', end); clearTimeout(tm); r() }
    const tm = setTimeout(end, 3000)
    video.addEventListener('seeked', end)
    video.currentTime = Math.min(t + 0.001, video.duration - 0.001)
  })
  await (painted ? Promise.race([painted, wait(70)]) : wait(30))
  return shown ?? t
}

async function strikeSound(file: Blob, near: number, reach: number) {
  if (file.size > 150e6) return null
  try {
    const ac = new OfflineAudioContext(1, 1, 16000)
    const buf = await Promise.race([file.arrayBuffer().then(b => ac.decodeAudioData(b)), wait(8000)])
    return buf ? findStrike(buf.getChannelData(0), buf.sampleRate, near, reach) : null
  } catch { return null }                              // no sound in the clip: the picture alone is used
}

export interface Analysed { frames: Frame[]; anchors: Anchors; ar: number; found: Found[]; picked: number; seenView: View; heard: boolean }
export interface Hooks { say(step: string, p: number): void; draw(img: HTMLCanvasElement, pose: Pose | null): void; stopped(): boolean }

export async function analyse(video: HTMLVideoElement, file: Blob, club: Club, pose: PoseProvider, hooks: Hooks, again?: { found: Found[]; pick: number }): Promise<Analysed> {
  const { say, stopped } = hooks
  await pose.ready(p => say('Getting your coach ready', p * 0.1))
  const cv = document.createElement('canvas')
  cv.height = H; cv.width = Math.round(H * video.videoWidth / video.videoHeight)
  const cx = cv.getContext('2d', { willReadFrequently: true })!, ar = cv.width / H

  const sweep = async (times: number[], keep: boolean, label: string, from: number, to: number) => {
    const out: Frame[] = []; let last = -1
    for (let i = 0; i < times.length; i++) {
      if (stopped()) throw new Stopped()
      const t = await seek(video, times[i])
      say(label, from + (to - from) * i / times.length)
      if (t <= last + 0.002) continue                  // same picture again: the clip has fewer frames than we asked for
      last = t
      cx.drawImage(video, 0, 0, cv.width, cv.height)
      const q = await pose.detect(cv, ar)
      hooks.draw(cv, q)
      if (q) out.push(keep ? { t, ...q, b: (await new Promise<Blob | null>(r => cv.toBlob(r, 'image/jpeg', 0.72)))! } : { t, ...q })
      if (i % 3 === 0) await wait(0)
    }
    return out
  }
  const steps = (ts: number[], a: number, b: number, step: number) => { for (let t = a; t < b; t += step) ts.push(t) }

  let found = again?.found, near: number, reach = 0.15
  const ts: number[] = []
  if (club === 'putter') {
    /* putts are short and slow: one even pass over the clip */
    found = []
    steps(ts, 0, video.duration, Math.max(1 / 30, video.duration / 200))
  } else {
    if (!found) {
      const rough: number[] = []
      steps(rough, 0, video.duration, Math.max(0.08, Math.min(0.2, video.duration / 120)))
      const look = await sweep(rough, false, 'Finding your swing', 0.1, 0.45)
      if (look.length < rough.length * 0.4) throw new Oops("I can't see a full body in this video. Film from head to toe, with the golfer in the middle.")
      found = findSwings(look)
      if (!found.length) throw new Oops("I couldn't find a full swing. Film from setup to finish, with your whole body and hands in the picture.")
    }
    const s = found[again?.pick ?? found.findIndex(x => x.best)], T = Math.max(s.gap / 2, 0.12)
    /* few pictures in the slow parts, many around the downswing and impact */
    const fast0 = s.top - T * 0.6, fast1 = Math.min(s.up + T * 0.3, s.end)
    steps(ts, s.start, fast0, Math.max(1 / 30, (fast0 - s.start) / 34))
    steps(ts, Math.max(fast0, s.start), fast1, Math.max(1 / 120, (fast1 - fast0) / 50))
    steps(ts, fast1, s.end + 0.001, Math.max(1 / 30, (s.end - fast1) / 20))
    near = s.low; reach = Math.max(0.12, T * 0.45)
  }
  const frames = await sweep(ts, true, 'Checking every position', club === 'putter' ? 0.1 : 0.45, 0.97)
  if (frames.length < 12) throw new Oops('I lost sight of the golfer during the swing. Try a brighter video with nobody walking in front.')

  let anchors: Anchors | null, strike: number | null = null
  if (club === 'putter') {
    anchors = locatePutt(frames, null)
    if (anchors) { strike = await strikeSound(file, frames[anchors.impact].t, 0.25); if (strike != null) anchors = locatePutt(frames, strike) ?? anchors }
    if (!anchors) throw new Oops("I couldn't find a putting stroke. Film face-on, from setup until the ball has gone.")
  } else {
    strike = await strikeSound(file, near!, reach)
    anchors = locate(frames, strike)
    if (!anchors) throw new Oops('I found the swing but could not follow it clearly. Try a brighter video, or film in slow motion.')
  }
  return { frames, anchors, ar, found, picked: again?.pick ?? found.findIndex(x => x.best), seenView: detectView(frames[anchors.address].p), heard: strike != null }
}
