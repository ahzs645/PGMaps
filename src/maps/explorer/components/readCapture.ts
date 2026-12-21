import { parse } from 'exifr'
import { captureFrom } from '@/components/field-notes/cameraCapture'
export async function readCapture(data: ArrayBuffer) {
  try {
    const tags = await parse(data)
    if (!tags) return
    const bitmap = await createImageBitmap(new Blob([data]))
    try {
      return captureFrom(tags, bitmap)
    } finally {
      bitmap.close()
    }
  } catch {
    return
  }
}
