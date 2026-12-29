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

const written = (canvas: HTMLCanvasElement, type: string, quality: number): Promise<Blob> =>
  new Promise((resolve, reject) =>
    canvas.toBlob(
      (blob) => (blob ? resolve(blob) : reject(Error('A picture of the photo could not be made.'))),
      type,
      quality,
    ),
  )

/** Only what a photo's file recorded, without opening its picture. */
export async function readCampusTags(bytes: ArrayBuffer, size: { width: number; height: number }) {
  const [{ readPhotoTags }, { readExif }] = await Promise.all([
    import('@/lib/photoMatching/readPhotoTags'),
    import('@/lib/photoMatching/exifPose'),
  ])
  return readExif(await readPhotoTags(bytes), size)
}

export async function readCampusPhoto(
  file: File,
  bytes: ArrayBuffer,
  signal?: AbortSignal,
  /** The long side of a JPEG copy to make as well, for a photo that is larger. */
  copySide?: number,
  /** Makes the copy of a smaller photo too: what the page draws again holds nothing of where it was taken. */
  always = false,
): Promise<Photo & { copy?: Blob }> {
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
    const smaller = copySide && (always || Math.max(width, height) > copySide) && drawn(bitmap, copySide).canvas
    const copy = smaller ? await written(smaller, 'image/jpeg', 0.8) : undefined
    return {
      blob,
      width,
      height,
      pixels,
      exif: readExif(tags, { width, height }),
      ...(copy && (always || copy.size < file.size) && { copy }),
    }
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
  return written(canvas, 'image/webp', 0.8)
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
