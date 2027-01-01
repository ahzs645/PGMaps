import { useMemo } from 'react'
import { useCrownReview } from '@/components/ui/use-crown-review'
import { surveyCrowns } from '@/lib/forestry/crowns'
import type { Flight, Tile } from './surveys'

function useReview(tile: Tile | null | undefined, flight: Flight) {
  const scan = tile?.scans[flight]
  return useCrownReview(
    [tile?.id, scan?.project, scan?.total].join('-'),
    scan,
    scan && surveyCrowns(scan).asymmetric.trees,
  )
}

export function useTileReview(source: Tile | null | undefined) {
  const left = useReview(source, 0),
    right = useReview(source, 1)
  const a = left.review,
    b = right.review
  const tile = useMemo((): Tile | undefined => {
    if (!source) return
    if (!a && !b) return source
    return {
      ...source,
      scans: [
        a ? { ...source.scans[0], review: a } : source.scans[0],
        b ? { ...source.scans[1], review: b } : source.scans[1],
      ],
    }
  }, [source, a, b])
  return { tile, reviews: [left, right] }
}
