// Read the original, even when the displayed image is a decoded HEIC.
// A missing metadata block leaves the geometry matcher and hand tools usable.
export async function readPhotoTags(file: File | ArrayBuffer | Uint8Array): Promise<Record<string, unknown> | null> {
  try {
    const exifr = await import('exifr')
    return (await exifr.parse(file, { translateValues: false, makerNote: true })) ?? null
  } catch {
    return null
  }
}
