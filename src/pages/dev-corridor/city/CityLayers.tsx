import { useMemo, type Dispatch, type SetStateAction } from 'react'
import { Eye, Grid2X2, Layers3, Map, Pin, PinOff, Waypoints, X, MapPin } from 'lucide-react'
import { cssPictureColour } from '@/lib/theme/picture'
import {
  LayerListProvider,
  LayerSwitchGroup,
  LayersHideAllButton,
  setLayersShown,
  type MapLayerSwitch,
} from '@/components/map-layers/LayerTree'
import { Slider } from '@/components/ui/slider'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { Button } from '@/components/ui/button'
import { formatNumber } from '@/lib/format'
import {
  DEPTH_SCALE,
  layerKeys,
  NETWORKS,
  mainInventory,
  undatedMainColour,
  pathLength,
  VIEW_LIMITS,
  YEAR_KEY,
  type Mode,
  type View,
  type CityLayer,
} from './cityModel'
import { zonesKey } from './terrain'
import { areaHa } from './features'
import { placeCategories, placeKeys, placeLayer } from './placeLayers'
import { cellSize, fixtureKinds, fixtureStyle } from './fixtures'
import { PermitKey, type PermitMarkers } from './PermitLayer'
import { COMPLETION_COLOUR } from './state/permitSites'
import { CONNECTIONS } from './connections'
import { connectionKeys } from './connections/kinds'
import type { ConnectionRows } from './connections/useConnections'
import type { CityData } from './sceneData'

export type ChangeView = Dispatch<SetStateAction<View>>
const modes = [
  { value: 'lens', label: 'Lens', title: 'Look underground within a circle' },
  { value: 'overview', label: 'Overview', title: 'Show every visible network across the city' },
  { value: 'surface', label: 'Surface', title: 'View streets and buildings above ground' },
] as const

const context = [
  ['buildings', 'Buildings', '#74c6ed', 'City footprints with height where available'],
  ['roads', 'Streets & trails', '#7c9aad', 'Street, trail and railway sections'],
  ['parks', 'Parks', '#3ea37a', 'Park boundaries'],
  ['rivers', 'River area', '#297a9f', 'Mapped water bodies'],
  ['trees', 'Public trees', '#83de9e', 'City park tree inventory'],
  ['lights', 'Street lights', '#ffd483', 'Mapped lamp locations brighten after sunset'],
  ['shadows', 'Building shadows', '#324258', 'Illustrative roof projections while the sun is up'],
  ['zones', 'Zoning', '#bf97db', 'Zoning bylaw districts'],
  ['flood', 'Floodplain', '#7fafff', 'City floodplain mapping. This is not a forecast.'],
] as const

function layerAt(node: EventTarget | null) {
  const key = node instanceof Element ? node.closest<HTMLElement>('[data-base-layer]')?.dataset.baseLayer : null
  return layerKeys.find((k) => k === key) ?? null
}

export function Key({ items }: { items: readonly { label: string; colour: string; light?: string }[] }) {
  return (
    <ul className="city-key">
      {items.map((item) => (
        <li key={item.label}>
          <i
            style={{
              background: item.light ? `light-dark(${item.light}, ${item.colour})` : cssPictureColour(item.colour),
            }}
          />
          {item.label}
        </li>
      ))}
    </ul>
  )
}

/** Phones have neither the desktop layer sidebar nor room for a floating key on the lens. */
export function CompactNetworkKey({ data, view }: { data: CityData; view: View }) {
  const summary = useMemo(() => mainInventory(data.mains), [data.mains])
  const visible = summary.filter(
    ({ kind, first, undated }) => view.shown[kind] && (view.installed === null || first <= view.installed || undated),
  )
  if (view.mode === 'surface' || !visible.length) return null
  return (
    <div className="city-network-key city-compact-key">
      <small>Utilities · not to scale</small>
      {visible.map(({ kind, first }) => (
        <span
          key={kind}
          className={'is-' + kind}
          style={{
            color: cssPictureColour(
              view.installed === null || first <= view.installed ? NETWORKS[kind].colour : undatedMainColour,
            ),
          }}
        >
          {NETWORKS[kind].key}
        </span>
      ))}
      {view.installed !== null && visible.some(({ undated }) => undated) && (
        <span style={{ color: cssPictureColour(undatedMainColour) }}>No year</span>
      )}
    </div>
  )
}

