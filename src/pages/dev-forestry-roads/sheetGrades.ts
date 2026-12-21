import type { RoadAnalysis } from './types'

/** Share the grade calculation with the portable copy, including the first station in a window. */
export function sheetGrades(stations: RoadAnalysis['stations']) {
  const designGrades = stations.map((s) =>
    s.gradePercent !== null && Number.isFinite(s.gradePercent) ? s.gradePercent : null,
  )
  const groundGrades = stations.map((s, i) => {
    if (s.groundGradePercent !== null && Number.isFinite(s.groundGradePercent)) return s.groundGradePercent
    const prev = stations[i - 1]
    if (!prev || s.groundElevation === null || prev.groundElevation === null) return null
    const run = s.chainage - prev.chainage
    return run > 0.5 ? (100 * (s.groundElevation - prev.groundElevation)) / run : null
  })
  return { designGrades, groundGrades }
}
