/** A photo's file as the photo tools use it: a picture any browser shows, its small pixels, and what it recorded. */
import type { Photo } from './campusShot'

/** The long side of the pixels that searches read. */
const LONG_SIDE = 480

function drawn(bitmap: ImageBitmap, longSide: number) {
  const canvas = document.createElement('canvas')
  const scale = Math.min(1, longSide / Math.max(bitmap.width, bitmap.height))
  canvas.width = Math.max(1, Math.round(bitmap.width * scale))
  canvas.height = Math.max(1, Math.round(bitmap.height * scale))
  const context = canvas.getContext('2d', { willReadFrequently: true })
  if (!context) throw Error('Photo pixels are unavailable.')
  context.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
  return { canvas, context }
}

export async function readCampusPhoto(file: File, bytes: ArrayBuffer, signal?: AbortSignal): Promise<Photo> {
  const [{ showablePhoto }, { readPhotoTags }, { readExif }] = await Promise.all([
    import('@/lib/heic/heicDecodeClient'),
    import('@/lib/photoMatching/readPhotoTags'),
    import('@/lib/photoMatching/exifPose'),
  ])
  const tags = await readPhotoTags(bytes)
  const { blob } = await showablePhoto(file, { signal })
  const bitmap = await createImageBitmap(blob)
  const { width, height } = bitmap
  try {
    const { canvas, context } = drawn(bitmap, LONG_SIDE)
    const pixels = context.getImageData(0, 0, canvas.width, canvas.height)
    return { blob, width, height, pixels, exif: readExif(tags, { width, height }) }
  } finally {
    bitmap.close()
  }
}

/** The small picture that lists show and that alike photos are looked for in. */
export function smallPicture(pixels: ImageData): Promise<Blob> {
  const canvas = document.createElement('canvas')
  canvas.width = pixels.width
  canvas.height = pixels.height
  canvas.getContext('2d')?.putImageData(pixels, 0, 0)
  return new Promise((resolve, reject) =>
    canvas.toBlob(
      (blob) => (blob ? resolve(blob) : reject(Error('The small picture could not be made.'))),
      'image/webp',
      0.8,
    ),
  )
}
/** Its pixels again. */
export async function picturePixels(picture: Blob): Promise<ImageData> {
  const bitmap = await createImageBitmap(picture)
  try {
    const { canvas, context } = drawn(bitmap, LONG_SIDE)
    return context.getImageData(0, 0, canvas.width, canvas.height)
  } finally {
    bitmap.close()
  }
}
