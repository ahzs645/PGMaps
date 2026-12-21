import { withBase } from '@/lib/dataUrl'
import type { Thumbnail } from './document'

/** Browser only. Word needs PNG or JPEG, and a catalogue thumbnail can be WebP. */
export async function loadThumbnail(url: string, signal: AbortSignal): Promise<Thumbnail> {
  const response = await fetch(withBase(url), {
    credentials: 'omit',
    referrerPolicy: 'no-referrer',
    signal: AbortSignal.any([signal, AbortSignal.timeout(20000)]),
  })
  if (!response.ok) throw Error('Thumbnail unavailable.')
  const bitmap = await createImageBitmap(await response.blob())
  try {
    signal.throwIfAborted()
    const scale = Math.min(1, 480 / Math.max(bitmap.width, bitmap.height))
    const canvas = document.createElement('canvas')
    canvas.width = Math.max(1, Math.round(bitmap.width * scale))
    canvas.height = Math.max(1, Math.round(bitmap.height * scale))
    const { width, height } = canvas
    const context = canvas.getContext('2d')
    if (!context) throw Error('Cannot prepare the thumbnail.')
    context.fillStyle = 'white'
    context.fillRect(0, 0, width, height)
    context.drawImage(bitmap, 0, 0, width, height)
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.78))
    if (!blob) throw Error('Cannot prepare the thumbnail.')
    return { width, height, bytes: new Uint8Array(await blob.arrayBuffer()) }
  } finally {
    bitmap.close()
  }
}
