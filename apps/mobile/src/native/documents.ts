import { getDocumentAsync } from 'expo-document-picker'
import { File, Paths } from 'expo-file-system'

const contentTypes = {
  pdf: 'application/pdf',
  tiff: '*/*',
  pack: [
    'application/vnd.google-earth.kml+xml',
    'application/vnd.google-earth.kmz',
    'application/xml',
    'text/xml',
    '*/*',
  ],
  // Some document providers mark even supported files as generic binary data.
  // Each feature validates the contents before accepting a file.
  archive: '*/*',
  notes: '*/*',
  form: '*/*',
  project: '*/*',
  scene: '*/*',
  history: '*/*',
  lab: '*/*',
}
type Kind = keyof typeof contentTypes
let picking = false
export async function pickDocument(kind: Kind) {
  if (picking) return
  picking = true
  try {
    const result = await getDocumentAsync({ type: contentTypes[kind], copyToCacheDirectory: true, multiple: false })
    if (!result.canceled) return result.assets[0]
  } finally {
    picking = false
  }
}

export function releaseDocument(uri: string) {
  // Never remove an original, including a file supplied by another provider.
  try {
    const file = new File(uri)
    if (file.uri.startsWith(Paths.cache.uri.replace(/\/$/, '') + '/DocumentPicker/') && file.exists) file.delete()
  } catch {
    // The OS can reclaim a picker copy. This must never turn a committed import into a failure.
  }
}

export async function readDocument<T>(kind: Kind, read: (file: File, name: string) => Promise<T>) {
  const asset = await pickDocument(kind)
  if (!asset) return
  try {
    return await read(new File(asset.uri), asset.name)
  } finally {
    releaseDocument(asset.uri)
  }
}
