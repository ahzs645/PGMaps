import type { FieldLegend } from '../fields'
import { PALETTE, REFLECTIVITY_STOPS } from '../storm/transfer'
import { RADAR_OFFSET, RADAR_SCALE } from './types'
import { MAX_TABLE_BYTES, WXTOOLS_TABLES, wxtoolsUrl, type WxtoolsTable } from './wxtoolsTables'

export interface ReflectivityPalette {
  name: string
  source?: WxtoolsTable
  /** RGBA bytes indexed by native reflectivity code. */
  colors: Uint8Array
  step?: number
  high: number
}

interface Stop {
  dbz: number
  color: number[]
  end?: number[]
}

const dbzAt = (code: number) => (code - RADAR_OFFSET) / RADAR_SCALE
const byte = (value: number) => Math.min(255, Math.max(0, Math.round(value)))

export function paletteVisible(colors: Uint8Array, minimum: number) {
  const first = Math.max(2, Math.ceil(minimum * RADAR_SCALE + RADAR_OFFSET))
  for (let code = first; code < 256; code++) if (colors[4 * code + 3]) return true
  return false
}

/** GRLevelX text syntax, following PGMaps' colour-table reader. Only the
 * dBZ style changes. The native values never get remapped.
 */
export function parsePalette(text: string, name: string): ReflectivityPalette {
  const stops: Stop[] = []
  let step: number | undefined
  for (const [index, raw] of text.split(/\r\n?|\n/).entries()) {
    const line = raw.replace(/[;#].*$/, '').trim()
    const colon = line.indexOf(':')
    if (colon < 0) continue
    const key = line.slice(0, colon).trim().toLowerCase()
    const rest = line.slice(colon + 1).trim()
    if (key === 'units' && rest && rest.toLowerCase() !== 'dbz') {
      throw new Error('Choose a radar reflectivity palette in dBZ.')
    }
    if (key === 'step' && Number(rest) >= 0.5 && Number(rest) <= 100) step = Number(rest)
    // Skip free-text credits, product metadata and non-reflectivity flags.
    if (!/^(solid)?colou?r4?$/.test(key)) continue
    const width = key.endsWith('4') ? 4 : 3
    const [dbz, ...channels] = rest
      .split(/[\s,]+/)
      .filter(Boolean)
      .map(Number)
    if (
      !Number.isFinite(dbz) ||
      !channels.every(Number.isFinite) ||
      (channels.length !== width && channels.length !== 2 * width)
    ) {
      throw new Error(`Line ${index + 1} needs a dBZ value and ${width} or ${2 * width} colour channels.`)
    }
    const rgba = (i: number) => [...channels.slice(i, i + 3), width === 3 ? 255 : channels[i + 3]].map(byte)
    const color = rgba(0)
    const end = key.startsWith('solid') ? color : channels.length === 2 * width ? rgba(width) : undefined
    stops.push({ dbz, color, end })
  }
  if (!stops.length) throw new Error('The palette contains no Color or SolidColor entries.')
  // Stable ordering preserves discontinuities at repeated thresholds.
  stops.sort((a, b) => a.dbz - b.dbz)
  const colors = new Uint8Array(256 * 4)
  let index = 0
  for (let code = 2; code < 256; code++) {
    const dbz = dbzAt(code)
    if (dbz < stops[0].dbz) continue
    while (index + 1 < stops.length && stops[index + 1].dbz <= dbz) index++
    const start = stops[index]
    const next = stops[index + 1]
    const end = start.end ?? next?.color ?? start.color
    const t = next ? (dbz - start.dbz) / (next.dbz - start.dbz) : 0
    for (let channel = 0; channel < 4; channel++) {
      colors[4 * code + channel] = byte(start.color[channel] + t * (end[channel] - start.color[channel]))
    }
  }
  if (!paletteVisible(colors, dbzAt(2)))
    throw new Error('This palette has no visible colours in the Level II reflectivity range.')
  const high = Math.min(dbzAt(255), Math.max(80, Math.ceil(stops[stops.length - 1].dbz)))
  return { name, colors, high, step }
}

export async function readPalette(file: File) {
  if (file.size > MAX_TABLE_BYTES) throw new Error('Choose a palette of 64 KiB or less.')
  return parsePalette(await file.text(), file.name)
}

/** Only resolve a known ID, including when a caller passes a URL or path.
 * Bound the decoded body even for compressed or chunked responses.
 */
export async function readWxTools(id: string, signal: AbortSignal): Promise<ReflectivityPalette> {
  const source = WXTOOLS_TABLES.find((table) => table.id === id)
  if (!source) throw new Error('Choose a listed WxTools palette.')
  const response = await fetch(wxtoolsUrl(source.file), {
    credentials: 'omit',
    referrerPolicy: 'no-referrer',
    cache: 'no-store',
    redirect: 'error',
    signal,
  })
  if (!response.ok || !response.body) throw new Error(`Unable to load ${source.name} (HTTP ${response.status}).`)
  const reader = response.body.getReader()
  const bytes = new Uint8Array(MAX_TABLE_BYTES)
  let used = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    if (used + value.length > MAX_TABLE_BYTES) {
      await reader.cancel()
      throw new Error('WxTools palette exceeds 64 KiB.')
    }
    bytes.set(value, used)
    used += value.length
  }
  return { ...parsePalette(new TextDecoder().decode(bytes.subarray(0, used)), source.name), source }
}

function hex(colors: Uint8Array, code: number) {
  let value = '#'
  for (let i = code * 4; i < code * 4 + 4; i++) value += colors[i].toString(16).padStart(2, '0')
  return value
}

/** A single set of physical stops drives both the map and capture legends.
 * Clip the axis at the active minimum, including between default stops.
 */
export function reflectivityLegend(minimum: number, table: ReflectivityPalette | null): FieldLegend {
  const first = Math.max(2, Math.ceil(Math.min(minimum, 70) * RADAR_SCALE + RADAR_OFFSET))
  const low = dbzAt(first)
  const high = table?.high ?? 80
  const tick = (value: number) => ({ value, position: (100 * (value - low)) / (high - low) })
  const stops: FieldLegend['stops'] = []
  if (table) {
    // Match the half-dBZ codes exactly, including transparent intervals
    // and abrupt class breaks. A solid band has identical end colours.
    let color = hex(table.colors, first)
    stops.push({ ...tick(low), color })
    for (let code = first + 1; dbzAt(code) <= high; code++) {
      const next = hex(table.colors, code)
      if (next === color) continue
      const boundary = tick((dbzAt(code) + dbzAt(code - 1)) / 2)
      stops.push({ ...boundary, color }, { ...boundary, color: next })
      color = next
    }
    stops.push({ ...tick(high), color })
  } else {
    stops.push({ ...tick(low), color: hex(PALETTE, first) })
    for (const [value, color] of REFLECTIVITY_STOPS) if (value > low) stops.push({ ...tick(value), color })
  }
  const span = high - low
  const step = table?.step ?? [1, 2, 5, 10, 20, 25].find((value) => value >= span / 6) ?? 25
  const interval = step * Math.ceil(span / (6 * step))
  const ticks = [tick(low)]
  for (let i = Math.ceil(low / interval); i * interval < high; i++) {
    const value = Number((i * interval).toFixed(2))
    if (value - low >= span / 8 && high - value >= span / 8) ticks.push(tick(value))
  }
  ticks.push(tick(high))
  const name = table?.name.replace(/\.(pal|txt)$/i, '') ?? ''
  const short = name.length > 15 ? name.slice(0, 14) + '…' : name
  return {
    label: short ? 'Max · ' + short : 'Column maximum',
    unit: 'dBZ',
    ticks,
    stops,
    gradient:
      'linear-gradient(to right, ' + stops.map(({ color, position }) => color + ' ' + position + '%').join(', ') + ')',
  }
}
