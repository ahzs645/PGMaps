import { replayPath } from '../testing/replayPath'
import { readFile } from 'node:fs/promises'
import { gzipSync } from 'node:zlib'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { columnMaximum, findCores, sampleRadarColumn, withTrails } from './cores'
import { decodeLevel2 } from './decode'
import { gridReflectivity } from './grid'
import { parseLevel2 } from './level2'
import { decodeReplay, loadRadarVolume, radarReplay, radarReplayStart } from './replay'
import { nearestSite, radarSites, siteGroups } from './sites'
import { findScans, scanKeys, scanSelection } from './sources'
import { paintRadar, radarFeatures, radarLegend, velocityLegend } from './useRadarMap'
import { velocityCode, velocityStatus, NO_VELOCITY, RANGE_FOLDED, UNSAMPLED } from './velocity'
import type { RadarVolume } from './types'

/** Tiny test cut with measured-angle north wrap and a duplicate Doppler pass. */
function example(rvol?: { length: 44 | 52; base: number; feedhorn: number }) {
  const length = rvol?.length ?? 16
  const recordLength = 100 + length
  const raw = Buffer.alloc(24 + recordLength * 3)
  raw.write('AR2V0006.001')
  raw.write('KTLX', 20)
  for (let i = 0; i < 3; i++) {
    const header = 24 + recordLength * i
    const body = header + 28
    raw.writeUInt16BE((recordLength - 12) / 2, header + 12)
    raw[header + 14] = 8
    raw[header + 15] = 31
    raw.write('KTLX', body)
    raw.writeUInt32BE((i + 1) * 1000, body + 4)
    raw.writeUInt16BE(15857, body + 8)
    raw.writeUInt16BE(1, body + 10)
    raw.writeFloatBE(359.8, body + 12)
    raw.writeUInt16BE(recordLength - 28, body + 18)
    raw[body + 20] = 1
    raw[body + 21] = [3, 0, 4][i]
    raw[body + 22] = i + 1
    raw[body + 23] = 1
    raw.writeFloatBE([1, 1.05, 3][i], body + 24)
    raw.writeUInt16BE(2, body + 30)
    raw.writeUInt32BE(40, body + 32)
    raw.writeUInt32BE(40 + length, body + 36)
    raw.write('RVOL', body + 40)
    raw.writeUInt16BE(length, body + 44)
    raw[body + 46] = 1
    if (rvol) {
      raw.writeInt16BE(rvol.base, body + 56)
      raw.writeUInt16BE(rvol.feedhorn, body + 58)
    }
    const ref = body + 40 + length
    raw.write('DREF', ref)
    raw.writeUInt16BE(4, ref + 8)
    raw.writeInt16BE(10000, ref + 10)
    raw.writeUInt16BE(1000, ref + 12)
    raw[ref + 19] = 8
    raw.writeFloatBE(2, ref + 20)
    raw.writeFloatBE(66, ref + 24)
    const code = [86, 222, 126][i]
    raw.set([code, 0, 1, code], ref + 28)
  }
  return Uint8Array.from(raw)
}

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('NEXRAD Level II', () => {
  it('reads message 31, selects first split cuts and decodes gzip and independently bzip2-compressed records', async () => {
    const raw = example()
    const scan = parseLevel2(raw)
    expect(scan.site).toBe('KTLX')
    expect(scan.antennaMetres).toBeUndefined()
    expect(scan.time).toBe('2013-05-31T00:00:01.000Z')
    expect(scan.endTime).toBe('2013-05-31T00:00:03.000Z')
    expect(scan.sweeps.map((s) => s.angle)).toEqual([1, 3])
    expect(scan.sweeps[0].rays[0].firstKm).toBe(10)
    expect(await decodeLevel2(new Blob([Uint8Array.from(gzipSync(raw))]))).toEqual(scan)
    // bz2.compress() of raw[24:140] and raw[140:] respectively.
    const blocks = [
      'QlpoOTFBWSZTWZ9zNRkAAAL/Sf5gQACAwARC3wyVQAEARAAIAAFAIAAgAFRjAhoyBmpkNHlPUGmlNGgANNAMgQf6yvqYI250WJEhOyB9OoECgderSLCCGKpeq2hKKgRu1ikgPjBLUeydi6KTEvjpYf4u5IpwoSE+5moy',
      'QlpoOTFBWSZTWcqJm/kAAAT/y/7oQACAwARC3wyVQAEAAAEFAAhAQAEBQCAAIACSCVQDQAAAAGEEpqFPUekaMhhDQYJkc7DUgcS/TaxghpHQmIEAMECQGImPxKT96A+CGKzc5IOFDgiimI9ntaOHM1pWRHlg2LWixA4+NmJ6dj56fCT46EkJgSmrBdDyhSxSoIGG4w/F3JFOFCQyomb+QA==',
    ].map((input, i) => {
      const bytes = Buffer.from(input, 'base64')
      const size = Buffer.alloc(4)
      size.writeInt32BE(i === 0 ? bytes.length : -bytes.length)
      return Buffer.concat([size, bytes])
    })
    expect(await decodeLevel2(new Blob([raw.subarray(0, 24), ...blocks]))).toEqual(scan)
  })
  it('preserves RVOL antenna height and the first DREF millisecond across a UTC day boundary', () => {
    const raw = example({ length: 44, base: 369, feedhorn: 19 })
    const view = new DataView(raw.buffer)
    const first = 24 + 28
    const second = first + 144
    const last = second + 144
    // A synthetic Doppler-only radial precedes the first reflectivity cut.
    raw.set(Buffer.from('DVEL'), first + 40 + 44)
    view.setUint32(first + 4, 86_398_021)
    view.setUint32(second + 4, 86_399_087)
    view.setUint16(last + 8, 15858)
    view.setUint32(last + 4, 1112)
    // Older Archive II headers can be seconds later than the radial itself.
    view.setUint32(12, 15858)
    view.setUint32(16, 2000)
    const volume = gridReflectivity(parseLevel2(raw), sampleVolume(0))
    const selection = scanSelection([volume], 'KTLX')
    expect(selection.kind).toBe('recent')
    expect(selection.times).toEqual(['2013-05-31T23:59:59.087Z'])
    expect(selection.volumes![0]).toMatchObject({
      site: 'KTLX',
      time: selection.times[0],
      endTime: '2013-06-01T00:00:01.112Z',
      velocity: { time: '2013-05-31T23:59:58.021Z' },
      antennaMetres: 388,
      bottomKm: 0,
    })
  })
  it.each([
    [370, 19, 389],
    [161, 34, 195],
    [4, 29, 33],
    [-40, 25, -15],
    [3244, 34, 3278], // KICX, Utah
    [-101, 19, undefined],
    [12001, 19, undefined],
    [100, 1001, undefined],
    [0, 65535, undefined],
  ])(
    'decodes signed site %i m and unsigned feedhorn %i m without assuming a station default',
    (base, feedhorn, expected) => {
      const scan = parseLevel2(example({ length: 52, base, feedhorn }))
      expect(scan.antennaMetres).toBe(expected)
      expect(scan.sweeps).toHaveLength(2)
    },
  )
  it('does not apply WSR-88D beam geometry to airport TDWR files', () => {
    const airport = example()
    airport[7] = '8'.charCodeAt(0)
    expect(() => parseLevel2(airport)).toThrow(/WSR-88D/)
  })
  it('rejects truncated volumes, cross-site messages and out-of-record pointers', () => {
    const broken = example()
    expect(() => parseLevel2(broken.subarray(0, broken.length - 116))).toThrow(/complete/)
    expect(() => parseLevel2(broken.subarray(0, broken.length - 1))).toThrow(/complete/)
    broken.set(Buffer.from('KATX'), 52)
    expect(() => parseLevel2(broken)).toThrow(/complete/)
    broken.set(Buffer.from('KTLX'), 52)
    new DataView(broken.buffer).setUint32(52 + 32, 200)
    expect(() => parseLevel2(broken)).toThrow(/complete/)
  })
  it('samples across north, interpolates dBZ and retains blank, folded and unsampled ranges', () => {
    const scan = parseLevel2(example())
    const volume = gridReflectivity(scan, {
      width: 1,
      height: 4,
      depth: 5,
      bounds: [-0.001, 0.0855, 0.001, 0.1215],
      bottomKm: 0,
      topKm: 1,
    })
    expect([0, 1, 2, 3, 4].map((z) => volume.data[z * 4])).toEqual([86, 100, 123, 0, 0])
    expect(Array.from(columnMaximum(volume))).toEqual([123, 0, 0, 126])
  })
})

