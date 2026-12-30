/**
 * Formation tops from the oil and gas wells of northeast BC, for layers far below what a report's own holes reach.
 * The BC Energy Regulator's file may not be republished, so a person downloads it and opens it on their own device.
 * Free of DOM access. Rules in docs/drillhole-explorer.md ("Deep layers").
 */
import { strFromU8, unzipSync } from 'fflate'
import { parseCsvRows } from '@/lib/parseCsv'
import { eastOf, southOf, type Frame, type PlacedHole, type Point } from './geometry'
import type { LayerHole } from './layers'
import { PackageError } from './package'

export const DEEP_WELLS_URL = 'https://iris.bc-er.ca/download/drill_csv.zip'
const FILES = ['wells.csv', 'drill_ev.csv', 'form_top.csv', 'codes.csv'] as const
/** The four files come to about 45 MB. */
const MOST_BYTES = 400 * 1024 * 1024
const WRONG_FILE = 'This is not the well data. Choose drill_csv.zip from the BC Energy Regulator.'

export interface DeepWell {
  id: string
  lon: number
  lat: number
  /** Metres above sea level. */
  ground: number
  /** Where the hole ends, above sea level. */
  end: number
  /** Each formation by its place in `names`, and how high its top is above sea level. */
  tops: [name: number, elevation: number][]
}
export interface DeepWells {
  names: string[]
  wells: DeepWell[]
}

/** Degrees, minutes and seconds run together, in hundredths of a second: 49084860 is 49° 08′ 48.60″. */
export function degreesOf(text: string): number {
  const value = Number(text) / 100
  if (!text.trim() || !Number.isFinite(value)) return NaN
  const whole = Math.floor(value)
  return (
    Math.floor(whole / 10000) + (Math.floor(whole / 100) % 100) / 60 + (value - Math.floor(whole / 100) * 100) / 3600
  )
}

const titled = (name: string) => {
  const text = name.trim().toLowerCase()
  return text.charAt(0).toUpperCase() + text.slice(1)
}

function tableOf(bytes: Uint8Array, columns: readonly string[]) {
  // A title line comes before the headings.
  const [, heading = [], ...rows] = parseCsvRows(strFromU8(bytes, true))
  const places = columns.map((column) =>
    heading.findIndex((each) => each.trim().toLowerCase() === column.toLowerCase()),
  )
  if (places.includes(-1)) throw new PackageError(WRONG_FILE)
  return rows.map((row) => places.map((place) => (row[place] ?? '').trim()))
}

