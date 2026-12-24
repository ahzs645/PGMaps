import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { Focus, Maximize, Minus, Mountain, Plus } from 'lucide-react'
import { ColorField } from '@/components/ui/color-field'
import { Button } from '@/components/ui/button'
import { ToggleChip } from '@/components/ui/map-panels'
import { Slider } from '@/components/ui/slider'
import { StyledSelect } from '@/components/ui/styled-select'
import { TilePane } from '@/components/ui/tiled-workspace'
import {
  depthsInSlice,
  frameOf,
  neighbours,
  offsetRange,
  placeHoles,
  sliceThrough,
  type Slice,
} from '@/lib/drillholes/geometry'
import { surfaceOf } from '@/lib/drillholes/ground'
import { scaleOf } from '@/lib/drillholes/grades'
import { METALS, type HoleData, type Site } from '@/lib/drillholes/sites'
import { useTheme } from '@/lib/theme/ThemeProvider'
import { EstimateBar } from './EstimateBar'
import { mountHolesScene, type HolesScene } from './holesScene'
import { barsOf, estimateColor, keysOf, type Key, type Paint } from './paints'
import { useEstimate } from './useEstimate'
import type { Ground } from './useGround'
import type { RockColors } from './useRockColors'

export interface Mark {
  id: string
  depth: number
}

const WIDTHS = [10, 20, 50, 100, 200, 500]
const USUAL_WIDTH = 50
const USUAL_REACH = 50
const MIDDLE_BREAK = 2
/** Fewer cells than this is too little to open on. */
const ENOUGH_CELLS = 50
const COMPASS = ['north', 'north-east', 'east', 'south-east', 'south', 'south-west', 'west', 'north-west']
const compass = (bearing: number) => COMPASS[Math.round((((bearing % 360) + 360) % 360) / 45) % COMPASS.length]
const SELECT = 'h-8 rounded-md border bg-background px-2 text-xs'

const ZOOM_STEP = 1.4
/** A paint as the dropdown's value, and back. */
const nameOf = ({ rock, metal }: Paint) => (metal === null ? 'rock' : `${rock ? 'both' : 'grade'}-${metal}`)
const paintOf = (name: string): Paint => {
  const [kind, metal] = name.split('-')
  return { rock: kind !== 'grade', metal: metal === undefined ? null : Number(metal) }
}