const key = '2013/05/31/KTLX/KTLX20130531_233259_V06.gz'
const at = Date.parse('2013-05-31T23:33:00Z')
describe('Radar selection', () => {
  it('lists each NOAA site once, including Alaska and US territories', () => {
    const options = siteGroups.flatMap((group) => group.sites)
    expect(options.slice().sort()).toEqual(Object.keys(radarSites).sort())
    expect(options).toEqual(expect.arrayContaining(['KATX', 'PACG', 'PGUA', 'TJUA', 'PHKI']))
  })
  it('finds the nearest station across world copies and distinguishes its footprint from distant BC', () => {
    const seattle = nearestSite({ lng: -122.49569, lat: 48.194611 })
    expect(seattle).toEqual({ site: 'KATX', km: 0, inside: true })
    expect(nearestSite({ lng: 360 - 122.49569, lat: 48.194611 })).toEqual(seattle)
    expect(nearestSite({ lng: -122.75, lat: 53.92 }).inside).toBe(false)
    expect(nearestSite({ lng: 144.8, lat: 13.47 }).site).toBe('PGUA')
    expect(nearestSite({ lng: -97.96, lat: 35.54 }).site).toBe('KTLX')
  })
  it('excludes metadata, mismatched stations, stale scans and future scans', () => {
    const xml = [
      key,
      key,
      key.replace('.gz', '_MDM'),
      key.replace('233259', '233301'),
      key.replace('233259', '201000'),
      key.replace(/KTLX/g, 'KATX'),
    ]
      .map((k) => `<Key>${k}</Key>`)
      .join('')
    expect(scanKeys(xml, 'KTLX', at)).toEqual([key])
    const earlier = '2011/05/22/KSGF/KSGF20110522_224348_V03.gz'
    expect(scanKeys(`<Key>${earlier}</Key>`, 'KSGF', Date.parse('2011-05-22T22:44:00Z'))).toEqual([earlier])
    expect(scanKeys(xml, 'KTLX', at + 4 * 3600_000)).toEqual([])
  })
  it('queries the previous UTC day when a window straddles midnight', async () => {
    const get = vi.fn(async (url: string) => new Response(url.includes('05/31') ? `<Key>${key}</Key>` : ''))
    vi.stubGlobal('fetch', get)
    expect(await findScans('KTLX', 1, Date.parse('2013-06-01T00:09:00Z'))).toEqual([key])
    expect(get).toHaveBeenCalledTimes(2)
    await expect(findScans('KTLX/../', 1, at)).rejects.toThrow(/valid station/)
  })
  it('sorts files and rejects duplicate times, mixed stations and stale results', async () => {
    const a = sampleVolume(0),
      b = sampleVolume(1)
    const selection = scanSelection([b, a])
    expect(selection.times).toEqual([a.time, b.time])
    expect((await loadRadarVolume(1, undefined, selection)).time).toBe(b.time)
    expect(() => scanSelection([a, a])).toThrow(/different start/)
    expect(() => scanSelection([a, { ...b, site: 'KATX' }])).toThrow(/single radar/)
    await expect(loadRadarVolume(0, undefined, { ...selection, site: 'KATX' })).rejects.toThrow(/unavailable/)
    await expect(loadRadarVolume(99)).rejects.toThrow(RangeError)
    const controller = new AbortController()
    controller.abort()
    await expect(loadRadarVolume(0, controller.signal)).rejects.toThrow()
  })
})

