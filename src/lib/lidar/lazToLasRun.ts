/**
 * LAZ to LAS in the browser: the header and extended records from `lazToLas.ts`, the points decoded
 * chunk by chunk in workers and written in file order (`streamLargeLaz`) to wherever `saveFileStream`
 * opened. Nothing is held whole: memory stays at a few decoded batches however large the tile.
 */
import { saveFileStream, STREAM_MEMORY_LIMIT_BYTES, type SaveStream } from '@/lib/saveFile'
import { planLargeLaz } from './largeLaz'
import { streamLargeLaz, type LargeLazProgress } from './largeLazRead'
import { inspectLas } from './lasInspect'
import { convertedLasBytes, convertedLasPrefix, extendedRecords, lasName } from './lazToLas'

export const LAS_FILE_TYPE = { mime: 'application/octet-stream', extension: 'las', description: 'LAS point cloud' }

export interface LazToLasResult {
  fileName: string
  points: number
  bytes: number
  kind: SaveStream['kind']
}

/**
 * Converts `file` and saves the LAS where the person chooses. Call it inside the click: the save
 * dialog opens before anything is read. Resolves with `null` when the dialog is cancelled.
 */
export async function convertLazToLas(
  file: File,
  { signal, onProgress }: { signal?: AbortSignal; onProgress?: (p: LargeLazProgress) => void } = {},
): Promise<LazToLasResult | null> {
  // The dialog first, inside the click; the size it is refused at without one comes from the header,
  // read after, so a browser with no dialog is checked again below.
  const stream = await saveFileStream({
    suggestedName: lasName(file.name),
    type: LAS_FILE_TYPE,
    rememberFolderAs: 'pgmaps-las',
  })
  if (!stream) return null
  try {
    const header = await inspectLas(file, signal)
    if (!header.compressed) throw Error(`${file.name} is already an uncompressed LAS.`)
    const plan = await planLargeLaz(file, header, signal)
    const extended = await extendedRecords(file, plan)
    const prefix = convertedLasPrefix(plan, extended)
    const bytes = convertedLasBytes(prefix, plan, extended.bytes)
    if (stream.kind === 'memory' && bytes > STREAM_MEMORY_LIMIT_BYTES)
      throw Error(
        `${lasName(file.name)} would be about ${Math.round(bytes / 1e9)} GB, more than this browser can hold to download. Use Chrome or Edge on a computer, which write it straight to disk.`,
      )
    await stream.write(prefix)
    const { count } = await streamLargeLaz(
      file,
      plan,
      { kind: 'overview', stride: 1 },
      (records) => stream.write(records),
      {
        signal,
        onProgress,
      },
    )
    if (count !== header.points)
      throw Error(`${file.name} gave ${count.toLocaleString()} of its ${header.points.toLocaleString()} points.`)
    if (extended.bytes.byteLength) await stream.write(extended.bytes)
    await stream.close()
    return { fileName: stream.fileName, points: count, bytes, kind: stream.kind }
  } catch (error) {
    await stream.abort(error)
    throw error
  }
}
