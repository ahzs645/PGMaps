/**
 * A trip package: a zip (or a bare JSON file) with one `trip-options.json` and whatever else belongs to the trip, such
 * as photos, notes or the planner that wrote it. Opening reads that one file; exporting puts the new one back and
 * leaves the rest as it was. Works in a browser and in Node.
 */
import { strFromU8, strToU8, unzipSync, zipSync, type Zippable } from 'fflate'
import { AGENT_GUIDE } from './agentGuide'
import { TRIP_OPTIONS_FILE, readTripOptions, type TripOptions } from './model'
import { tripMarkdown } from './summary'

export const MAX_PACKAGE_BYTES = 200 * 1024 * 1024
export const PLAN_FILE = 'TRIP-PLAN.md'
export const GUIDE_FILE = 'TRIP-OPTIONS-AGENTS.md'

export interface OpenedPackage {
  trip: TripOptions
  /** The folder the trip file sits in, '' or ending in '/'. Null for a bare JSON file. */
  root: string | null
}

const isZip = (bytes: Uint8Array) => bytes[0] === 0x50 && bytes[1] === 0x4b
const parse = (bytes: Uint8Array) => {
  try {
    return JSON.parse(strFromU8(bytes)) as unknown
  } catch {
    throw Error(`${TRIP_OPTIONS_FILE} is not valid JSON.`)
  }
}

export function openTripPackage(bytes: Uint8Array): OpenedPackage {
  if (bytes.length > MAX_PACKAGE_BYTES) throw Error('Choose a package up to 200 MB.')
  if (!isZip(bytes)) return { trip: readTripOptions(parse(bytes)), root: null }
  const found = unzipSync(bytes, {
    filter: ({ name, originalSize }) =>
      (name === TRIP_OPTIONS_FILE || name.endsWith('/' + TRIP_OPTIONS_FILE)) && originalSize < MAX_PACKAGE_BYTES,
  })
  // The outermost one, when a package holds an older package's folder.
  const [name] = Object.keys(found).sort((a, b) => a.split('/').length - b.split('/').length)
  if (!name) throw Error(`This zip has no ${TRIP_OPTIONS_FILE}. Generate one first (docs/trip-options.md).`)
  return { trip: readTripOptions(parse(found[name])), root: name.slice(0, -TRIP_OPTIONS_FILE.length) }
}

/** Files of a package by their path from the trip file, only those asked for. */
export function readPackageFiles(bytes: Uint8Array, root: string, paths: Iterable<string>): Map<string, Uint8Array> {
  const wanted = new Set([...paths].map((path) => root + path))
  const found = unzipSync(bytes, { filter: ({ name, originalSize }) => wanted.has(name) && originalSize < 30e6 })
  return new Map(Object.entries(found).map(([name, data]) => [name.slice(root.length), data]))
}

export const tripJson = (trip: TripOptions) => JSON.stringify(trip) + '\n'

const PACKED = /\.(jpe?g|png|webp|gif|avif|zip|pdf|mp4|woff2?)$/i

const unpacked = (bytes: Uint8Array): Zippable =>
  Object.fromEntries(
    Object.entries(unzipSync(bytes)).flatMap(([name, data]) =>
      // A folder is an empty entry; photos are packed already, so packing them again only takes time.
      name.endsWith('/') ? [] : [[name, [data, { level: PACKED.test(name) ? 0 : 6 }]]],
    ),
  )

/** The package with more files beside its trip file, and everything else as it was. */
export function addToPackage(bytes: Uint8Array, root: string, files: Record<string, Uint8Array>): Uint8Array {
  const added = Object.fromEntries(Object.entries(files).map(([name, data]) => [root + name, data]))
  return zipSync({ ...unpacked(bytes), ...added })
}

/**
 * The package again with the trip as it is now, the plan in words and the agent guide. `original` is the zip it was
 * opened from; without one the package is just those three files.
 */
export function exportTripPackage(trip: TripOptions, original?: { bytes: Uint8Array; root: string }): Uint8Array {
  const root = original?.root ?? ''
  const files = original ? unpacked(original.bytes) : {}
  files[root + TRIP_OPTIONS_FILE] = strToU8(tripJson(trip))
  files[root + PLAN_FILE] = strToU8(tripMarkdown(trip))
  files[root + GUIDE_FILE] = strToU8(AGENT_GUIDE)
  return zipSync(files)
}

export const packageName = (trip: TripOptions, extension: 'zip' | 'json') =>
  `${
    trip.title
      .normalize('NFKD')
      .replace(/[^\w]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 60) || 'trip'
  }.${extension}`
