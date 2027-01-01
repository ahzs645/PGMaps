import { useMemo } from 'react'
import { distance, networks, zones, type StreetProfile } from './profile'
import type { Piece } from './model'
import { eyePosition, projectStreet, type AxonometricStyle, type Observer, type Projection } from './projection'

export function Scene({
  profile,
  view,
  selected,
  select,
  model,
  station,
  corner,
  observer,
  axonometric,
  projected,
  inset,
}: {
  profile: StreetProfile
  view: Projection
  selected: number
  select?: (index: number) => void
  model: Piece[]
  station: number
  corner: number
  observer: Observer
  axonometric?: AxonometricStyle
  projected?: ReturnType<typeof projectStreet>
  inset?: { x: number; y: number; width: number; height: number }
}) {
  const scene = useMemo(
    () =>
      projected ?? projectStreet(model, profile, view, corner, eyePosition(profile, observer, selected), axonometric),
    [projected, model, profile, view, corner, observer, selected, axonometric],
  )
  const { length, width, bands } = profile
  const end = inset ? Math.min(length, Math.max(inset.height, station + inset.height / 2)) : 0
  return (
    <svg
      x={inset?.x}
      y={inset?.y}
      width={inset?.width ?? '100%'}
      height={inset?.height ?? '100%'}
      overflow="hidden"
      viewBox={inset ? `${inset.x} ${-end} ${inset.width} ${inset.height}` : scene.viewBox}
      fontFamily="system-ui,sans-serif"
    >
      <g transform={inset ? 'rotate(-90)' : undefined}>
        {view === 'perspective' && (
          <>
            <rect x="-5" y="-5" width="10" height="5" fill="#deedf2" />
            <circle cx=".47" cy="-.28" r=".092" fill="#f6c977" />
            <rect x="-5" y="0" width="10" height="5" fill="#c6cbc7" />
            {Array.from({ length: 29 }, (_, i) => {
              const h = 0.045 + ((i * 13) % 15) * 0.005
              return <rect key={i} x={i * 0.07 - 1} width=".07" y={-h} height={h} fill="#b7cbcf" />
            })}
          </>
        )}
        {scene.groups.map(
          ({ zone, polygons, layer }, i) =>
            polygons.length > 0 && (
              <g
                key={i}
                onClick={zone === undefined || !select ? undefined : () => select(zone)}
                style={zone === undefined || !select ? undefined : { cursor: 'pointer' }}
              >
                {zone !== undefined && (
                  <title>{`${zone + 1}. ${zones[bands[zone].kind].label} · ${distance(bands[zone].width)}`}</title>
                )}
                {polygons.map(({ points, color }, j) => (
                  <polygon
                    key={j}
                    points={points}
                    fill={color}
                    stroke={layer === 'ground' && zone === selected ? '#11668b' : color}
                    strokeWidth={layer === 'ground' && zone === selected ? 1.7 : 0.35}
                    strokeLinejoin="round"
                    vectorEffect="non-scaling-stroke"
                  />
                ))}
              </g>
            ),
        )}
        {view === 'plan' && (
          <g pointerEvents="none">
            {profile.utilities.map(({ kind, fraction }, i) => (
              <path
                key={i}
                d={`M0 ${width * fraction}h${length}`}
                stroke={networks[kind].color}
                strokeWidth=".12"
                strokeDasharray=".38 .15"
              />
            ))}
            <path
              d={`M0 0H${length}M0 ${width}H${length}`}
              stroke="#27616f"
              strokeWidth=".1"
              strokeDasharray=".42 .25"
            />
            <path d={`M${station} -1V${width + 1}`} stroke="#9d3b2c" strokeWidth=".13" strokeDasharray=".52 .24" />
            {!inset && !projected && (
              <text
                x={length / 2}
                y="-.47"
                fontWeight="600"
                fontSize=".68"
                fill="#172b3a"
                stroke="#f8f7ef"
                strokeWidth=".18"
                paintOrder="stroke"
                textAnchor="middle"
              >
                {distance(length)} →
              </text>
            )}
          </g>
        )}
      </g>
    </svg>
  )
}
