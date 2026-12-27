/**
 * What the phone holds, as documents for `@/lib/offlineSearch`. Nothing is asked of a network. The records of
 * downloaded maps are read once and kept until a download changes; what a person edits is read each time.
 */
import { geometryCentre } from '@/lib/library/geometry'
import {
  itemLabel,
  LIBRARY_KIND_LABELS,
  normaliseContent,
  type LibraryContent,
  type LibraryItem,
} from '@/lib/library/model'
import { mapApp } from '@/lib/mapApps/catalogue'
import { miniMapRowDetails, miniMapRowTitle, type MiniMapRow } from '@/lib/mapApps/miniMapIndex'
import { boundsFor, type Place, type SavedPlace } from '@/lib/mapApps/places'
import { SearchIndex, topicsOf, type SearchDoc, type SearchTopic } from '@/lib/offlineSearch'
import { planItems } from '@/maps/outdoors/planLibrary'
import type { OutdoorsPlan } from '@/maps/outdoors/planModel'
import type { FieldNote } from '@/lib/fieldNotes/notebook'
import { readMiniMapIndex, type SavedMiniApp } from '../miniapps/files'
import type { Area } from '../offline/area'
import { readArea } from '../offline/files'

export type SearchRef =
  | { type: 'favourite'; item: SavedPlace }
  | { type: 'download'; area: Area }
  | { type: 'mini-map'; app: SavedMiniApp }
  | { type: 'item'; item: LibraryContent }
  | { type: 'note'; note: FieldNote }
  /** A record is read again when it is opened: keeping every one would hold whole downloads in memory. */
  | { type: 'record'; area: Area; index: number }
  | { type: 'feature'; app: SavedMiniApp; layer: string; id: number }

export interface OwnSources {
  favourites: readonly SavedPlace[]
  downloads: readonly Area[]
  miniMaps: readonly SavedMiniApp[]
  library: readonly LibraryItem[]
  plan?: OutdoorsPlan
  notes: readonly FieldNote[]
}

const middle = (b: readonly [number, number, number, number]): [number, number] => [
  (b[0] + b[2]) / 2,
  (b[1] + b[3]) / 2,
]

function contentDoc(item: LibraryContent, source: string): SearchDoc<SearchRef> {
  const kind = LIBRARY_KIND_LABELS[item.kind]
  const words = [kind, item.tags.join(' '), item.notes].join(' ')
  const topics: SearchTopic[] = ['yours', ...topicsOf(kind + ' ' + itemLabel(item) + ' ' + item.tags.join(' '))]
  if ((item.kind === 'route' || item.kind === 'track') && !topics.includes('trails')) topics.push('trails')
  return {
    title: itemLabel(item),
    text: words,
    topics,
    at: geometryCentre(item.geometry) ?? undefined,
    source,
    ref: { type: 'item', item },
  }
}

export function ownIndex({ favourites, downloads, miniMaps, library, plan, notes }: OwnSources) {
  const index = new SearchIndex<SearchRef>()
  for (const item of library)
    if (!item.deleted) {
      const doc = contentDoc(item, 'Library')
      index.add({ ...doc, text: [doc.text, ...(item.visits ?? []).map((v) => v.note)].join(' ') })
    }
  if (plan)
    for (const input of planItems(plan)) {
      const item = normaliseContent(input, Infinity)
      if (item) index.add(contentDoc(item, plan.name || 'Trip plan'))
    }
  for (const note of notes)
    index.add({
      title: note.title || note.category || note.kind,
      text: [note.category, note.note, note.caption].filter(Boolean).join(' '),
      topics: ['yours', ...topicsOf([note.title, note.category].filter(Boolean).join(' '))],
      at: note.points[0] && [note.points[0][0], note.points[0][1]],
      source: 'Field notes',
      ref: { type: 'note', note },
    })
  for (const item of favourites)
    index.add({
      title: item.title,
      topics: ['yours'],
      at: item.project ? undefined : [item.camera.lng, item.camera.lat],
      source: 'Favourite · ' + (item.project ? 'Project guide' : mapApp(item.mode).title),
      ref: { type: 'favourite', item },
    })
  for (const area of downloads)
    index.add({
      title: area.name,
      topics: ['maps'],
      at: middle(area.bounds),
      source: 'Download · ' + mapApp(area.mode).title,
      ref: { type: 'download', area },
    })
  for (const app of miniMaps)
    index.add({
      title: app.manifest.title,
      topics: ['maps'],
      at: middle(app.manifest.bounds),
      source: 'Mini map',
      ref: { type: 'mini-map', app },
    })
  return index
}

