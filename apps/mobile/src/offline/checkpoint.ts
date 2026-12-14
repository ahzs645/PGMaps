import { Directory, File, Paths } from 'expo-file-system'
import { MAX_BYTES, MAX_TILES, planTiles, validId, validateView } from './area'
import type { Download } from './transfer'
import type { TileCheckpoint } from '@/lib/fieldNotes/streetTransfer'
import { MAP_APPS } from '@/lib/mapApps/catalogue'

const root = () => new Directory(Paths.document, 'map-resume')
function folder(id: string) {
  if (!validId(id)) throw Error('Invalid download identifier.')
  return new Directory(root(), id)
}
export type PendingDownload = { id: string; name: string; done: number; total: number; bytes: number }

export function discardCheckpoint(id: string) {
  const dir = folder(id)
  if (dir.exists) dir.delete()
}

export function pendingDownloads(): PendingDownload[] {
  const base = root()
  if (!base.exists) return []
  const pending: PendingDownload[] = []
  for (const dir of base.list()) {
    if (!(dir instanceof Directory) || !validId(dir.name)) continue
    try {
      const { name, total } = JSON.parse(new File(dir, 'summary.json').textSync())
      const done = dir.list().filter((file) => file.name.endsWith('.tile')).length
      if (typeof name === 'string' && Number.isInteger(total) && total > 0 && total <= MAX_TILES)
        pending.push({ id: dir.name, name, done, total, bytes: dir.size ?? 0 })
    } catch {
      // A crash before the manifest was committed has no resumable work.
      if (!new File(dir, 'summary.json').exists) discardCheckpoint(dir.name)
    }
  }
  return pending
}

export async function restoreDownload(id: string): Promise<Download> {
  const file = new File(folder(id), 'request.json')
  if (!file.exists || file.size > MAX_BYTES) throw Error('Incomplete download request.')
  const request: Download = JSON.parse(await file.text())
  validateView(request.selection)
  if (
    !request.zoom ||
    planTiles(request.selection.bounds, request.zoom, request.selection.polygon).count > MAX_TILES ||
    !MAP_APPS.some((a) => a.id === request.selection.mode) ||
    !Array.isArray(request.selection.places) ||
    typeof request.includeData !== 'boolean' ||
    typeof request.name !== 'string' ||
    request.name.length > 100
  )
    throw Error('Invalid download request.')
  return request
}

export async function checkpoint(id: string, request: Download): Promise<TileCheckpoint> {
  const dir = folder(id)
  const summary = new File(dir, 'summary.json')
  if (!summary.exists) {
    const total = planTiles(request.selection.bounds, request.zoom!, request.selection.polygon).count
    if (total > MAX_TILES) throw Error('Too many tiles. Choose a smaller area.')
    dir.create({ intermediates: true, idempotent: true })
    try {
      const file = new File(dir, 'request.json')
      // A basemap-only resume file must never contain the filtered dataset.
      await file.write(
        JSON.stringify(request.includeData ? request : { ...request, selection: { ...request.selection, places: [] } }),
      )
      if (file.size > MAX_BYTES) throw Error('Download exceeds 40 MB. Choose a smaller area.')
      await summary.write(JSON.stringify({ name: request.name, total }))
    } catch (e) {
      discardCheckpoint(id)
      throw e
    }
  }
  let active = ''
  const available = new Set<number>()
  function tile(version: string, key: number) {
    if (!active) {
      active = version
      for (const f of dir.list()) {
        if (f instanceof File && f.name.endsWith('.tile') && !f.name.startsWith(version + '.')) f.delete()
      }
    }
    return new File(dir, version + '.' + key + '.tile')
  }
  return {
    async read(version, key) {
      const f = tile(version, key)
      if (!f.exists) return
      if (f.size <= MAX_BYTES) {
        const body = await f.bytes()
        if (!body.length || body[0] === 26) {
          available.add(key)
          return body
        }
      }
      f.delete()
    },
    async save(version, key, body) {
      if (available.has(key)) return
      // A partial write is never mistaken for a complete or empty tile.
      const temp = new File(dir, 'writing.part')
      await temp.write(body)
      await temp.move(tile(version, key))
    },
  }
}