function sampleVolume(minutes: number): RadarVolume {
  return {
    site: 'KTLX',
    time: new Date(at + minutes * 60000).toISOString(),
    width: 4,
    height: 2,
    depth: 1,
    bounds: [0, 0, 0.12, 0.06],
    bottomKm: 0,
    topKm: 1,
    data: new Uint8Array(8),
  }
}

describe('Radar map and replay', () => {
  it('uses the real archive, at the correct vertical plane order and timestamps', async () => {
    const bytes = await readFile(replayPath('el-reno.bin'))
    const frames = await decodeReplay(new Response(Uint8Array.from(bytes)))
    expect(frames.map((v) => v.time)).toEqual(radarReplay.times)
    expect(frames).toHaveLength(9)
    expect(frames.every((f) => f.elevations?.length === 14)).toBe(true)
    const frame = frames[radarReplayStart]
    expect(frame.time).toBe('2013-05-31T23:32:59.087Z')
    expect(frame.sourceUrl).toBe('https://unidata-nexrad-level2.s3.amazonaws.com/' + key)
    expect(frame.data[26 * 112 * 112 + 52 * 112 + 45]).toBe(206)
    expect(frame.data.reduce((count, value) => count + Number(value >= 156), 0)).toBe(52922)
    expect(frame.velocity).toMatchObject({
      time: '2013-05-31T23:33:16.467Z',
      endTime: '2013-05-31T23:33:37.211Z',
      angle: 0.52,
      nyquistMin: 28.22,
      nyquistMax: 28.22,
    })
    expect(frame.velocity?.data.filter((value) => value > RANGE_FOLDED)).toHaveLength(7416)
    expect(frame.velocity?.data[52 * 112 + 45]).toBe(1100)
    expect(frame.cores).toHaveLength(3)
    expect(frame.cores?.some((c) => c.trail.length === 5)).toBe(true)
    expect(radarFeatures(frame, false).features).toHaveLength(1)
    expect(radarFeatures(frame, true).features.some((f) => f.properties?.kind === 'trail')).toBe(true)
  })
  it('projects south-first columns onto a north-up canvas and shares colour thresholds with the legend', () => {
    const frame = sampleVolume(0)
    frame.data.set([66, 0, 86, 1, 206, 0, 1, 0])
    const pixels = paintRadar(frame, 2, 0)
    const colour = radarLegend.stops.find((s) => s.value === 70)!.color
    expect(Array.from(pixels.slice(0, 3))).toEqual(Array.from(Buffer.from(colour.slice(1), 'hex')))
    expect(sampleRadarColumn(frame, 0.015, 0.045)).toBe(70)
    expect(sampleRadarColumn(frame, 0.015, 0.015)).toBe(0)
    expect(sampleRadarColumn(frame, 0.075, 0.045)).toBeNaN()
    expect(sampleRadarColumn(frame, 0.12, 0.045)).toBeNaN()
    expect(pixels[3]).toBe(255)
    expect(pixels[7]).toBe(0)
    expect(pixels[11]).toBe(0)
    expect(pixels[19]).toBeGreaterThan(0)
    expect(paintRadar(frame, 2, 5)[19]).toBe(0)
  })
  it('marks the antenna independently of core visibility and dBZ threshold', () => {
    const volume = sampleVolume(0)
    volume.radar = { longitude: 0.06, latitude: 0.03 }
    const site = radarFeatures(volume, false, 70).features[1]
    expect(site.properties).toEqual({ kind: 'site', label: 'KTLX' })
    expect(site.geometry).toEqual({ type: 'Point', coordinates: [0.06, 0.03] })
    volume.radar.longitude = 1
    expect(radarFeatures(volume, false).features).toHaveLength(1)
  })
  it('uses edge connectivity, filters small features and breaks matches across scan gaps', () => {
    const first = sampleVolume(0),
      second = sampleVolume(5),
      late = sampleVolume(24)
    first.data.set([176, 176, 180, 0, 0, 0, 0, 200])
    second.data.set([0, 176, 190, 176])
    late.data.set(second.data)
    expect(findCores(first)).toHaveLength(1)
    const cores = withTrails([first, second, late]).map((v) => v.cores![0])
    expect(cores.map((c) => c.peak)).toEqual([57, 62, 62])
    expect(cores.map((c) => c.trail.length)).toEqual([1, 2, 1])
    expect(cores[1].trail[0]).toEqual([cores[0].longitude, cores[0].latitude])
  })
})

