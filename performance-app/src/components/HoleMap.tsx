import { useEffect, useRef, useState } from 'react'
import L from 'leaflet'
import 'leaflet/dist/leaflet.css'
import type { CourseHole, LatLng, Shot } from '../lib/types'
import { greenCenter } from '../lib/geo'
import { cx } from './ui'

export type MapLayer = 'satellite' | 'map'
export type PlaceMode = 'front' | 'middle' | 'back' | null

const LAYERS: Record<MapLayer, { url: string; attribution: string; maxNativeZoom: number }> = {
  satellite: {
    url: 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
    attribution: 'Imagery © Esri, Maxar, Earthstar Geographics',
    maxNativeZoom: 19,
  },
  map: {
    url: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png',
    attribution: '© OpenStreetMap contributors',
    maxNativeZoom: 19,
  },
}

const dot = (cls: string) => L.divIcon({ className: '', html: `<span class="${cls}"></span>`, iconSize: [16, 16], iconAnchor: [8, 8] })

interface Props {
  hole: CourseHole | undefined
  player: { lat: number; lng: number; accuracy: number } | null
  shots: Shot[]
  placeMode: PlaceMode
  onPlace?: (p: LatLng) => void
  center?: LatLng
}

/** Satellite / street map of one hole: green, hole line, the player and marked shots. */
export default function HoleMap({ hole, player, shots, placeMode, onPlace, center }: Props) {
  const el = useRef<HTMLDivElement>(null)
  const map = useRef<L.Map | null>(null)
  const tiles = useRef<L.TileLayer | null>(null)
  const overlay = useRef<L.LayerGroup | null>(null)
  const me = useRef<L.LayerGroup | null>(null)
  const [layer, setLayer] = useState<MapLayer>(() => (localStorage.getItem('miy.mapLayer') as MapLayer) || 'satellite')
  const [follow, setFollow] = useState(false)
  const placeRef = useRef({ placeMode, onPlace })
  placeRef.current = { placeMode, onPlace }

  useEffect(() => {
    const m = L.map(el.current!, { zoomControl: false, attributionControl: true, maxZoom: 20 })
    L.control.zoom({ position: 'bottomright' }).addTo(m)
    overlay.current = L.layerGroup().addTo(m)
    me.current = L.layerGroup().addTo(m)
    m.on('click', e => {
      const { placeMode: mode, onPlace: cb } = placeRef.current
      if (mode && cb) cb({ lat: e.latlng.lat, lng: e.latlng.lng })
    })
    m.on('dragstart', () => setFollow(false))
    map.current = m
    // Keep Leaflet's idea of the map size right when the layout changes.
    const ro = new ResizeObserver(() => m.invalidateSize())
    ro.observe(el.current!)
    return () => {
      ro.disconnect()
      m.remove()
      map.current = null
    }
  }, [])

  useEffect(() => {
    const m = map.current!
    tiles.current?.remove()
    const cfg = LAYERS[layer]
    tiles.current = L.tileLayer(cfg.url, { attribution: cfg.attribution, maxNativeZoom: cfg.maxNativeZoom, maxZoom: 20 }).addTo(m)
    localStorage.setItem('miy.mapLayer', layer)
  }, [layer])

  // Hole drawing + fit to the hole whenever the hole changes.
  useEffect(() => {
    const m = map.current!
    m.invalidateSize()
    const g = overlay.current!
    g.clearLayers()
    const pts: L.LatLngExpression[] = []
    if (hole?.line) {
      L.polyline(hole.line, { color: '#ffffff', weight: 2, opacity: 0.85, dashArray: '6 6' }).addTo(g)
      pts.push(...hole.line)
    }
    const gr = hole?.green
    if (gr?.polygon) {
      L.polygon(gr.polygon, { color: '#ffffff', weight: 2, fillColor: '#7ee2b8', fillOpacity: 0.25 }).addTo(g)
      pts.push(...gr.polygon)
    }
    const c = greenCenter(gr)
    if (c) {
      L.marker(c, { icon: dot('miy-dot miy-dot-flag'), interactive: false }).addTo(g)
      pts.push(c)
    }
    if (gr?.front) L.marker(gr.front, { icon: dot('miy-dot miy-dot-fb'), interactive: false }).addTo(g)
    if (gr?.back) L.marker(gr.back, { icon: dot('miy-dot miy-dot-fb'), interactive: false }).addTo(g)
    if (pts.length > 1) m.fitBounds(L.latLngBounds(pts), { padding: [28, 28], maxZoom: 19, animate: false })
    else if (pts.length === 1) m.setView(pts[0], 17)
    else if (center) m.setView(center, 16)
    else if (!m.getZoom()) m.setView([3.139, 101.687], 11) // Kuala Lumpur until GPS or a course is known
    setFollow(false)
  }, [hole, center])

  // Player + shots.
  useEffect(() => {
    const m = map.current!
    const g = me.current!
    g.clearLayers()
    shots.forEach((s, i) => {
      L.marker([s.lat, s.lng], { icon: L.divIcon({ className: '', html: `<span class="miy-shot">${i + 1}</span>`, iconSize: [22, 22], iconAnchor: [11, 11] }), interactive: false }).addTo(g)
    })
    if (shots.length > 1) L.polyline(shots.map(s => [s.lat, s.lng] as [number, number]), { color: '#f5c76b', weight: 2, opacity: 0.9 }).addTo(g)
    if (player) {
      L.circle([player.lat, player.lng], { radius: player.accuracy, color: '#8ab4ff', weight: 1, fillOpacity: 0.12 }).addTo(g)
      L.marker([player.lat, player.lng], { icon: dot('miy-dot miy-dot-me'), interactive: false }).addTo(g)
      if (follow) m.panTo([player.lat, player.lng])
      else if (!m.getZoom()) m.setView([player.lat, player.lng], 17)
    }
  }, [player, shots, follow])

  return (
    <div className={cx('relative isolate overflow-hidden rounded-2xl border border-white/[0.07] bg-ink-850', placeMode && 'ring-2 ring-warn')}>
      <div ref={el} className="h-[46vh] min-h-[280px] w-full md:h-[420px]" role="application" aria-label="Map of the hole" />
      <div className="absolute left-2 top-2 z-[500] flex gap-1 rounded-xl bg-ink-950/80 p-1 backdrop-blur">
        {(['satellite', 'map'] as const).map(l => (
          <button key={l} type="button" onClick={() => setLayer(l)} aria-pressed={layer === l} className={cx('h-8 rounded-lg px-2.5 text-xs font-semibold', layer === l ? 'bg-white text-ink-950' : 'text-silver-200')}>
            {l === 'satellite' ? 'Satellite' : 'Map'}
          </button>
        ))}
      </div>
      {player && (
        <button
          type="button"
          onClick={() => {
            setFollow(true)
            map.current?.setView([player.lat, player.lng], Math.max(map.current.getZoom(), 17))
          }}
          className="absolute right-2 top-2 z-[500] h-9 rounded-xl bg-ink-950/80 px-3 text-xs font-semibold text-silver-100 backdrop-blur"
        >
          Me
        </button>
      )}
      {placeMode && (
        <div className="absolute inset-x-2 bottom-2 z-[500] rounded-xl bg-warn px-3 py-2 text-center text-sm font-semibold text-ink-950">
          Tap the map to place the {placeMode} of the green
        </div>
      )}
    </div>
  )
}
