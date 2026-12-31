import { skiDestinations, skiMaps, type SkiId, type SkiMapId } from '@/pages/dev-ski-hills/skiDestinations'

export type { SkiId, SkiMapId }
export const skiEntry = {
  id: 'ski-hills',
  title: 'Ski Hills',
  summary: 'Trail maps and downhill simulator',
  tone: 'sky',
} as const
export const hills = Object.values(skiDestinations)
export type SkiDestination = (typeof skiMaps)[SkiMapId]
export const firstHill = hills[0].id
export function matchingHills(search: string) {
  const words = search.trim().toLowerCase().split(/\s+/)
  return Object.values(skiMaps).filter((h) => {
    const terms = h.ride
      ? skiEntry.summary + ' snowboard lifts runs'
      : 'trail maps cross country cross-country grooming online'
    const index = [skiEntry.title, terms, h.name, h.place].join(' ').toLowerCase()
    return words.every((word) => index.includes(word))
  })
}

/** Where the site keeps the hills (`scripts/ski-hills/build-field-files.mjs`), and the format this app reads. */
export const HILL_FILES = '/data/ski-hills/'
const FORMAT = 1
export const ELEVATION = 'elevation.pmtiles'
const REQUIRED = [
  'map.json',
  'trees.bin',
  'cover-day.webp',
  'cover-night.webp',
  ELEVATION,
  'ride/hill.json',
  'ride/forest.geojson',
  'ride/roads.geojson',
  'ride/buildings.geojson',
]
const MAX_FILE = 64 * 1024 * 1024

export type SkiFile = { path: string; bytes: number; sha256: string }
/** One hill as it was published: every file belongs to the same version. */
export type HillFiles = { version: string; files: Record<string, SkiFile> }

/** One hill's files, checked: the names reach the file system and the addresses the network. */
export function readHillFiles(raw: unknown): HillFiles {
  const hill = raw as HillFiles | undefined
  const files = hill?.files
  if (!hill || !files || typeof files !== 'object' || !/^[0-9a-f]{12}$/.test(hill.version))
    throw Error('This hill is not available.')
  for (const [name, file] of Object.entries(files))
    if (
      !/^(?:ride\/)?[a-z0-9-]+\.[a-z0-9]+$/.test(name) ||
      !/^[a-z0-9-]+\/[a-z0-9-]+\.[a-z0-9]+$/.test(file?.path) ||
      !/^[0-9a-f]{64}$/.test(file.sha256) ||
      !Number.isInteger(file.bytes) ||
      file.bytes <= 0 ||
      file.bytes > MAX_FILE
    )
      throw Error('Invalid file list for this hill.')
  if (REQUIRED.some((name) => !files[name])) throw Error('This hill is missing files.')
  return { version: hill.version, files }
}

export function readHillIndex(raw: unknown, id: SkiId): HillFiles {
  const index = raw as { format?: unknown; hills?: Record<string, unknown> } | null
  if (index?.format !== FORMAT) throw Error('Update PGMaps Field to open this hill.')
  return readHillFiles(index.hills?.[id])
}

export const hillBytes = ({ files }: HillFiles) => Object.values(files).reduce((sum, file) => sum + file.bytes, 0)

/** The files the simulator reads, by the names it knows them by. */
export const rideNames = ({ files }: HillFiles) =>
  Object.keys(files).flatMap((name) => (name.startsWith('ride/') ? [name.slice(5)] : []))

export type Sha = (data: Uint8Array) => Promise<string>

export async function verifyBytes(name: string, file: SkiFile, bytes: Uint8Array, sha: Sha) {
  if (bytes.byteLength !== file.bytes || (await sha(bytes)) !== file.sha256)
    throw Error('Invalid hill data in ' + name + '.')
}

/** The caller publishes the staging directory only after all files have passed verification. */
export async function transferHill(
  hill: HillFiles,
  signal: AbortSignal,
  read: (name: string, received: (bytes: number) => void) => Promise<Uint8Array>,
  sha: Sha,
  write: (name: string, data: Uint8Array) => Promise<void>,
  progress: (fraction: number) => void,
) {
  const total = hillBytes(hill)
  let done = 0
  for (const [name, file] of Object.entries(hill.files)) {
    if (signal.aborted) throw Error('Cancelled')
    const data = await read(name, (bytes) => progress(Math.min(done + bytes, done + file.bytes) / total))
    await verifyBytes(name, file, data, sha)
    if (signal.aborted) throw Error('Cancelled')
    await write(name, data)
    if (signal.aborted) throw Error('Cancelled')
    done += file.bytes
    progress(done / total)
  }
}
