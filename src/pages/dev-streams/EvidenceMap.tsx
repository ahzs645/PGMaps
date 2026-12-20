import { useState } from 'react'
import { MoveHorizontal } from 'lucide-react'
import { CheckboxField } from '@/components/ui/form-field'
import { MapKey, type KeyItem } from '@/components/ui/map-key'
import { MapSwatch } from '@/components/ui/map-panels'
import sheet from './data/dk045.png'
import hill from './data/marvin.png'
import type { Graphics, Trial, Location } from './data'

export type View = 'Swipe' | 'Difference' | 'Public streams'
const red = '#d52738',
  blue = '#0752ca',
  purple = '#572e75',
  teal = '#007f71',
  extra = '#a22972',
  missing = '#f58114'
function Line({ d, color, width = 2, dash }: { d: string; color: string; width?: number; dash?: string }) {
  return (
    <path
      d={d}
      fill="none"
      stroke={color}
      strokeWidth={width}
      strokeDasharray={dash}
      strokeLinejoin="round"
      strokeLinecap="round"
      vectorEffect="non-scaling-stroke"
    />
  )
}
function Label({
  xy,
  text,
  color = '#1b3941',
  size = 12,
}: {
  xy: Location
  text: string
  color?: string
  size?: number
}) {
  return (
    <text
      x={xy[0]}
      y={xy[1]}
      fill={color}
      stroke="white"
      strokeWidth={size * 0.34}
      paintOrder="stroke"
      fontSize={size}
      fontWeight="700"
      textAnchor="middle"
    >
      {text}
    </text>
  )
}
const labels: [number, number, string, string][] = [
  [442, -13, '1-R1 · S3', red],
  [898, 13, '1-R2 · S4', red],
  [602, 47, '2-R1 · S4', red],
  [641, 164, '2-R2 · S6', blue],
  [940, 144, '3 · S4', red],
  [759, 226, '5 · S6', blue],
  [786, 153, '7 · S6', blue],
  [840, 85, '10 · NCD', blue],
  [878, 215, '8 · NCD', blue],
  [341, -546, '11 · NCD', blue],
  [308, -386, '12 · NCD', blue],
  [447, 105, 'DK1', purple],
  [426, -395, 'DK2', purple],
]
const tag =
  'absolute top-2 rounded-md border bg-card px-2 py-1 text-2xs font-medium text-foreground shadow-sm sm:top-3 sm:text-xs'
