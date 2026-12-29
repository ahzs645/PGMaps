import { readExif } from '@/pages/dev-forestry/exifPose'
import { validCapture, type Capture } from '@/lib/fieldNotes/alignment'

/** Keep only the positioning and optics needed to register this attachment. */
export function captureFrom(
  tags: Record<string, unknown> | undefined | null,
  dimensions: { width: number; height: number },
): Capture | undefined {
  if (!tags) return
  try {
    const exif = readExif(tags, dimensions)
    const { position, fov, heading } = exif
    const c: Capture = {}
    if (position && Math.abs(position.lat) < 85) c.point = [position.lng, position.lat]
    if (fov && fov.vertical >= 1 && fov.vertical <= 175) c.fov = fov.vertical
    if (heading?.reference === 'true') c.heading = heading.degrees
    if (c.point && exif.altitudeMeters != null && exif.altitudeMeters >= -500 && exif.altitudeMeters <= 10000)
      c.altitude = exif.altitudeMeters
    return validCapture(c) ? c : undefined
  } catch {
    return
  }
}
