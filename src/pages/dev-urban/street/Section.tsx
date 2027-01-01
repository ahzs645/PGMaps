import { useId } from 'react'
import { Scene } from './Scene'
import { objectsAtCut, type Piece } from './model'
import { sectionFrame } from './projection'
import {
  blockEnd,
  crossing,
  distance,
  isTrafficLane,
  networks,
  number,
  utilityWarnings,
  zones,
  type Frontage,
  type StreetProfile,
} from './profile'

const ink = '#243e49'
const glass = '#9ac4c9'

function Facade({ facade, x, right }: { facade: Frontage; x: number; right?: boolean }) {
  if (!facade.floors) return null
  const height = facade.floors * 3
  const wall = right ? '#cc8466' : '#e4b878'
  const trim = right ? '#935240' : '#b07844'
  return (
    <g transform={`translate(${x},0) scale(${right ? -1 : 1},1)`}>
      <path d={`M-4.6 0V-${height}H0V0Z`} fill={wall} />
      <rect x="-3.6" y={-height - 0.75} width="1.55" height="0.65" fill={trim} />
      <rect x="-4.75" y={-height - 0.22} width="4.9" height="0.26" fill={ink} />
      <rect x="-4.6" y={-height} width="4.6" height="0.2" fill={trim} />
      {Array.from({ length: facade.floors }, (_, floor) => (
        <g key={floor} transform={`translate(0,${floor * -3})`}>
          <path d="M-4.6 0H0" stroke={trim} strokeWidth="0.13" />
          {[0, 1].map((side) => (
            <g key={side} transform={`translate(${side * -2.1},0)`}>
              <rect x="-2.16" y="-2.36" width="1.67" height={floor ? 1.8 : 2.36} fill={ink} />
              <rect x="-2" y="-2.24" width="1.38" height={floor ? 1.52 : 2.09} fill={glass} />
              <path d="M-2 -2.24h1.38L-2 -1.15Z" fill="#d3e9e7" />
              <path d="M-1.31 -2.29V-0.2M-2.1 -1.72H-.55" fill="none" stroke={ink} strokeWidth=".055" />
              {floor > 0 && <rect x="-2.25" y="-0.63" width="1.86" height="0.16" fill="#f9eed8" />}
            </g>
          ))}
          {facade.use === 'homes' && floor > 0 && (
            <path d="M-4.6 -.4H.18V-1.14H-4.6" fill={ink} fillOpacity=".28" stroke={ink} strokeWidth=".08" />
          )}
        </g>
      ))}
      {facade.use === 'shops' && (
        <>
          <rect x="-4.6" y="-2.65" width="4.75" height=".25" fill={ink} />
          {Array.from({ length: 10 }, (_, i) => (
            <path key={i} d={`M${-4.6 + i * 0.5} -2.4h.51v.52q-.25 .27-.51 0Z`} fill={i % 2 ? '#fff2ce' : '#c45039'} />
          ))}
        </>
      )}
    </g>
  )
}

function Tree() {
  return (
    <g>
      <path d="M-.17 0L-.04 -4.8L.17 0" fill="#714f39" />
      <path d="M0 -2.6L-1.05 -4.3M.03 -3.15L1.35 -4.94" stroke="#714f39" strokeWidth=".14" />
      <g fill="#357560">
        <circle cx="-.74" cy="-4.76" r="1.53" />
        <circle cx=".8" cy="-4.84" r="1.43" />
        <circle cx=".03" cy="-6.08" r="1.58" />
      </g>
      <g fill="#69a065">
        <circle cx="-1.06" cy="-5.06" r="1.2" />
        <circle cx=".69" cy="-5.42" r="1.31" />
        <circle cx="-.18" cy="-6.27" r="1.35" />
      </g>
      <path
        d="M-2.06 -5.43Q-2.11 -6.54 -1.31 -6.64C-.97 -7.92 .85 -7.76 1.08 -6.54Q.32 -7 -.13 -6.04Q-1.14 -6.38 -2.06 -5.43"
        fill="#9fc168"
      />
      <path d="M0 -3.16V-5.78M0 -4.07L.85 -4.9M0 -4.45L-.94 -5.43" fill="none" stroke="#335c45" strokeWidth=".085" />
    </g>
  )
}

