/**
 * A KMZ of the observations with their photos: `doc.kml` (the same text `observationsKml` writes)
 * and `photos/<file>` for every photo an observation names in its `photo` attribute.
 *
 * The road designer reads a KMZ's `doc.kml` and reports the other files it did not keep
 * (`kmzDocument`), so the photos travel with the answers and stay with the returned file.
 */
export interface KmzPhoto {
  /** File name inside `photos/`. */
  name: string
  bytes: Uint8Array
}

export async function observationsKmz(kml: string, photos: readonly KmzPhoto[]): Promise<Uint8Array> {
  // Loaded when a KMZ is written, as the designer's reader loads it when one is read (`kmzDocument`).
  const { default: JSZip } = await import('jszip')
  const zip = new JSZip()
  // A fixed date keeps the archive the same bytes for the same contents.
  const date = new Date(Date.UTC(2000, 0, 1))
  zip.file('doc.kml', kml, { date })
  for (const photo of photos) zip.file(`photos/${photo.name}`, photo.bytes, { date, binary: true })
  return zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE', compressionOptions: { level: 6 } })
}
