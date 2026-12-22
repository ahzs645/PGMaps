import { useMemo, useState } from 'react'
import { FigureMenu } from '@/components/FigureMenu'
import { profilePlotFigure } from '@/lib/plotExport'
import { ProfilePlot, type ProfileReading } from '../../../vendor/graph-kit/src/react/ProfilePlot'
import { climbText, distanceText, type RouteMember, type Units } from './routing'

export function ElevationProfile({
  member,
  units,
  onHover,
}: {
  member: RouteMember
  units: Units
  onHover: (index: number | null) => void
}) {
  const [hover, setHover] = useState<{ member: RouteMember; at: ProfileReading | null }>({ member, at: null })
  const cursor = hover.member === member ? hover.at : null
  const points = useMemo(() => {
    const { d, z } = member.stats.profile
    return Array.from(d, (x, i) => ({ x, y: z[i] }))
  }, [member])
  const read = (at: ProfileReading) => `${distanceText(at.x, units)} · ${climbText(at.y ?? 0, units)}`
  return (
    <div className="rounded-lg border border-border bg-muted/30 p-2">
      <FigureMenu build={() => profilePlotFigure('Elevation', 'Terrain', points)}>
        <div className="text-emerald-600 dark:text-emerald-400">
          <ProfilePlot
            label="Elevation profile"
            points={points}
            height={96}
            axis={false}
            gridlines={false}
            minSpan={10}
            snap
            animate
            describe={(at) =>
              at
                ? `${distanceText(at.x, units)}, elevation ${climbText(at.y ?? 0, units)}`
                : distanceText(member.stats.distance_m, units)
            }
            onCursor={(at) => {
              setHover({ member, at })
              onHover(at?.index ?? null)
            }}
          />
        </div>
      </FigureMenu>
      <div className="flex justify-between gap-2 text-xs tabular-nums text-muted-foreground">
        <span>{climbText(member.stats.start_elev_m, units)}</span>
        <span>{cursor ? read(cursor) : distanceText(member.stats.distance_m, units)}</span>
        <span>{climbText(member.stats.end_elev_m, units)}</span>
      </div>
    </div>
  )
}
