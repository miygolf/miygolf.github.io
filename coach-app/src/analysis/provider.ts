/* Swap point: anything that can find a body in a picture can stand here (another phone model, or a server). */
import type { Pose } from './types.ts'

export interface PoseProvider {
  readonly name: string
  /** Load whatever is needed. Reports 0–1. Safe to call again. */
  ready(progress: (p: number) => void): Promise<void>
  /** Points for one picture, or null when no body is found. `aspect` = width / height. */
  detect(img: HTMLCanvasElement, aspect: number): Promise<Pose | null>
}

/* MediaPipe Pose (Google, Apache 2.0), version 0.10.21 on purpose: newer releases report usage to Google. */
class MediaPipeProvider implements PoseProvider {
  readonly name = 'mediapipe-pose-full'
  private lm: { detectForVideo(c: HTMLCanvasElement, t: number): { landmarks: Lm[][]; worldLandmarks: Lm[][] } } | null = null
  private loading: Promise<void> | null = null
  private clock = 0

  ready(progress: (p: number) => void) {
    if (this.lm) { progress(1); return Promise.resolve() }
    return this.loading ??= this.load(progress).catch(e => { this.loading = null; throw e })
  }
  private async load(progress: (p: number) => void) {
    const base = new URL(import.meta.env.BASE_URL + 'vendor/', location.href).href
    const [{ PoseLandmarker }, model] = await Promise.all([import(/* @vite-ignore */ base + 'vision_bundle.mjs'), download(base + 'pose_landmarker_full.task', 9398198, p => progress(p * 0.9))])
    this.lm = await PoseLandmarker.createFromOptions(
      { wasmLoaderPath: base + 'vision_wasm_internal.js', wasmBinaryPath: base + 'vision_wasm_internal.wasm' },
      { baseOptions: { modelAssetBuffer: model, delegate: 'CPU' }, runningMode: 'VIDEO', numPoses: 1,
        minPoseDetectionConfidence: 0.4, minPosePresenceConfidence: 0.4, minTrackingConfidence: 0.4 })
    progress(1)
  }
  async detect(img: HTMLCanvasElement, aspect: number) {
    const r = this.lm!.detectForVideo(img, this.clock += 100), p = r.landmarks[0], w = r.worldLandmarks[0]
    if (!p) return null
    const n = (v: number) => Math.round(v * 1e4) / 1e4
    return { p: p.map(q => [n(q.x * aspect), n(q.y), n(q.visibility)] as [number, number, number]), w: w?.map(q => [n(q.x), n(q.y), n(q.z)] as [number, number, number]) }
  }
}
interface Lm { x: number; y: number; z: number; visibility: number }

async function download(url: string, size: number, progress: (p: number) => void) {
  const res = await fetch(url)
  if (!res.ok || !res.body) throw new Error('The coach could not load. Check your internet and try again.')
  const parts: Uint8Array[] = [], rd = res.body.getReader()
  let got = 0
  for (;;) {
    const { done, value } = await rd.read()
    if (done) break
    parts.push(value); got += value.length; progress(Math.min(got / size, 1))
  }
  const out = new Uint8Array(got); let o = 0
  for (const p of parts) { out.set(p, o); o += p.length }
  return out
}

export const pose: PoseProvider = new MediaPipeProvider()