const groups: KeyItem[] = [
  { label: 'S1–S4', color: red, shape: 'line' },
  { label: 'S5–S6', color: blue, shape: 'line' },
  { label: 'NCD · dashed', color: blue, shape: 'line' },
  { label: 'Trial stations', color: purple, shape: 'dot' },
]
const keys: Record<View, KeyItem[]> = {
  Swipe: [
    ...groups,
    { label: 'RRZ · red dots', color: red, shape: 'dot' },
    { label: 'RMZ · blue dots', color: '#058cba', shape: 'dot' },
  ],
  Difference: [
    { label: 'Shared area', color: '#86caba' },
    { label: 'Missing from trace', color: missing },
    { label: 'Extra in trace', color: extra },
    { label: 'Proposed road', color: purple, shape: 'line' },
  ],
  'Public streams': [
    ...groups,
    { label: 'Freshwater Atlas', color: teal, shape: 'line' },
    { label: 'Community watershed', color: '#a3bd69' },
  ],
}
const frames = {
  DK1: [246, -93, 770, 380],
  DK2: [183, -695, 490, 365],
  Bend: [577, -14, 244, 229],
  Block: [180, -780, 825, 1055],
}
export function PlanMap({
  g,
  mode,
  original,
  focus,
  green,
}: {
  g: Graphics
  mode: View
  original: boolean
  focus: keyof typeof frames
  green: boolean
}) {
  const [split, setSplit] = useState(42)
  const [x, y, w, h] = frames[focus]
  const detail = focus === 'Bend',
    whole = focus === 'Block'
  const reach = original ? g.old : g.revised
  const diff = original ? g.firstDiff : g.diff
  const band = green ? 'retention' : 'combined'
  const swipe = mode === 'Swipe',
    compare = mode === 'Difference',
    showPublic = mode === 'Public streams'
  const size = detail ? 5 : whole ? 18 : focus === 'DK1' ? 12 : 9
  const scale = detail ? 25 : whole ? 200 : 100
  return (
    <>
      <div className="bg-muted/40">
        <div
          className="relative mx-auto overflow-hidden focus-within:outline focus-within:outline-2 focus-within:-outline-offset-2 focus-within:outline-ring"
          style={{ aspectRatio: w + '/' + h, maxWidth: ((whole ? 640 : 570) * w) / h }}
        >
          <svg
            className="block h-full w-full"
            viewBox={[x, y, w, h].join(' ')}
            role="img"
            aria-label={'DK045 ' + focus + ' · ' + mode}
          >
            <defs>
              <clipPath id="plan-source">
                <rect x={x} y={y} width={(w * split) / 100} height={h} />
              </clipPath>
              {['reserve', 'management'].map((k) => (
                <pattern key={k} id={k} width="6" height="6" patternUnits="userSpaceOnUse">
                  <rect width="6" height="6" fill={k === 'reserve' ? '#ffedea' : '#dcf4fa'} fillOpacity=".84" />
                  <circle cx="3" cy="3" r="1" fill={k === 'reserve' ? red : '#058cba'} />
                </pattern>
              ))}
            </defs>
            <rect width={w} height={h} x={x} y={y} fill="#f8faf6" />
            {showPublic && <path d={g.base.watershed} fill="#e1edcc" stroke="#99a865" fillRule="evenodd" />}
            <path
              d={g.base.harvest}
              fill={showPublic ? 'none' : '#fff4d6'}
              stroke="#bd8724"
              strokeWidth="1.7"
              fillRule="evenodd"
            />
            <path d={original ? g.base.retention : g.retention} fill="#b8d8ac" stroke="#87ab75" fillOpacity=".7" />
            <Line d={g.base['existing-road']} color="#59616a" dash="9 3" />
            {swipe &&
              ['management', 'reserve'].map((k) => (
                <path
                  key={k}
                  d={reach[k]}
                  fillRule="evenodd"
                  fill={'url(#' + k + ')'}
                  stroke={k === 'reserve' ? red : '#058cba'}
                  strokeWidth=".65"
                />
              ))}
            {compare && (
              <>
                <path d={green ? diff.retention : diff.management + diff.reserve} fill="#86caba" fillRule="evenodd" />
                <path d={diff[band + '-missing']} fill={missing} fillRule="evenodd" />
                <path d={diff[band + '-extra']} fill={extra} fillRule="evenodd" />
              </>
            )}
            {showPublic && <Line d={g.public} color={teal} width={5} />}
            <g opacity={compare ? 0.5 : 1}>
              <Line d={reach['S1–S4']} color={red} />
              <Line d={reach['S5–S6']} color={blue} />
              <Line d={reach.drainage} color={blue} dash="5 4" />
              {Object.entries(g.roads).map(([id, d]) => (
                <Line key={id} d={d} color={purple} width={2.9} />
              ))}
            </g>
            {[
              [834.8, -7.1],
              [668.3, 76.8],
            ].map(([u, v]) => (
              <path
                key={u}
                d="M3 -10 C-10 -3 10 3 -3 10"
                transform={'translate(' + u + ',' + v + ')'}
                fill="none"
                stroke={blue}
                strokeWidth="3"
              />
            ))}
            {!whole &&
              labels.map(([u, v, text, color]) => (
                <Label key={text} xy={[u, v]} text={text} color={color} size={size} />
              ))}
            {g.checks
              .filter((t) => t.example === 'dk045' || (showPublic && t.example === 'public'))
              .map((t) =>
                (original && t.example === 'dk045' ? g.firstSites[t.road] : t.mapped).map(({ xy, chainage }, i) => {
                  const col = t.example === 'public' ? teal : purple
                  const dx = chainage < 370 ? -3.3 : chainage > 450 ? -4.6 : 4.2
                  const dy = chainage < 370 || (chainage > 400 && chainage < 450) ? 2.5 : -2.1
                  return (
                    <g key={t.example + t.road + i}>
                      <circle
                        cx={xy[0]}
                        cy={xy[1]}
                        r={size * 0.42}
                        fill="white"
                        stroke={col}
                        strokeWidth={size * 0.22}
                      />
                      {!whole && (
                        <>
                          <line
                            x1={xy[0]}
                            y1={xy[1]}
                            x2={xy[0] + dx * size}
                            y2={xy[1] + dy * size}
                            stroke={col}
                            strokeWidth={0.1 * size}
                          />
                          <Label
                            xy={[xy[0] + dx * size, xy[1] + (dy + 0.32) * size]}
                            text={chainage.toFixed(1) + ' m'}
                            color={col}
                            size={size}
                          />
                        </>
                      )}
                    </g>
                  )
                }),
              )}
            {swipe && (
              <image
                href={sheet}
                x={((375 - 277.19) * 500) / 283.43}
                y={((94 - 544.05) * 500) / 283.42}
                width={(490 * 500) / 283.43}
                height={(616 * 500) / 283.42}
                preserveAspectRatio="none"
                clipPath="url(#plan-source)"
              />
            )}
            <g transform={'translate(' + (x + w - size * 2.2) + ',' + (y + h - size * 1.4) + ')'}>
              <path d={'M-' + scale + ' -4v4H0v-4'} fill="none" stroke="#183b38" strokeWidth={size * 0.15} />
              <Label xy={[-scale / 2, -size * 0.55]} text={scale + ' m'} size={size * 0.83} />
            </g>
          </svg>
          {swipe && (
            <>
              <span className={tag + ' left-2 sm:left-3'}>2010 plan</span>
              <span className={tag + ' right-2 sm:right-3'}>{original ? 'First trace' : 'Revised trace'}</span>
              <div
                style={{ left: split + '%' }}
                className="pointer-events-none absolute inset-y-0 w-0.5 bg-primary shadow-sm"
              >
                <span className="absolute top-1/2 grid h-9 w-9 -translate-x-1/2 -translate-y-1/2 place-items-center rounded-full border-2 border-card bg-primary text-primary-foreground shadow">
                  <MoveHorizontal aria-hidden="true" className="size-4" />
                </span>
              </div>
              <input
                type="range"
                className="absolute inset-0 h-full w-full cursor-ew-resize opacity-0"
                aria-valuetext={split + '% original plan'}
                min="0"
                max="100"
                value={split}
                onChange={(e) => setSplit(Number(e.target.value))}
                aria-label="Reveal original plan"
              />
            </>
          )}
        </div>
      </div>
      <div className="border-t p-3">
        <MapKey legend={{ title: 'Plan symbols', items: keys[mode] }} />
      </div>
    </>
  )
}

