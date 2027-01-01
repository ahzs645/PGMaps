import { useId, useMemo, useRef, useState } from 'react'
import { Download } from 'lucide-react'
import { buildingFloorCount, buildingHeightM, footprintPlan, sectionSpans } from '@pgmaps/geo-toolkit/planning'
import { captureChartSvg } from '@pgmaps/geo-toolkit/visualizations/react'
import { InlineAlert } from '@/components/ui/map-panels'
import { NumericRangeField } from '@/components/ui/numeric-range-field'
import { TextButton } from '@/components/ui/text-button'
import { downloadBlob } from '@/lib/download'
import { formatMeasure } from '@/lib/format'
import type { SiteBuilding } from '../types'

/** Two independently fitted views. The section cuts the full footprint, even where it extends beyond the study. */
export function BuildingSketch({ building, floorHeightM }: { building: SiteBuilding; floorHeightM: number }) {
  const [percent, setPercent] = useState(50)
  const sectionId = 'section-' + useId().replace(/[^a-z0-9_-]/gi, '')
  const diagram = useRef<HTMLDivElement>(null)
  const [error, setError] = useState('')
  const { polygons, width, depth, west, south } = useMemo(() => footprintPlan(building.geometry), [building.geometry])
  const cut = south + (percent * depth) / 100
  const spans = sectionSpans(polygons, cut)
  const floors = buildingFloorCount(building, floorHeightM)
  const height = buildingHeightM(building, floorHeightM)
  const planScale = Math.min(128 / width, 74 / depth)
  const sectionScale = Math.min(128 / width, 74 / (height || 1))
  const planX = (x: number) => 76 + (x - west - width / 2) * planScale
  const planY = (y: number) => 44 - (y - south - depth / 2) * planScale
  const sectionX = (x: number) => 228 + (x - west - width / 2) * sectionScale
  const sectionHeight = (height ?? 0) * sectionScale
  const spacing = floors ? sectionHeight / floors : 0
  // Group very dense storeys so a high-rise never turns into a solid block of floor lines.
  const interval = spacing && floors ? Math.min(floors, Math.ceil(3 / spacing)) : 1
  const lines: number[] = []
  for (let i = interval; i < (floors ?? 0); i += interval) lines.push(82 - i * spacing)
  const heightPrefix = height !== null && building.heightM === null ? '≈' : ''
  const heightLabel = heightPrefix + formatMeasure(height, 'm', { fallback: 'No height' })
  const floorLabel =
    floors === null
      ? 'Unknown floors'
      : `${building.floors === null ? '≈' : ''}${floors} ${floors === 1 ? 'floor' : 'floors'}`
  const assigned = spans.length ? building.floorUses : undefined
  const sectionLabel = spans.length ? heightLabel : 'No intersection'
  const distance = `${formatMeasure(cut - south, 'm')} from south`
  const assumptions =
    height === null
      ? 'Height and floors unknown.'
      : `${building.heightM === null ? 'Estimated height. ' : ''}${building.floors === null ? 'Estimated floor count. ' : ''}Equal floors assumed${interval > 1 ? `, lines every ${interval} floors` : ''}. Views fit separately.`
  const download = () => {
    if (!diagram.current) return
    try {
      const snapshot = captureChartSvg(diagram.current, {
        title: 'Building plan and section',
        subtitle: `${distance} · ${floorLabel}`,
      })
      const filename = building.name.replace(/[^a-z0-9_-]+/gi, '-').slice(0, 60)
      downloadBlob(snapshot.blob, `${filename}-section-${percent}.svg`)
      setError('')
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Could not export the diagram.')
    }
  }
  return (
    <figure className="rounded-lg border bg-background p-2 text-xs">
      <div ref={diagram}>
        <svg
          className="w-full text-sky-700 dark:text-sky-300"
          viewBox="0 0 304 108"
          role="img"
          aria-label={`Floor plate and east-west section, ${sectionLabel}, ${floorLabel}`}
        >
          <title>{building.name}</title>
          <desc>
            {building.source} · {distance} · {assumptions}
            {assigned?.map(({ first, last, use }) => ` Floors ${first}–${last} · ${use}.`).join('')}
          </desc>
          {polygons.map((polygon, i) => (
            <path
              key={i}
              d={polygon.map((ring) => `M${ring.map(([x, y]) => `${planX(x)},${planY(y)}`).join(' ')}Z`).join('')}
              fill="currentColor"
              fillRule="evenodd"
              fillOpacity=".15"
              stroke="currentColor"
            />
          ))}
          <path d={`M6 ${planY(cut)}H146`} className="stroke-foreground" strokeDasharray="4 2" strokeWidth="1.5" />
          <path d="M152 0V108" className="stroke-border" />
          <path d="M158 82H298" className="stroke-foreground" />
          {assigned?.length ? (
            <>
              <defs>
                <clipPath id={sectionId}>
                  {spans.map(([a, b], i) => (
                    <rect
                      key={i}
                      x={sectionX(a)}
                      y={82 - sectionHeight}
                      width={(b - a) * sectionScale}
                      height={sectionHeight}
                    />
                  ))}
                </clipPath>
              </defs>
              <g clipPath={`url(#${sectionId})`} fill="#f4a832" stroke="#bb7218" strokeWidth=".5">
                {assigned.map(({ first, last, use }) => (
                  <rect key={first} x={158} y={82 - last * spacing} width={140} height={(last - first + 1) * spacing}>
                    <title>
                      {use} · {first === last ? `floor ${first}` : `floors ${first}–${last}`}
                    </title>
                  </rect>
                ))}
              </g>
            </>
          ) : null}
          {spans.map(([a, b], i) => (
            <g key={i} stroke="currentColor" pointerEvents="none">
              <rect
                x={sectionX(a)}
                y={82 - sectionHeight}
                width={(b - a) * sectionScale}
                height={sectionHeight}
                fill="currentColor"
                fillOpacity=".15"
              />
              <path d={lines.map((y) => `M${sectionX(a)} ${y}H${sectionX(b)}`).join('')} />
            </g>
          ))}
          <g textAnchor="middle" fontSize="11" className="fill-foreground">
            <text x="76" y="101">
              Plan · north up
            </text>
            <text x="228" y="101">
              {spans.length ? `Section · ${heightLabel}` : sectionLabel}
            </text>
          </g>
        </svg>
      </div>
      <NumericRangeField
        label="Section cut"
        value={percent}
        onChange={setPercent}
        min={1}
        max={99}
        display={distance}
        className="mt-1 space-y-0.5"
      />
      <figcaption className="mt-1 flex items-center gap-2 text-muted-foreground">
        <span className="flex-1">
          {assumptions}
          {assigned?.length ? ' Amber bands mark assigned floors.' : ''}
        </span>
        <TextButton onClick={download} aria-label="Download plan and section SVG">
          <Download size={14} />
          SVG
        </TextButton>
      </figcaption>
      {error && <InlineAlert tone="error">{error}</InlineAlert>}
    </figure>
  )
}
