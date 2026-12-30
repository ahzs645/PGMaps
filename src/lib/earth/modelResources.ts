import { assetPath, imageBlob, type Archive } from './archive'
import type { placement } from './presentation'
export type EarthModelSource = {
  archive: Archive
  path: string
  model: ReturnType<typeof placement>
  name: string
  id: string
}
const normalized = (v: string) => {
  try {
    return decodeURIComponent(v).replace(/\\/g, '/').replace(/^\.\//, '')
  } catch {
    return v
  }
}

// Alias targets are relative to the KML, ordinary texture paths to the model.
// An absolute source string in an Alias is only a lookup key, never a request.
export function modelResource({ archive, path, model }: EarthModelSource, href: string) {
  const alias = model.aliases.find((a) => normalized(a.source) === normalized(href))
  const modelPath = assetPath(path, model.href)
  const key = alias ? assetPath(path, alias.target) : modelPath && assetPath(modelPath, href)
  return key ? archive.files.get(key) : undefined
}

export function modelAsset(source: EarthModelSource, uri: string, buffer = false) {
  if (
    buffer
      ? /^data:application\/(?:octet-stream|gltf-buffer);base64,[a-z0-9+/=]+$/i.test(uri)
      : /^data:image\/(?:jpeg|png|gif|webp);base64,[a-z0-9+/=]+$/i.test(uri)
  )
    return uri
  const bytes = modelResource(source, uri)
  if (!bytes || bytes.length > 16 * 1024 * 1024)
    throw Error('Missing or oversized model resource. Choose all local buffers and textures with the model.')
  if (buffer) return new Blob([new Uint8Array(bytes)], { type: 'application/octet-stream' })
  const image = imageBlob(bytes)
  if (!image) throw Error('Model textures must be bundled raster images.')
  return image
}
