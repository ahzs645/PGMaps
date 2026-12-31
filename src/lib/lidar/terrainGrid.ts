/** GDAL stores NoData as decimal text. Compare it at the band's precision before applying its scale or offset. */
export function rasterNoData(declared: number | null, sampleFormat: number, bitsPerSample: number) {
  return declared !== null && sampleFormat === 3 && bitsPerSample === 32 ? Math.fround(declared) : declared
}

/** Use the same limits before offering a DEM and when the worker opens it.
 * Larger areas can be cropped by the receiver, so only check the minimum extent here. */
export function terrainGridIssue(width: number, height: number, cellM: number) {
  if (!(cellM > 0 && cellM <= 5)) return 'For Whitebox drainage, choose square ground cells of 5 m or finer.'
  if (Math.min(width, height) < 5)
    return 'Terrain derivatives need at least five rows and columns. Use finer cells or a larger area.'
  return null
}
