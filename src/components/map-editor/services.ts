import { useState } from 'react'
import { coords, type EditorPath, type LngLat } from './document'
import type { MapEditorController } from './use-map-editor'

export function useRoute(ed: MapEditorController) {
  const [busy, set] = useState(false)
  async function snap(item: EditorPath, mode: string) {
    set(true)
    try {
      const request = {
        locations: item.points.map(([lon, lat]) => ({ lon, lat })),
        costing: mode === 'Walk' ? 'pedestrian' : 'auto',
        shape_format: 'geojson',
      }
      const response = await fetch(
        'https://valhalla1.openstreetmap.de/route?json=' + encodeURIComponent(JSON.stringify(request)),
        { signal: AbortSignal.timeout(20000) },
      )
      if (!response.ok) throw Error()
      const data = await response.json()
      const pts = coords
        .array()
        .min(2)
        .max(50000)
        .parse(
          data.trip.legs.flatMap((leg: { shape: GeoJSON.LineString }, i: number) =>
            leg.shape.coordinates.slice(i ? 1 : 0),
          ),
        )
      ed.update(item, { points: pts })
    } catch {
      ed.notify('Routing unavailable or no route found. Your original path is unchanged.')
    } finally {
      set(false)
    }
  }
  return { busy, snap }
}
export async function places(query: string, box?: [LngLat, LngLat]) {
  const p = new URLSearchParams({ q: query, limit: '6', lang: 'en' })
  if (box) p.set('bbox', box.flat().join(','))
  const response = await fetch('https://photon.komoot.io/api/?' + p, { signal: AbortSignal.timeout(12000) })
  if (!response.ok) throw Error()
  const { features } = (await response.json()) as GeoJSON.FeatureCollection<GeoJSON.Point>
  return features.map((f) => ({
    lngLat: coords.parse(f.geometry.coordinates),
    label: [f.properties?.name, f.properties?.city, f.properties?.country].filter(Boolean).join(', ').slice(0, 500),
  }))
}

// Browser Prompt API keeps writing, prompts and extracted image colors on the device.
type LocalAI = {
  availability: () => Promise<string>
  create: () => Promise<{ prompt: (s: string) => Promise<string>; destroy: () => void }>
}
export async function promptJSON(prompt: string) {
  const model = (globalThis as typeof globalThis & { LanguageModel?: LocalAI }).LanguageModel
  if (!model || (await model.availability()) !== 'available')
    throw Error('No on-device language model is ready in this browser.')
  const session = await model.create()
  try {
    const text = await session.prompt(prompt + ' Return only the requested JSON array.')
    return JSON.parse(text.slice(text.indexOf('['), text.lastIndexOf(']') + 1)) as unknown
  } finally {
    session.destroy()
  }
}
