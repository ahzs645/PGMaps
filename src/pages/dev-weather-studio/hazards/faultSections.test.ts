import { expect, it } from 'vitest'
import { ALASKA_RELEASE, FAULT_URL, WEST_RELEASE, readFaultSections } from './faultSections'

const west = 'https://www.sciencebase.gov/catalog/item/655bebe7d34ee4b6e05cc19f'
const alaska = 'https://www.sciencebase.gov/catalog/item/60b6a9d6d34e86b93884890e'
const geometry = {
  type: 'LineString',
  coordinates: [
    [-131.69, 52.25],
    [-134, 54.32],
  ],
}
const queen = {
  geometry,
  properties: {
    SB_link: alaska,
    FaultName: 'Queen Charlotte (south)',
    FaultID: '4043',
    FaultDip: '90',
    Rake: '180',
    Proxy: null,
    State: 'AK',
  },
}

it('requests only the two CC0 releases and excludes proxy traces even if the service ignores the filter', () => {
  const where = new URL(FAULT_URL).searchParams.get('where')
  expect(where).toContain(west)
  expect(where).toContain(alaska)
  expect(where).toContain("Proxy='No'")
  const section = {
    SB_link: west,
    FaultID: '2827',
    FaultName: 'Birch Bay',
    State: 'WA',
    FaultDip: '60',
    Rake: '90',
    Proxy: 'No',
  }
  const { records, lines } = readFaultSections({
    features: [
      queen,
      { geometry, properties: { ...section, SB_link: 'https://untrusted.example/' } },
      { geometry, properties: { ...section, Proxy: 'Yes' } },
      {
        geometry: {
          ...geometry,
          coordinates: [
            [181, 0],
            [182, 0],
          ],
        },
        properties: section,
      },
      { geometry, properties: section },
      queen,
    ],
  })
  expect(records.size).toBe(2)
  expect(lines.features).toHaveLength(2)
  expect(lines.features[0].properties).toMatchObject({ faultId: 4043, label: 'Queen Charlotte (south)' })
  expect(records.get(4043)?.url).toBe(ALASKA_RELEASE)
  expect(records.get(4043)?.rows).toContainEqual(['Rake', '180°'])
  expect(records.get(2827)?.url).toBe(WEST_RELEASE)
  expect(records.get(2827)?.rows).toContainEqual(['Dip', '60°'])
})

it('drops impossible orientation values and fails closed on truncated or empty data', () => {
  const item = { geometry, properties: { ...queen.properties, FaultDip: '100', Rake: '-190' } }
  const { records } = readFaultSections({ features: [item] })
  expect(records.get(4043)?.rows).toContainEqual(['Rake', undefined])
  expect(records.get(4043)?.rows).toContainEqual(['Dip', undefined])
  expect(() => readFaultSections({ features: [queen], properties: { exceededTransferLimit: true } })).toThrow(
    'Incomplete',
  )
  expect(() => readFaultSections({ features: [] })).toThrow('No USGS')
})
