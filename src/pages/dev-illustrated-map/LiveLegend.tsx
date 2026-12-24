/**
 * The live illustrated map's legend, made of the drawing's own signs. Its compass is green
 * where the map is hatched and outlines what the map is looking at, and a click there goes there. Its rows switch the map's layers,
 * the same switches as the sidebar's, and its landmarks find the drawing's pieces, the next one at
 * each press.
 */
import { useEffect, useMemo, useRef, useState, type MouseEvent, type ReactNode } from 'react'
import { Maximize } from 'lucide-react'
import type { HatchTileAreas } from '@pgmaps/geo-toolkit/patterns'
import { Button } from '@/components/ui/button'
import { useMap } from '@/components/ui/map'
import { LegendItem, MapLegendPanel, MapLegendSection } from '@/components/ui/map-panels'
import { MAP_PALETTE } from '@/lib/illustratedMap/layout'
import { compassHatch, compassPlace, compassView, type LiveIllustration } from '@/lib/illustratedMap/liveGeography'
import { STAMP_SHEET } from '@/lib/illustratedMap/liveGrowth'
import {
  legendLandmarks,
  legendShows,
  type LegendLandmark,
  type LegendLayerId,
  type LegendSwitches,
} from '@/lib/illustratedMap/liveLegend'
import { STAMP_CELL, stampMarkup } from '@/lib/illustratedMap/liveStamps'
import { compassWithAreas } from '@/lib/illustratedMap/symbols'
import type { NameFamilies } from './LiveNames'

export interface LiveLegendProps {
  switches: LegendSwitches
  onToggle: (id: LegendLayerId) => void
  /** Brings the illustrations back when a landmark is looked for with them off. */
  onShowSymbols: () => void
  pieces: readonly LiveIllustration[]
  symbols: boolean
  hatchColor: string
  /** Where the map is hatched, for the compass. */
  areas: HatchTileAreas
  /** What the hatch stands for in the chosen coverage. */
  hatchLabel: string
  /** The drawing's lettering, for the labels. */
  families: NameFamilies | null
  /** What *Whole map* shows. */
  frame: [[number, number], [number, number]]
}

/** The signs are drawn on paper, as on the map, so they read the same in a dark theme. */
function Sign({ box, children, className = 'h-6 w-8' }: { box: string; children: string; className?: string }) {
  return (
    <svg
      aria-hidden
      viewBox={box}
      className={`shrink-0 rounded-sm ${className}`}
      style={{ background: MAP_PALETTE.paper }}
      // The drawing's own markup, made by this tool from committed data and fonts.
      dangerouslySetInnerHTML={{ __html: children }}
    />
  )
}

const line = (color: string, dash = '') =>
  `<path d="M2 14C9 5 14 17 20 11S28 9 30 10" fill="none" stroke="${color}" stroke-width="${dash ? 2.2 : 3.6}" stroke-linecap="round" ${dash && `stroke-dasharray="${dash}"`}/>`
const hatch = (color: string) =>
  [0, 1, 2]
    .flatMap((row) =>
      Array.from({ length: 11 }, (_, i) => {
        const x = 2 + i * 2.8
        const y = 2 + row * 7.4 + Math.sin(i / 2 + row) * 0.9
        return `<path d="M${x + 1} ${y}Q${x + 1.4} ${y + 3} ${x} ${y + 5.8}" fill="none" stroke="${color}" stroke-width="1.1" stroke-linecap="round"/>`
      }),
    )
    .join('')
const stamp = (cell: number, x = 0) => `<g transform="translate(${x} 0)">${stampMarkup(cell)}</g>`

/** Swells a piece on the map for a moment, so the eye finds it among the rest. */
function point(map: { getContainer(): HTMLElement }, ids: readonly string[]) {
  if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return
  for (const id of ids)
    map
      .getContainer()
      .querySelector(`[data-illustration="${CSS.escape(id)}"] > svg`)
      ?.animate([{ scale: '1' }, { scale: '1.7', offset: 0.35 }, { scale: '1' }], {
        duration: 900,
        easing: 'ease-in-out',
      })
}

const COMPASS = { width: 232, height: 229 }

function Compass({ areas }: { areas: HatchTileAreas | null }) {
  const { map } = useMap()
  const root = useRef<SVGSVGElement>(null)
  const markup = useMemo(() => compassWithAreas(areas ? compassHatch(areas) : []), [areas])
  // The green ground is the map's own hatch; the outline is what the map shows,
  // written straight to the drawing as the map moves.
  useEffect(() => {
    if (!map) return
    const write = () => {
      const bounds = map.getBounds()
      const { d, dot } = compassView([bounds.getWest(), bounds.getSouth(), bounds.getEast(), bounds.getNorth()])
      root.current?.querySelectorAll('[data-view]').forEach((path) => path.setAttribute('d', dot ? '' : d))
      const mark = root.current?.querySelector('[data-dot]')
      mark?.setAttribute('transform', dot ? `translate(${dot[0]} ${dot[1]})` : 'translate(-99 -99)')
    }
    write()
    map.on('move', write)
    map.on('resize', write)
    return () => {
      map.off('move', write)
      map.off('resize', write)
    }
  }, [map])
  const go = (event: MouseEvent<SVGSVGElement>) => {
    const box = event.currentTarget.getBoundingClientRect()
    const [lng, lat] = compassPlace([
      ((event.clientX - box.left) / box.width) * COMPASS.width,
      ((event.clientY - box.top) / box.height) * COMPASS.height,
    ])
    // The four letters stand off the map: only the province's own neighbourhood is a place to go.
    if (map && lng > -142 && lng < -112 && lat > 46 && lat < 61.5)
      map.flyTo({ center: [lng, lat], zoom: Math.max(map.getZoom(), 6.5) })
  }
  return (
    <svg
      ref={root}
      viewBox={`0 0 ${COMPASS.width} ${COMPASS.height}`}
      className="h-24 w-24 cursor-pointer rounded-md"
      style={{ background: MAP_PALETTE.paper }}
      role="img"
      aria-label="Compass: the green ground is where the map is hatched, and the red outline is what the map shows. Click a place on it to go there."
      onClick={go}
    >
      <g dangerouslySetInnerHTML={{ __html: markup }} />
      {/* Over the ring too, where BC's corners are: edged in white there to be seen. */}
      <g fill="none" strokeLinejoin="round">
        <clipPath id="live-legend-ring">
          <circle cx="116" cy="115" r="83" />
        </clipPath>
        <path data-view="" clipPath="url(#live-legend-ring)" stroke={MAP_PALETTE.paper} strokeWidth="6" />
        <path data-view="" stroke={MAP_PALETTE.pin} strokeWidth="3" />
      </g>
      <circle data-dot="" r="5.5" fill={MAP_PALETTE.pin} stroke={MAP_PALETTE.paper} strokeWidth="2" />
    </svg>
  )
}

