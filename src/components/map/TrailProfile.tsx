import { useMemo } from 'react'
import { ProfilePlot, type ProfileReading } from '../../../vendor/graph-kit/src/react/ProfilePlot'
import type { Scrub } from './useTrailCursor'

type Props = {
  samples: number[]
  distance: number
  relative?: boolean
  dark?: boolean
  color?: string
  onScrub?: Scrub
}

const metres = (v: number) => (v >= 1000 ? +(v / 1000).toFixed(2) + ' km' : Math.round(v) + ' m')

/** Samples are equally spaced by ground distance. A relative trace has no
 * known vertical units, so it never displays a height or a computed grade. */
export function TrailProfile({ samples, distance, relative, dark, color, onScrub }: Props) {
  const points = useMemo(
    () => samples.map((y, i) => ({ x: (distance * i) / Math.max(1, samples.length - 1), y })),
    [samples, distance],
  )
  const ink = dark && color === '#000000' ? '#e2e8f0' : (color ?? (dark ? '#73d990' : '#268246'))
  function describe(at: ProfileReading | null) {
    if (at)
      return metres(at.x) + (relative || at.y === null ? ' from start' : ' · ' + +at.y.toFixed(1) + ' m elevation')
    return relative
      ? 'Relative elevation'
      : Math.round(Math.min(...samples)) + ' – ' + Math.round(Math.max(...samples)) + ' m'
  }
  return (
    <div style={{ width: '100%', fontFamily: 'system-ui,sans-serif', color: dark ? '#bfd0c9' : '#496458' }}>
      <ProfilePlot
        label="Trail profile by distance"
        title={relative ? 'Profile' : 'Elevation'}
        points={points}
        height={relative ? 103 : 127}
        color={ink}
        grades={relative ? undefined : 'bars'}
        ends
        touchAction="none"
        formatX={metres}
        describe={describe}
        onCursor={(at) => {
          void onScrub?.(
            at && {
              fraction: at.fraction,
              distance: metres(at.x),
              elevation: relative || at.y === null ? null : Math.round(at.y) + ' m',
            },
          ).catch(() => {})
        }}
      />
    </div>
  )
}
