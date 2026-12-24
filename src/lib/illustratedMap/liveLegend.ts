/**
 * The live illustrated map's legend as data: which rows switch what, and which of the drawing's
 * pieces a row finds. The drawing has no key of its own, so every sign here is taken from the
 * drawing itself. No DOM.
 */
import type { LiveIllustration } from './liveGeography'

export type LegendLayerId = 'hatching' | 'highways' | 'connections' | 'rivers' | 'trees' | 'mountains'

/** What the legend's rows read and write: the workshop's own layer switches, so both always agree. */
export interface LegendSwitches {
  layers: { hatching: boolean; roads: boolean }
  detail: { highways: boolean; connections: boolean; rivers: boolean; trees: boolean; mountains: boolean }
}

export function legendShows(id: LegendLayerId, { layers, detail }: LegendSwitches): boolean {
  if (id === 'hatching') return layers.hatching
  return detail[id] && (layers.roads || (id !== 'highways' && id !== 'connections'))
}

/**
 * One row pressed. The two kinds of road share the workshop's *Highways and connections* switch: the
 * last one off turns that off, and leaves both to come back with it.
 */
export function toggleLegend<T extends LegendSwitches>(from: T, id: LegendLayerId): T {
  const shown = !legendShows(id, from)
  if (id === 'hatching') return { ...from, layers: { ...from.layers, hatching: shown } }
  if (id !== 'highways' && id !== 'connections') return { ...from, detail: { ...from.detail, [id]: shown } }
  const highways = id === 'highways' ? shown : legendShows('highways', from)
  const connections = id === 'connections' ? shown : legendShows('connections', from)
  const roads = highways || connections
  return {
    ...from,
    layers: { ...from.layers, roads },
    detail: { ...from.detail, highways: highways || !roads, connections: connections || !roads },
  }
}

/** A sign of the drawing, and every piece on the map that bears it. */
export interface LegendLandmark {
  id: string
  label: string
  /** The first piece, whose drawing the row shows. */
  sign: LiveIllustration
  pieces: LiveIllustration[]
}

/** What a sign is called where its drawing's own title is not a name for a reader. */
const LABELS: Readonly<Record<string, string>> = {
  'motif-birds': 'Birds',
  'motif-gondola': 'Gondola',
  'motif-hiker': 'Hiking',
  'motif-cyclist': 'Cycling',
  'motif-wine-glasses': 'Wineries',
  'motif-fishing-boat': 'Fishing',
  'motif-mountain-range': 'The Rockies',
  'place-victoria': 'Mile 0, Victoria',
}
/** The places whose mark is a sign of its own; the rest are small dots beside their names. */
const MARKED_PLACES = new Set([
  'place-vancouver',
  'place-victoria',
  'place-golden',
  'place-fernie',
  'place-mount-robson',
])
const FLAGS = new Set(['place-golden', 'place-fernie', 'place-mount-robson'])

/** The drawing's signs, each once: destinations, then things to see and do, then highways by number. */
export function legendLandmarks(pieces: readonly LiveIllustration[]): LegendLandmark[] {
  const found = new Map<string, LegendLandmark>()
  for (const piece of pieces) {
    let id = piece.id
    let label = LABELS[id] ?? piece.title
    if (piece.kind === 'shield') id = label = piece.title
    else if (piece.kind === 'place' && FLAGS.has(piece.id)) [id, label] = ['flags', 'Destinations']
    else if (piece.kind === 'place' ? !MARKED_PLACES.has(id) : piece.kind !== 'motif') continue
    // Waves and the grove are texture: the woods have a row of their own.
    if (id.startsWith('motif-wave') || id === 'motif-grove') continue
    const landmark = found.get(id)
    if (landmark) landmark.pieces.push(piece)
    else found.set(id, { id, label, sign: piece, pieces: [piece] })
  }
  const order = ({ sign }: LegendLandmark) => (sign.kind === 'place' ? 0 : sign.kind === 'motif' ? 1 : 2)
  return [...found.values()].sort(
    (a, b) => order(a) - order(b) || a.label.localeCompare(b.label, 'en', { numeric: true }),
  )
}
