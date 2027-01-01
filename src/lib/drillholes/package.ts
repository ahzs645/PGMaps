import { strFromU8, unzipSync, zipSync } from 'fflate'
import { parseCsvRows } from '@/lib/parseCsv'

/**
 * The drillhole data package: one zip a person opens on `/dev/drillholes`
 * (docs/drillhole-explorer.md). The data has no licence to republish, so the site ships none of it.
 * Free of DOM access.
 */
export const PACKAGE_FORMAT = 'pgmaps-drillholes'
export const PACKAGE_VERSION = 1
/** Logs and assays are split by report number, so opening a hole parses one part in sixteen. */
export const PARTS = 16
/** Far above the real package (5 MB, 15 MB unpacked); stops a wrong or damaged zip filling memory. */
const MAX_UNPACKED_BYTES = 200 * 1024 * 1024

const COLUMNS = {
  reports: ['ar', 'year', 'lat', 'lon', 'work', 'holes', 'files', 'name'],
  collars: ['id', 'ar', 'name', 'lon', 'lat', 'elev', 'az', 'dip', 'len', 'date', 'nl', 'na'],
  coal: ['year', 'lat', 'lon', 'name', 'prop', 'depth', 'rpt'],
  logs: ['id', 'from', 'to', 'group', 'unit'],
  assays: ['id', 'from', 'to', 'Au', 'Ag', 'Cu', 'Mo', 'Zn', 'Pb'],
  sections: ['ar', 'section', 'line', 'kind', 'name', 'lon', 'lat', 'elev'],
} as const
type TableKind = keyof typeof COLUMNS

/** A reason a person can act on, shown as it is. */
export class PackageError extends Error {}

export interface Table {
  rows: string[][]
  /** The place of a column, by its heading. */
  at: Record<string, number>
}

export interface DrillholePackage {
  /** ISO date the package was made, or null. */
  made: string | null
  /** A table is kept once read, unless it is only being passed through. */
  table: (name: string, keep?: boolean) => Table
  /** Traced cross sections, which few reports have. */
  sections: Table | null
  /** Optional drawings are only parsed when opening the report maker. */
  figures?: (report: string) => unknown
}

const part = (index: number) => String(index).padStart(2, '0')
export const partOf = (report: string) => part(Number(report) % PARTS)

const TABLES: [string, TableKind][] = [
  ['reports', 'reports'],
  ['collars', 'collars'],
  ['coal', 'coal'],
  ...Array.from({ length: PARTS }, (_, index): [string, TableKind] => [`logs-${part(index)}`, 'logs']),
  ...Array.from({ length: PARTS }, (_, index): [string, TableKind] => [`assays-${part(index)}`, 'assays']),
]

/** Read where a package has it. */
const EXTRA: [string, TableKind] = ['sections', 'sections']

const WRONG_FILE = 'This is not the drillhole data package. Choose bc-drillholes-package.zip.'

function unpack(bytes: Uint8Array): Record<string, Uint8Array> {
  let total = 0
  try {
    return unzipSync(bytes, {
      filter: (entry) => {
        if (!/\.(csv|json)$/i.test(entry.name) || entry.name.startsWith('__MACOSX/')) return false
        total += entry.originalSize
        if (total > MAX_UNPACKED_BYTES) throw new PackageError(WRONG_FILE)
        return true
      },
    })
  } catch (error) {
    if (error instanceof PackageError) throw error
    throw new PackageError('This file could not be read as a zip. It may be damaged; download it again.')
  }
}

/** Reads and checks a package. Every table is present with its columns once this returns. */
export function readPackage(bytes: Uint8Array): DrillholePackage {
  const files = unpack(bytes)
  // A folder zipped again keeps its own name in front of every file.
  const manifestPath = Object.keys(files).find((name) => /(^|\/)manifest\.json$/.test(name))
  if (!manifestPath) throw new PackageError(WRONG_FILE)
  const folder = manifestPath.slice(0, -'manifest.json'.length)
  let manifest: { format?: unknown; version?: unknown; made?: unknown } | null
  try {
    manifest = JSON.parse(strFromU8(files[manifestPath])) as typeof manifest
  } catch {
    throw new PackageError(WRONG_FILE)
  }
  if (manifest?.format !== PACKAGE_FORMAT) throw new PackageError(WRONG_FILE)
  if (manifest.version !== PACKAGE_VERSION)
    throw new PackageError(
      `This package is version ${String(manifest.version)}; this page reads version ${PACKAGE_VERSION}.`,
    )

  const hasSections = !!files[`${folder}${EXTRA[0]}.csv`]
  for (const [name, kind] of hasSections ? [...TABLES, EXTRA] : TABLES) {
    const file = files[`${folder}${name}.csv`]
    if (!file) throw new PackageError(`The package is incomplete: ${name}.csv is missing. Download it again.`)
    const end = file.indexOf(10)
    const heading = parseCsvRows(strFromU8(end < 0 ? file : file.subarray(0, end)))[0] ?? []
    const missing = COLUMNS[kind].filter((column) => !heading.includes(column))
    if (missing.length) throw new PackageError(`${name}.csv has no ${missing.join(', ')} column.`)
  }

  const parsed = new Map<string, Table>()
  const table: DrillholePackage['table'] = (name, keep = true) => {
    let read = parsed.get(name)
    if (!read) {
      const [heading = [], ...rows] = parseCsvRows(strFromU8(files[`${folder}${name}.csv`]))
      read = { rows, at: Object.fromEntries(heading.map((column, index) => [column, index])) }
      if (keep) parsed.set(name, read)
    }
    return read
  }
  return {
    made: typeof manifest.made === 'string' ? manifest.made : null,
    table,
    sections: hasSections ? table(EXTRA[0]) : null,
    figures: (report) => {
      if (!/^\d{1,7}$/.test(report)) return
      const file = files[`${folder}figures-${report}.json`]
      if (!file) return
      if (file.byteLength > 16 * 1024 * 1024) throw new PackageError('The optional figures file exceeds 16 MB.')
      try {
        return JSON.parse(strFromU8(file)) as unknown
      } catch {
        throw new PackageError('The optional figures file is not valid JSON.')
      }
    },
  }
}

/** The parts of a browser `File` this reads, so the module needs no DOM types. */
export interface FileBytes {
  size: number
  arrayBuffer: () => Promise<ArrayBuffer>
}

/**
 * One zip from what a person picked: the zip itself, or the files of a package their browser
 * unpacked on download (Safari does).
 */
export async function packageBytes(picked: readonly { file: FileBytes; path: string }[]): Promise<Uint8Array> {
  const bytesOf = async (file: FileBytes) => new Uint8Array(await file.arrayBuffer())
  const zips = picked.filter(({ path }) => /\.zip$/i.test(path))
  if (zips.length === 1) return bytesOf(zips[0].file)
  if (zips.length > 1) throw new PackageError('Choose one file: bc-drillholes-package.zip.')
  const manifest = picked.find(({ path }) => /(^|\/)manifest\.json$/.test(path))
  if (!manifest) throw new PackageError(WRONG_FILE)
  const folder = manifest.path.slice(0, -'manifest.json'.length)
  const files = picked.filter(({ path }) => path.startsWith(folder) && /\.(csv|json)$/i.test(path))
  if (files.reduce((sum, { file }) => sum + file.size, 0) > MAX_UNPACKED_BYTES) throw new PackageError(WRONG_FILE)
  const entries = await Promise.all(
    files.map(async ({ file, path }) => [path.slice(folder.length), await bytesOf(file)] as const),
  )
  return zipSync(Object.fromEntries(entries), { level: 6 })
}
