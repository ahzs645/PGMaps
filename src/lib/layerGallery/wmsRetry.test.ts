import { describe, expect, it } from 'vitest'
import { answersAsAsked, readWmsWithRetries, retryTileUrl, tileUrlOfRetry, WMS_MAX_RETRIES } from './wmsRetry'

const answer = (type: string, ok = true) =>
  new Response('x', { status: ok ? 200 : 500, headers: { 'content-type': type } })
const XML = 'text/xml;charset=UTF-8'

/** A service that answers each listed content type in turn and counts its reads. */
function service(types: string[]) {
  let reads = 0
  const fetcher = async () => answer(types[Math.min(reads++, types.length - 1)])
  return { fetcher, reads: () => reads }
}

describe('retry tile addresses', () => {
  it('round-trips the https template, its tile box placeholder included', () => {
    const url = 'https://openmaps.gov.bc.ca/geo/pub/wms?LAYERS=pub%3AX&BBOX={bbox-epsg-3857}'
    expect(retryTileUrl(url, 3)).toBe(
      'pgmaps-wms-retry://3/openmaps.gov.bc.ca/geo/pub/wms?LAYERS=pub%3AX&BBOX={bbox-epsg-3857}',
    )
    expect(tileUrlOfRetry(retryTileUrl(url, 3))).toEqual({ url, retries: 3 })
    expect(tileUrlOfRetry(retryTileUrl(url, 99)).retries).toBe(WMS_MAX_RETRIES)
  })

  it('refuses an address it does not make', () => {
    expect(() => retryTileUrl('http://example.org/wms', 1)).toThrow()
    expect(() => tileUrlOfRetry('https://example.org/wms')).toThrow()
  })
})

describe('answersAsAsked', () => {
  it('takes a picture for a tile and JSON for a legend, never the XML error the service sends with 200', () => {
    expect(answersAsAsked(answer('image/png'), 'image')).toBe(true)
    expect(answersAsAsked(answer(XML), 'image')).toBe(false)
    expect(answersAsAsked(answer('application/json;charset=UTF-8'), 'json')).toBe(true)
    expect(answersAsAsked(answer('image/png', false), 'image')).toBe(false)
  })
})

describe('readWmsWithRetries', () => {
  it('asks again after an error answer and returns the first good one', async () => {
    const { fetcher, reads } = service([XML, XML, 'image/png'])
    const response = await readWmsWithRetries(fetcher, 'u', { retries: 4, expect: 'image' })
    expect(response.headers.get('content-type')).toBe('image/png')
    expect(reads()).toBe(3)
  })

  it('reads once with no retries listed, and hands back the error answer', async () => {
    const { fetcher, reads } = service([XML, 'image/png'])
    const response = await readWmsWithRetries(fetcher, 'u', { retries: 0, expect: 'image' })
    expect(response.headers.get('content-type')).toBe(XML)
    expect(reads()).toBe(1)
  })

  it('stops at the most retries allowed', async () => {
    const { fetcher, reads } = service([XML])
    await readWmsWithRetries(fetcher, 'u', { retries: 99, expect: 'image' })
    expect(reads()).toBe(1 + WMS_MAX_RETRIES)
  })

  it('never retries a read that was aborted', async () => {
    const controller = new AbortController()
    let reads = 0
    const fetcher = async () => {
      reads++
      controller.abort()
      throw new DOMException('gone', 'AbortError')
    }
    await expect(
      readWmsWithRetries(fetcher, 'u', { retries: 3, expect: 'image', signal: controller.signal }),
    ).rejects.toThrow()
    expect(reads).toBe(1)
  })
})
