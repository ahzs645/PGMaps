import { useEffect, useMemo, useRef, useState } from 'react'
import { ToggleChip } from '@/components/ui/map-panels'
import { Slider } from '@/components/ui/slider'
import { StyledSelect } from '@/components/ui/styled-select'
import { depthsInSlice, neighbours, offsetRange, placeHoles, sliceThrough, type Slice } from '@/lib/drillholes/geometry'
import { METALS, type HoleData, type Site } from '@/lib/drillholes/sites'
import { useTheme } from '@/lib/theme/ThemeProvider'
import { mountHolesScene, type HolesScene } from './holesScene'
import { barsOf, legendOf, type Paint } from './paints'

export interface Mark {
  id: string
  depth: number
}

const WIDTHS = [10, 20, 50, 100, 200, 500]
const USUAL_WIDTH = 50
const COMPASS = ['north', 'north-east', 'east', 'south-east', 'south', 'south-west', 'west', 'north-west']
const compass = (bearing: number) => COMPASS[Math.round((((bearing % 360) + 360) % 360) / 45) % COMPASS.length]
const SELECT = 'h-8 rounded-md border bg-background px-2 text-xs'

/** Every hole of a report in 3D: coloured by rock or by a metal, whole or as a slice. */
export function Underground({
  holes,
  selected,
  paint,
  onPaint,
  mark,
  onPick,
}: {
  holes: readonly (HoleData & { site: Site })[]
  selected: string
  paint: Paint
  onPaint: (paint: Paint) => void
  mark: Mark | null
  onPick: (id: string, depth: number) => void
}) {
  const box = useRef<HTMLDivElement>(null)
  const [scene, setScene] = useState<HolesScene | null>(null)
  const theme = useTheme().resolvedTheme === 'dark' ? 'dark' : 'light'
  const placed = useMemo(() => placeHoles(holes), [holes])
  const home = placed.find(({ site }) => site.id === selected) ?? placed[0]
  const [slice, setSlice] = useState<Slice | null>(null)

  // A hole chosen from the table or map can be outside the slice, and would not show: move the slice to it.
  const [sliceFor, setSliceFor] = useState(selected)
  if (sliceFor !== selected) {
    setSliceFor(selected)
    if (slice && !depthsInSlice(slice, home)) setSlice({ ...slice, through: home.top, offset: 0 })
  }

  const metals = METALS.map((_, metal) => metal).filter((metal) =>
    holes.some(({ assays }) => assays.some(({ values }) => values[metal] !== null)),
  )
  const colored = paint === 'rock' || metals.includes(paint) ? paint : 'rock'

  const pick = useRef(onPick)
  const picked = useRef<string | null>(null)
  useEffect(() => {
    pick.current = onPick
  })
  useEffect(() => {
    const element = box.current
    if (!element) return
    try {
      const mounted = mountHolesScene(element, placed, (id, depth) => {
        picked.current = id
        pick.current(id, depth)
      })
      setScene(mounted)
      return () => {
        setScene(null)
        mounted.dispose()
      }
    } catch {
      // No WebGL left for another canvas: the log beside it still reads.
      element.textContent = 'This browser could not draw the 3D view.'
      return () => {
        element.textContent = ''
      }
    }
  }, [placed])

  // The camera moves for a new report, a hole chosen elsewhere, or the slice turning; never for a hole
  // pressed in this view, or the slice's place and width. Runs before the paint, which takes its bar size.
  const view = useRef<{ scene: HolesScene; selected: string; bearing: number | null } | null>(null)
  useEffect(() => {
    if (!scene) return
    const last = view.current
    const bearing = slice?.bearing ?? null
    view.current = { scene, selected, bearing }
    const chosenElsewhere = last?.selected !== selected && picked.current !== selected
    if (last?.scene !== scene || chosenElsewhere || (last.bearing === null) !== (bearing === null))
      scene.frame(selected, slice)
    else if (slice && last.bearing !== bearing) scene.face(slice)
  }, [scene, selected, slice])
  useEffect(() => scene?.slice(slice), [scene, slice])
  useEffect(() => scene?.paint(selected, (hole) => barsOf(hole, colored, theme)), [scene, selected, colored, theme])
  useEffect(() => scene?.mark(mark), [scene, mark])

  const range = slice ? offsetRange(slice, neighbours(placed, selected)) : null
  const crossing = slice ? placed.filter((hole) => depthsInSlice(slice, hole)).length : 0
  return (
    <section
      aria-label="Underground"
      className="flex min-h-96 min-w-0 flex-col rounded-xl border bg-card p-3 xl:min-h-0"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-sm font-semibold">Underground</h3>
        <div className="flex items-center gap-2">
          <ToggleChip
            active={!!slice}
            onClick={() => setSlice(slice ? null : sliceThrough(home, USUAL_WIDTH))}
            className="h-8"
          >
            Slice
          </ToggleChip>
          <StyledSelect
            aria-label="Colour holes by"
            value={String(colored)}
            onChange={(event) => onPaint(event.target.value === 'rock' ? 'rock' : Number(event.target.value))}
            className={`${SELECT} w-36`}
          >
            <option value="rock">Rock type</option>
            {metals.map((metal) => (
              <option key={metal} value={String(metal)}>
                {METALS[metal].label}
              </option>
            ))}
          </StyledSelect>
        </div>
      </div>
      {slice && range ? (
        <div className="mt-2 text-xs">
          <div className="grid grid-cols-[auto_1fr_auto] items-center gap-x-3 gap-y-2">
            <span>Direction</span>
            <Slider
              aria-label="Slice direction"
              min={0}
              max={179}
              step={1}
              value={[slice.bearing]}
              onValueChange={([bearing]) => setSlice({ ...slice, bearing })}
              formatValue={(bearing) => `${bearing} degrees`}
            />
            <span className="w-14 text-right tabular-nums">{slice.bearing}°</span>
            <span>Position</span>
            <Slider
              aria-label="Slice position"
              min={Math.min(range[0], Math.floor(slice.offset))}
              max={Math.max(range[1], Math.ceil(slice.offset))}
              step={1}
              value={[slice.offset]}
              onValueChange={([offset]) => setSlice({ ...slice, offset })}
              formatValue={(offset) => `${offset} metres`}
            />
            <span className="w-14 text-right tabular-nums">{slice.offset} m</span>
          </div>
          <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-muted-foreground">
            <p>
              Runs {compass(slice.bearing + 180)} to {compass(slice.bearing)}. {crossing} of {placed.length}{' '}
              {placed.length === 1 ? 'hole crosses' : 'holes cross'} it.
            </p>
            <StyledSelect
              aria-label="Slice width"
              value={String(slice.width)}
              onChange={(event) => setSlice({ ...slice, width: Number(event.target.value) })}
              className={`${SELECT} w-32 text-foreground`}
            >
              {WIDTHS.map((width) => (
                <option key={width} value={String(width)}>
                  {width} m wide
                </option>
              ))}
            </StyledSelect>
          </div>
        </div>
      ) : (
        <p className="text-xs text-muted-foreground">Drag to turn, scroll to zoom, click a hole to see that depth</p>
      )}
      <div
        ref={box}
        role="img"
        aria-label={`${placed.length} drillholes in 3D`}
        className="min-h-64 flex-1 cursor-grab overflow-hidden text-sm text-muted-foreground [&_canvas]:block"
      />
      <ul aria-label="Colours" className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-xs">
        {legendOf(colored, theme).map(({ label, color }) => (
          <li key={label} className="flex items-center gap-1.5">
            <span className="size-2.5 rounded-sm" style={{ background: color }} aria-hidden />
            {label}
          </li>
        ))}
      </ul>
    </section>
  )
}
