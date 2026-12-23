import * as Option from 'effect/Option'
import { AsyncResult } from 'effect/reactivity'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Layers, MapPinned, Pencil } from 'lucide-react'
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom'
import { SearchableSelectField } from '@pgmaps/geo-toolkit/ui'
import { ForestryBackLink } from '@/components/dev/ForestryBackLink'
import { OfficeLayersButton } from '@/components/dev/OfficeLayers'
import { MAP_SIDEBAR_CLASS, MapSectionLayout } from '@/components/layout/MapSectionLayout'
import { Button } from '@/components/ui/button'
import { FileDropField } from '@/components/ui/file-drop-field'
import { InfoTip } from '@/components/ui/info-tip'
import { LayerList, type LayerListItem } from '@/components/ui/layer-list'
import { InlineAlert, LegendItem, MapSidebarShell, SidebarSection } from '@/components/ui/map-panels'
import { cn } from '@/lib/utils'
import { ResultRow } from '@/components/ui/result-list'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { TabBar } from '@/components/ui/tab-bar'
import { useDocumentTitle } from '@/hooks/useDocumentTitle'
import { officeReadAtom, useOfficeLayers, type OfficeRead } from '@/lib/forestry/officeLayers/web'
import { areaId, areaLabel } from '@/lib/forestry/myDefaults/defaults'
import { areasAtom, useMyDefaults } from '@/lib/forestry/myDefaults/web'
import { carry, closedPicture } from '@/lib/forestry/openGround/carry'
import { OLDER_YEARS, SLOPE, TIMBER, type GroundClass } from '@/lib/forestry/openGround/classes'
import {
  burn,
  classHa,
  frame,
  hectaresOf,
  layerHa,
  LEAST_PIECE_HA,
  NECK_M,
  openCells,
  pieces,
  unburn,
  type Frame,
  type Piece,
} from '@/lib/forestry/openGround/grid'
import { ROAD_REACH_M } from '@/lib/forestry/openGround/road'
import { COUNTED_FROM_YEARS, growing, standHa, type Growing } from '@/lib/forestry/openGround/stands'
import { GROUPS, LAYERS, takesGround, WOODLAND } from '@/lib/forestry/openGround/layers'
import { isShape, viewArea, type Bounds } from '@/lib/forestry/openGround/read'
import { MOST_LAYERS } from '@/lib/forestry/officeLayers/model'
import { GEO_FILE_ACCEPT, readGeoFiles } from '@/lib/geoFileImport'
import { formatNumber } from '@/lib/format'
import type { Shape } from '@/lib/geo/albersOverlay'
import { ToolState } from '@/lib/state/web/ToolState'
import { useOwnedRun, usePanelRead, useRead } from '@/lib/state/web/hooks'
import { GroundMap, type PlanBlockShape } from './GroundMap'
import {
  groundAtom,
  NOTHING,
  officeBit,
  OWN_BIT,
  roadAtom,
  slopeAtom,
  type GroundAsk,
  type RoadRead,
  type SlopeRead,
} from './state'

/** What the Forestry page hands over: the plan's blocks, drawn on top. They stay in this browser. */
export interface OpenGroundState {
  openGround?: { blocks: PlanBlockShape[] }
}
type Colour = 'open' | 'timber' | 'slope'
type Tab = 'ground' | 'layers'

const ha = (v: number) => formatNumber(v, { maximumFractionDigits: v < 10 ? 1 : 0 }) + ' ha'
const USUAL = Object.fromEntries(LAYERS.map((l) => [l.id, l.on]))
const NO_SLOPE: SlopeRead = { status: 'idle' }
const NO_ROAD: RoadRead = { status: 'idle' }
const NO_OFFICE: Record<string, OfficeRead> = {}
const OFFICE_COLOR = '#be185d'
const LISTED = 8

