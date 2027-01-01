import { toBase64 as base64 } from '@/lib/bytes'
import type { PlateMedia } from './research/plate'

export interface PlateUploads {
  files: (File | null)[]
  captions: string[]
  credit: string
}

/** The worker and CLI accept exactly the same local files. No remote image requests. */
export async function loadPlateMedia({ files, captions, credit }: PlateUploads): Promise<PlateMedia | undefined> {
  if (!files.some(Boolean)) return
  if (!credit.trim()) throw Error('Add a source credit for the supplied images.')
  if (
    files.some((f) => f && f.size > 8 * 1024 * 1024) ||
    files.reduce((sum, f) => sum + (f?.size ?? 0), 0) > 24 * 1024 * 1024
  )
    throw Error('Choose files up to 8 MB per image and 24 MB total.')
  const images = await Promise.all(
    files.map(async (f) => {
      if (!f) return null
      const bytes = new Uint8Array(await f.arrayBuffer())
      const mime =
        bytes[0] === 137 && bytes[1] === 80 ? 'png' : bytes[0] === 255 && bytes[1] === 216 ? 'jpeg' : undefined
      if (!mime) throw Error('Choose a PNG or JPEG image.')
      return `data:image/${mime};base64,${base64(bytes)}`
    }),
  )
  return { images, captions, credit }
}
