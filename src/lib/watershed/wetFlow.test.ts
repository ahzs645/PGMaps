import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { ZSTDDecoder } from 'zstddec'
import type { Decompress } from '@/lib/parquet/parquetPages'
import {
  drainageCode,
  flowInUnit,
  flowTableUnit,
  flowText,
  parseSegment,
  parseWetManifest,
  readPartFlow,
  readWetSegmentFlow,
  segmentAtUrl,
  summariseFlow,
  WET_BASE,
  type WetSegment,
} from './wetFlow'

const fixture = (name: string) => new Uint8Array(readFileSync(new URL(`./fixtures/${name}`, import.meta.url)))
const balance = fixture('wet-balance-400-subset.parquet')
const routed = fixture('wet-routed-400-subset.parquet')

let decoder: Promise<ZSTDDecoder> | null = null
const decompress: Decompress = async (codec, input, size) => {
  if (codec !== 6) throw Error(`codec ${codec}`)
  decoder ??= (async () => {
    const d = new ZSTDDecoder()
    await d.init()
    return d
  })()
  return (await decoder).decode(input, size)
}

const bulkleyAtQuick: WetSegment = { linearFeatureId: 17057325, watershedGroup: 'BULK', drainageCode: '400' }

/** wet's README, "Monthly flow (m³/s) on the Bulkley River at Quick from both sources", rounded as it prints them. */
const README = {
  pcic_routed: [118, 32, 24, 20, 55, 221, 299, 250, 182, 118, 95, 71, 46],
  wet_balance: [119, 34, 28, 28, 85, 281, 334, 205, 119, 86, 93, 81, 46],
}

function ranged(bytes: Uint8Array) {
  const asked: [number, number][] = []
  const read = async (start: number, end: number) => {
    asked.push([start, end])
    return bytes.slice(start, end)
  }
  return { read, asked }
}

describe('wet segment flow from published Parquet parts', () => {
  it("reproduces wet's README table for the Bulkley River at Quick (both sources)", async () => {
    const b = await readPartFlow(balance.length, ranged(balance).read, decompress, bulkleyAtQuick, 'wet_balance')
    const r = await readPartFlow(routed.length, ranged(routed).read, decompress, bulkleyAtQuick, 'pcic_routed')
    expect(b!.q.map((v) => Math.round(v!))).toEqual(README.wet_balance)
    expect(r!.q.map((v) => Math.round(v!))).toEqual(README.pcic_routed)
    // Routed is wet's default here; the balance is not.
    expect(r!.pick).toBe(true)
    expect(b!.pick).toBe(false)
  })

  it('reads a segment of the second row group to full precision', async () => {
    const segment = { linearFeatureId: 82000010, watershedGroup: 'KISP', drainageCode: '400' }
    const b = await readPartFlow(balance.length, ranged(balance).read, decompress, segment, 'wet_balance')
    const r = await readPartFlow(routed.length, ranged(routed).read, decompress, segment, 'pcic_routed')
    // Values read with pyarrow from the same files.
    expect(b!.q[0]).toBe(0.0059025406857386555)
    expect(b!.q[7]).toBe(0.014680366821553421)
    expect(r!.q[0]).toBe(0.005699166666666667)
    expect(r!.q[7]).toBe(0.01533)
  })

  it('reads only part of the file', async () => {
    const { read, asked } = ranged(balance)
    await readPartFlow(balance.length, read, decompress, bulkleyAtQuick, 'wet_balance')
    // The first read is the footer (here the whole small file); the pages after it are a share of the file.
    const afterFooter = asked.slice(1).reduce((n, [s, e]) => n + e - s, 0)
    expect(afterFooter).toBeLessThan(balance.length / 2)
  })

  it('returns null for a segment the part does not hold', async () => {
    const missing = { linearFeatureId: 17057326, watershedGroup: 'BULK', drainageCode: '400' }
    expect(await readPartFlow(balance.length, ranged(balance).read, decompress, missing, 'wet_balance')).toBeNull()
    const otherGroup = { ...bulkleyAtQuick, watershedGroup: 'ZZZZ' }
    expect(await readPartFlow(balance.length, ranged(balance).read, decompress, otherGroup, 'wet_balance')).toBeNull()
  })

  it('reads both sources through the manifest with HTTP ranges', async () => {
    const manifest = parseWetManifest({
      built: '2026-12-05T01:46:19Z',
      parts: [
        {
          key: 'segment_monthly/scenario=historical/forcing=climr/source=wet_balance/part-400.parquet',
          dataset: 'discharge/fwa/v1/segment_monthly',
          scenario: 'historical',
          source: 'wet_balance',
          code: '400',
          drainage: 'Skeena River',
          bytes: balance.length,
        },
        {
          key: 'segment_monthly/scenario=historical/forcing=PNWNAmet/source=pcic_routed/part-400.parquet',
          dataset: 'discharge/fwa/v1/segment_monthly',
          scenario: 'historical',
          source: 'pcic_routed',
          code: '400',
          drainage: 'Skeena River',
          bytes: routed.length,
        },
        {
          key: 'segment_daily/x.parquet',
          dataset: 'discharge/fwa/v1/segment_daily',
          scenario: 'historical',
          source: 'wet_balance',
          code: 'BULK',
          bytes: 1,
        },
      ],
      sources: [{ source: 'wet_balance', citation: 'New Graph Environment Ltd. wet' }],
    })
    expect(manifest.parts).toHaveLength(2)
    const urls: string[] = []
    const fetcher = async (url: string, init?: RequestInit) => {
      urls.push(url)
      const bytes = url.includes('wet_balance') ? balance : routed
      const [, s, e] = /bytes=(\d+)-(\d+)/.exec(String((init?.headers as Record<string, string>).Range))!
      return new Response(bytes.slice(Number(s), Number(e) + 1), { status: 206 })
    }
    const result = await readWetSegmentFlow(manifest, bulkleyAtQuick, fetcher, decompress)
    expect(result.missing).toEqual([])
    expect(result.flows.find((f) => f.source === 'pcic_routed')!.pick).toBe(true)
    expect(urls.every((u) => u.startsWith(`${WET_BASE}/segment_monthly/`))).toBe(true)
    expect(result.bytesRead).toBeGreaterThan(0)
    const s = summariseFlow(result.flows.find((f) => f.source === 'wet_balance')!)
    expect(s.highMonth).toBe(6)
    expect(s.lowMonth).toBe(2)
    expect(Math.round(s.meanAnnual!)).toBe(119)
  })

  it('names a source with no part for the drainage as missing', async () => {
    const manifest = parseWetManifest({ parts: [], sources: [] })
    const result = await readWetSegmentFlow(manifest, { ...bulkleyAtQuick, drainageCode: '800' }, fetch, decompress)
    expect(result.flows).toEqual([])
    expect(result.missing).toEqual(['pcic_routed', 'wet_balance'])
  })
})

