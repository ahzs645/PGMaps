import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { Focus, Maximize, Minus, Play, Plus } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Slider } from '@/components/ui/slider'
import { StyledSelect } from '@/components/ui/styled-select'
import { TilePane } from '@/components/ui/tiled-workspace'
import { directionOf } from '@/lib/drillholes/checks'
import { isBorneOut, LIKELY, strideOf } from '@/lib/drillholes/estimate'
import type { EstimateResult } from '@/lib/drillholes/estimate.worker'
import {
  crossSection,
  depthsInSlice,
  frameOf,
  neighbours,
  offsetRange,
  placeHoles,
  sliceThrough,
  type Slice,
} from '@/lib/drillholes/geometry'
import { DEEP_REACHES, deepHoles, groundOver } from '@/lib/drillholes/deepWells'
import { faultsOf } from '@/lib/drillholes/faults'
import { toldAsUnits } from '@/lib/drillholes/formations'
import { surfaceOf } from '@/lib/drillholes/ground'
import { isLayerBorneOut, LAYER_REACHES, layerHoles, usualLayerReach } from '@/lib/drillholes/layers'
import { PackageError, type Table } from '@/lib/drillholes/package'
import { readSections, sectionFaults, sectionHoles, sectionLines } from '@/lib/drillholes/sections'
import { METALS, type HoleData, type Site } from '@/lib/drillholes/sites'
import { SATELLITE_ATTRIBUTION } from '@/lib/geo/satellite'
import { useTheme } from '@/lib/theme/ThemeProvider'
import { EstimateNote } from './EstimateNote'
import { LayersNote } from './LayersNote'
import { GROUND_OPACITY, mountHolesScene, type HolesScene } from './holesScene'
import { barsOf, ESTIMATE_COLOR, keysOf, ROCK, type Paint } from './paints'
import type { Pointing } from './pointing'
import { useEstimate, useShells } from './useEstimate'
import type { Ground } from './useGround'
import { layerColor, useLayers } from './useLayers'
import { areDeepWells, useDeepWells } from './useDeepWells'
import { useFaultGround } from './useFaultGround'
import { usePhoto } from './usePhoto'
import type { Strata } from './useStrata'
import type { RockColors } from './useRockColors'
import { ViewKey } from './ViewKey'
import { ViewSettings } from './ViewSettings'

export interface Mark {
  id: string
  depth: number
}

