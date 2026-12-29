import { albersToLngLat, lngLatToAlbers } from '@/lib/geo/bcAlbers'

/** Dated parcel-review findings from the BC Transit GTFS audit described in docs/parcel-bylaw-review.md. */
export const SIX_UNIT_TRANSIT_AUDIT = {
  checkedOn: '2026-12-09',
  publishedFeedVersion: '202612090/20261208 21:00:00/20261209 04:00:00',
  publishedFeedStart: '2026-12-07',
  publishedFeedEnd: '2027-04-24',
  stopsChecked: 564,
  routesChecked: 18,
  qualifyingStops: 0,
  catchmentParcels: 0,
  scheduleKOverlaps: 0,
  terminalReviewCadastreParcels: 4,
  terminalReviewSmallestAreaM2: 42285.2,
  neededDepartures: [48, 32, 32],
  highestDepartures: [46, 17, 16],
  archivedFeedUrl:
    'https://github.com/ahzs645/bcdatamapper/blob/565012f75b50abec952a674c2f384f935c6941d3/datascrapers/transit/source/prince_george_gtfs_2026-10-07.zip',
  publishedFeedUrl: 'https://bct.tmix.se/Tmix.Cap.TdExport.WebApi/gtfs/?operatorIds=22',
}

export const TRANSIT_REVIEW_STOPS = [
  {
    id: '105017',
    name: 'UNBC Exchange Bay A',
    route: '15',
    coordinates: [-122.81364, 53.89128],
    departures: [45, 16, 16],
    terminalReview: true,
  },
  {
    id: '105002',
    name: 'Downtown Exchange Bay A',
    route: '15',
    coordinates: [-122.74733, 53.91313],
    departures: [46, 15, 15],
    terminalReview: false,
  },
  {
    id: '105016',
    name: 'Spruceland Exchange Bay C',
    route: '10',
    coordinates: [-122.78229, 53.91791],
    departures: [24, 16, 8],
    terminalReview: false,
  },
]

export const TRANSIT_REVIEW_POINTS: GeoJSON.FeatureCollection<GeoJSON.Point> = {
  type: 'FeatureCollection',
  features: TRANSIT_REVIEW_STOPS.map((stop) => ({
    type: 'Feature',
    id: stop.id,
    properties: stop,
    geometry: { type: 'Point', coordinates: stop.coordinates },
  })),
}

// One assessment record per distinct footprint in the terminal review. The legal area check used the City cadastre.
export const UNBC_REVIEW_ASSESSMENT_IDS: ReadonlySet<string> = new Set([
  'A0000MR4FE',
  'A0000MR4FH',
  'A0000MR4G1',
  'A0000MR4G2',
])

const [unbcX, unbcY] = lngLatToAlbers(-122.81364, 53.89128)
const unbcRing = Array.from({ length: 64 }, (_, index) => {
  const angle = (index / 64) * 2 * Math.PI
  return albersToLngLat(unbcX + 400 * Math.cos(angle), unbcY + 400 * Math.sin(angle))
})
unbcRing.push(unbcRing[0])

export const UNBC_REVIEW_AREA: GeoJSON.FeatureCollection<GeoJSON.Polygon> = {
  type: 'FeatureCollection',
  features: [
    {
      type: 'Feature',
      properties: { name: 'UNBC terminal review area' },
      geometry: { type: 'Polygon', coordinates: [unbcRing] },
    },
  ],
}
