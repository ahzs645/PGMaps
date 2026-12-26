/** Join active notices to the facilities they name. Kept free of DOM and network access: the web
 * map and PGMaps Field draw the same points from it. */
import type { WaterNoticeKind } from './noticeKinds'
import type { WaterFacility, WaterNoticeRow } from './types'

/** Each facility with its notices, then a point of its own for a located notice no facility matches. */
export function withFacilityNotices(facilities: readonly WaterFacility[], notices: readonly WaterNoticeRow[]) {
  const byId = new Map<string, WaterFacility>()
  const byName = new Map<string, WaterFacility>()
  for (const facility of facilities) {
    byId.set(facility.id, facility)
    byName.set(facility.name.toLowerCase(), facility)
  }
  const found = new Map<string, { ids: string[]; kinds: WaterNoticeKind[] }>()
  const alone: WaterFacility[] = []
  for (const notice of notices) {
    const facility =
      (notice.facilityId && byId.get(notice.facilityId)) ||
      (notice.facilityName && byName.get(notice.facilityName.toLowerCase()))
    if (facility) {
      const own = found.get(facility.id) ?? { ids: [], kinds: [] }
      own.ids.push(notice.id)
      own.kinds.push(notice.kind)
      found.set(facility.id, own)
    } else if (notice.latitude != null && notice.longitude != null) {
      alone.push({
        id: `notice-point:${notice.id}`,
        name: notice.facilityName || `Notice ${notice.id}`,
        operator: '',
        type: notice.primarySource || 'Notice',
        status: notice.status,
        hazardRating: 'Unknown',
        address: '',
        community: notice.locationSummary,
        latitude: notice.latitude,
        longitude: notice.longitude,
        bacteriologicalSamples: 0,
        chemicalResults: 0,
        activeNotices: 1,
        lastSampleDate: null,
        noticeOnly: true,
        noticeIds: [notice.id],
        noticeKinds: [notice.kind],
        primarySource: notice.primarySource,
        mergeBucket: notice.mergeBucket,
        sourceCount: notice.sourceCount,
        source: notice.source,
      })
    }
  }
  const joined = [...byId.values()].map((facility) => {
    const own = found.get(facility.id)
    return own
      ? {
          ...facility,
          activeNotices: facility.activeNotices + own.ids.length,
          noticeIds: [...(facility.noticeIds ?? []), ...own.ids],
          noticeKinds: [...(facility.noticeKinds ?? []), ...own.kinds],
        }
      : facility
  })
  return [...joined, ...alone]
}
