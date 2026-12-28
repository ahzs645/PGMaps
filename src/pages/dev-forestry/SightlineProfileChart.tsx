import { FigureMenu } from '@/components/FigureMenu'
import { SectionPlot, layerExtent, sectionFigure, type Layer, type Rule } from '@/lib/section'
import { formatKm } from './measureFormat'
import type { SightlineProfile } from './sightlineProfile'

const known = (value: number | null) =>
  value === null || !Number.isFinite(value) ? 'unknown' : `${value.toFixed(0)} m`

export function SightlineProfileChart({ profile }: { profile: SightlineProfile }) {
  const along = (key: 'ray' | 'ground' | 'canopy') => profile.points.map((p) => ({ x: p.distance, y: p[key] }))
  const layers: Layer[] = [
    { kind: 'area', name: 'Terrain', color: '#78716c', opacity: 0.18, points: along('ground') },
    { kind: 'line', name: 'Terrain', color: '#78716c', points: along('ground') },
    { kind: 'line', name: 'Screening surface', color: '#15803d', points: along('canopy') },
    { kind: 'line', name: 'Sightline', color: '#dc2626', points: along('ray') },
  ]
  const [least, most] = layerExtent(layers) ?? [0, 1]
  const low = least - 2,
    high = most + 2
  const blocked = profile.blockedAtMeters
  const rules: Rule[] = blocked === null ? [] : [{ x: blocked, label: 'First obstruction', dash: [3, 3], opacity: 0.6 }]
  return (
    <div className="space-y-2 text-xs">
      <p>
        {profile.status} · {formatKm(profile.distanceMeters)}
        {blocked !== null ? ` · first obstruction at ${blocked.toFixed(0)} m` : ''}
      </p>
      <FigureMenu
        build={() =>
          sectionFigure({
            title: 'Sightline profile',
            xLabel: 'Distance from the viewing station (m)',
            unit: 'Elevation (m)',
            layers,
            rules,
          })
        }
      >
        <SectionPlot
          label="Sightline profile: elevation in metres by distance from the viewing station"
          layers={layers}
          rules={rules}
          x={[0, Math.max(1, profile.distanceMeters)]}
          y={[low, high]}
          height={(width) => Math.max(140, width * 0.36)}
          inset={{ left: 44, right: 8, top: 16, bottom: 20 }}
          xAxis={{
            ticks: [
              { value: 0, label: '0 m', anchor: 'start' },
              { value: profile.distanceMeters, label: `${profile.distanceMeters.toFixed(0)} m`, anchor: 'end' },
            ],
          }}
          yAxis={{ ticks: [low, high].map((value) => ({ value, label: `${value.toFixed(0)} m` })) }}
          stops={profile.points.map((p) => p.distance)}
          readings={(at) => {
            const p = profile.points.find((p) => p.distance === at)!
            return [
              { y: p.ground, color: '#78716c' },
              { y: p.canopy, color: '#15803d' },
              { y: p.ray, color: '#dc2626' },
            ]
          }}
          describe={(at) => {
            const p = profile.points.find((p) => p.distance === at)
            return p
              ? `${p.distance.toFixed(0)} m: terrain ${known(p.ground)}, screening surface ${known(p.canopy)}, sightline ${known(p.ray)}`
              : profile.status
          }}
        />
      </FigureMenu>

      <p>
        Brown: terrain. Green: screening surface. Red: sightline including curvature and configured clearance. Gaps
        indicate unknown cells. The profile uses the numerical sightline model’s sampling locations.
      </p>
    </div>
  )
}