const rgb = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16))
/** The open ground as a picture, one pixel a cell: white, or coloured by a class. */
function drawn({ cols, rows, cells }: Frame, open: Uint8Array, by?: { of: Uint8Array; classes: GroundClass[] }) {
  const image = new ImageData(cols, rows)
  const colours = by?.classes.map(({ color }) => rgb(color))
  for (let i = 0; i < cells.length; i++) {
    const cell = cells[i]
    if (cell < 0 || !open[cell]) continue
    const [r, g, b] = colours ? colours[by!.of[cell]] : [255, 255, 255]
    image.data.set([r, g, b, 255], i * 4)
  }
  return image
}
/** To two figures: the inventory is no finer. */
const m3 = (v: number) => formatNumber(Number(v.toPrecision(2))) + ' m³'
const metres = (v: number) =>
  v < 1000 ? Math.round(v / 10) * 10 + ' m' : formatNumber(v / 1000, { maximumFractionDigits: 1 }) + ' km'
function roadText(read: RoadRead) {
  if (read.status === 'failed') return 'Could not be read'
  if (read.status !== 'done') return 'Reading…'
  const { road, grownIn } = read
  const far = !road
    ? `None mapped within ${ROAD_REACH_M / 1000} km`
    : road.through
      ? 'Runs through it'
      : road.metres < 20
        ? 'Beside it'
        : metres(road.metres) + ' in a straight line'
  return [[far, road?.name].filter(Boolean).join(' · '), grownIn && 'A grown-in road is closer']
    .filter(Boolean)
    .join('. ')
}
/** The open hectares that add nothing to the volume, and why. */
const notCounted = (g: Growing) =>
  [
    [g.youngHa, `under ${COUNTED_FROM_YEARS} years`] as const,
    [g.bareHa, 'with few or no trees'] as const,
    [g.missingHa, 'with no volume on record'] as const,
  ]
    .filter(([v]) => v >= 0.5)
    .map(([v, why]) => `${ha(v)} ${why}`)
    .join(', ')
const boxOf = ([w, s, e, n]: Bounds): Shape => ({
  type: 'Polygon',
  coordinates: [
    [
      [w, s],
      [e, s],
      [e, n],
      [w, n],
      [w, s],
    ],
  ],
})

export default function OpenGround() {
  useDocumentTitle('Find ground to log · PGMaps')
  return (
    <ToolState>
      <Finder />
    </ToolState>
  )
}

const TICKS = 'pgmaps-open-ground-ticks'
/** Only the ticks changed from the usual ones, so a layer whose usual tick changes later follows it. */
function keepTicks(shown: Record<string, boolean>) {
  const changed = Object.entries(shown).filter(([id, on]) => on !== (USUAL[id] ?? true))
  try {
    if (changed.length) localStorage.setItem(TICKS, JSON.stringify(Object.fromEntries(changed)))
    else localStorage.removeItem(TICKS)
  } catch {
    // A browser that keeps nothing keeps them for this visit.
  }
}
function keptTicks(): Record<string, boolean> {
  try {
    const kept: unknown = JSON.parse(localStorage.getItem(TICKS) ?? '{}')
    return Object.fromEntries(Object.entries(kept ?? {}).filter(([, on]) => typeof on === 'boolean'))
  } catch {
    return {}
  }
}

