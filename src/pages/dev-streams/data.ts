import { useEffect, useState } from 'react'
import { fetchJson } from '@/lib/fetchJson'
import type { ExampleName } from '../dev-forestry-roads/roadExample'

type Paths = Record<string, string>
export type Location = [number, number]
type Overlap = {
  referenceHa: number
  tracedHa: number
  bothHa: number
  missHa: number
  extraHa: number
  iou: number
  recall: number
}
type Audit = { areas: Record<string, Overlap>[]; ink: Record<string, { within5: number }> }
export interface Hit {
  xy: Location
  chainage: number
  match?: string
  limited?: boolean
  widthM?: number
  importedClass?: string
  areaHa?: number
}
export interface Trial {
  example: ExampleName
  road: string
  thresholdHa: number
  maxGrade: number
  length: number
  mapped: Hit[]
  native: Hit[]
  tile: Pick<Hit, 'chainage' | 'areaHa' | 'limited'>[]
  corridor: { contacts: Hit[]; cellM: number }
}
type Coverage = { length: number; near15: number; near25: number }
export interface Graphics {
  firstSites: Record<string, Hit[]>
  originalCoverage: Coverage
  revisedCoverage: Coverage
  base: Paths
  old: Paths
  revised: Paths
  roads: Paths
  public: string
  retention: string
  before: Audit
  after: Audit
  diff: Paths
  firstDiff: Paths
  marvin: Paths
  routes: Paths
  channels: Paths
  surveys: { xy: Location; channelWidthM: number; date: string; id: string }[]
  checks: Trial[]
  meta: { tile: string; source: string; areaHa: number; validBlockCells: number }
}
export function useAsset<T>(url: string) {
  const [data, setData] = useState<T>()
  const [error, fail] = useState(false)
  useEffect(() => {
    const controller = new AbortController()
    fetchJson<T>(new URL(url, location.href).href, controller.signal)
      .then((value) => {
        if (!controller.signal.aborted) setData(value)
      })
      .catch(() => {
        if (!controller.signal.aborted) fail(true)
      })
    return () => controller.abort()
  }, [url])
  return { data, error }
}
export const roadUrl = (key: ExampleName, alignment = '', threshold = 1) =>
  '/dev/forestry/road-design?' +
  new URLSearchParams({
    example: 'training',
    interface: 'workbench',
    watershed: key,
    alignment,
    threshold: String(threshold),
  })
export const planUrl = 'https://ecoreserves.bc.ca/wp-content/uploads/2013/07/A84612_i4_map_HP_BkDK045-.pdf'
