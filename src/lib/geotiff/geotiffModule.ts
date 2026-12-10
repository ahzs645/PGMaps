/**
 * geotiff.js for reading a GeoTIFF a person brings in, with PGMaps' decoders registered first
 * (`decoders.ts`: ZSTD, LERC's mask, a plain refusal for LZMA and JPEG XL). Loaded on demand, so the
 * library never reaches the shell. No DOM and no network.
 */
import { registerGeoTiffDecoders, type GeoTiffRegistry } from './decoders'

export async function openGeoTiffModule(): Promise<typeof import('geotiff')> {
  const geotiff = await import('geotiff')
  registerGeoTiffDecoders(geotiff as unknown as GeoTiffRegistry)
  return geotiff
}