export function CityLayers({
  data,
  report,
  connections,
  visitAddress,
  view,
  change,
  togglePin,
  focus,
  close,
}: {
  data: CityData
  report: PermitMarkers
  connections: ConnectionRows
  visitAddress: (index: number) => void
  view: View
  change: ChangeView
  togglePin: () => void
  /** Told the row under the pointer, so the scene fades everything else. */
  focus: (layer: CityLayer | null) => void
  close: () => void
}) {
  const totals = useMemo(() => mainInventory(data.mains), [data.mains])
  const riverArea = useMemo(() => data.rivers.reduce((sum, rings) => sum + areaHa(rings), 0), [data.rivers])
  const set = (key: CityLayer) => (on: boolean) => change((v) => ({ ...v, shown: { ...v.shown, [key]: on } }))
  const hazard = useMemo(
    () => ({
      area: data.flood.reduce((sum, f) => sum + areaHa(f.rings), 0),
      labels: data.flood.reduce((sum, f) => sum + f.labels, 0),
      water: data.flood.reduce((sum, f) => sum + f.riverHa, 0),
    }),
    [data.flood],
  )
  const underground: MapLayerSwitch[] = totals.map(({ kind: key, first, kilometres }) => {
    const { dash, label } = NETWORKS[key]
    const vertical =
      key === 'sanitary'
        ? 'Sewers with a recorded depth are drawn ' + DEPTH_SCALE + ' times deeper than they lie.'
        : 'The vertical offset is illustrative.'
    const colour = view.installed === null || first <= view.installed ? NETWORKS[key].colour : undatedMainColour
    return {
      key,
      name: label,
      status: kilometres(view.installed).toFixed(1) + ' km',
      visible: view.shown[key],
      description:
        view.installed === null
          ? 'Length within the scene. ' + vertical
          : 'Length through ' + view.installed + ', including undated sections. ' + vertical,
      unavailable: view.mode === 'surface' ? 'Switch to Lens or Overview to inspect mains' : undefined,
      swatch: (
        <svg width="19" height="7" aria-hidden="true">
          <path
            d="M0,3.5H20"
            style={{ stroke: cssPictureColour(colour) }}
            strokeWidth="2"
            strokeDasharray={dash > 0 ? dash / 3 + ' 2' : undefined}
          />
        </svg>
      ),
      onVisibleChange: set(key),
    }
  })
  for (const key of connectionKeys) {
    const { label, description, colour } = CONNECTIONS[key]
    const { loading, error, kilometres } = connections[key]
    underground.push({
      key,
      name: label,
      // Asking its service is a choice of its own, never part of Show all.
      alone: true,
      description,
      visible: view.shown[key],
      unavailable: view.mode === 'surface' ? 'Switch to Lens or Overview to inspect the lines' : undefined,
      status: !view.shown[key]
        ? undefined
        : loading
          ? 'Loading'
          : error
            ? 'Unavailable'
            : kilometres !== undefined
              ? kilometres.toFixed(1) + ' km'
              : undefined,
      swatch: <span className="city-swatch" style={{ background: cssPictureColour(colour) }} />,
      onVisibleChange: set(key),
    })
  }
  const lost = connectionKeys.filter((key) => view.shown[key] && connections[key].error && !connections[key].loading)
  const surface: MapLayerSwitch[] = context.map(([key, name, colour, description]) => ({
    key,
    name,
    description,
    visible: view.shown[key],
    status:
      key === 'shadows'
        ? undefined
        : key === 'rivers'
          ? riverArea.toFixed(1) + ' ha'
          : key === 'flood'
            ? hazard.area.toFixed(1) + ' ha'
            : key === 'buildings' && data.archive && view.split !== null
              ? formatNumber(data.archive.length) + ' / ' + formatNumber(data.buildings.length)
              : formatNumber(data[key].length),
    unavailable: key === 'shadows' && view.split !== null ? 'Building shadows pause during comparison' : undefined,
    swatch: <span className="city-swatch" style={{ background: cssPictureColour(colour) }} />,
    onVisibleChange: set(key),
  }))
  const permitLayer = view.completed !== null ? 'completions' : 'permits'
  if (view.completed !== null)
    surface.push({
      key: 'completions',
      name: 'Completed permits',
      alone: true,
      description: 'Matches in this scene for completed new-building permits through ' + view.completed + '.',
      visible: view.shown.completions,
      onVisibleChange: set('completions'),
      status: view.shown.completions ? report.count + ' files' : undefined,
      swatch: <span className="city-swatch" style={{ background: cssPictureColour(COMPLETION_COLOUR) }} />,
    })
  else
    surface.push({
      key: 'permits',
      name: 'Issued permits',
      alone: true,
      description: 'Fetch the last 90 days and match unique civic labels in this scene.',
      visible: view.shown.permits,
      onVisibleChange: set('permits'),
      status: !view.shown.permits
        ? undefined
        : report.loading
          ? 'Checking'
          : report.error
            ? 'Unavailable'
            : report.count + ' files',
      swatch: <span className="city-swatch" style={{ background: '#fff' }} />,
    })
  const locations = useMemo(
    () =>
      placeKeys
        .map((key) => ({
          key,
          ...placeCategories[key],
          count: data.places.filter((p) => placeLayer(p) === key).length,
        }))
        .filter((p) => p.count > 0),
    [data],
  )
  const places: MapLayerSwitch[] = locations.map(({ key, label, colour, description, count }) => ({
    key,
    name: label,
    description,
    status: formatNumber(count),
    visible: view.shown[key],
    swatch: <span className="city-swatch" style={{ background: cssPictureColour(colour) }} />,
    onVisibleChange: set(key),
  }))
  if (data.bikeways?.length)
    places.push({
      key: 'bikeways',
      name: 'Cycling network',
      description: 'Bike lanes, shoulders, shared lanes and connections',
      status: (data.bikeways.reduce((sum, line) => sum + pathLength(line.path), 0) / 1000).toFixed(1) + ' km',
      visible: view.shown.bikeways,
      swatch: <span className="city-swatch" style={{ background: '#7dfdb2' }} />,
      onVisibleChange: set('bikeways'),
    })
  const inventory = data.fixtures
  const fixtures: MapLayerSwitch[] = fixtureKinds.map((key) => {
    const { label, colour, description } = fixtureStyle[key]
    const layer = inventory?.layers[key]
    return {
      key,
      name: label,
      description,
      status: layer ? formatNumber(layer.cells.length) + ' cells' : 'Unavailable',
      visible: !!layer && view.shown[key],
      unavailable: layer ? undefined : 'The street fixture grid could not be loaded.',
      swatch: <span className="city-swatch" style={{ background: cssPictureColour(colour) }} />,
      onVisibleChange: set(key),
    }
  })
  const all = [...underground, ...surface, ...places, ...fixtures]
  const mode = (m: Mode) => change((v) => ({ ...v, mode: m }))
  return (
    <>
      <header className="city-panel-title">
        <Layers3 size={15} />
        <h2>Layers</h2>
        <LayersHideAllButton
          shown={all.some((l) => !l.unavailable && l.visible)}
          hideTitle="Hide all layers"
          showTitle="Show all layers"
          onToggle={(next) => setLayersShown(all, next)}
        />
        <Button variant="ghost" size="icon-xs" touchSize="sm" onClick={close} aria-label="Close layers">
          <X size={16} />
        </Button>
      </header>
      <div className="city-layer-options">
        <SegmentedControl
          value={view.mode}
          label="City view"
          options={modes}
          onChange={mode}
          size="sm"
          variant="solid"
        />
        {view.mode === 'lens' && (
          <div className="city-lens">
            <output aria-label="Lens radius in metres">{view.radius} m</output>
            <Slider
              min={VIEW_LIMITS.minRadius}
              max={VIEW_LIMITS.maxRadius}
              step={20}
              aria-label="Lens radius"
              formatValue={(r) => r + ' m'}
              value={[view.radius]}
              onValueChange={([r]) => change((v) => ({ ...v, radius: r }))}
            />
            <Button
              size="icon-xs"
              touchSize="sm"
              variant="ghost"
              aria-label={view.locked ? 'Release lens' : 'Pin lens'}
              aria-keyshortcuts="P"
              title={view.locked ? 'Release lens (P)' : 'Pin lens here (P)'}
              aria-pressed={!!view.locked}
              onClick={togglePin}
            >
              {view.locked ? <PinOff size={14} /> : <Pin size={14} />}
            </Button>
          </div>
        )}
        {view.mode === 'lens' && (
          <p className="city-lens-help">
            {view.locked ? (
              'Pinned · release to move the lens'
            ) : (
              <>
                <span>Move to explore · Shift-click to pin</span>
                <span>Tap the map to place the lens</span>
              </>
            )}
          </p>
        )}
      </div>
      <LayerListProvider value={all}>
        <ul
          className="city-tree"
          onPointerOver={(e) => focus(layerAt(e.target))}
          onPointerLeave={() => focus(null)}
          onFocus={(e) => focus(e.target.matches(':focus-visible') ? layerAt(e.target) : null)}
          onBlur={() => focus(null)}
        >
          {view.mode !== 'surface' && (
            <LayerSwitchGroup name="Underground" icon={<Waypoints size={14} />} layers={underground} />
          )}
          <LayerSwitchGroup name="Surface layers" icon={<Map size={14} />} layers={surface} />
          <LayerSwitchGroup name="Places & travel" icon={<MapPin size={14} />} layers={places} defaultOpen={false} />
          <LayerSwitchGroup
            name={`Street fixtures · ${cellSize} m cells`}
            icon={<Grid2X2 size={14} />}
            layers={fixtures}
            defaultOpen={false}
          />
        </ul>
      </LayerListProvider>
      {inventory && fixtures.some((row) => row.visible) && (
        <div className="city-layer-key">
          City inventory · {inventory.checked}
          <p>
            Each dot represents a {cellSize} m square. Bands show shared cells. Exact positions and visibility at street
            level are unknown.
          </p>
          <Key
            items={fixtureKinds
              .filter((key) => view.shown[key])
              .map((key) => ({
                label: fixtureStyle[key].label + ' · ' + formatNumber(inventory.layers[key].records) + ' records',
                colour: fixtureStyle[key].colour,
              }))}
          />
        </div>
      )}
      {view.shown.bikeways && (
        <p className="city-layer-key">
          Cycling · solid lanes, dashed shared lanes, dotted connectors and muted shoulders. Mapped lengths can overlap.
        </p>
      )}
      {view.shown[permitLayer] && <PermitKey report={report} data={data} go={visitAddress} />}
      {view.colourYears && view.shown.buildings && (
        <div className="city-layer-key">
          Parcel year
          <Key items={YEAR_KEY} />
        </div>
      )}
      {view.shown.zones && (
        <div className="city-layer-key">
          Zoning
          <Key items={zonesKey} />
        </div>
      )}
      {view.shown.flood && (
        <p className="city-layer-key">
          2025 OCP · {formatNumber(hazard.labels)} current building labels inside. Includes {hazard.water.toFixed(1)} ha
          of mapped water{view.shown.rivers ? ' (hatched)' : ''}. Planning context only.
        </p>
      )}
      {view.mode !== 'surface' && view.shown.gas && (
        <p className="city-layer-key">
          Gas · FortisBC segments permitted by the BC Energy Regulator. Local gas lines are not published. Contains
          information licensed under the Open Government Licence – British Columbia.
        </p>
      )}
      {view.mode !== 'surface' && lost.length > 0 && (
        <p className="city-layer-key" role="alert">
          {lost.map((key) => CONNECTIONS[key].label).join(' and ')} could not be read.{' '}
          <Button size="xs" variant="outline" onClick={() => lost.forEach((key) => connections[key].retry())}>
            Try again
          </Button>
        </p>
      )}
      {view.mode !== 'surface' && (
        <div className="city-footnote">
          <Eye size={13} />
          Sewers at recorded depth × {DEPTH_SCALE}, other depths schematic. Contact BC 1 Call before digging.
        </div>
      )}
    </>
  )
}
