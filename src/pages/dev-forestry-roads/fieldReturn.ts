import { assetPath, imageMime, kmlText, readArchive } from '@/lib/earth/archive'
import { readObservations, type FieldReviewState } from './fieldReview'
import { FIELD_REVIEW_LIMITS } from './fieldReviewRules'
import { parseKml, readSpatialFile } from './surveyInterchange'

/** Only bind a photo to the return that named it. A KMZ retry can fill in a prior KML-only return. */
export async function readFieldReturn(state: FieldReviewState | undefined, file: File) {
  if (file.size > 120_000_000) throw Error('Spatial import exceeds 120 MB.')
  const archive = /\.kmz$/i.test(file.name)
    ? await readArchive(file.name, new Uint8Array(await file.arrayBuffer()), true)
    : undefined
  const collection = archive ? parseKml(kmlText(archive)) : ((await readSpatialFile(file)) as GeoJSON.FeatureCollection)
  const read = readObservations(state, collection, file.name)
  const photos = new Map<string, string>()
  const kept = new Set<string>()
  let total = state?.observations.reduce((sum, o) => sum + (o.photoData?.length ?? 0), 0) ?? 0
  if (archive)
    for (const o of [...read.added, ...read.matched]) {
      if (!o.attributes.photo || photos.has(o.id)) continue
      const path = assetPath(archive.root, o.attributes.photo)
      if (!path) continue
      const data = archive.files.get(path)
      const mime = imageMime(data)
      if (!data || !mime) continue
      const prefix = `data:${mime};base64,`
      const size = prefix.length + 4 * Math.ceil(data.length / 3)
      if (
        size > FIELD_REVIEW_LIMITS.photoChars ||
        (!o.photoData && total + size > FIELD_REVIEW_LIMITS.projectPhotoChars)
      )
        continue
      let binary = ''
      for (let i = 0; i < data.length; i += 8192) binary += String.fromCharCode(...data.subarray(i, i + 8192))
      const src = prefix + btoa(binary)
      if (o.photoData && o.photoData !== src) continue
      kept.add(path)
      if (o.photoData) continue
      total += size
      photos.set(o.id, src)
    }
  return { read, photos, separateFiles: archive ? archive.files.size - 1 - kept.size : 0 }
}
