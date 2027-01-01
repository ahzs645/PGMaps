import { MapCircleLayer, MapLineLayer } from '@/components/ui/map-layers'
import { MapSwatch } from '@/components/ui/map-panels'
import { COLOR_SCALES } from '@/components/ui/map-styles'
import { formatMeasure } from '@/lib/format'
import { sightlineFeatures } from './features'
import { exposureLabel, type Exposure, type Profile } from './profile'

const colors = {
  observer: COLOR_SCALES.blue[3],
  target: COLOR_SCALES.purple[3],
  blocked: COLOR_SCALES.red[3],
  unresolved: COLOR_SCALES.amber[3],
  outside: '#64748b',
}

export function SightlineLayers({ data }: { data: ReturnType<typeof sightlineFeatures> }) {
  const props = { data, sourceKey: 'urban-sightline', interactive: false }
  return (
    <>
      <MapLineLayer
        {...props}
        layerOrder={41}
        filter={['==', ['geometry-type'], 'LineString']}
        color={[
          'match',
          ['get', 'kind'],
          'in_site',
          colors.observer,
          'blocked',
          colors.blocked,
          'unresolved',
          colors.unresolved,
          colors.outside,
        ]}
        width={['match', ['get', 'kind'], 'blocked', 8, 'unresolved', 7, 4]}
        opacity={1}
      />
      <MapCircleLayer
        {...props}
        layerOrder={42}
        filter={['==', ['geometry-type'], 'Point']}
        color={['match', ['get', 'kind'], 'observer', colors.observer, colors.target]}
        strokeWidth={2}
        radius={6}
      />
    </>
  )
}

const metres = (m: number) => formatMeasure(m, 'm', { maximumFractionDigits: 1 })

function Result({ label, value, current }: { label: string; value: Exposure; current: boolean }) {
  const blocker = value.firstBlocker
  return (
    <div className={current ? 'rounded border border-primary bg-primary/5 p-2' : 'rounded border p-2'}>
      <p className="font-medium">{label}</p>
      <p>{exposureLabel(value)}</p>
      {blocker?.blocked && (
        <p className="[overflow-wrap:anywhere]">
          First mapped blocker at {metres(blocker.blocked.fromM)} · {blocker.name}
        </p>
      )}
      {value.crossed > 0 && (
        <p className="text-muted-foreground">
          {value.crossed} crossed · {value.estimated} estimated · {value.unresolved} unresolved
        </p>
      )}
    </div>
  )
}

/** Section and map share their horizontal intervals. Height and distance use
 * separate scales, fixed across the existing and proposed scenarios. */
export function SightlineSection({ profile, baseline }: { profile: Profile; baseline: boolean }) {
  const { eyeM, targetM, lengthM, existing, proposed } = profile
  const result = baseline ? existing : proposed
  const name = baseline ? 'Existing' : 'Proposed'
  const high = [...existing.hits, ...proposed.hits].reduce(
    (max, hit) => Math.max(max, hit.heightM ?? 0),
    Math.max(eyeM, targetM, 2),
  )
  const x = (m: number) => 14 + (292 * m) / lengthM
  const y = (m: number) => 92 - (66 * m) / high
  const ray = (m: number) => y(eyeM + ((targetM - eyeM) * m) / lengthM)
  const heading = (Math.round(profile.headingDeg * 10) / 10) % 360

  return (
    <>
      <div className="flex justify-between gap-2 font-medium tabular-nums">
        <span>{metres(lengthM)} horizontal</span>
        <span>{heading}° from north</span>
      </div>
      <div className="grid grid-cols-2 gap-2 leading-4" aria-live="polite">
        <Result label="Existing" value={existing} current={baseline} />
        <Result label="Proposed" value={proposed} current={!baseline} />
      </div>
      {profile.partial && (
        <p className="text-muted-foreground">
          {metres(profile.inSiteM)} inside the study. Portions outside the site and along its edge are unassessed.
        </p>
      )}
      <figure className="space-y-1">
        <figcaption className="font-medium">{name} section · separate height scale</figcaption>
        <svg
          viewBox="0 0 320 115"
          className="block w-full rounded-lg border bg-background"
          role="img"
          aria-label={`${name} section. Eye at ${metres(eyeM)}, target at ${metres(targetM)}. ${exposureLabel(result)}.`}
        >
          <rect x="14" y="22" width="292" height="70" fill={colors.outside} opacity=".22" />
          {profile.site.map(({ fromM, toM }, i) => (
            <rect key={i} x={x(fromM)} y="22" width={x(toM) - x(fromM)} height="70" className="fill-background" />
          ))}
          {result.hits.map((hit, i) => {
            const top = hit.heightM == null ? 22 : y(hit.heightM)
            return (
              <rect
                key={i}
                x={x(hit.fromM)}
                y={top}
                width={Math.max(0.8, x(hit.toM) - x(hit.fromM))}
                height={92 - top}
                fill={hit.unknown ? colors.unresolved : colors.outside}
                fillOpacity={hit.unknown ? 0.28 : 0.65}
              >
                <title>{`${hit.name} · ${hit.heightM == null ? 'Missing height' : metres(hit.heightM)}`}</title>
              </rect>
            )
          })}
          <path d="M14 92H306" stroke="currentColor" strokeOpacity=".5" />
          <line
            x1="14"
            y1={y(eyeM)}
            x2="306"
            y2={y(targetM)}
            stroke={colors.outside}
            strokeWidth="2"
            strokeDasharray="4 2"
          />
          {profile.site.map(({ fromM, toM }, i) => (
            <line
              key={i}
              x1={x(fromM)}
              y1={ray(fromM)}
              x2={x(toM)}
              y2={ray(toM)}
              stroke={colors.observer}
              strokeWidth="2.5"
            />
          ))}
          {result.hits.map((hit, i) => {
            const range = hit.blocked ?? (hit.unknown ? hit : null)
            return (
              range && (
                <line
                  key={i}
                  x1={x(range.fromM)}
                  y1={ray(range.fromM)}
                  x2={x(range.toM)}
                  y2={ray(range.toM)}
                  stroke={hit.blocked ? colors.blocked : colors.unresolved}
                  strokeWidth="4"
                  strokeLinecap="round"
                />
              )
            )
          })}
          <circle cx="14" cy={y(eyeM)} r="4.5" fill={colors.observer} />
          <circle cx="306" cy={y(targetM)} r="4.5" fill={colors.target} />
          <g fontSize="11" fill="currentColor">
            <text x="14" y="15">
              Eye · {metres(eyeM)}
            </text>
            <text x="160" y="15" textAnchor="middle">
              Top · {metres(high)}
            </text>
            <text x="306" y="15" textAnchor="end">
              Target · {metres(targetM)}
            </text>
            <text x="14" y="107">
              0 m
            </text>
            <text x="306" y="107" textAnchor="end">
              {metres(lengthM)}
            </text>
          </g>
        </svg>
        <div className="flex flex-wrap gap-x-3 gap-y-1">
          {Object.entries(colors).map(([key, color]) => (
            <span key={key} className="flex items-center gap-1 capitalize">
              <MapSwatch color={color} shape={key === 'observer' || key === 'target' ? 'dot' : 'line'} />
              {key}
            </span>
          ))}
        </div>
      </figure>
    </>
  )
}