export function LidarMap({ g, run }: { g: Graphics; run: Trial }) {
  const [layers, set] = useState({ public: true, terrain: true, field: true, corridor: true })
  return (
    <>
      <svg
        viewBox="42 142 803 594"
        role="img"
        aria-label="Marvin Creek LiDAR, stream candidates and roads"
        className="w-full bg-[#f2f3ea]"
      >
        <image href={hill} width="900" height="900" opacity=".72" />
        <path
          d={g.marvin.harvest}
          fill="#efdfa5"
          fillOpacity=".35"
          stroke="#85511c"
          strokeWidth="2"
          fillRule="evenodd"
        />
        {layers.public && <Line d={g.marvin.stream} color={teal} width={4} />}
        {layers.terrain && <Line d={g.channels[String(run.thresholdHa)]} color={blue} width={1.6} />}
        {Object.entries(g.routes).map(([road, d]) => (
          <Line
            key={road}
            d={d}
            color={road === run.road ? purple : '#604e70'}
            width={road === run.road ? 3.8 : 1.4}
            dash={road === run.road ? undefined : '5 4'}
          />
        ))}
        {layers.field &&
          g.surveys.map(({ id, xy: [x, y], channelWidthM }, i) => (
            <g key={id}>
              <path stroke="#183b38" d={'M' + x + ' ' + y + 'l-107 ' + (i ? 39 : -41)} />
              <Label xy={[x - 131, y + (i ? 46 : -42)]} text={id + ' · ' + channelWidthM + ' m'} size={15} />
              <rect x={x - 7} y={y - 7} width="14" height="14" fill="#183b38" stroke="#fff" strokeWidth="2" />
            </g>
          ))}
        {layers.public &&
          run.mapped.map(({ xy }, i) => (
            <circle key={i} cx={xy[0]} cy={xy[1]} r={12} stroke={teal} strokeWidth={3} fill="none" />
          ))}
        {layers.corridor &&
          run.corridor.contacts.map(({ xy }, i) => (
            <circle key={i} cx={xy[0]} cy={xy[1]} r={8} stroke="#a74908" strokeWidth={3} fill="#fff" />
          ))}
        {layers.terrain &&
          run.native.map(({ xy }, i) => <circle key={i} cx={xy[0]} cy={xy[1]} r={5.5} fill={blue} stroke="#fff" />)}
        <Label xy={[498, 296]} text="Block 5" size={17} />
        <Label xy={[195, 371]} text="A" size={17} />
        <Label xy={[594, 520]} text="B" size={17} />
        <path d="M705 703v6h100v-6" stroke="#153a33" fill="none" strokeWidth="2" />
        <Label xy={[755, 696]} text="100 m" size={13} />
      </svg>
      <div
        className="flex flex-wrap items-center gap-x-4 gap-y-2 border-t p-3"
        role="group"
        aria-label="LiDAR map layers"
      >
        {(
          [
            ['public', 'FWA', teal],
            ['terrain', '1 m channels', blue],
            ['corridor', 'Fast screen', '#a74908'],
            ['field', 'Field widths', '#183b38'],
          ] as const
        ).map(([k, label, col]) => (
          <CheckboxField
            key={k}
            checked={layers[k]}
            onCheckedChange={(checked) => set((current) => ({ ...current, [k]: checked }))}
            label={
              <span className="inline-flex items-center gap-1.5">
                <MapSwatch color={col} shape={k === 'field' ? 'square' : k === 'corridor' ? 'dot' : 'line'} />
                {label}
              </span>
            }
          />
        ))}
      </div>
    </>
  )
}
