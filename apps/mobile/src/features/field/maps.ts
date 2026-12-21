import { readDocument } from '../../native/documents'
import { kmzDocument } from '../../shared/roadDesigner'
import { addBasemap, readPicked } from '../../storage/expoStorage'
import { withPack, type AppState } from '../../storage/state'

type Update = (edit: (s: AppState) => AppState) => Promise<void>

export function importPack(update: Update) {
  return readDocument('pack', async (file, name) => {
    const read = await readPicked(file.uri)
    const kml = read.text ?? (await kmzDocument(read.bytes!))
    const opened: { result?: ReturnType<typeof withPack> } = {}
    await update((s) => {
      opened.result = withPack(s, name, kml, new Date())
      return opened.result.state
    })
    const { pack, replaced } = opened.result!
    return {
      issue: pack.issue,
      message: replaced
        ? `${pack.issue.label} was already open. It now reads from ${name}.`
        : `Opened ${pack.issue.label}.`,
    }
  })
}

export function importArchive(update: Update) {
  return readDocument('archive', async (asset, name) => {
    const { file, header } = await addBasemap(asset.uri, name)
    await update((s) => ({
      ...s,
      activeArea: undefined,
      basemaps: [
        ...s.basemaps.filter((b) => b.file !== file),
        { file, tileType: header.tileType, addedAt: new Date().toISOString() },
      ],
      basemap: { kind: 'pmtiles', file, tileType: header.tileType },
    }))
    return header.bounds
  })
}