describe('FWA segment lookup and formatting', () => {
  it('builds the segment query at a blue line and measure', () => {
    const params = new URL(segmentAtUrl(360873822, 131787.926)).searchParams
    expect(params.get('filter')).toBe(
      'blue_line_key=360873822 AND downstream_route_measure<=131787.926 AND upstream_route_measure>131787.926',
    )
    expect(params.get('client')).toBe('pgmaps')
  })

  it('parses the segment and its drainage code', () => {
    expect(
      parseSegment({
        features: [
          {
            properties: {
              linear_feature_id: 17057325,
              watershed_group_code: 'BULK',
              fwa_watershed_code: '400-431358-000000-000000',
            },
          },
        ],
      }),
    ).toEqual(bulkleyAtQuick)
    expect(parseSegment({ features: [] })).toBeNull()
    expect(() => parseSegment({})).toThrow()
    expect(drainageCode('400.431358')).toBe('400')
  })

  it('writes small flows in litres per second', () => {
    expect(flowText(0.0059025)).toBe('5.9 L/s')
    expect(flowText(118.807)).toBe('119 m³/s')
    expect(flowText(null)).toBe('—')
  })

  it("gives a stream's flow table one unit: L/s below 10 m³/s, m³/s for a river", () => {
    const flow = (q: (number | null)[]) => ({ source: 'wet_balance' as const, q, pick: false })
    // A creek's months, and one whose freshet passes 1 m³/s: still L/s, four figures at most.
    expect(flowTableUnit([flow([0.0059, 0.0003, null]), flow([0.0147])])).toBe('L/s')
    expect(flowTableUnit([flow([0.5, 9.99])])).toBe('L/s')
    expect(flowTableUnit([flow([118.8, 334])])).toBe('m³/s')
    expect(flowTableUnit([flow([null])])).toBe('L/s')
    expect(flowInUnit(0.0059025, 'L/s')).toBe('5.9')
    expect(flowInUnit(0.000221, 'L/s')).toBe('0.221')
    expect(flowInUnit(9.987, 'L/s')).toBe('9990')
    expect(flowInUnit(334.04, 'm³/s')).toBe('334')
    expect(flowInUnit(null, 'L/s')).toBe('—')
  })
})