const USUAL_WIDTH = 50
const USUAL_REACH = 50
/** A layer needs three holes to name it. */
const LEAST_LOGS = 3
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
  initial,
  holes,
  selected,
  paint,
  onPaint,
  rocks,
  ground,
  onGround,
  onOnGround,
  mark,
  pointing,
  onPick,
  strata,
  faults,
  sections = null,
  located = true,
}: {
  initial: { metal: number; reach: number; from: number } | null
  holes: readonly (HoleData & { site: Site })[]
  selected: string
  paint: Paint
  onPaint: (paint: Paint) => void
  rocks: RockColors
  ground: Ground | null
  /** Whether holes start from the ground, not their recorded elevations; null where that is not offered. */
  onGround: boolean | null
  onOnGround: (on: boolean) => void
  mark: Mark | null
  pointing: Pointing
  onPick: (id: string, depth: number) => void
  strata: Strata
  /** Cross sections that came with the holes. */
  sections?: Table | null
  /** Faults of the holes' own study. Without any, the Province's map is read once layers are asked for. */
  faults?: GeoJSON.FeatureCollection | null
  /** False for holes that are nowhere real. */
  located?: boolean
}) {
  const box = useRef<HTMLDivElement>(null)
  const [scene, setScene] = useState<HolesScene | null>(null)
  const theme = useTheme().resolvedTheme === 'dark' ? 'dark' : 'light'
  // The ground moves only holes that start from it: the rest need not be placed again for it.
  const needed = onGround || holes.some(({ site }) => site.elevation === null) ? ground : null
  const placed = useMemo(() => placeHoles(holes, needed?.heightAt, !!onGround), [holes, needed, onGround])
  const [opacity, setOpacity] = useState(GROUND_OPACITY)
  const groundOn = opacity > 0
  const [tall, setTall] = useState(1)
  const sites = useMemo(() => holes.map(({ site }) => site), [holes])
  const frame = useMemo(() => frameOf(sites, ground?.heightAt ?? null), [sites, ground])
  const surface = useMemo(() => (ground ? surfaceOf(ground.window, frame) : null), [ground, frame])
  const home = placed.find(({ site }) => site.id === selected) ?? placed[0]
  const [slice, setSlice] = useState<Slice | null>(null)
  // A preset is a camera command. Asking for the same one after orbiting should re-align it.
  const [camera, setCamera] = useState({ plan: false })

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

  const { on: layering, naming, mapped, matches } = strata
  const [spread, setSpread] = useState<{ naming: string; metres: number } | null>(null)
  const [stepping, setStepping] = useState(true)
  const [block, setBlock] = useState(false)
  const isDeep = naming === 'deep'
  const { read: deep, open: openDeep } = useDeepWells(layering && isDeep)

  const [added, setAdded] = useState<{ table: Table | null; problem: string | null } | null>(null)
  const [drawing, setDrawing] = useState(true)
  const traced = useMemo(() => {
    const table = added?.table ?? sections
    return table && sites.length ? sectionLines(table, sites[0].report, frame) : []
  }, [added, sections, sites, frame])
  const drawn = useMemo(() => (layering && drawing && !isDeep ? traced : []), [layering, drawing, isDeep, traced])

  const read = mapped !== null && mapped !== 'failed' ? mapped : null
  const lines = faults?.features ?? read?.faults ?? null
  const wide = useFaultGround(layering && located && !isDeep && lines?.length ? sites : null, frame)
  const known = useMemo(
    () => (isDeep ? [] : [...sectionFaults(drawn), ...faultsOf(lines ?? [], frame, wide)]),
    [isDeep, drawn, lines, frame, wide],
  )
  const steps = useMemo(() => (stepping ? known : []), [stepping, known])

  const logged = useMemo(() => {
    if (!layering || isDeep || (naming === 'formations' && !matches)) return null
    const told = matches ? placed.map((hole) => toldAsUnits(hole, matches.get(hole.site.id) ?? [])) : placed
    return [...layerHoles(told), ...sectionHoles(drawn)]
  }, [layering, isDeep, naming, matches, placed, drawn])
  const under = useMemo(
    () => (layering && isDeep && areDeepWells(deep) ? deepHoles(deep, frame) : null),
    [layering, isDeep, deep, frame],
  )
  const source = under?.holes ?? logged
  const usual = useMemo(() => under?.reach ?? (logged ? usualLayerReach(logged) : null), [under, logged])
  const reached = spread?.naming === naming ? spread.metres : (usual ?? (isDeep ? DEEP_REACHES[1] : LAYER_REACHES[2]))
  const over = useMemo(() => (under ? groundOver(placed) : null), [under, placed])
  const layers = useLayers(source, reached, steps, surface, over)
  const layered = layers !== null && typeof layers === 'object' ? layers : null
  const { unitUnder } = strata
  const unit = home ? unitUnder(home.site) : null
  const isBlock = block && !slice && !!layered?.model.layers.length

  const [photographed, setPhotographed] = useState(false)
  const photo = usePhoto(photographed && ground ? ground.window : null, frame)

  const [estimating, setEstimating] = useState(!!initial)
  const [reach, setReach] = useState(initial?.reach ?? USUAL_REACH)
  const [least, setLeast] = useState<{ metal: number; from: number } | null>(initial)
  const wanted = estimating && !rock ? metal : null
  const [recordedOnly, setRecordedOnly] = useState(false)
  const recorded = useMemo(() => placed.filter(({ site }) => directionOf(site).sure), [placed])
  const estimate = useEstimate(recordedOnly ? recorded : placed, wanted, reach)
  const result = estimate !== null && typeof estimate === 'object' ? estimate : null
  const model = result?.model ?? null
  const opening = useMemo(() => (result ? openingClass(result) : 2), [result])
  const from = least && least.metal === wanted ? least.from : opening
  const solid = !!result && isBorneOut(result.checks[from - 2])
  const shells = useShells(slice ? null : model, from - 2, surface)
  const highlight = model?.cells.length ? from : undefined

  const pick = useRef(onPick)
  const picked = useRef<string | null>(null)
  useEffect(() => {
    pick.current = onPick
  })
  useEffect(() => {
    const element = box.current
    if (!element) return
    try {
      const mounted = mountHolesScene(
        element,
        placed,
        (id, depth) => {
          picked.current = id
          pick.current(id, depth)
        },
        pointing.set,
        onGround ? 'moved to ground' : '',
      )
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
  }, [placed, pointing, onGround])

  // The camera moves for a new report, a hole chosen elsewhere, or the slice turning; never for a hole
  // pressed in this view, or the slice's place and width. Runs before the paint, which takes its bar size.
  useEffect(() => scene?.stretch(tall), [scene, tall])
  const view = useRef<{ scene: HolesScene; selected: string; bearing: number | null; camera: typeof camera } | null>(
    null,
  )
  useEffect(() => {
    if (!scene) return
    const last = view.current
    const bearing = slice?.bearing ?? null
    view.current = { scene, selected, bearing, camera }
    const chosenElsewhere = last?.selected !== selected && picked.current !== selected
    if (
      last?.scene !== scene ||
      last.camera !== camera ||
      chosenElsewhere ||
      (last.bearing === null) !== (bearing === null)
    )
      scene.frame(selected, slice, false, camera.plan)
    else if (slice && last.bearing !== bearing) scene.face(slice)
  }, [scene, selected, slice, camera])
  useEffect(() => scene?.ground(surface, groundOn), [scene, surface, groundOn])
  useEffect(() => scene?.slice(slice), [scene, slice])
  const { colors } = rocks
  const palette = colors.join()
  useEffect(
    () => scene?.paint(selected, (hole) => barsOf(hole, colored, theme, palette.split(','), highlight)),
    [scene, selected, colored, theme, palette, highlight],
  )
  useEffect(() => scene?.mark(mark), [scene, mark])
  useEffect(() => scene?.opacity(opacity), [scene, opacity])
  useEffect(() => {
    if (!scene) return
    return pointing.subscribe(() => scene.point(pointing.get()))
  }, [scene, pointing])
  useEffect(
    () => scene?.estimate(model && { model, cutoff: from - 2, color: ESTIMATE_COLOR[theme], shells, solid }),
    [scene, model, theme, from, shells, solid],
  )

  useEffect(() => scene?.photo(photo), [scene, photo])

  const loose = colors[0]
  useEffect(
    () =>
      scene?.layers(
        layered && {
          ...layered,
          faults: steps,
          drawn: drawn.map(({ points }) => points),
          block,
          looks: layered.model.layers.map(({ cover, check }, index) => ({
            color: layerColor(index, cover, loose),
            sure: isLayerBorneOut(check),
          })),
        },
      ),
    [scene, layered, steps, drawn, block, loose],
  )
  // Once each time: later choices must not move the camera.
  const isWhole = isBlock || (isDeep && !slice && !!layered?.model.layers.length)
  useEffect(() => {
    if (isWhole) scene?.frameLayers()
  }, [scene, isWhole])

  const openSections = async (file: File) => {
    try {
      const table = readSections(await file.text())
      const found = sectionLines(table, sites[0].report, frame)
      setAdded(
        found.length ? { table, problem: null } : { table: null, problem: 'This file has no lines for this report.' },
      )
      setDrawing(true)
    } catch (error) {
      setAdded({
        table: null,
        problem: error instanceof PackageError ? error.message : 'This file could not be read.',
      })
    }
  }

  // Asked for in one view: choosing a hole or a slice points the camera at that instead.
  const framed = `${selected} ${slice !== null} ${camera.plan}`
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
          <StyledSelect
            aria-label="Colour holes by"
            value={nameOf(colored)}
            onChange={(event) => onPaint(paintOf(event.target.value))}
            className={`${SELECT} w-28 sm:w-36`}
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
          <ViewSettings
            estimate={
              !metals.length || placed.length < 2
                ? undefined
                : wanted === null
                  ? null
                  : {
                      metal: wanted,
                      from,
                      onFrom: (next) => setLeast({ metal: wanted, from: next }),
                      recordedOnly,
                      onRecordedOnly: setRecordedOnly,
                      hasUncertain: recorded.length < placed.length,
                      reach,
                      onReach: setReach,
                    }
            }
            onEstimating={(on) => {
              if (on) onPaint({ rock: false, metal: metal ?? metals[0] })
              setEstimating(on)
              if (on) strata.setOn(false)
            }}
            layers={
              holes.filter(({ log }) => log.length).length < LEAST_LOGS
                ? undefined
                : layering
                  ? {
                      naming,
                      onNaming: strata.setNaming,
                      located,
                      deep,
                      onDeepFile: openDeep,
                      reach: reached,
                      reaches: isDeep ? DEEP_REACHES : LAYER_REACHES,
                      onReach: (metres) => setSpread({ naming, metres }),
                      faults: known.length ? stepping : null,
                      onFaults: setStepping,
                      sections: traced.length ? drawing : null,
                      onSections: setDrawing,
                      onSectionsFile: (file) => void openSections(file),
                      sectionsProblem: added?.problem ?? null,
                      block,
                      onBlock: setBlock,
                    }
                  : null
            }
            onLayering={(on) => {
              strata.setOn(on)
              if (!on) return
              setEstimating(false)
              onPaint(ROCK)
              if (slice) return
              // Near one hole, the view would open inside the layers.
              scene?.frame(selected, null, true, camera.plan)
              setWholeIn(framed)
            }}
            slice={slice}
            onPreset={(preset) => {
              const width = slice?.width ?? USUAL_WIDTH
              setCamera({ plan: preset === 'plan' })
              setWholeIn(null)
              setSlice(
                preset === 'along'
                  ? sliceThrough(home, width)
                  : preset === 'across'
                    ? crossSection(home, width, mark?.depth)
                    : null,
              )
            }}
            onSlicing={(on) => {
              setCamera({ plan: false })
              setSlice(on ? sliceThrough(home, USUAL_WIDTH) : null)
            }}
            onSlice={setSlice}
            onGround={onGround}
            onOnGround={onOnGround}
            tall={tall}
            onTall={setTall}
            opacity={ground ? opacity : null}
            onOpacity={setOpacity}
            photo={ground ? photographed : null}
            onPhoto={setPhotographed}
          />
        </>
      }
    >
      {() => (
        <>
          {slice && range && (
            <div className="mt-1 flex h-8 shrink-0 items-center gap-3 whitespace-nowrap text-xs tabular-nums">
              <span className="first-letter:uppercase">
                {compass(slice.bearing + 180)} to {compass(slice.bearing)}
              </span>
              <Slider
                aria-label="Slice position"
                min={Math.min(range[0], Math.floor(slice.offset))}
                max={Math.max(range[1], Math.ceil(slice.offset))}
                step={1}
                value={[slice.offset]}
                onValueChange={([offset]) => setSlice({ ...slice, offset })}
                formatValue={(offset) => `${offset} metres`}
              />
              <span className="text-right text-muted-foreground">
                {crossing} of {placed.length} holes
              </span>
            </div>
          )}
          <div className="relative flex min-h-40 flex-1 flex-col">
            <div
              ref={box}
              role="img"
              aria-label={`${placed.length} drillholes in 3D`}
              className="relative min-h-0 flex-1 cursor-grab overflow-hidden text-sm text-muted-foreground [&_canvas]:absolute [&_canvas]:block"
            />
            <div className="absolute right-1 top-1 flex flex-col gap-1">
              <ViewButton label="Zoom in" onClick={() => scene?.zoom(1 / ZOOM_STEP)}>
                <Plus className="size-4" aria-hidden />
              </ViewButton>
              <ViewButton label="Zoom out" onClick={() => scene?.zoom(ZOOM_STEP)}>
                <Minus className="size-4" aria-hidden />
              </ViewButton>
              <ViewButton
                label={whole || placed.length === 1 ? 'Back to the chosen hole' : 'Show every hole'}
                onClick={() => {
                  scene?.frame(selected, slice, !whole, camera.plan)
                  setWholeIn(whole ? null : framed)
                }}
              >
                {whole ? <Focus className="size-4" aria-hidden /> : <Maximize className="size-4" aria-hidden />}
              </ViewButton>
              {!!layered?.model.layers.length && (
                <ViewButton label="Fill the layers in, deepest first" onClick={() => scene?.fillIn()}>
                  <Play className="size-4" aria-hidden />
                </ViewButton>
              )}
            </div>
            {surface && groundOn && (
              <a
                href="https://mapterhorn.com/attribution"
                target="_blank"
                rel="noreferrer"
                className="absolute bottom-0 left-0 rounded-sm bg-card/80 px-1 text-2xs text-muted-foreground hover:underline"
              >
                Ground © Mapterhorn
              </a>
            )}
            {photo && (groundOn || isBlock) && (
              <span className="pointer-events-none absolute bottom-4 left-0 max-w-[60%] rounded-sm bg-card/80 px-1 text-2xs text-muted-foreground">
                {SATELLITE_ATTRIBUTION}
              </span>
            )}
            {wanted !== null && estimate && (
              <EstimateNote
                color={ESTIMATE_COLOR[theme]}
                metal={wanted}
                estimate={estimate}
                from={from}
                recordedOnly={recordedOnly && recorded.length < placed.length}
              />
            )}
            {layering && (
              <LayersNote
                layers={layers}
                strata={strata}
                waiting={isDeep ? !areDeepWells(deep) && 'deep' : naming === 'formations' && !matches && 'map'}
                loose={loose}
                faults={known}
                stepping={stepping}
                searching={located && !lines && mapped !== 'failed'}
                sections={new Set(drawn.map(({ section }) => section)).size}
                hole={home.site.name}
                unit={unit}
              />
            )}
            <ViewKey
              name={
                metal === null
                  ? 'Rock type'
                  : rock
                    ? `Rock and ${METALS[metal].label.toLowerCase()}`
                    : METALS[metal].label
              }
              keys={keys}
              rocks={rocks}
            />
          </div>
        </>
      )}
    </TilePane>
  )
}

/** One of the buttons over the 3D view, under a finger the size of the map's. */
function ViewButton({ label, onClick, children }: { label: string; onClick: () => void; children: ReactNode }) {
  return (
    <Button
      variant="outline"
      size="icon-field"
      touchSize="lg"
      className="bg-background shadow-sm"
      aria-label={label}
      title={label}
      onClick={onClick}
    >
      {children}
    </Button>
  )
}

/** Where an estimate opens: the middle class, or a lower one when that is likely almost nowhere or its check fails. */
function openingClass({ model, checks }: EstimateResult): number {
  const { cells } = model
  for (let index = MIDDLE_BREAK; index > 0; index--) {
    if (!isBorneOut(checks[index])) continue
    let filled = 0
    for (let at = 3 + index; at < cells.length; at += strideOf(model)) if (cells[at] >= LIKELY) filled++
    if (filled >= ENOUGH_CELLS) return index + 2
  }
  return 2
}