function Finder() {
  const [params, setParams] = useSearchParams()
  const { state } = useLocation() as { state: OpenGroundState | null }
  const blocks = state?.openGround?.blocks ?? []
  const navigate = useNavigate()
  const mine = useMyDefaults().area
  const { data: areas, loading: listing, error: unlisted, retry } = useRead(areasAtom)
  const { state: ground, start } = usePanelRead(groundAtom, NOTHING)
  const slope = usePanelRead(slopeAtom, NO_SLOPE)
  const road = usePanelRead(roadAtom, NO_ROAD)
  const office = useOfficeLayers()
  const [officeRun, readOffice] = useOwnedRun(officeReadAtom)
  const officeReads = Option.getOrElse(AsyncResult.value(officeRun), () => NO_OFFICE)
  const [shown, setShown] = useState<Record<string, boolean>>(() => ({ ...USUAL, own: true, ...keptTicks() }))
  useEffect(() => keepTicks(shown), [shown])
  const [colour, setColour] = useState<Colour>('open')
  const [tab, setTab] = useState<Tab>('ground')
  const [own, setOwn] = useState<{ name: string; data: GeoJSON.FeatureCollection }>()
  const [problem, setProblem] = useState('')
  const [to, setTo] = useState<{ bounds: Bounds; key: number }>()
  const view = useRef<() => Bounds>(undefined)
  const { area, grid, layers, timber, stands } = ground

  const go = useCallback((bounds: Bounds) => setTo((was) => ({ bounds, key: (was?.key ?? 0) + 1 })), [])
  const ask = useCallback(
    (next: GroundAsk) => {
      setProblem('')
      slope.cancel()
      start(next)
    },
    [start, slope],
  )

  // Opens on the place in the address, else the person's own operating area.
  const idle = ground.status === 'idle'
  useEffect(() => {
    if (!idle) return
    const at = params.get('at')?.split(',').map(Number)
    const name = params.get('area')
    if (name) start({ name, office: params.get('office') ?? undefined })
    else if (at?.length === 2 && at.every(Number.isFinite)) start({ at: at as [number, number] })
    else if (mine?.kind === 'bcts') start({ name: mine.name, office: mine.office })
  }, [idle, params, mine, start])
  const placed = useRef<unknown>(undefined)
  useEffect(() => {
    if (!area || placed.current === area) return
    placed.current = area
    if (area.name !== 'Map view') go(area.bounds)
  }, [area, go])

  // A file of one's own is burned into whichever area is open.
  const ownRead = useMemo(() => {
    if (!grid) return 0
    unburn(grid, OWN_BIT)
    if (own)
      burn(
        grid,
        OWN_BIT,
        own.data.features.flatMap(({ geometry }) => (isShape(geometry) ? [geometry] : [])),
      )
    return own ? layerHa(grid, OWN_BIT) : 0
  }, [grid, own])

  // So are the layers read from an office's own server, asked for once the area is known.
  const bounds = area?.bounds
  useEffect(() => {
    if (bounds && office.length) readOffice({ layers: office, bounds })
  }, [bounds, office, readOffice])
  const officeHa = useMemo(() => {
    if (!grid) return {}
    return Object.fromEntries(
      Array.from({ length: MOST_LAYERS }, (_, i) => {
        const layer = office[i]
        unburn(grid, officeBit(i))
        const read = layer && officeReads[layer.id]
        if (!read || layer.use === 'reference') return ['', 0]
        burn(
          grid,
          officeBit(i),
          read.features.flatMap(({ geometry }) => (isShape(geometry) ? [geometry] : [])),
        )
        return [layer.id, layerHa(grid, officeBit(i))]
      }),
    )
  }, [grid, office, officeReads])

  const mask = useMemo(() => {
    let bits = own && shown.own ? 1 << OWN_BIT : 0
    office.forEach((l, i) => {
      if (l.use !== 'reference' && shown[l.id] !== false) bits |= 1 << officeBit(i)
    })
    LAYERS.forEach((l, bit) => {
      if (takesGround(l) && shown[l.id]) bits |= 1 << bit
    })
    return bits
  }, [shown, own, office])
  // Every layer that arrives, and the files and servers above, change the grid in place.
  const open = useMemo(() => grid && openCells(grid, mask), [grid, mask, layers, ownRead, officeHa]) // eslint-disable-line react-hooks/exhaustive-deps
  const slopeClasses = slope.state.status === 'done' ? slope.state.classes : undefined
  const by = useMemo(
    () =>
      colour === 'timber' && timber
        ? { of: timber, classes: TIMBER }
        : colour === 'slope' && slopeClasses
          ? { of: slopeClasses, classes: SLOPE }
          : undefined,
    [colour, timber, slopeClasses],
  )
  const placedAs = useMemo(() => grid && frame(grid), [grid])
  const picture = useMemo(() => (placedAs && open ? drawn(placedAs, open, by) : undefined), [placedAs, open, by])
  /** Keeps what is closed on the map the block is drawn on. */
  const carryOver = () => {
    if (!area || !placedAs || !open || !grid) return
    carry({
      name: area.name,
      picture: closedPicture(placedAs, open, grid.inside, timber),
      corners: placedAs.corners,
      streams: { type: 'FeatureCollection', features: layers.streams?.features ?? [] } as GeoJSON.FeatureCollection,
    })
  }
  const openHa = grid && open ? hectaresOf(grid, open) : 0
  /** What stays open outside First Nations woodland licences, said while they are not taken out. */
  const freeHa = useMemo(
    () => (grid ? hectaresOf(grid, openCells(grid, mask | (1 << LAYERS.findIndex((l) => l.id === WOODLAND)))) : 0),
    [grid, mask, layers, ownRead, officeHa], // eslint-disable-line react-hooks/exhaustive-deps
  )
  const mix = useMemo(
    () => (grid && open && by ? classHa(grid, open, by.of, by.classes.length) : undefined),
    [grid, open, by],
  )
  const done = ground.status === 'done'
  // Older conifer first: the largest open ground is often what grew back after the last harvest.
  const list = useMemo(
    () =>
      done && grid && open
        ? pieces(grid, open, timber && { of: timber, count: TIMBER.length }, stands?.of).sort(
            (a, b) => (b.classes?.[1] ?? 0) - (a.classes?.[1] ?? 0),
          )
        : [],
    [done, grid, open, timber, stands],
  )
  /** What grows on all of the open ground, then on each area listed. */
  const all = useMemo(
    () =>
      grid && open && stands ? growing(stands.list, standHa(grid, open, stands.of), ground.timberPart) : undefined,
    [grid, open, stands, ground.timberPart],
  )
  const [listed, setListed] = useState(LISTED)
  const grows = useMemo(
    () => list.slice(0, listed).map((p) => p.stands && stands && growing(stands.list, p.stands, ground.timberPart)),
    [list, listed, stands, ground.timberPart],
  )
  const [pick, setPick] = useState<Piece>()
  const picked = pick && list.includes(pick) ? pick : undefined
  const chosenEdge = useMemo(() => picked?.outline(), [picked])
  const areaHa = useMemo(() => (grid ? hectaresOf(grid, grid.inside) : 0), [grid])

  const failed = LAYERS.filter((l) => layers[l.id]?.status === 'failed')
  const part = LAYERS.filter((l) => layers[l.id]?.status === 'part')
  const missing = [
    ...[...failed, ...part].filter((l) => takesGround(l) && shown[l.id]).map((l) => l.label),
    ...office
      .filter((l) => l.use !== 'reference' && ['failed', 'part'].includes(officeReads[l.id]?.status))
      .map((l) => l.name),
  ]
  const covered = useMemo(
    () =>
      Object.fromEntries(
        LAYERS.flatMap((l, bit) => (grid && takesGround(l) && layers[l.id] ? [[l.id, layerHa(grid, bit)]] : [])),
      ),
    [grid, layers],
  )
  const word = (id: string) => {
    const read = layers[id]
    if (!read) return ground.status === 'reading' ? 'reading…' : undefined
    if (read.status === 'part') return 'part read'
    if (!read.features.length) return 'none mapped'
    if (covered[id] === undefined) return formatNumber(read.features.length)
    return covered[id] < 0.05 ? 'none inside' : ha(covered[id])
  }
  const groups = GROUPS.map(({ id, label }) => ({
    id,
    title: label,
    items: [
      ...LAYERS.filter((l) => l.group === id).map(
        (l): LayerListItem => ({
          id: l.id,
          label: l.label,
          help: l.about,
          status: word(l.id),
          unavailable: layers[l.id]?.status === 'failed' ? 'could not be read' : undefined,
          swatch: <Swatch color={l.color} line={l.kind === 'line'} />,
        }),
      ),
      ...(id === 'out' && own
        ? [{ id: 'own', label: own.name, status: grid && ha(ownRead), swatch: <Swatch color={OFFICE_COLOR} /> }]
        : []),
      ...office
        .filter((l) => l.use === id)
        .map((l): LayerListItem => {
          const read = officeReads[l.id]
          return {
            id: l.id,
            label: l.name,
            help: read?.failed ?? `From ${new URL(l.url).host}.`,
            unavailable: read?.status === 'failed' ? 'could not be read' : undefined,
            status: !read
              ? 'reading…'
              : read.status === 'part'
                ? 'part read'
                : !read.features.length
                  ? 'none here'
                  : l.use === 'reference'
                    ? formatNumber(read.features.length)
                    : ha(officeHa[l.id] ?? 0),
            swatch: <Swatch color={OFFICE_COLOR} />,
          }
        }),
    ],
  }))

  const options = (areas ?? [])
    .filter((a) => a.kind === 'bcts')
    .map((a) => ({ id: areaId(a), label: areaLabel(a), detail: a.office, ask: { name: a.name, office: a.office } }))
  const chosen =
    area && area.name !== 'Map view' ? areaId({ kind: 'bcts', name: area.name, office: area.office }) : null

  const useView = () => {
    const box = view.current?.()
    const next = box && viewArea(box)
    if (!next) return setProblem('Zoom in first. This view is too wide to read stand by stand.')
    setParams({}, { replace: true, state })
    ask({ area: next })
  }

  return (
    <MapSectionLayout
      desktopSidebarWidth={380}
      mobileInitialSheetState="half"
      mobileSnapTo="half"
      mobileSnapKey={area?.name ?? 'none'}
      showMobilePeek
      mobilePeekTitle="Find ground to log"
      mobilePeekSubtitle={grid ? `${ha(openHa)} open` : 'Choose an operating area'}
      sidebar={
        <MapSidebarShell
          title="Find ground to log"
          subtitle={area ? (area.name === 'Map view' ? 'The map view' : `BCTS ${area.name} operating area`) : undefined}
          icon={MapPinned}
          density="compact"
          back={<ForestryBackLink />}
          className={MAP_SIDEBAR_CLASS}
        >
          <SidebarSection>
            <div className="flex items-end gap-2">
              <div className="min-w-0 flex-1">
                <SearchableSelectField
                  label="Operating area"
                  allLabel={listing ? 'Reading the areas…' : 'Choose an area'}
                  value={chosen}
                  options={options}
                  disabled={!areas}
                  onValueChange={(id) => {
                    const next = options.find((o) => o.id === id)?.ask
                    if (!next) return
                    setParams(
                      { area: next.name, ...(next.office ? { office: next.office } : {}) },
                      { replace: true, state },
                    )
                    ask(next)
                  }}
                />
              </div>
              <Button variant="outline" size="field" onClick={useView}>
                Use map view
              </Button>
            </div>
            {unlisted && !listing && (
              <p role="alert" className="mt-2 text-xs text-destructive">
                Could not read the list of areas.{' '}
                <button type="button" className="underline" onClick={retry}>
                  Try again
                </button>
              </p>
            )}
            {(problem || ground.failed) && (
              <InlineAlert tone="warning" className="mt-2">
                {problem || ground.failed}
              </InlineAlert>
            )}
          </SidebarSection>
          {grid && (
            <>
              <TabBar
                label="Open ground sections"
                variant="underline"
                idPrefix="ground"
                className="px-3"
                value={tab}
                options={[
                  { value: 'ground', label: 'Open ground' },
                  { value: 'layers', label: 'Layers' },
                ]}
                onChange={setTab}
              />
              <div role="tabpanel" id={'ground-panel-' + tab} aria-labelledby={'ground-tab-' + tab}>
                {tab === 'ground' ? (
                  <>
                    <SidebarSection>
                      <p className="flex items-baseline gap-1.5" data-open-ground>
                        <strong className="text-2xl font-semibold tabular-nums">{ha(openHa)}</strong>
                        <span className="text-sm text-muted-foreground">open of {ha(areaHa)}</span>
                        <InfoTip label="How open ground is counted">
                          <span className="block">
                            Open ground is under none of the ticked rows in Taken out and Stay out if you can, counted
                            in {grid.cell} m squares.
                          </span>
                          <span className="mt-1.5 block">
                            Not in it: stream reserves, archaeology sites and the yearly old growth report. Archaeology
                            is not public. Add your own file for any of them under Layers.
                          </span>
                        </InfoTip>
                      </p>
                      {all && openHa >= 0.5 && (
                        <p className="flex items-center gap-1.5 text-sm" data-open-volume>
                          {all.volume === null
                            ? 'No volume in the inventory'
                            : `About ${m3(all.volume)} in stands ${COUNTED_FROM_YEARS} years or older`}
                          <InfoTip label="About the volume">
                            <span className="block">{all.definition}.</span>
                            {notCounted(all) && <span className="mt-1.5 block">Not counted: {notCounted(all)}.</span>}
                            {all.partial.map((text) => (
                              <span key={text} className="mt-1.5 block">
                                {text}
                              </span>
                            ))}
                            <span className="mt-1.5 block">
                              An inventory figure for comparing ground, not a cruise. A block’s own volume counts only
                              live trees, of any age, so it can differ.
                            </span>
                          </InfoTip>
                        </p>
                      )}
                      {ground.timberPart && (
                        <InlineAlert tone="warning" className="mt-2">
                          Part of the forest inventory was not read, so the volumes are too low.
                        </InlineAlert>
                      )}
                      {ground.status === 'reading' && (
                        <InlineAlert loading className="mt-2">
                          Reading the layers, {Object.keys(layers).length} of {LAYERS.length}. This number will drop.
                        </InlineAlert>
                      )}
                      {covered[WOODLAND] > areaHa * 0.05 && !shown[WOODLAND] && (
                        <InlineAlert tone="warning" className="mt-2">
                          {freeHa < 0.5
                            ? 'All of this is inside a First Nations woodland licence.'
                            : `Only ${ha(freeHa)} of this is outside a First Nations woodland licence.`}{' '}
                          Normally only its holder can harvest inside it.
                          <Button
                            size="sm"
                            variant="outline"
                            className="mt-2 flex"
                            onClick={() => setShown((was) => ({ ...was, [WOODLAND]: true }))}
                          >
                            Take that ground out
                          </Button>
                        </InlineAlert>
                      )}
                      {covered[WOODLAND] > areaHa * 0.05 && shown[WOODLAND] && (
                        <p className="mt-2 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                          {ha(covered[WOODLAND])} inside a First Nations woodland licence is taken out.
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => setShown((was) => ({ ...was, [WOODLAND]: false }))}
                          >
                            Put it back
                          </Button>
                        </p>
                      )}
                      {missing.length > 0 && (
                        <InlineAlert tone="warning" className="mt-2">
                          {missing.join(', ')} could not be read in full, so some of this ground may not be open.
                        </InlineAlert>
                      )}
                      <SegmentedControl
                        className="mt-3"
                        label="Colour the open ground by"
                        value={colour}
                        options={[
                          { value: 'open', label: 'Open ground' },
                          { value: 'timber', label: 'Timber' },
                          { value: 'slope', label: 'Slope' },
                        ]}
                        onChange={(next) => {
                          setColour(next)
                          if (next === 'slope' && area && slope.state.status !== 'done') slope.start({ grid, area })
                        }}
                      />
                      {colour === 'timber' && !timber && (
                        <p className="mt-2 text-xs text-muted-foreground" role="status">
                          {ground.timberFailed ? 'The forest inventory could not be read.' : 'Reading the inventory…'}
                        </p>
                      )}
                      {colour === 'slope' && !slopeClasses && (
                        <p className="mt-2 text-xs text-muted-foreground" role="status">
                          {slope.state.status === 'failed' ? slope.state.failed : 'Reading the slope…'}
                        </p>
                      )}
                      {by && mix && (
                        <div className="mt-3 space-y-1 text-xs" data-ground-mix>
                          {by.classes.map(
                            ({ label, color }, i) =>
                              mix[i] >= 0.5 && (
                                <LegendItem
                                  key={label}
                                  color={color}
                                  swatchShape="square"
                                  label={label}
                                  value={ha(mix[i])}
                                />
                              ),
                          )}
                          {colour === 'timber' && all && <p className="pt-1">Leading species: {speciesText(all, 4)}</p>}
                          <p className="pt-1 text-2xs text-muted-foreground">
                            {colour === 'timber'
                              ? `From the forest inventory’s leading species and age.${ground.timberPart ? ' Part of the area was not read.' : ''}`
                              : 'From terrain about 20 m across. Narrow gullies do not show at this scale.'}
                          </p>
                        </div>
                      )}
                    </SidebarSection>
                    {done && (
                      <SidebarSection
                        title={
                          <>
                            {timber ? 'Where the older conifer is' : 'Largest open areas'}
                            <InfoTip label="How the areas are split">
                              Ground joined only by a strip narrower than {NECK_M} m is listed as separate areas. Areas
                              under {LEAST_PIECE_HA} ha are left out of the list. Older conifer is {OLDER_YEARS} years
                              or more in the forest inventory.
                            </InfoTip>
                          </>
                        }
                      >
                        <div className="-mx-3">
                          {list.slice(0, listed).map((p, i) => (
                            <div key={i} className="border-b">
                              <div className="relative">
                                <ResultRow
                                  title={
                                    p.classes ? (
                                      <>
                                        {ha(p.classes[1])}
                                        <span className="font-normal text-muted-foreground">
                                          {' '}
                                          of {ha(p.hectares)} open
                                        </span>
                                      </>
                                    ) : (
                                      ha(p.hectares)
                                    )
                                  }
                                  subtitle={summary(grows[i])}
                                  className={cn(p === picked && 'pr-32')}
                                  selected={p === picked}
                                  onClick={() => {
                                    setPick(p)
                                    go(p.bounds)
                                    if (p !== picked) road.start({ grid, piece: p })
                                  }}
                                />
                                {p === picked && (
                                  <Button
                                    size="sm"
                                    aria-label="Draw a block here"
                                    className="absolute right-3 top-1/2 -translate-y-1/2"
                                    onClick={() => {
                                      carryOver()
                                      navigate('/dev/forestry/cutblock-editor', {
                                        state: { lookAt: boxOf(view.current?.() ?? p.bounds) },
                                      })
                                    }}
                                  >
                                    <Pencil /> Draw here
                                  </Button>
                                )}
                              </div>
                              {p === picked && <About grows={grows[i]} road={road.state} />}
                            </div>
                          ))}
                        </div>
                        {list.length > listed && (
                          <Button
                            size="sm"
                            variant="outline"
                            className="mt-2"
                            onClick={() => setListed((n) => n + LISTED)}
                          >
                            Show more · {listed} of {list.length}
                          </Button>
                        )}
                        {!list.length && (
                          <p className="text-xs text-muted-foreground">
                            No open area here is {LEAST_PIECE_HA} ha or more.
                          </p>
                        )}
                      </SidebarSection>
                    )}
                  </>
                ) : (
                  <>
                    <p className="px-3 pt-3 text-sm" role="status">
                      <strong className="tabular-nums">{ha(openHa)}</strong>{' '}
                      <span className="text-muted-foreground">open of {ha(areaHa)}</span>
                    </p>
                    <LayerList
                      subject="the map"
                      groups={groups}
                      visibility={{ ...Object.fromEntries(office.map((l) => [l.id, true])), ...shown }}
                      onChange={(id, on) => setShown((was) => ({ ...was, [id]: on }))}
                      onReset={() => setShown({ ...USUAL, own: true })}
                    />
                    <SidebarSection title="Your own layers" icon={Layers}>
                      <div className="mb-2 flex">
                        <OfficeLayersButton />
                      </div>
                      <FileDropField
                        label="Ground to keep out"
                        accept={GEO_FILE_ACCEPT}
                        filesLabel="Add a file"
                        onFiles={async (files) => {
                          try {
                            const { collections, failures } = await readGeoFiles(files.map((f) => f.file))
                            const areasIn = collections.flatMap(({ collection }) =>
                              collection.features.filter((f) => isShape(f.geometry)),
                            )
                            if (!areasIn.length) throw Error(failures[0] ?? 'That file has no areas in it.')
                            setOwn({
                              name: collections[0].name,
                              data: { type: 'FeatureCollection', features: areasIn },
                            })
                            setProblem('')
                          } catch (e) {
                            setProblem(e instanceof Error ? e.message : 'That file could not be read.')
                          }
                        }}
                      />
                      <p className="mt-2 text-xs text-muted-foreground">
                        A file is kept out of the open ground until you leave the page. Use either for archaeology, old
                        growth report areas or anything else you hold. It stays in this browser.
                      </p>
                    </SidebarSection>
                  </>
                )}
              </div>
            </>
          )}
        </MapSidebarShell>
      }
    >
      <GroundMap
        layers={LAYERS}
        reads={layers}
        shown={shown}
        frame={placedAs}
        picture={picture}
        outline={area?.shapes}
        blocks={blocks}
        chosen={chosenEdge}
        road={picked && road.state.status === 'done' ? road.state.road?.line : undefined}
        own={own?.data}
        office={office}
        officeReads={officeReads}
        to={to}
        onView={(read) => (view.current = read)}
      />
    </MapSectionLayout>
  )
}

