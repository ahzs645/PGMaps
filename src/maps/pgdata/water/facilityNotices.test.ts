import { expect, it } from 'vitest'
import { withFacilityNotices } from './facilityNotices'
import type { WaterFacility, WaterNoticeRow } from './types'

const facility = (id: string, name: string) =>
  ({ id, name, latitude: 53.9, longitude: -122.7, activeNotices: 0 }) as WaterFacility
const notice = (id: string, more: Partial<WaterNoticeRow>) =>
  ({
    id,
    facilityId: '',
    facilityName: '',
    type: 'Boil Water',
    kind: 'boil',
    latitude: null,
    longitude: null,
    ...more,
  }) as WaterNoticeRow

it('joins a notice by facility id or name, and gives a located one nobody matches its own point', () => {
  const rows = withFacilityNotices(
    [facility('a', 'Spring'), facility('b', 'Creek')],
    [
      notice('1', { facilityId: 'a' }),
      notice('2', { facilityName: 'CREEK' }),
      notice('3', { facilityName: 'Elsewhere', latitude: 54, longitude: -123 }),
      notice('4', { facilityName: 'Nowhere' }),
    ],
  )
  expect(rows.map(({ name, activeNotices, noticeOnly }) => [name, activeNotices, !!noticeOnly])).toEqual([
    ['Spring', 1, false],
    ['Creek', 1, false],
    ['Elsewhere', 1, true],
  ])
})
