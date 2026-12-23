/**
 * Files picked for an import, as one GeoJSON value for `imports.ts`. One GeoJSON file passes through as
 * written, so a saved plan picked by mistake is still named for what it is. Shapefiles, zipped or as
 * their parts, are read with every attribute and put into longitude and latitude by their own .prj. For
 * blocks, a walked or drawn line that comes back to its start becomes a polygon (`walked.ts`).
 */
export async function readPlanFiles(
  files: readonly File[],
  /** Leave out lines and points when there are polygons too: a sale package often has its roads in the same zip. */
  polygonsOnly = false,
): Promise<{ data: unknown; name: string; left: number; closed?: number; widestGap?: number }> {
  if (files.length === 1 && /\.(geo)?json$/i.test(files[0].name))
    return { data: JSON.parse(await files[0].text()), name: files[0].name, left: 0 }
  const googleOrGps = files.filter((f) => /\.(kml|kmz|gpx)$/i.test(f.name))
  if (googleOrGps.length) {
    if (googleOrGps.length < files.length) throw Error('Import KML, KMZ or GPX files on their own.')
    return readGoogleOrGps(files, polygonsOnly)
  }
  const { readShapeFeatures } = await import('../dev-forestry/shapeImport')
  const { features, sourceName } = await readShapeFeatures(files)
  const polygons = features.filter((f) => /Polygon$/.test(f.geometry?.type ?? ''))
  const kept = polygonsOnly && polygons.length ? polygons : features
  return { data: { type: 'FeatureCollection', features: kept }, name: sourceName, left: features.length - kept.length }
}

async function readGoogleOrGps(files: readonly File[], polygonsOnly: boolean) {
  const all: GeoJSON.Feature[] = []
  for (const file of files) {
    if (/\.gpx$/i.test(file.name)) {
      const { readGpx } = await import('@/lib/fieldNotes/gpx')
      let n = 0
      const tracks: unknown[] = []
      const notes = readGpx(
        await file.text(),
        () => String(++n),
        '',
        (_, item) => tracks.push(item),
      )
      for (const [i, { title, kind, points }] of notes.entries())
        all.push({
          type: 'Feature',
          // Counted within the file, and the file's own place keeps two files' tracks apart.
          ...(kind === 'track' ? { id: `${files.indexOf(file)}/${tracks.indexOf(tracks[i])}` } : {}),
          properties: title ? { name: title } : {},
          geometry:
            kind === 'point' ? { type: 'Point', coordinates: points[0] } : { type: 'LineString', coordinates: points },
        })
    } else {
      const { readGeoFile } = await import('@/lib/geoFileImport')
      all.push(...(await readGeoFile(file)).collection.features)
    }
  }
  const name = files.map((f) => f.name).join(', ')
  if (!polygonsOnly) return { data: { type: 'FeatureCollection', features: all }, name, left: 0 }
  const { closeWalked, joinRings } = await import('./walked')
  const { collection, closed, widestGap } = closeWalked({ type: 'FeatureCollection', features: all })
  const areas = collection.features.filter((f) => /Polygon$/.test(f.geometry?.type ?? ''))
  const kept = joinRings(areas)
  if (!kept.length)
    throw Error('No area was found in that file. A walked line has to come back to within 60 m of where it began.')
  return { data: { ...collection, features: kept }, name, left: all.length - areas.length, closed, widestGap }
}