function Person({ shirt = '#ee9341', cyclist = false }: { shirt?: string; cyclist?: boolean }) {
  return (
    <g strokeLinecap="round">
      {cyclist && (
        <g fill="none" stroke={ink} strokeWidth=".06">
          <circle cx="-.52" cy="-.33" r=".31" />
          <circle cx=".52" cy="-.33" r=".31" />
          <path d="M-.52 -.33L-.16 -.78L.04 -.33L.35 -.8H-.16M.52 -.33L.29 -1.05H.42" stroke="#1b7182" />
        </g>
      )}
      <path
        d={
          cyclist
            ? 'M-.2 -.88L-.01 -.64L-.18 -.27M-.13 -.88L.21 -.69L.06 -.39'
            : 'M-.08 -.79L-.2 -.08M.05 -.79L.17 -.08'
        }
        stroke={ink}
        strokeWidth=".14"
        fill="none"
      />
      <g transform={cyclist ? 'translate(-.2,-.06) rotate(21,0,-.76)' : undefined}>
        <circle cx="0" cy="-1.55" r=".17" fill="#ab6b46" />
        <path d="M-.17 -1.54Q-.15 -1.9 .16 -1.68L.18 -1.59H-.07L-.12 -1.5Z" fill={ink} />
        <path d="M0 -1.23V-.9" stroke={shirt} strokeWidth=".35" />
        <path
          d={cyclist ? 'M0 -1.27L.32 -1.06L.42 -1.15' : 'M-.1 -1.25L-.3 -.81M.09 -1.27L.29 -.88'}
          stroke={shirt}
          strokeWidth=".12"
          fill="none"
        />
      </g>
    </g>
  )
}

function Vehicle({ transit, away }: { transit: boolean; away: boolean }) {
  const color = transit ? '#33878c' : away ? '#bd5c44' : '#497c9e'
  return (
    <g>
      {[-1, 1].map((side) => (
        <rect
          key={side}
          x={(transit ? 0.98 : 0.68) * side - 0.12}
          y="-.51"
          width=".24"
          height=".5"
          rx=".07"
          fill={ink}
        />
      ))}
      {transit ? (
        <>
          <rect x="-1.2" y="-2.96" width="2.4" height="2.75" rx=".22" fill={color} />
          <rect x="-1.08" y="-2.85" width="2.16" height="1.9" rx=".06" fill={ink} />
          <rect x="-.92" y="-2.48" width="1.84" height="1.3" fill={glass} />
          <path d="M-.67 -2.66H.67" stroke="#edba63" strokeWidth=".08" strokeDasharray=".15 .095" />
        </>
      ) : (
        <>
          <path d="M-.86 -.76L-.6 -1.34Q-.5 -1.52 .5 -1.42L.84 -.76Z" fill={color} />
          <path d="M-.65 -.83L-.5 -1.29H.5L.65 -.83Z" fill={ink} />
          <path d="M-.53 -.89L-.44 -1.25H.43L-.27 -.89Z" fill={glass} />
          <rect x="-.91" y="-.85" width="1.82" height=".64" rx=".15" fill={color} />
          <path d="M-.91 -.91H.91" stroke={color} strokeWidth=".09" strokeDasharray=".2 1.42" />
        </>
      )}
      <path d="M-.82 -.6H.82" stroke={away ? '#ffb9a3' : '#fff3c9'} strokeWidth=".14" strokeDasharray=".32 1" />
      <rect x="-.25" y="-.48" width=".5" height=".13" fill="#f9f4e7" />
      <path d="M-.73 -.29H.73" stroke={ink} strokeWidth=".08" />
    </g>
  )
}

function Silhouette({ kind, away, people }: { kind: string; away: boolean; people: boolean }) {
  switch (kind) {
    case 'trees':
      return <Tree />
    case 'median':
    case 'rain':
      return (
        <g fill="#548657">
          <circle cx="-.37" cy="-.28" r=".35" />
          <circle cy="-.41" r=".5" />
          <circle cx=".44" cy="-.25" r=".31" />
        </g>
      )
    case 'buffer':
      return <path d="M-.08 0V-.85H.08V0" fill={ink} stroke="#fff" strokeWidth=".04" />
    case 'tram':
    case 'bus':
    case 'drive':
    case 'turn':
    case 'parking':
    case 'loading':
      return <Vehicle transit={kind === 'tram' || kind === 'bus'} away={away} />
    case 'twoWay':
    case 'cycle':
      return people && <Person cyclist shirt="#ec6947" />
    case 'island':
    case 'parklet':
    case 'furniture':
    case 'frontage':
      return <path d="M-.62 0V-.5H.62V0M-.71 -.63V-.91H.71V-.63Z" fill="none" stroke="#845738" strokeWidth=".12" />
    default:
      return people && <Person shirt={away ? '#e08538' : '#366d80'} />
  }
}

