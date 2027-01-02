import { inObjectStore } from '@/lib/storage/objectStore'
import { keepStoragePersistent } from '@/lib/offline/persistentStorage'
import type { Atlas } from './model'
import { readPack } from './layerModel'

const store = { database: 'pgmaps-road-radio-v1', store: 'geometry' }
export const restoreGeometry = () => inObjectStore<ArrayBuffer | undefined>(store, 'readonly', (s) => s.get('pack'))
export async function saveGeometry(bytes?: ArrayBuffer) {
  if (!bytes) return inObjectStore(store, 'readwrite', (s) => s.delete('pack'))
  await inObjectStore(store, 'readwrite', (s) => s.put(bytes, 'pack'))
  keepStoragePersistent()
}
export async function unpack(bytes: ArrayBuffer, atlas: Atlas) {
  const compressed = new Uint8Array(bytes)[0] === 31
  const stream = new Blob([bytes]).stream()
  const reader = (compressed ? stream.pipeThrough(new DecompressionStream('gzip')) : stream).getReader()
  let total = 0,
    content = ''
  const decode = new TextDecoder()
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    total += value.length
    if (total > 32000000) {
      await reader.cancel()
      throw Error('Geometry exceeds 32 MB expanded.')
    }
    content += decode.decode(value, { stream: true })
  }
  return readPack(JSON.parse(content + decode.decode()), atlas)
}
export async function thumbnail(bytes: ArrayBuffer) {
  const data = new Uint8Array(bytes)
  if (!((data[0] === 255 && data[1] === 216) || (data[0] === 137 && data[1] === 80)))
    throw Error('Use a JPEG or PNG photograph.')
  const image = await createImageBitmap(new Blob([bytes]))
  try {
    const canvas = document.createElement('canvas')
    const k = Math.min(1, 640 / Math.max(image.width, image.height))
    canvas.width = Math.max(1, Math.round(image.width * k))
    canvas.height = Math.max(1, Math.round(image.height * k))
    const context = canvas.getContext('2d')
    if (!context) throw Error('Photo preview unavailable.')
    context.drawImage(image, 0, 0, canvas.width, canvas.height)
    const url = canvas.toDataURL('image/jpeg', 0.65)
    if (url.length > 180000) throw Error('Crop the photo to a smaller area first.')
    return url
  } finally {
    image.close()
  }
}
