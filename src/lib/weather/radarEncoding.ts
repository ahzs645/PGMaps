/**
 * Draws ECCC's radar composite with any reflectivity colour table.
 *
 * GeoMet serves the composite as a precipitation rate (mm/h of rain, cm/h of snow), coloured on the
 * server, and offers no raw values (its WCS is off for radar). It does take a style of our own
 * (`SLD_BODY`), so the tiles are asked for in a style that writes a reflectivity bin into each
 * pixel's red channel; the browser then turns bins into the chosen table's colours. Every table
 * reads the same tiles, so switching tables fetches nothing.
 *
 * The rate is turned back into reflectivity with an assumed Z–R relation: ECCC says it uses one for
 * rain and one for snow but does not publish them. So the colours are placed approximately, and
 * the page says so.
 *
 * DOM-free: the protocol hands this the pixels.
 */
import { colourAt, type ColourTable } from './colourTable'

/** Z = a·Rᵇ, Z in mm⁶/m³ and R in mm/h of water. */
export interface ZrRelation {
  a: number
  b: number
  /** As the page states it. */
  label: string
}

/** Marshall–Palmer, the usual rain relation. */
export const RAIN_ZR: ZrRelation = { a: 200, b: 1.6, label: 'Z = 200 R^1.6 (Marshall–Palmer, rain)' }
/**
 * Carlson and Marshall's snow relation, used in Canada. R is water equivalent; read here against
 * GeoMet's cm/h of snow at 10 cm of snow to 1 cm of water, so 1 cm/h of snow is taken as 1 mm/h of water.
 */
export const SNOW_ZR: ZrRelation = { a: 1780, b: 2.21, label: 'Z = 1780 S^2.21 (snow, 10:1 snow to water)' }

/** The lowest bin's lower edge, in dBZ: below it GeoMet's own styles draw nothing either. */
export const BIN_FLOOR_DBZ = 5
/** Bins are this wide, in dBZ. */
export const BIN_WIDTH_DBZ = 1
/** Bins 1…BIN_COUNT; 0 in a pixel is no echo. 76 keeps a tile request under GeoMet's ~8 KB URL limit. */
export const BIN_COUNT = 76

export const rateFromDbz = (dbz: number, zr: ZrRelation) => (10 ** (dbz / 10) / zr.a) ** (1 / zr.b)
export const dbzFromRate = (rate: number, zr: ZrRelation) => 10 * Math.log10(zr.a * rate ** zr.b)

/** A bin's lower edge, in dBZ (bin 1 starts at the floor). */
export const binFloorDbz = (bin: number) => BIN_FLOOR_DBZ + (bin - 1) * BIN_WIDTH_DBZ
/** What a bin is drawn as: its middle. */
export const binDbz = (bin: number) => binFloorDbz(bin) + BIN_WIDTH_DBZ / 2

const hex2 = (value: number) => value.toString(16).padStart(2, '0')
const quantity = (rate: number) => Number(rate.toPrecision(4)).toString()

/**
 * The style that writes bins: one colour-map entry a bin, each starting at its lower edge's rate
 * (MapServer reads an entry as the start of a class running to the next), with the bin in red.
 * A last entry closes the top bin. Kept short: it travels in the tile URL.
 */
export function binStyleSld(layer: string, zr: ZrRelation): string {
  let entries = ''
  for (let bin = 1; bin <= BIN_COUNT; bin += 1)
    entries += `<ColorMapEntry color="#${hex2(bin)}0000" quantity="${quantity(rateFromDbz(binFloorDbz(bin), zr))}"/>`
  entries += `<ColorMapEntry color="#${hex2(BIN_COUNT)}0000" quantity="100000"/>`
  return (
    `<StyledLayerDescriptor version="1.0.0"><NamedLayer><Name>${layer}</Name><UserStyle><FeatureTypeStyle><Rule>` +
    `<RasterSymbolizer><ColorMap>${entries}</ColorMap></RasterSymbolizer>` +
    `</Rule></FeatureTypeStyle></UserStyle></NamedLayer></StyledLayerDescriptor>`
  )
}

/**
 * The bin of each pixel (0: none). A pixel that is not opaque, or not a bin colour (red only, in
 * range), is none: a tile in some other style must not draw as echoes.
 */
export function decodeBins(rgba: ArrayLike<number>): Uint8Array {
  const bins = new Uint8Array(rgba.length / 4)
  for (let i = 0, p = 0; i < bins.length; i += 1, p += 4) {
    const red = rgba[p]
    if (rgba[p + 3] === 255 && rgba[p + 1] === 0 && rgba[p + 2] === 0 && red >= 1 && red <= BIN_COUNT) bins[i] = red
  }
  return bins
}

/** Every bin's colour under a table, four bytes a bin; bin 0 and the bins it does not draw are clear. */
export function binColours(table: ColourTable): Uint8Array {
  const lut = new Uint8Array((BIN_COUNT + 1) * 4)
  for (let bin = 1; bin <= BIN_COUNT; bin += 1) {
    const colour = colourAt(table, binDbz(bin))
    if (colour) lut.set(colour, bin * 4)
  }
  return lut
}

/** The pixels of a tile of bins under a table's colours. */
export function colourBins(bins: Uint8Array, lut: Uint8Array): Uint8ClampedArray {
  const rgba = new Uint8ClampedArray(bins.length * 4)
  for (let i = 0; i < bins.length; i += 1) {
    const bin = bins[i]
    if (!bin) continue
    const at = bin * 4
    const p = i * 4
    rgba[p] = lut[at]
    rgba[p + 1] = lut[at + 1]
    rgba[p + 2] = lut[at + 2]
    rgba[p + 3] = lut[at + 3]
  }
  return rgba
}
