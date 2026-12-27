import { readBoundedLocalZip } from '../boundedZip'

export interface Archive {
  name: string
  root: string
  files: Map<string, Uint8Array>
  original?: Uint8Array
  zipped: boolean
  // Transient resources of a read-only HTTPS response. Never serialized to a KMZ.
  timing?: { loadedAt: number; expires: number; minimum: number }
  linked?: { documents: Map<string, Archive>; images: Map<string, Uint8Array> }
}

const MiB = 1024 * 1024
export const MAX_IMPORT = 64 * MiB
export async function readArchive(name: string, bytes: Uint8Array, field = false, remote = false): Promise<Archive> {
  const zipped = /\.kmz$/i.test(name) || (bytes[0] === 80 && bytes[1] === 75)
  const maxCompressedBytes = field ? 120_000_000 : MAX_IMPORT
  if (bytes.length > maxCompressedBytes) throw Error('File exceeds the import size limit.')
  if (!zipped) return { name, root: 'doc.kml', files: new Map([['doc.kml', bytes]]), original: bytes, zipped }
  const files = await readBoundedLocalZip(bytes, {
    maxCompressedBytes,
    maxFileBytes: 32 * MiB,
    maxTotalBytes: (remote ? 32 : 128) * MiB,
    maxEntries: 10000,
  })
  const candidates = [...files.keys()]
    .filter((n) => /\.kml$/i.test(n))
    .sort((a, b) => a.split('/').length - b.split('/').length)
  const root =
    candidates.find((n) => /^doc\.kml$/i.test(n)) ?? (field && candidates.length !== 1 ? undefined : candidates[0])
  if (!root) throw Error('KMZ must contain doc.kml or one unambiguous KML file.')
  return { name, root, files, original: bytes, zipped }
}

export function kmlText(archive: Archive, path = archive.root) {
  const bytes = archive.files.get(path)
  if (!bytes || bytes.length > 30_000_000) throw Error('Missing KML or expanded KML exceeds 30 MB.')
  return new TextDecoder('utf-8', { fatal: true }).decode(bytes)
}

// Resolve inside one archive only. Never fall through to the page origin or filesystem.
export function assetPath(base: string, href: string) {
  let path: string
  try {
    path = decodeURIComponent(href.trim().split(/[?#]/)[0])
  } catch {
    return
  }
  if (!path || /^(?:\/|[a-z][\w+.-]*:)|\\|\0/i.test(path)) return
  const parts = base.split('/').slice(0, -1)
  for (const part of path.split('/')) {
    if (part === '..') {
      if (!parts.length) return
      parts.pop()
    } else if (part && part !== '.') parts.push(part)
  }
  return parts.join('/')
}

export function imageMime(data?: Uint8Array) {
  if (!data) return
  if (data[0] === 255 && data[1] === 216 && data[2] === 255) return 'image/jpeg'
  if ([137, 80, 78, 71, 13, 10, 26, 10].every((v, i) => data[i] === v)) return 'image/png'
  const header = String.fromCharCode(...data.subarray(0, 12))
  if (/^GIF8[79]a/.test(header)) return 'image/gif'
  if (header.startsWith('RIFF') && header.endsWith('WEBP')) return 'image/webp'
}
export function imageBlob(data?: Uint8Array) {
  const type = imageMime(data)
  if (type && data) return new Blob([new Uint8Array(data)], { type })
}

export async function archiveBytes(archive: Archive) {
  if (archive.original) return archive.original
  if (!archive.zipped) return archive.files.get(archive.root)!
  const { default: JSZip } = await import('jszip')
  const zip = new JSZip()
  for (const [path, bytes] of archive.files) zip.file(path, bytes, { createFolders: false })
  return zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' })
}
