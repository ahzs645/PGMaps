/**
 * The whole read against the live services: the FWA API's segment at a blue line and measure, wet's
 * manifest and both published parts on S3. Off by default (network); run with
 * `PGMAPS_WET_LIVE=1 npx vitest run src/lib/watershed/wetFlow.live.test.ts`.
 */
import { expect, it } from 'vitest'
import { ZSTDDecoder } from 'zstddec'
import { parseSegment, parseWetManifest, readWetSegmentFlow, segmentAtUrl, WET_MANIFEST_URL } from './wetFlow'

it.skipIf(!process.env.PGMAPS_WET_LIVE)(
  "reads wet's README example live: the Bulkley River at Quick",
  async () => {
    // Blue line and measure where fwa_indexpoint places (-126.9, 54.618) on the Bulkley.
    const segment = parseSegment(await (await fetch(segmentAtUrl(360873822, 131787.926))).json())
    expect(segment).toEqual({ linearFeatureId: 17057325, watershedGroup: 'BULK', drainageCode: '400' })
    const manifest = parseWetManifest(await (await fetch(WET_MANIFEST_URL)).json())
    const decoder = new ZSTDDecoder()
    await decoder.init()
    const result = await readWetSegmentFlow(manifest, segment!, fetch, async (_c, input, size) =>
      decoder.decode(input, size),
    )
    const rounded = Object.fromEntries(result.flows.map((f) => [f.source, f.q.map((v) => Math.round(v!))]))
    expect(rounded).toEqual({
      pcic_routed: [118, 32, 24, 20, 55, 221, 299, 250, 182, 118, 95, 71, 46],
      wet_balance: [119, 34, 28, 28, 85, 281, 334, 205, 119, 86, 93, 81, 46],
    })
    console.log(`read ${(result.bytesRead / 1e6).toFixed(2)} MB of ${manifest.parts.length} parts' data`)
  },
  120_000,
)
