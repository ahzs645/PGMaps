/** The scene, map and photo camera share one cell-centred USGS 3DEP grid.
 * These are average heights over roughly 400–500 m cells, quantised to 18 m.
 * Rebuild the grid with scripts/michael-simulator/terrain.py. */
export const west = -122,
  east = -113,
  north = 41,
  south = 35
export const density = 224
export const width = density * (east - west)
export const height = density * (north - south)

export function terrainElevation(data: Uint8ClampedArray) {
  if (data.length !== width * height) throw Error('Unexpected Nevada elevation grid')
  return (lng: number, lat: number) => {
    // Clamp at the centres of the outermost cells. Interpolate at the
    // eastern and southern edges with the last pair of columns and rows.
    const x = Math.max(0, Math.min((lng - west) * density - 0.5, width - 1))
    const y = Math.max(0, Math.min((north - lat) * density - 0.5, height - 1))
    const ix = Math.min(Math.floor(x), width - 2),
      iy = Math.min(Math.floor(y), height - 2)
    const i = iy * width + ix
    const a = data[i] + (data[i + 1] - data[i]) * (x - ix)
    const b = data[i + width] + (data[i + width + 1] - data[i + width]) * (x - ix)
    return (a + (b - a) * (y - iy)) * 18 - 100
  }
}