export default function LiveLegend({
  switches,
  onToggle,
  onShowSymbols,
  pieces,
  symbols,
  hatchColor,
  areas,
  hatchLabel,
  families,
  frame,
}: LiveLegendProps) {
  const { map } = useMap()
  const landmarks = useMemo(() => legendLandmarks(pieces), [pieces])
  const last = useRef(new Map<string, number>())
  // The sign named above the grid: the one under the pointer, else the last one looked for.
  const [found, setFound] = useState('')
  const [named, setNamed] = useState('')
  const find = ({ id, pieces: places }: LegendLandmark) => {
    if (!map) return
    if (!symbols) onShowSymbols()
    const next = ((last.current.get(id) ?? -1) + 1) % places.length
    last.current.set(id, next)
    setFound(id)
    setNamed(id)
    const piece = places[next]
    map.once('moveend', () => point(map, [piece.id]))
    map.flyTo({ center: [...piece.lngLat], zoom: Math.max(map.getZoom(), 7) })
  }
  const lettered = {
    fontFamily: `${families ? `'${families.places}', ` : ''}'BC Sans', sans-serif`,
    textTransform: 'uppercase',
  } as const
  const label = (text: string) => <span style={lettered}>{text}</span>
  const rows: [LegendLayerId, string, ReactNode][] = [
    ['hatching', hatchLabel, <Sign box="0 0 32 24">{hatch(hatchColor)}</Sign>],
    ['highways', 'Highway', <Sign box="0 0 32 24">{line(MAP_PALETTE.emerald)}</Sign>],
    ['connections', 'Connecting route', <Sign box="0 0 32 24">{line(MAP_PALETTE.canopy, '4 4')}</Sign>],
    ['rivers', 'River', <Sign box="0 0 32 24">{line('#A9C3C0')}</Sign>],
    [
      'trees',
      'Woods',
      <Sign box={`0 0 ${1.5 * STAMP_CELL} ${STAMP_CELL}`}>
        {stamp(STAMP_SHEET.coast[0]) + stamp(STAMP_SHEET.open[0], STAMP_CELL * 0.55)}
      </Sign>,
    ],
    [
      'mountains',
      'Mountain',
      <Sign box={`-15 0 ${1.3 * STAMP_CELL} ${STAMP_CELL}`}>{stamp(STAMP_SHEET.mountains[0])}</Sign>,
    ],
  ]
  return (
    <MapLegendPanel width="fit" title={label('Legend')} collapsible defaultCollapsed="mobile" data-testid="live-legend">
      <div className="space-y-2">
        <div className="flex items-end justify-between gap-2">
          <Compass areas={legendShows('hatching', switches) ? areas : null} />
          <Button type="button" size="xs" variant="outline" onClick={() => map?.fitBounds(frame, { padding: 16 })}>
            <Maximize className="h-3.5 w-3.5" aria-hidden />
            Whole map
          </Button>
        </div>
        <MapLegendSection role="group" aria-label="Show or hide">
          {rows.map(([id, text, swatch]) => (
            <LegendItem
              key={id}
              color=""
              label={label(text)}
              swatch={swatch}
              active={legendShows(id, switches)}
              onClick={() => onToggle(id)}
            />
          ))}
        </MapLegendSection>
        <MapLegendSection role="group" aria-label="Find on the map">
          {/* The name's own line, always there at one height: made room for as it came, it moved the legend. */}
          <div className="h-5 truncate text-center leading-5" aria-hidden data-testid="live-legend-name">
            {label(landmarks.find(({ id }) => id === named)?.label ?? '')}
          </div>
          <div className="grid grid-cols-6 gap-0.5" onPointerLeave={() => setNamed(found)}>
            {landmarks.map((landmark) => {
              const [x, y, w, h] = landmark.sign.box
              const { id } = landmark
              return (
                <button
                  key={id}
                  type="button"
                  aria-label={landmark.label}
                  className="flex items-center justify-center rounded py-1 transition-colors hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  onClick={() => find(landmark)}
                  onFocus={() => setNamed(id)}
                  onPointerEnter={(event) => {
                    if (event.pointerType !== 'mouse') return
                    setNamed(id)
                    if (map)
                      point(
                        map,
                        landmark.pieces.map((piece) => piece.id),
                      )
                  }}
                >
                  <Sign box={`${x} ${y} ${w} ${h}`}>{landmark.sign.markup}</Sign>
                </button>
              )
            })}
          </div>
        </MapLegendSection>
      </div>
    </MapLegendPanel>
  )
}