export function Section({
  profile,
  selected,
  station,
  people,
  model,
  atCut,
  select,
  aspect,
}: {
  profile: StreetProfile
  selected: number
  station: number
  people: boolean
  model: Piece[]
  atCut: boolean
  select?: (index: number) => void
  aspect?: number
}) {
  const { bands, left, right, width, utilities } = profile
  const { layout, extent, xMin, xMax, span, top, depth, label, floor, y, planHeight, height } = sectionFrame(
    profile,
    aspect,
  )
  const { positions, width: used, remaining } = layout
  const hatch = useId()
  const objects = atCut ? objectsAtCut(model, station) : undefined
  const crosswalk = crossing(profile)
  const atCrosswalk = crosswalk && station >= crosswalk.start && station < crosswalk.end
  return (
    <svg viewBox={`${xMin} ${top} ${span} ${height}`} width="100%" height="100%" fontFamily="system-ui,sans-serif">
      <defs>
        <pattern id={hatch} width=".36" height=".36" patternUnits="userSpaceOnUse">
          <path d="M0 .36L.36 0" stroke="#b6a88b" strokeWidth=".035" />
        </pattern>
      </defs>
      <circle cx={extent * 0.66} cy={top * 0.72} r={Math.min(span * 0.08, 1.45)} fill="#f3c26c" />
      <g fill="#deebe9">
        {Array.from({ length: 14 }, (_, i) => {
          const height = 1.8 + ((i * 13) % 7) * 0.41
          return <rect key={i} x={xMin + (i * span) / 14} y={-height} width={span / 14} height={height} />
        })}
      </g>
      <rect x={xMin} width={span} height={depth} fill="#e9e2cf" />
      <rect x={xMin} width={span} height={depth} fill={`url(#${hatch})`} />
      <path d={`M${xMin} 0H${xMax}`} stroke={ink} strokeWidth=".09" />
      <Facade x={-left.setback} facade={left} />
      <Facade x={extent + right.setback} facade={right} right />
      {bands.map((band, i) => {
        const { start, center } = positions[i]
        const category = zones[band.kind]
        const y = -band.level
        const block = band.blocks.find((b) => b.start <= station && station < blockEnd(b))
        const kind = block?.kind ?? band.kind
        const show = objects ? objects.has(i) : !atCrosswalk || !!block
        const path =
          atCrosswalk && !block && !isTrafficLane(band.kind) && band.kind !== 'parking' && band.kind !== 'shared'
        const objectWidth = ['bus', 'tram'].includes(kind) ? 2.5 : category.directed ? 1.9 : 1.6
        const scale = Math.min(1, band.width / objectWidth)
        return (
          <g key={i} onClick={select && (() => select(i))} style={select && { cursor: 'pointer' }}>
            <title>{`${i + 1}. ${category.label} · ${distance(band.width)}`}</title>
            {selected === i && (
              <rect
                x={start}
                y={top + 0.45}
                width={band.width}
                height={-top + depth - 0.45}
                fill="#12699a"
                opacity=".09"
                data-street-focus=""
              />
            )}
            <rect
              x={start}
              y={y}
              width={band.width}
              height={0.84 - y}
              fill={path ? zones.walk.color : category.color}
              stroke={ink}
              strokeWidth=".035"
            />
            <path d={`M${start} ${y}h${band.width}`} stroke={ink} strokeWidth=".08" />
            {show && (
              <g data-street-object={i} transform={`translate(${objects?.get(i) ?? center},${y}) scale(${scale})`}>
                <Silhouette kind={kind} away={band.direction === 1} people={people} />
              </g>
            )}
            <path d={`M${start} ${depth + 0.15}v${label * 1.45}`} stroke={ink} strokeWidth=".036" />
            {band.width >= 1.65 * label && (
              <text
                fontSize={Math.min(label, band.width / 2.4)}
                x={center}
                y={depth + 1.17 * label}
                textAnchor="middle"
                fill={ink}
              >
                {number(band.width)}
              </text>
            )}
            <rect x={start} y={top} width={band.width} height={-top + depth + label * 1.5} fill="transparent" />
          </g>
        )
      })}
      {utilities.map((u, i) => {
        const network = networks[u.kind]
        const conflicts = utilityWarnings(profile, i).length
        return (
          <g key={i} transform={`translate(${u.fraction * width},${u.depth})`}>
            <title>
              {network.label} · {distance(u.depth)} deep
            </title>
            <circle r={network.radius + 0.085} fill="#fff" stroke={conflicts ? '#af213b' : ink} strokeWidth=".06" />
            <circle r={network.radius} fill={network.color} />
          </g>
        )
      })}
      <path d={`M${used} ${depth + 0.15}v${label * 1.45}`} stroke={ink} strokeWidth=".036" />
      <path
        d={`M0 ${top + 0.22}V${floor - 0.25}M${width} ${top + 0.22}V${floor - 0.25}`}
        fill="none"
        stroke={remaining < 0 ? '#ce4542' : '#5c7a84'}
        strokeWidth=".048"
        strokeDasharray=".28 .24"
      />
      <g transform={`translate(0,${depth + 2.12 * label})`} fill={ink}>
        <path d={`M0 0H${width}M-.21 .21L.21 -.21M${width - 0.21} .21l.42 -.42`} stroke={ink} strokeWidth=".053" />
        <text x={extent / 2} y={label * 1.29} fontSize={label * 1.06} fontWeight="600" textAnchor="middle">
          {distance(width)} right-of-way
        </text>
      </g>
      {planHeight > 0 && (
        <Scene
          view="plan"
          profile={profile}
          selected={selected}
          select={select}
          station={station}
          model={model}
          corner={0}
          observer="pedestrian"
          inset={{ x: xMin, y, width: span, height: planHeight }}
        />
      )}
    </svg>
  )
}
