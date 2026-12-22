/**
 * Files picked for an import, as one GeoJSON value for `imports.ts`. One GeoJSON file passes through as
 * written, so a saved plan picked by mistake is still named for what it is. Shapefiles, zipped or as
 * their parts, are read with every attribute and put into longitude and latitude by their own .prj.
 */
export async function readPlanFiles(
  files: readonly File[],
  /** Leave out lines and points when there are polygons too: a sale package often has its roads in the same zip. */
  polygonsOnly = false,
): Promise<{ data: unknown; name: string; left: number }> {
  if (files.length === 1 && /\.(geo)?json$/i.test(files[0].name))
    return { data: JSON.parse(await files[0].text()), name: files[0].name, left: 0 }
  const { readShapeFeatures } = await import('../dev-forestry/shapeImport')
  const { features, sourceName } = await readShapeFeatures(files)
  const polygons = features.filter((f) => /Polygon$/.test(f.geometry?.type ?? ''))
  const kept = polygonsOnly && polygons.length ? polygons : features
  return { data: { type: 'FeatureCollection', features: kept }, name: sourceName, left: features.length - kept.length }
}
