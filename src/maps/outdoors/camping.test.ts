import { describe, expect, it } from 'vitest'
import type { Fetch } from '@/lib/forestry/wfsReads'
import { parseCampSites } from './bcLayers'
import { CAMP_SITE_FIELDS, campSiteLine, checkCampSpot, describeCampSite, plainText, readCampSite } from './camping'

const row = (extra: Record<string, unknown> = {}) => ({
  FOREST_FILE_ID: 'REC1',
  PROJECT_NAME: 'FAWN LAKE',
  SITE_LOCATION: 'PRINCE GEORGE',
  NUM_CAMP_SITES: 12,
  ...extra,
})

describe('a recreation site', () => {
  it('counts campsites and names the site in plain case', () => {
    const site = readCampSite(row())!
    expect(site).toMatchObject({ name: 'Fawn Lake', near: 'Prince George', sites: 12, status: 'campsites' })
    expect(campSiteLine(site)).toBe('12 campsites · near Prince George')
  })

  it('quotes a closure notice instead of calling the site closed', () => {
    const site = readCampSite(row({ CLOSURE_DESCRIPTION: 'West side: seasonal.<br>East side &amp; launch: open' }))!
    expect(site.status).toBe('closure')
    expect(site.notice).toBe('West side: seasonal. East side & launch: open')
    expect(describeCampSite(site).lines).toContain('“West side: seasonal. East side & launch: open”')
    expect(campSiteLine(site)).toContain('closure notice')
  })

  it('ignores a notice that was cleared to a full stop', () => {
    expect(readCampSite(row({ CLOSURE_DESCRIPTION: '.' }))).toMatchObject({ status: 'campsites', notice: null })
  })

  it('says no overnight camping only when the record has no campsites and says so', () => {
    const text = 'A lovely beach. No overnight camping is allowed at the lower lot.'
    expect(readCampSite(row({ NUM_CAMP_SITES: 0, PROJECT_DESCRIPTION: text }))?.status).toBe('no-overnight')
    // The same words at a site with campsites are about part of it: quoted, not applied to all.
    expect(readCampSite(row({ PROJECT_DESCRIPTION: text }))).toMatchObject({
      status: 'campsites',
      rules: 'No overnight camping is allowed at the lower lot.',
    })
    expect(readCampSite(row({ NUM_CAMP_SITES: null }))?.status).toBe('unlisted')
  })

  it('never asks for the operator’s name or telephone number', () => {
    expect(CAMP_SITE_FIELDS.join()).not.toMatch(/OPERATOR|PHONE|CONTACT/i)
  })

  it('reads the layer, leaving out a record without a name', () => {
    const feature = (properties: object) => ({
      type: 'Feature',
      geometry: { type: 'Point', coordinates: [-122.7, 53.9] },
      properties,
    })
    const { collection } = parseCampSites({
      type: 'FeatureCollection',
      features: [feature(row()), feature(row({ PROJECT_NAME: null }))],
    })
    expect(collection.features).toHaveLength(1)
  })

  it('turns markup into text', () => {
    expect(plainText('<p>Open&nbsp;May<br/>to  Oct .</p>')).toBe('Open May to Oct.')
    expect(plainText(null)).toBe('')
  })
})

describe('one spot', () => {
  type Rows = Record<string, object[] | 'fail'>
  const asked: string[] = []
  const server =
    (rows: Rows): Fetch =>
    async (_url, init) => {
      const body = decodeURIComponent(String(init?.body ?? '')).replace(/\+/g, ' ')
      asked.push(body)
      const hit = Object.entries(rows).find(([layer]) => body.includes(layer))?.[1] ?? []
      if (hit === 'fail') return new Response('no', { status: 500 })
      const features = hit.map((properties, i) => ({
        type: 'Feature',
        id: i,
        geometry: { type: 'Point', coordinates: [-122.7, 53.9] },
        properties,
      }))
      return Response.json({
        type: 'FeatureCollection',
        features,
        numberMatched: features.length,
        totalFeatures: features.length,
      })
    }
  const check = (rows: Rows) => checkCampSpot([-122.7, 53.9], { fetch: server(rows) })

  it('never reads nothing found as permission', async () => {
    const result = await check({})
    expect(result.status).toBe('nothing-found')
    expect(result.headline).toContain('not permission')
    expect(result.findings.every((f) => f.state === 'clear')).toBe(true)
  })

  it('says a record that failed was not read, and gives no clear answer', async () => {
    const result = await check({ PMBC_PARCEL: 'fail' })
    expect(result.status).toBe('unknown')
    expect(result.findings.find((f) => f.id === 'land')?.state).toBe('failed')
    expect(result.findings.find((f) => f.id === 'park')?.state).toBe('clear')
  })

  it('still names what it found when another record failed', async () => {
    const result = await check({ PMBC_PARCEL: [{ OWNER_TYPE: 'Private' }], PROT_BANS: 'fail' })
    expect(result.status).toBe('permission')
  })

  it('does not let a listed campsite hide a failed record', async () => {
    expect((await check({ FTEN_REC_SITE: [row()], PROT_RESTRICTED: 'fail' })).status).toBe('unknown')
    expect((await check({ FTEN_REC_SITE: [row()] })).status).toBe('campsites')
  })

  it('takes provincial Crown parcels as Crown land', async () => {
    const result = await check({ PMBC_PARCEL: [{ OWNER_TYPE: 'Crown Provincial' }] })
    expect(result.findings.find((f) => f.id === 'land')).toMatchObject({ state: 'clear' })
  })

  it('puts an area restriction before everything else and links only the province’s own bulletin', async () => {
    const result = await check({
      PROT_RESTRICTED: [
        { NAME: 'Babine', BULLETIN_URL: 'https://example.com/x', ACCESS_STATUS_EFFECTIVE_DATE: '2026-08-01Z' },
      ],
      PMBC_PARCEL: [{ OWNER_TYPE: 'Private' }],
    })
    expect(result.status).toBe('closure')
    const found = result.findings.find((f) => f.id === 'restriction')
    expect(found).toMatchObject({ detail: 'Babine, since 2026-08-01.' })
    expect(found?.url).toBeUndefined()
  })
})