function recordDoc(area: Area, place: Place, index: number): SearchDoc<SearchRef> {
  const bounds = place.geometry && boundsFor(place.geometry)
  return {
    title: place.title,
    text: [place.layer, place.legendLabel, ...place.detail].filter(Boolean).join(' '),
    topics: topicsOf([place.layer, place.legendLabel, place.title].filter(Boolean).join(' · ')),
    at: bounds && middle(bounds),
    source: place.layer + ' · ' + area.name,
    ref: { type: 'record', area, index },
  }
}

function featureDoc(app: SavedMiniApp, row: MiniMapRow): SearchDoc<SearchRef> {
  const layer = app.manifest.layers.find((l) => l.id === row.layer)
  const topics = topicsOf([layer?.label, row.name].filter(Boolean).join(' · '))
  if (layer?.geometry === 'line' && row.trail && !topics.includes('trails')) topics.push('trails')
  return {
    title: miniMapRowTitle(row, app.manifest),
    text: [layer?.label, miniMapRowDetails(row)].filter(Boolean).join(' '),
    topics,
    at: middle(row.bounds),
    source: (layer?.label ?? 'Feature') + ' · ' + app.manifest.title,
    ref: { type: 'feature', app, layer: row.layer, id: row.id },
  }
}

const kept = new Map<string, SearchIndex<SearchRef>>()
/** Documents indexed before letting the screen draw again. */
const SLICE = 400
const breathe = () => new Promise<void>((resolve) => setTimeout(resolve, 0))

async function fill(docs: number, doc: (i: number) => SearchDoc<SearchRef>, signal: AbortSignal) {
  const index = new SearchIndex<SearchRef>()
  for (let i = 0; i < docs; i++) {
    if (i % SLICE === 0) {
      await breathe()
      if (signal.aborted) throw Error('Cancelled')
    }
    index.add(doc(i))
  }
  return index
}

/**
 * The records inside every download and mini map, one index each. A copy that cannot be read is named and
 * left out; the others are still searched. `ready` is told after each, so results grow while the rest load.
 */
export async function recordIndexes(
  downloads: readonly Area[],
  miniMaps: readonly SavedMiniApp[],
  signal: AbortSignal,
  ready: (indexes: SearchIndex<SearchRef>[], unread: string[]) => void,
) {
  const indexes: SearchIndex<SearchRef>[] = []
  const unread: string[] = []
  const wanted = new Set<string>()
  async function take(key: string, name: string, read: () => Promise<SearchIndex<SearchRef>>) {
    if (signal.aborted) return
    wanted.add(key)
    try {
      const index = kept.get(key) ?? (await read())
      kept.set(key, index)
      indexes.push(index)
    } catch {
      if (signal.aborted) return
      unread.push(name)
    }
    if (!signal.aborted) ready([...indexes], [...unread])
  }
  for (const area of downloads)
    if (area.records)
      await take(area.id + ' ' + area.savedAt, area.name, async () => {
        const { places } = await readArea(area)
        return fill(places.length, (i) => recordDoc(area, places[i], i), signal)
      })
  for (const app of miniMaps)
    await take(app.uri, app.manifest.title, async () => {
      const rows = (await readMiniMapIndex(app)) ?? []
      return fill(rows.length, (i) => featureDoc(app, rows[i]), signal)
    })
  // A removed or replaced download's records go with it.
  if (!signal.aborted) for (const key of kept.keys()) if (!wanted.has(key)) kept.delete(key)
}