// Give the repeated low cut a DVEL block and a 20-byte RRAD block. The
// reflectivity pass is still present in the first record at 1 degree.
function withVelocity() {
  const raw = example()
  const header = 24 + 116
  const body = header + 28
  const next = Buffer.alloc(raw.length + 4)
  next.set(raw.subarray(0, body + 56))
  next.set(raw.subarray(body + 56), body + 60)
  next.writeUInt16BE(54, header + 12)
  next.writeUInt16BE(92, body + 18)
  next.writeUInt32BE(60, body + 36)
  next.write('RRAD', body + 40)
  next.writeUInt16BE(20, body + 44)
  next.writeUInt16BE(2822, body + 56)
  next.write('DVEL', body + 60)
  next.writeFloatBE(129, body + 60 + 24)
  next.set([119, 0, 1, 139], body + 60 + 28)
  const scan = parseLevel2(next)
  return gridReflectivity(scan, {
    width: 1,
    height: 5,
    depth: 5,
    bounds: [-0.001, 0.0855, 0.001, 0.1305],
    bottomKm: 0,
    topKm: 1,
  })
}

describe('Low-tilt radial velocity', () => {
  it('preserves sign, scan time, Nyquist limits and the separate Doppler cut', () => {
    const volume = withVelocity()
    expect(volume.elevations).toEqual([1, 3])
    expect(volume.velocity).toMatchObject({ angle: 1.05, nyquistMin: 28.22, nyquistMax: 28.22 })
    expect(Date.parse(volume.velocity!.time) - Date.parse(volume.time)).toBe(1000)
    expect(Array.from(volume.velocity!.data)).toEqual([-500, NO_VELOCITY, RANGE_FOLDED, 500, UNSAMPLED])
    expect(sampleRadarColumn(volume, 0, 0.09, true)).toBe(-5)
    expect(sampleRadarColumn(volume, 0, 0.117, true)).toBe(5)
    expect(velocityCode(129, 2, 129)).toBe(0)
    expect(velocityCode(130, 1, 129)).toBe(100)
  })
  it('keeps missing, folded and unsampled gates separate without smoothing', () => {
    const volume = withVelocity()
    expect(velocityStatus(volume, 0, 0.099)).toBe('No return')
    expect(velocityStatus(volume, 0, 0.108)).toBe('Range folded')
    expect(velocityStatus(volume, 0, 0.126)).toBe('Outside sweep')
    expect(velocityStatus(volume, 0.01, 0.117)).toBeNull()
    expect(sampleRadarColumn(volume, 0, 0.108, true)).toBeNaN()
    const rgba = paintRadar(volume, 5, 70, true)
    const color = (speed: number) =>
      Array.from(Buffer.from(velocityLegend.stops.find((stop) => stop.value === speed)!.color.slice(1), 'hex'))
    expect(Array.from(rgba.slice(4, 7))).toEqual(color(5))
    expect(Array.from(rgba.slice(16, 19))).toEqual(color(-5))
    expect(rgba[3]).toBe(0)
    expect(rgba[11]).toBeGreaterThan(0)
    expect(rgba[15]).toBe(0)
    expect(paintRadar(sampleVolume(0), 2, 0, true).every((v) => v === 0)).toBe(true)
  })
})
