/**
 * Live check against the published catalogue: counts the Nechako River group's transition COG
 * (stac-floodplains-bc, `necr_all_ff04`, 9,423 × 6,832 cells) and sets the tree figures beside the
 * ones its STAC item publishes. Reads about 2.7 MB from S3 and the group's outline from the FWA API.
 * Run with PGMAPS_LIVE_FLOODPLAINS=1.
 */
import { fromUrl } from 'geotiff'
import proj4 from 'proj4'
import { describe, expect, it } from 'vitest'
import { tallyCodeImage, type CodeImage, type CrsPolygons } from './cogSummary'
import { treeChange } from './transition'

const live = process.env.PGMAPS_LIVE_FLOODPLAINS === '1'
const COG = 'https://stac-floodplains-bc.s3.us-west-2.amazonaws.com/necr_all_ff04/transition_2017_2023.tif'
/** necr_all_ff04's properties on 20 December 2026 (catalogue 2.1.0). */
const PUBLISHED = {
  lossFootprint: 4598.4,
  gainFootprint: 2229.8,
  netFootprint: -2368.6,
  loss: 4463.8,
  gain: 2199.3,
  net: -2264.5,
}

async function openImage(): Promise<CodeImage> {
  const tiff = await fromUrl(COG)
  const image = await tiff.getImage(0)
  const [x0, y0] = image.getOrigin()
  return {
    width: image.getWidth(),
    height: image.getHeight(),
    tileWidth: image.getTileWidth(),
    tileHeight: image.getTileHeight(),
    origin: [x0, y0],
    pixel: image.getResolution()[0],
    nodata: image.getGDALNoData(),
    readWindow: async (window) => ((await image.readRasters({ window })) as unknown as ArrayLike<number>[])[0],
  }
}

describe.skipIf(!live)('stac-floodplains-bc, Nechako River (live)', () => {
  it('matches the footprint figures to the tenth of a hectare', async () => {
    const change = treeChange(await tallyCodeImage(await openImage()), 100)
    expect(Math.round(change.lossHa * 10) / 10).toBe(PUBLISHED.lossFootprint)
    expect(Math.round(change.gainHa * 10) / 10).toBe(PUBLISHED.gainFootprint)
    expect(Math.round(change.netHa * 10) / 10).toBe(PUBLISHED.netFootprint)
  }, 120_000)

  it('matches the in-group figures with the FWA watershed group as the mask', async () => {
    const url =
      'https://features.hillcrestgeo.ca/fwa/collections/whse_basemapping.fwa_watershed_groups_poly/items.json?watershed_group_code=NECR&properties=watershed_group_code&client=pgmaps-test'
    const body = (await (await fetch(url)).json()) as {
      features: { geometry: { coordinates: [number, number][][][] } }[]
    }
    const utm = proj4('EPSG:4326', '+proj=utm +zone=10 +datum=WGS84 +units=m +no_defs')
    const mask: CrsPolygons = body.features[0].geometry.coordinates.map((rings) =>
      rings.map((ring) => ring.map((p) => utm.forward(p) as [number, number])),
    )
    const change = treeChange(await tallyCodeImage(await openImage(), { mask }), 100)
    expect(Math.round(change.lossHa * 10) / 10).toBe(PUBLISHED.loss)
    expect(Math.round(change.gainHa * 10) / 10).toBe(PUBLISHED.gain)
    expect(Math.round(change.netHa * 10) / 10).toBe(PUBLISHED.net)
  }, 120_000)
})
