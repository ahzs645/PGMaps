import { useMemo } from 'react'
import { ChartSpline } from 'lucide-react'
import { LineBandChart } from '@pgmaps/geo-toolkit/visualizations/react'
import type { TerrainProfile } from '@pgmaps/geo-toolkit/grids'
import { Button } from '@/components/ui/button'
import { InlineAlert, SidebarSection } from '@/components/ui/map-panels'
import { NumericRangeField } from '@/components/ui/numeric-range-field'
import { TextButton } from '@/components/ui/text-button'
import { StatGroup } from '@/components/ui/stat-group'
import { downloadText } from '@/lib/download'
import { formatLength, formatNumber, formatPercent } from '@/lib/format'
import { profileCsv } from './render'
import type { Surface } from './sources'

export const PROFILE_COLOR = '#b45309'
const metre = (value: number) => `${formatNumber(value, { maximumFractionDigits: 1 })} m`

function ProfileChart({ profile }: { profile: TerrainProfile }) {
  const series = useMemo(
    () => [
      {
        id: 'terrain',
        label: 'Elevation',
        color: PROFILE_COLOR,
        points: profile.points.map((point) => ({ x: point.distance, y: point.elevation })),
      },
    ],
    [profile],
  )
  const heights = profile.points.flatMap((point) => (point.elevation == null ? [] : [point.elevation]))
  const min = Math.min(...heights)
  const max = Math.max(...heights)
  const pad = Math.max((max - min) * 0.1, 1)
  return (
    <LineBandChart
      label="Elevation profile in metres"
      height={168}
      extent={[0, profile.distance, min - pad, max + pad]}
      series={series}
      xAxis={{ label: 'Distance (m)', format: (value) => formatNumber(value) }}
      yAxis={{ label: 'm', width: 54, format: (value) => formatNumber(value, { maximumFractionDigits: 1 }) }}
      renderTooltip={(point) => (
        <>
          {metre(point.x)} · {point.y == null ? 'Gap' : metre(point.y)}
        </>
      )}
    />
  )
}

export function ProfilePanel({
  surface,
  profile,
  draw,
  clear,
  cursor,
  onCursor,
}: {
  surface: Surface
  profile: TerrainProfile | null
  draw: () => void
  clear: () => void
  cursor: number
  onCursor: (cursor: number) => void
}) {
  const point = profile?.points[cursor]
  return (
    <SidebarSection
      title="Elevation profile"
      icon={ChartSpline}
      actions={<TextButton onClick={draw}>{profile ? 'Redraw profile' : 'Draw profile'}</TextButton>}
      className="space-y-3"
    >
      {!profile ? (
        <p className="text-xs text-muted-foreground">
          Draw a line between two map points to inspect the change in elevation across the site.
        </p>
      ) : (
        <>
          {profile.coveredDistance > 0 ? (
            <>
              <StatGroup
                variant="inline"
                items={[
                  { label: 'Distance', value: formatLength(profile.distance) },
                  { label: 'Ascent', value: metre(profile.ascent) },
                  { label: 'Descent', value: metre(profile.descent) },
                ]}
              />
              <ProfileChart profile={profile} />
              <p className="text-xs text-muted-foreground">
                {profile.points.length} stations spaced about {metre(profile.distance / (profile.points.length - 1))}{' '}
                apart.
                {surface.kind !== 'demo' && ' Elevations between source samples are interpolated.'}
              </p>
              {point && (
                <NumericRangeField
                  label="Profile station"
                  className="text-xs"
                  min={0}
                  max={profile.points.length - 1}
                  value={cursor}
                  onChange={onCursor}
                  display={`${metre(point.distance)} · ${point.elevation == null ? 'Gap' : metre(point.elevation)}`}
                />
              )}
              {profile.coverage < 1 && (
                <InlineAlert>
                  {formatPercent(profile.coverage)} of samples have elevations. Gaps include positions outside the site.
                  Ascent and descent exclude those gaps.
                </InlineAlert>
              )}
            </>
          ) : (
            <InlineAlert tone="warning">Choose two different points on a covered part of the site.</InlineAlert>
          )}
          <div className="flex items-center justify-between">
            <Button
              size="sm"
              variant="outline"
              disabled={!profile.coverage}
              onClick={() => downloadText(profileCsv(surface, profile), `${surface.kind}-profile.csv`, 'text/csv')}
            >
              Profile CSV
            </Button>
            <TextButton tone="muted" onClick={clear}>
              Clear profile
            </TextButton>
          </div>
        </>
      )}
    </SidebarSection>
  )
}
