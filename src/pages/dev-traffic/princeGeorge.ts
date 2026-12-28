export type Reading = readonly [year: number, annual: number, summer: number | null]
export type Corridor = {
  name: string
  highway: 16 | 97
  station: string
  reportId: number
  anchor: [number, number]
  readings: Reading[]
}
