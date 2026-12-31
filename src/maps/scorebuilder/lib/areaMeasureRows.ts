import {
  areaMeasureMetricKey,
  readAreaMeasures,
  type AreaMeasureRows,
  type AreaMeasureSet,
} from '@/lib/areaMeasures/areaMeasures'
import type { RegionLevel } from '@/lib/studyArea/types'

/** The files' values side by side, under the labs' metric keys. An area can be in some files and not others. */
export function areaMeasureMetricRows(
  files: { set: AreaMeasureSet; payload: unknown }[],
  level: RegionLevel,
): AreaMeasureRows {
  const rows: AreaMeasureRows = new Map()
  for (const { set, payload } of files)
    for (const [code, values] of readAreaMeasures(set, level, payload)) {
      const row = rows.get(code) ?? {}
      for (const [key, value] of Object.entries(values)) row[areaMeasureMetricKey(set.id, key)] = value
      rows.set(code, row)
    }
  return rows
}
