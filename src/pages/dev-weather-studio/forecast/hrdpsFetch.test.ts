import { expect, it } from 'vitest'
import { HOUR } from '../time'
import { fetchHrdpsFrame, hrdpsUrl, resolveHrdps } from './hrdpsFetch'

const cycle = Date.UTC(2026, 11, 29, 12)
const now = cycle + 10 * HOUR + 54 * 60_000
const signal = new AbortController().signal
function headers(bytes = 64) {
  return new Headers({
    'Content-Length': String(bytes),
    'Last-Modified': new Date(cycle + 10 * HOUR).toUTCString(),
    ETag: '"original"',
  })
}
const ok = (bytes?: number) => new Response(null, { headers: headers(bytes) })
const missing = () => new Response(null, { status: 404 })

it('formats Source Cooperative UTC paths and rejects invalid run or lead times', () => {
  expect(hrdpsUrl(Date.UTC(2024, 1, 29, 6), 3, 'VGRD')).toBe(
    'https://s3-us-west-2.amazonaws.com/us-west-2.opendata.source.coop/dynamical/eccc-hrdps-grib/20240229/06/003/20240229T06Z_MSC_HRDPS_VGRD_AGL-10m_RLatLon0.0225_PT003H.grib2',
  )
  expect(hrdpsUrl(cycle, 9, 'PRMSL')).toContain('_PRMSL_MSL_RLatLon')
  expect(hrdpsUrl(cycle, 12, 'UGRD')).toContain('_UGRD_AGL-10m_RLatLon')
  for (const invalid of [NaN, cycle + 1, cycle + HOUR]) expect(() => hrdpsUrl(invalid, 0, 'PRMSL')).toThrow()
  for (const lead of [-1, 0.5, 49]) expect(() => hrdpsUrl(cycle, lead, 'PRMSL')).toThrow()
})

it('checks metadata only and preserves the six-hour UTC window across midnight on a delayed run', async () => {
  const urls = new Set<string>()
  const run = await resolveHrdps(signal, now, async (url, options) => {
    expect(options?.method).toBe('HEAD')
    urls.add(String(url))
    return String(url).includes('/18/') ? missing() : ok()
  })
  expect(urls.size).toBe(10)
  expect(run.issued).toBe(cycle)
  expect(run.published).toBe(cycle + 10 * HOUR)
  expect(run.bytes).toBe(9 * 64)
  expect(run.frames.map((f) => f.leadHours)).toEqual([9, 12, 15])
  expect(run.times).toEqual([Date.UTC(2026, 11, 29, 21), Date.UTC(2026, 11, 30), Date.UTC(2026, 11, 30, 3)])
})

it('drops the whole run if the final wind component is missing, retaining exactly the same forecast times', async () => {
  const time = cycle + 3 * HOUR
  const normal = await resolveHrdps(signal, time, async () => ok())
  const run = await resolveHrdps(signal, time, async (url) => (url === hrdpsUrl(cycle, 9, 'VGRD') ? missing() : ok()))
  expect(normal.frames.map((f) => f.leadHours)).toEqual([3, 6, 9])
  expect(run.issued).toBe(cycle - 6 * HOUR)
  expect(run.times).toEqual(normal.times)
  expect(run.frames.every((f) => f.issued === run.issued)).toBe(true)
})

it('bounds the search and distinguishes denied access, transport and transfer limits', async () => {
  let probes = 0
  await expect(
    resolveHrdps(signal, now, async () => {
      probes++
      return missing()
    }),
  ).rejects.toThrow(/No complete/)
  expect(probes).toBe(4)
  for (const status of [403, 429]) {
    await expect(resolveHrdps(signal, now, async () => new Response(null, { status }))).rejects.toThrow(String(status))
  }
  await expect(
    resolveHrdps(signal, now, async () => {
      throw new TypeError('Failed to fetch')
    }),
  ).rejects.toThrow(/mirror/)
  await expect(resolveHrdps(signal, now, async () => ok(4 * 1024 * 1024))).rejects.toThrow(/size/)
  await expect(resolveHrdps(signal, now, async () => ok(3 * 1024 * 1024))).rejects.toThrow(/download limit/)
})

it('propagates cancellation to pending requests', async () => {
  const controller = new AbortController()
  await expect(
    resolveHrdps(controller.signal, now, async (_, options) => {
      controller.abort()
      expect(options?.signal?.aborted).toBe(true)
      options?.signal?.throwIfAborted()
      return ok()
    }),
  ).rejects.toMatchObject({ name: 'AbortError' })
})

// Only the single-message envelope is interpreted in the transport layer.
function stream(data: Uint8Array, metadata = headers()) {
  return new Response(
    new ReadableStream({
      start(controller) {
        controller.enqueue(data.subarray(0, 13))
        controller.enqueue(data.subarray(13))
        controller.close()
      },
    }),
    { headers: metadata },
  )
}

it('checks the GRIB2 envelope, byte budget and identity against HEAD before handing data to the decoder', async () => {
  const { frames } = await resolveHrdps(signal, now, async () => ok())
  const payload = new Uint8Array(64)
  const view = new DataView(payload.buffer)
  view.setUint32(0, 0x47524942)
  view.setUint8(7, 2)
  view.setUint32(12, payload.length)
  view.setUint32(60, 0x37373737)
  const load = (data: Uint8Array, metadata?: Headers) =>
    fetchHrdpsFrame(frames[0], signal, async () => stream(data, metadata))
  const decoded = await load(payload)
  expect(Object.keys(decoded)).toEqual(['UGRD', 'VGRD', 'PRMSL'])
  expect(new Uint8Array(decoded.UGRD)).toEqual(payload)
  const modified = headers()
  modified.set('ETag', '"replaced"')
  await expect(load(payload, modified)).rejects.toThrow(/changed/)
  modified.delete('ETag')
  await expect(load(payload, modified)).resolves.toHaveProperty('VGRD')
  modified.set('Last-Modified', new Date(cycle + 11 * HOUR).toUTCString())
  await expect(load(payload, modified)).rejects.toThrow(/changed/)
  await expect(load(payload, headers(60))).rejects.toThrow(/changed/)
  await expect(load(new Uint8Array(65))).rejects.toThrow(/size/)
  await expect(load(payload.slice(0, 63))).rejects.toThrow(/GRIB2/)
  await expect(load(new Uint8Array(64))).rejects.toThrow(/GRIB2/)
})
