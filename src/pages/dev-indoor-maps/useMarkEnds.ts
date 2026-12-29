import { useCallback } from 'react'
import { notAsked } from '@/lib/state/reads'
import { useRead } from '@/lib/state/web/hooks'
import type { CampusMark } from './campusMarks'
import type { CampusStats } from './campusStatsTypes'
import { markEnd } from './markEnds'
import { campusStatsAtom } from './state/stats'

const idle = notAsked<CampusStats, Error>('indoor-maps:mark-ends-idle')

/** `markEnd` with the walking network behind it, which is read once `open`. */
export function useMarkEnds(open: boolean, campus: Parameters<typeof markEnd>[1]) {
  const { data, loading } = useRead(open ? campusStatsAtom : idle)
  const endOf = useCallback((mark: CampusMark) => markEnd(mark, campus, data), [campus, data])
  return { endOf, waiting: open && loading }
}
