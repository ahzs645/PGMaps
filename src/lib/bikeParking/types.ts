type LonLat = [longitude: number, latitude: number]

/** 1 to build first, 2 once those fill, 3 later. */
export type Stage = 1 | 2 | 3
export const STAGES: Stage[] = [1, 2, 3]

export type Site = {
  name: string
  point: LonLat
  stage: Stage
  /** Share of the centre's doors, by weight, served once this and every site before it is there. */
  served: number
  /** Share of the test runs that put a site of this stage or an earlier one within a short walk. */
  held: number
}

export type Centre = {
  id: string
  name: string
  kind: 'licences' | 'buildings'
  /** What its doors are and what one counts for. */
  doors: string
  door: { point: LonLat; weight: number }[]
  /** People living a calm ride of 20 and of 40 minutes away or less. */
  people: { twenty: number; forty: number }
  sites: Site[]
}

/** The published file: `public/data/bike-parking/<city>.json`. See docs/bike-parking.md. */
export type BikeParking = {
  schema: 'bike-parking-v1'
  city: string
  name: string
  release: string
  walk: { near: number; far: number }
  tests: { runs: number; within: number }
  built: { streets: string; census: string; doors: string }
  centres: Centre[]
}
