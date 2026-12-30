// A pretend watch for the brain of the Wear OS app: storage, internet, clock and screen, as Kotlin gives them.
import vm from 'node:vm'
import { randomUUID } from 'node:crypto'
import { readFileSync } from 'node:fs'

export class Watch {
  constructor(file, { store = new Map(), net = async () => ({ error: 'offline' }), speed = 1 } = {}) {
    Object.assign(this, { store, net, speed, online: true, told: [], at: null, view: null, dead: false })
    // An empty world, as in the watch's engine: what is not put in place there must not be found here either.
    this.world = vm.createContext({ __host: (kind, json) => this.host(kind, JSON.parse(json)) })
    vm.runInContext(readFileSync(file, 'utf8'), this.world)
  }
  host(kind, d) {
    if (this.dead) return null
    const later = v => !this.dead && this.event('answer', { id: d.id, value: v })
    switch (kind) {
      case 'load': return JSON.stringify([...this.store.values()])
      case 'save': for (const [t, k, json] of d) json == null ? this.store.delete(t + '\0' + k) : this.store.set(t + '\0' + k, [t, k, json]); return null
      case 'uuid': return JSON.stringify(randomUUID())
      case 'online': return JSON.stringify(this.online)
      case 'timer': setTimeout(() => later(null), d.ms / this.speed).unref?.(); return null
      case 'fetch': void (this.online ? this.net(d).catch(() => ({ error: 'offline' })) : Promise.resolve({ error: 'offline' })).then(later); return null
      case 'where': void Promise.resolve().then(() => later(this.at ?? { error: 'Location is off.' })); return null
      case 'show': this.view = d; return null
      default: this.told.push(kind); return null
    }
  }
  event(kind, data = null) { this.world.__event(kind, JSON.stringify(data)) }
  /** The app is closed and opened again: only what was stored is left. */
  reopen(file) { this.dead = true; return new Watch(file, this) }
  get s() { return this.view.screen }
  get items() { return this.s.items ?? [] }
  pill(t) { return this.items.find(i => i.k === 'pill' && (t instanceof RegExp ? t.test(i.t) : i.t === t)) }
  says(t) { return this.items.some(i => i.t && (t instanceof RegExp ? t.test(i.t) : i.t === t)) }
  async act(what, typed) { this.event('act', { what, typed }); await this.settle() }
  async tap(t, typed) {
    const p = this.pill(t)
    if (!p || p.off) throw new Error(`no button ${t} on ${JSON.stringify(this.s).slice(0, 400)}`)
    await this.act(p.act, typed)
  }
  stand(lat, lng, accuracy = 4, ago = 0) { this.at = { lat, lng }; this.event('fix', { lat, lng, accuracy, at: Date.now() - ago }) }
  settle = () => new Promise(r => setTimeout(r, 15))
  async until(fn, ms = 15000) {
    for (let t = 0; t < ms; t += 50) { if (await fn()) return true; await new Promise(r => setTimeout(r, 50)) }
    return false
  }
}