/** A listed area in a few words: how much wood, and which species leads on most of it. */
function summary(g: Growing | undefined) {
  if (!g) return undefined
  const [first, second] = g.species
  const total = g.species.reduce((sum, s) => sum + s.hectares, 0)
  const made = !first
    ? undefined
    : first.hectares >= total / 2 || !second
      ? 'mostly ' + first.name
      : `${first.name} and ${second.name}`
  // Over the ground that has a figure, so it is not read against the older conifer's hectares above it.
  const perHa = g.volume !== null && `${formatNumber(Math.round(g.volume / g.volumeHa))} m³/ha`
  return [g.volume !== null && m3(g.volume), perHa, made].filter(Boolean).join(' · ')
}

/** The leading species with the most ground, and what the others add up to. */
function speciesText({ species }: Growing, most: number) {
  const rest = species.slice(most).reduce((sum, s) => sum + s.hectares, 0)
  return [
    ...species.slice(0, most).map((s) => `${s.name} ${ha(s.hectares)}`),
    ...(rest >= 0.5 ? [`others ${ha(rest)}`] : []),
  ].join(', ')
}

/** The rest of what is known about the chosen area. */
function About({ grows, road }: { grows?: Growing; road: RoadRead }) {
  const rows = [
    ...(grows
      ? [
          [
            'Volume',
            grows.volume === null
              ? 'None on record'
              : `${m3(grows.volume)}, ${formatNumber(Math.round(grows.volume / grows.volumeHa))} m³/ha over ${ha(grows.volumeHa)}`,
          ],
          ...(notCounted(grows) ? [['Not counted', notCounted(grows)]] : []),
          ['Species', speciesText(grows, 3) || 'None on record'],
          ['Site index', grows.siteIndex === null ? 'None on record' : `${grows.siteIndex.toFixed(0)} m at 50 years`],
        ]
      : []),
    ['Nearest road', roadText(road)],
  ]
  return (
    <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 px-3 py-2 text-xs" data-open-piece>
      {rows.map(([label, value]) => (
        <div key={label} className="contents">
          <dt className="text-muted-foreground">{label}</dt>
          <dd>{value}</dd>
        </div>
      ))}
    </dl>
  )
}

function Swatch({ color, line }: { color: string; line?: boolean }) {
  return (
    <span
      className={line ? 'h-0.5 w-5 rounded-full' : 'size-3 rounded-sm border'}
      style={line ? { background: color } : { background: color + '99', borderColor: color }}
    />
  )
}
