/// <reference lib="webworker" />
/**
 * Decodes a NEXRAD Level 3 file and draws its sweep on a Web Mercator grid of codes, off the page's
 * thread (1.3 MB of bzip2 and a few million pixels: about 0.1–0.2 s). The page colours the codes.
 */
import { boxCorners, readLevel3, rasterizeSweep, sweepBox, sweepRangeKm } from '@pgmaps/geo-toolkit/radar'
import type { NexradDecodeReply, NexradDecodeRequest } from './nexradScan'

/** Ground a pixel covers, km: about two of the 250 m gates, so the grid stays near 2000 px across at most. */
const PIXEL_KM = 0.5
const MAX_SIZE = 2048

self.onmessage = (event: MessageEvent<NexradDecodeRequest>) => {
  const { id, bytes } = event.data
  try {
    const product = readLevel3(new Uint8Array(bytes))
    const site = { latitude: product.latitude, longitude: product.longitude }
    const rangeKm = sweepRangeKm(product.sweep)
    const box = sweepBox(site, rangeKm)
    const size = Math.min(MAX_SIZE, Math.ceil((2 * rangeKm) / PIXEL_KM))
    const codes = rasterizeSweep(product.sweep, site, box, size, size)
    const reply: NexradDecodeReply = {
      id,
      ok: true,
      scan: {
        code: product.code,
        kind: product.info.kind,
        station: product.station,
        latitude: product.latitude,
        longitude: product.longitude,
        scanTime: product.scanTime,
        elevationDegrees: product.elevationDegrees,
        vcp: product.vcp,
        rangeKm,
        scale: product.scale,
        size,
        corners: boxCorners(box),
        codes,
      },
    }
    self.postMessage(reply, [codes.buffer])
  } catch (error) {
    const reply: NexradDecodeReply = { id, ok: false, error: error instanceof Error ? error.message : String(error) }
    self.postMessage(reply)
  }
}