/** Upright wells only: the file gives a slanted one's depths, but not where it was at each. */
export function readDeepWells(bytes: Uint8Array): DeepWells {
  let files: Record<string, Uint8Array>
  let total = 0
  const plain = (name: string) => name.split('/').at(-1)!.toLowerCase()
  try {
    files = unzipSync(bytes, {
      filter: ({ name, originalSize }) => {
        if (!FILES.some((file) => file === plain(name))) return false
        total += originalSize
        return total <= MOST_BYTES
      },
    })
  } catch {
    throw new PackageError(WRONG_FILE)
  }
  const [wells, drilled, tops, codes] = FILES.map((file) => {
    const found = Object.keys(files).find((name) => plain(name) === file)
    if (!found) throw new PackageError(WRONG_FILE)
    return files[found]
  })
  const spoken = new Map(
    tableOf(codes, ['Table ID', 'Code', 'Description']).flatMap(([table, code, name]) =>
      table === 'FORT' && name && name !== 'T.D.' ? [[code, titled(name)] as const] : [],
    ),
  )
  const first = new Map(
    tableOf(drilled, ['WA NUM', 'Drilling Event', 'Kb Elev (m)', 'Td Depth (m)']).flatMap(
      ([id, event, floor, depth]) =>
        event === '00' && Number(floor) > 0 ? [[id, { floor: Number(floor), depth: Number(depth) }] as const] : [],
    ),
  )
  const held = new Map<string, DeepWell & { depths: Map<string, number> }>()
  for (const [id, north, west, slanted, level] of tableOf(wells, [
    'WA Num',
    'Surf Nad83 Lat',
    'Surf Nad83 Long',
    'Directional Flag',
    'Ground Elevtn',
  ])) {
    const drill = first.get(id)
    const [lat, lon] = [degreesOf(north), -degreesOf(west)]
    if (!drill || slanted !== 'N' || !(lat > 48) || !(lon < -110)) continue
    held.set(id, {
      id,
      lon,
      lat,
      ground: Number(level) > 0 ? Number(level) : drill.floor,
      end: drill.floor - drill.depth,
      tops: [],
      depths: new Map(),
    })
  }
  for (const [id, event, code, depth] of tableOf(tops, [
    'Wa_num',
    'Drillng_event_seq',
    'Formtn_code',
    'Meas_formtn_top_depth',
  ])) {
    const well = held.get(id)
    if (well && event === '00' && spoken.has(code) && Number(depth) > 0) well.depths.set(code, Number(depth))
  }
  const names: string[] = []
  const placeOf = new Map<string, number>()
  const place = (code: string) => {
    let at = placeOf.get(code)
    if (at === undefined) {
      at = names.push(spoken.get(code)!) - 1
      placeOf.set(code, at)
    }
    return at
  }
  return {
    names,
    wells: [...held.values()].flatMap(({ depths, ...well }) => {
      const { floor } = first.get(well.id)!
      const found = [...depths]
        .sort((a, b) => a[1] - b[1])
        .map(([code, depth]): DeepWell['tops'][number] => [place(code), Number((floor - depth).toFixed(1))])
      return found.length ? [{ ...well, end: Math.min(well.end, found.at(-1)![1]), tops: found }] : []
    }),
  }
}

/** Distances offered, in metres. */
export const DEEP_REACHES = [5000, 10_000, 20_000] as const
/** Wells enough to draw from. */
const ENOUGH = 5
/** The nearest are enough: a place is worked out from twelve at most. */
const MOST_NEAR = 200
/** How far past the report's holes the deep layers run. */
const AROUND_M = 300

/** The wells within the longest reach of a report's holes, told as holes for `layerModel`, and the usual reach. */
export function deepHoles({ names, wells }: DeepWells, frame: Frame): { holes: LayerHole[]; reach: number } {
  const most = DEEP_REACHES[DEEP_REACHES.length - 1]
  const near = wells
    .flatMap((well) => {
      const [east, south] = [eastOf(frame, well.lon), southOf(frame, well.lat)]
      const away = Math.hypot(east, south)
      return away <= most ? [{ well, east, south, away }] : []
    })
    .sort((a, b) => a.away - b.away)
    .slice(0, MOST_NEAR)
  const holes = near.map(({ well, east, south }): LayerHole => {
    const at = (elevation: number): Point => [east, elevation - frame.level, south]
    return {
      id: well.id,
      topsOnly: true,
      top: at(well.ground),
      end: at(well.end),
      rock: null,
      shortOfRock: false,
      underground: false,
      beds: well.tops.map(([name, elevation], index) => ({
        key: names[name].toLowerCase(),
        name: names[name],
        loose: false,
        top: at(elevation),
        base: at(well.tops[index + 1]?.[1] ?? well.end),
        worn: false,
        open: index === well.tops.length - 1,
      })),
    }
  })
  const reach = DEEP_REACHES.find((metres) => near.filter(({ away }) => away <= metres).length >= ENOUGH) ?? most
  return { holes, reach }
}

/** The corners of the ground a deep model is drawn under: the report's own, not the wells'. */
export function groundOver(placed: readonly PlacedHole[]): Point[] {
  const [xs, ys] = [placed.map(({ top }) => top[0]), placed.map(({ top }) => top[2])]
  const [west, east] = [Math.min(...xs) - AROUND_M, Math.max(...xs) + AROUND_M]
  const [north, south] = [Math.min(...ys) - AROUND_M, Math.max(...ys) + AROUND_M]
  return [
    [west, 0, north],
    [east, 0, north],
    [west, 0, south],
    [east, 0, south],
  ]
}
