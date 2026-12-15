import { randomUUID } from 'expo-crypto'
import { Directory, File, Paths } from 'expo-file-system'
import { fetch } from 'expo/fetch'
import {
  MAX_MINI_APP_BYTES,
  miniAppUrl,
  parseMiniAppManifest,
  readMiniApp,
  type MiniAppManifest,
  type OpenMiniApp,
} from '@/lib/mapApps/miniApp'
import { parseMiniMapIndex, indexReader, type HikingGroups, maxIndexBytes } from '@/lib/mapApps/miniMapIndex'
import { validId } from '../offline/area'
import { readDocument } from '../native/documents'

type Transfer = { signal: AbortSignal; progress: (label: string) => void }
export type SavedMiniApp = { key: string; manifest: MiniAppManifest; uri: string; bytes: number }
const ratings = new WeakMap<SavedMiniApp, HikingGroups>()
const root = () => new Directory(Paths.document, 'mini-apps')
const archive = (dir: Directory) => new File(dir, 'map.pmtiles')
const searchFile = (dir: Directory) => new File(dir, 'index.ndjson')
export async function readMiniMapIndex(app: SavedMiniApp) {
  if (app.manifest.format !== 'pgmaps-minimap-v2') return
  const file = searchFile(folder(app.key))
  if (!file.exists || file.size > maxIndexBytes) throw Error('Missing or invalid search index. Import the map again.')
  return parseMiniMapIndex(await file.text(), app.manifest)
}

// Previously installed ZIPs only saved the validated index. Rebuild its
// small colour lookup on opening this map, without materializing search rows.
export async function readSavedHiking(app: SavedMiniApp) {
  if (app.manifest.format !== 'pgmaps-minimap-v2') return
  // Terrain packages already carry the colour input on every trail tile.
  if (app.manifest.layers.some((layer) => layer.hiking)) return
  const existing = ratings.get(app)
  if (existing) return existing
  const file = searchFile(folder(app.key))
  if (!file.exists || file.size > maxIndexBytes) return
  const text = await file.text()
  const scan = indexReader(app.manifest)
  await scan.read(text)
  const result = scan.finish()
  ratings.set(app, result)
  return result
}

const metadata = (dir: Directory) => new File(dir, 'manifest.json')

function folder(key: string) {
  // Only locally generated identifiers are ever used as paths.
  if (!validId(key)) throw Error('Invalid mini map folder.')
  return new Directory(root(), key)
}

export function removeMiniApp(key: string) {
  const dir = folder(key)
  if (dir.exists) dir.delete()
}

export type LibraryItem = SavedMiniApp | { key: string; issue: string }

export async function savedMiniApps(): Promise<LibraryItem[]> {
  const dir = root()
  if (!dir.exists) return []
  const rows: LibraryItem[] = []
  for (const item of dir.list()) {
    if (!(item instanceof Directory)) continue
    const key = item.name
    if (key.startsWith('pending-') && validId(key.slice(8))) {
      item.delete()
      continue
    }
    if (!validId(key)) continue
    try {
      const file = archive(item)
      if (!file.exists || file.size < 127 || file.size > MAX_MINI_APP_BYTES || metadata(item).size > 1024 * 1024)
        throw Error('Missing or invalid mini map.')
      const manifest = parseMiniAppManifest(JSON.parse(await metadata(item).text()))
      const index = searchFile(item)
      if (manifest.format === 'pgmaps-minimap-v2' && (!index.exists || index.size > maxIndexBytes))
        throw Error('Missing or invalid search index.')
      rows.push({ key, manifest, uri: file.uri, bytes: file.size + (index.exists ? index.size : 0) })
    } catch {
      // Broken entries must still be removable without affecting any other copy.
      rows.push({ key, issue: 'Incomplete mini map' })
    }
  }
  return rows
}

function check(signal: AbortSignal) {
  if (signal.aborted) throw Error('Import cancelled.')
}

export const sizeLabel = (n: number) =>
  n < 1048576 ? Math.ceil(n / 1024) + ' KiB' : +(n / 1048576).toFixed(1) + ' MiB'

async function install(file: File, { signal, progress }: Transfer): Promise<SavedMiniApp> {
  check(signal)
  const key = randomUUID()
  const pending = new Directory(root(), 'pending-' + key)
  pending.create({ intermediates: true })
  try {
    const map = archive(pending)
    map.create()
    const input = file.open()
    let output: ReturnType<File['open']> | undefined
    const index = searchFile(pending)
    let indexWriter: ReturnType<File['open']> | undefined
    let result: OpenMiniApp
    let written = 0,
      indexed = 0
    try {
      const writer = map.open()
      output = writer
      const size = file.size
      result = await readMiniApp(
        {
          size,
          read(offset, length) {
            check(signal)
            input.offset = offset
            return input.readBytes(length)
          },
        },
        async (chunk) => {
          check(signal)
          await writer.writeBytes(chunk)
          written += chunk.length
          progress('Checking map · ' + Math.round((100 * written) / size) + '%')
        },
        async (chunk) => {
          check(signal)
          if (!indexWriter) {
            index.create()
            indexWriter = index.open()
          }
          await indexWriter.writeBytes(chunk)
          indexed += chunk.length
          progress('Checking search index · ' + Math.round((100 * (written + indexed)) / size) + '%')
        },
      )
    } finally {
      input.close()
      output?.close()
      indexWriter?.close()
    }
    check(signal)
    if (result.index && (indexed !== result.index.length || index.size !== indexed))
      throw Error('Incomplete map index.')
    if (written !== result.length || map.size !== written) throw Error('Map copy is incomplete.')
    await metadata(pending).write(JSON.stringify(result.manifest))
    check(signal)
    const destination = folder(key)
    const uri = archive(destination).uri
    await pending.move(destination)
    const saved = { key, manifest: result.manifest, uri, bytes: written + indexed }
    if (result.hiking) ratings.set(saved, result.hiking)
    return saved
  } catch (error) {
    if (pending.exists) pending.delete()
    throw error
  }
}

export async function importMiniApp(url: string | undefined, transfer: Transfer) {
  if (!url) return readDocument('archive', (file) => install(file, transfer))
  const { signal, progress } = transfer
  const zip = new File(Paths.cache, 'mini-' + randomUUID() + '.zip')
  const limit = 'The ZIP exceeds the ' + sizeLabel(MAX_MINI_APP_BYTES) + ' limit.'
  try {
    const response = await fetch(miniAppUrl(url, __DEV__), { signal, redirect: 'error', credentials: 'omit' })
    if (response.status !== 200 || response.redirected || !response.body)
      throw Error('Use a direct link to a ZIP file that does not require a sign-in.')
    const size = Number(response.headers.get('content-length'))
    if (size > MAX_MINI_APP_BYTES) throw Error(limit)
    zip.create()
    const writer = zip.open()
    try {
      const stream = response.body.getReader()
      let received = 0
      let lastProgress = 0
      for (;;) {
        check(signal)
        const chunk = await stream.read()
        if (chunk.done) break
        received += chunk.value.byteLength
        if (received > MAX_MINI_APP_BYTES) throw Error(limit)
        await writer.writeBytes(chunk.value)
        if (received - lastProgress >= 512 * 1024) {
          progress('Downloading · ' + sizeLabel(received))
          lastProgress = received
        }
      }
    } finally {
      writer.close()
    }
    return await install(zip, transfer)
  } finally {
    if (zip.exists) zip.delete()
  }
}