/** Every hole of a report in 3D, in the ground: coloured by rock or by a metal, whole or as a slice. */
export function Underground({
  holes,
  selected,
  paint,
  onPaint,
  rocks,
  ground,
  mark,
  onPick,
}: {
  holes: readonly (HoleData & { site: Site })[]
  selected: string
  paint: Paint
  onPaint: (paint: Paint) => void
  rocks: RockColors
  ground: Ground | null
  mark: Mark | null
  onPick: (id: string, depth: number) => void
}) {
  const box = useRef<HTMLDivElement>(null)
  const [scene, setScene] = useState<HolesScene | null>(null)
  const theme = useTheme().resolvedTheme === 'dark' ? 'dark' : 'light'
  // The ground moves only holes with no elevation of their own: the rest need not be placed again for it.
  const needed = holes.some(({ site }) => site.elevation === null) ? ground : null
  const placed = useMemo(() => placeHoles(holes, needed?.heightAt), [holes, needed])
  const [groundOn, setGroundOn] = useState(true)
  const surface = useMemo(
    () =>
      ground && groundOn
        ? surfaceOf(
            ground.window,
            frameOf(
              holes.map(({ site }) => site),
              ground.heightAt,
            ),
          )
        : null,
    [holes, ground, groundOn],
  )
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
  const metal = paint.metal !== null && metals.includes(paint.metal) ? paint.metal : null
  const rock = paint.rock || metal === null
  const colored = useMemo<Paint>(() => ({ rock, metal }), [rock, metal])

  const [estimating, setEstimating] = useState(false)
  const [reach, setReach] = useState(USUAL_REACH)
  const [least, setLeast] = useState<{ metal: number; from: number } | null>(null)
  const wanted = estimating && !rock ? metal : null
  const estimate = useEstimate(placed, wanted, reach)
  const model = estimate !== null && typeof estimate === 'object' ? estimate.model : null
  const opening = useMemo(() => (model && wanted !== null ? openingClass(model.cells, wanted) : 2), [model, wanted])
  const from = least && least.metal === wanted ? least.from : opening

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
  useEffect(() => scene?.ground(surface), [scene, surface])
  useEffect(() => scene?.slice(slice), [scene, slice])
  const { colors } = rocks
  const palette = colors.join()
  useEffect(
    () => scene?.paint(selected, (hole) => barsOf(hole, colored, theme, palette.split(','))),
    [scene, selected, colored, theme, palette],
  )
  useEffect(() => scene?.mark(mark), [scene, mark])
  useEffect(
    () => scene?.estimate(model, wanted === null ? () => null : estimateColor(wanted, theme, from)),
    [scene, model, wanted, theme, from],
  )

  // Asked for in one view: choosing a hole or a slice points the camera at that instead.
  const framed = `${selected} ${slice !== null}`
  const [wholeIn, setWholeIn] = useState<string | null>(null)
  const whole = wholeIn === framed
  const range = slice ? offsetRange(slice, neighbours(placed, selected)) : null
  const inView = useMemo(() => (slice ? placed.filter((hole) => depthsInSlice(slice, hole)) : placed), [placed, slice])
  const crossing = inView.length
  const keys = useMemo(() => keysOf(inView, colored, theme, palette.split(',')), [inView, colored, theme, palette])
  return (
    <TilePane
      title="3D view"
      className="p-2"
      help="Drag to turn and scroll to zoom. Press a hole to mark that depth here and in its log."
      actions={
        <>
          {metals.length > 0 && placed.length > 1 && (
            <ToggleChip
              active={wanted !== null}
              onClick={() => {
                if (wanted === null) onPaint({ rock: false, metal: metal ?? metals[0] })
                setEstimating(wanted === null)
              }}
              className="h-8 rounded-md"
            >
              Estimate
            </ToggleChip>
          )}
          <ToggleChip
            active={!!slice}
            onClick={() => setSlice(slice ? null : sliceThrough(home, USUAL_WIDTH))}
            className="h-8 rounded-md"
          >
            Slice
          </ToggleChip>
          <StyledSelect
            aria-label="Colour holes by"
            value={nameOf(colored)}
            onChange={(event) => onPaint(paintOf(event.target.value))}
            className={`${SELECT} w-22 sm:w-36`}
          >
            <option value="rock">Rock type</option>
            {metals.map((metal) => (
              <option key={metal} value={nameOf({ rock: false, metal })}>
                {METALS[metal].label}
              </option>
            ))}
            {metals.length > 0 && (
              <optgroup label="Rock as colour, grade as width">
                {metals.map((metal) => (
                  <option key={metal} value={nameOf({ rock: true, metal })}>
                    Rock and {METALS[metal].label.toLowerCase()}
                  </option>
                ))}
              </optgroup>
            )}
          </StyledSelect>
        </>
      }
    >
      {() => (
        <>
          {slice && range && (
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
          )}
          {wanted !== null && estimate && (
            <EstimateBar
              metal={wanted}
              estimate={estimate}
              from={from}
              onFrom={(next) => setLeast({ metal: wanted, from: next })}
              reach={reach}
              onReach={setReach}
            />
          )}
          <div className="relative flex min-h-40 flex-1 flex-col">
            <div
              ref={box}
              role="img"
              aria-label={`${placed.length} drillholes in 3D`}
              className="relative min-h-0 flex-1 cursor-grab overflow-hidden text-sm text-muted-foreground [&_canvas]:absolute [&_canvas]:block"
            />
            <div className="absolute right-1 top-1 flex gap-1 sm:flex-col">
              <ViewButton label="Zoom in" onClick={() => scene?.zoom(1 / ZOOM_STEP)}>
                <Plus className="size-4" aria-hidden />
              </ViewButton>
              <ViewButton label="Zoom out" onClick={() => scene?.zoom(ZOOM_STEP)}>
                <Minus className="size-4" aria-hidden />
              </ViewButton>
              <ViewButton
                label={whole || placed.length === 1 ? 'Back to the chosen hole' : 'Show every hole'}
                onClick={() => {
                  scene?.frame(selected, slice, !whole)
                  setWholeIn(whole ? null : framed)
                }}
              >
                {whole ? <Focus className="size-4" aria-hidden /> : <Maximize className="size-4" aria-hidden />}
              </ViewButton>
              {ground && (
                <ViewButton
                  label={groundOn ? 'Hide the ground' : 'Show the ground'}
                  pressed={groundOn}
                  onClick={() => setGroundOn(!groundOn)}
                >
                  <Mountain className="size-4" aria-hidden />
                </ViewButton>
              )}
            </div>
            {surface && (
              <a
                href="https://mapterhorn.com/attribution"
                target="_blank"
                rel="noreferrer"
                className="absolute bottom-0 right-0 rounded-sm bg-card/80 px-1 text-2xs text-muted-foreground hover:underline"
              >
                Ground © Mapterhorn
              </a>
            )}
          </div>
          <ul aria-label="Key" className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-xs">
            {keys.map((key) => (
              <li key={key.label} className="flex items-center gap-1.5">
                <Swatch {...key} rocks={rocks} />
                {key.label}
              </li>
            ))}
          </ul>
        </>
      )}
    </TilePane>
  )
}

/** One of the buttons over the 3D view, under a finger the size of the map's. */
function ViewButton({
  label,
  pressed,
  onClick,
  children,
}: {
  label: string
  pressed?: boolean
  onClick: () => void
  children: ReactNode
}) {
  return (
    <Button
      variant="outline"
      size="icon-field"
      touchSize="lg"
      className="bg-background shadow-sm aria-pressed:bg-accent"
      aria-label={label}
      aria-pressed={pressed}
      title={label}
      onClick={onClick}
    >
      {children}
    </Button>
  )
}

/** A key's sample. A rock's is a button that changes its colour everywhere on the page. */
function Swatch({ label, color, group, thick, dashed, rocks }: Key & { rocks: RockColors }) {
  if (group !== undefined)
    return (
      <ColorField
        size="sm"
        value={color ?? null}
        onChange={(next) => rocks.choose(group, next)}
        label={`Colour for ${label}`}
        resettable={rocks.isChosen(group)}
        side="top"
      />
    )
  if (thick === undefined) return <span className="size-2.5 rounded-sm" style={{ background: color }} aria-hidden />
  const ink = color ?? 'currentColor'
  return (
    <span
      className="w-5 rounded-[1px]"
      style={{
        height: thick,
        background: dashed ? `repeating-linear-gradient(90deg, ${ink} 0 5px, transparent 5px 7.5px)` : ink,
      }}
      aria-hidden
    />
  )
}

/** Where an estimate opens: the middle class, or a lower one when little reaches that. */
function openingClass(cells: Float32Array, metal: number): number {
  const { breaks } = scaleOf(metal)
  for (let index = MIDDLE_BREAK; index > 0; index--) {
    let filled = 0
    for (let at = 3; at < cells.length; at += 4) if (cells[at] >= breaks[index]) filled++
    if (filled >= ENOUGH_CELLS) return index + 2
  }
  return 2
}
