import hartUrl from './data/hart.json?url'
import revelstokeUrl from './data/revelstoke.json?url'
import revelstokeReportUrl from './data/revelstoke-report.json?url'

/** The hills on the page. `build_hills.py` builds their files and `read_report.py` the resort's report, in `scripts/ski-hills`. */
export const HILLS = [
  {
    id: 'revelstoke',
    name: 'Revelstoke Mountain Resort',
    place: 'Revelstoke, BC',
    url: revelstokeUrl,
    reportUrl: revelstokeReportUrl,
    // Its trail map tells skiers to stay in bounds; past it is backcountry.
    boundarySign: 'not-patrolled',
    drawn: false,
  },
  {
    id: 'hart',
    name: 'Hart Ski Hill',
    place: 'Prince George, BC',
    url: hartUrl,
    reportUrl: null,
    boundarySign: 'plain',
    // It has a trail map and a ride, from the LiDAR package in `vendor/hart-ski-hill`.
    drawn: true,
  },
] as const

export type BoundarySign = (typeof HILLS)[number]['boundarySign']
export type HillId = (typeof HILLS)[number]['id']

export const hillById = (id: string | null) => HILLS.find((hill) => hill.id === id) ?? HILLS[0]
