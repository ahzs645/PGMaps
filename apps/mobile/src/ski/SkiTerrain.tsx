import { memo, useEffect, useMemo, useState } from 'react'
import { FieldGroup, ListItem, Picker, Switch, Text } from '@expo/ui'
import { GeoJSONSource, ImageSource, Layer } from '@maplibre/maplibre-react-native'
import { terrainAnalysisLegend } from '@pgmaps/geo-toolkit/terrain/analysis'
import { ASPECT_SECTORS, terrainKindUses, type MapOptions } from '@/lib/mapOptions/mapOptions'
import {
  skiTerrainFilter,
  SKI_TERRAIN_KINDS,
  skiTerrainLabels,
  showsHillBand,
} from '@/pages/dev-ski-hills/terrainOptions'
import type { WinterPalette } from '@/pages/dev-ski-hills/winterStyle'
import { skiDestinations, type SkiId } from '@/pages/dev-ski-hills/skiDestinations'
import type { ReliefLensState } from '@/features/relief-lens/reliefLensState'
import { useLiveAction } from '../components/useLiveAction'
import { groundNote, startRelief } from '../relief/choices'
import { ReliefControls } from '../relief/ReliefControls'
import { ReliefLayer } from '../relief/ReliefLayer'
import { usePicture } from '../relief/usePicture'
import { useRelief } from '../relief/useRelief'
import { useMinuteClock } from '../weather/useForecast'
import type { useSkiPlanner } from './SkiPlanner'
import { AROUND } from './around'
import { hillContours, contourLayers, SKI_CONTOURS } from './contours'
import { hillDefaults, hillOptions, withHillOptions, type ChooseSki, type SkiChoices } from './choices'
import { analysisPng, skiGrid, skiReliefGrid } from './terrain'

/** Lines on the snow, under the lakes, streams and roads. */
const CONTOURS_BELOW = AROUND + '-water'

type Planner = ReturnType<typeof useSkiPlanner>
type Grid = ReturnType<typeof skiGrid>
type Place = { lng: number; lat: number }

function useContours(grid: Grid | undefined, enabled: boolean, palette: WinterPalette) {
  type Lines = Awaited<ReturnType<typeof hillContours>>
  const [result, setResult] = useState<{ grid: Grid; lines?: Lines }>()
  if (result && result.grid !== grid) setResult(undefined)
  const settled = !!grid && result?.grid === grid
  useEffect(() => {
    if (!grid || !enabled || settled) return
    const stop = new AbortController()
    void hillContours(grid, stop.signal).then(
      (lines) => {
        if (!stop.signal.aborted) setResult({ grid, lines })
      },
      () => {
        if (!stop.signal.aborted) setResult({ grid })
      },
    )
    return () => stop.abort()
  }, [grid, enabled, settled])
  const lines = settled ? result.lines : undefined
  const visible = enabled && !!lines
  const layers = useMemo(() => contourLayers(visible, palette), [visible, palette])
  return { lines, visible, layers, error: enabled && settled && !lines, retry: () => setResult(undefined) }
}

type HillRelief = { on: boolean; state?: ReliefLensState }
const NO_RELIEF: HillRelief = { on: false }

export function useHillOptions(id: SkiId, choices: SkiChoices, choose: ChooseSki) {
  const [reliefs, setReliefs] = useState<Partial<Record<SkiId, HillRelief>>>({})
  const options = useMemo(() => hillOptions(id, choices), [id, choices])
  return {
    options,
    /** The relief picture, in place of a terrain filter. Its settings start with the hill's own grid. */
    relief: reliefs[id] ?? NO_RELIEF,
    changeRelief: (patch: Partial<HillRelief>) =>
      setReliefs((prev) => ({ ...prev, [id]: { ...(prev[id] ?? NO_RELIEF), ...patch } })),
    change: (patch: Partial<MapOptions>) => choose((now) => withHillOptions(now, id, patch)),
  }
}

export function useSkiTerrain(
  planner: Planner,
  settings: ReturnType<typeof useHillOptions>,
  place: Place,
  satellite: boolean,
  palette: WinterPalette,
) {
  const { options, relief } = settings
  const { terrainAnalysis: kind, shadeMinutes } = options
  const contours = options.contours && !satellite
  const now = useMinuteClock(kind === 'shade')
  // Keep a fixed clock choice until the local date changes. Now follows the sun in five-minute steps.
  const instant =
    kind !== 'shade'
      ? 0
      : shadeMinutes === null
        ? Math.floor(now / 300000) * 300000
        : new Date(now).setHours(0, 0, 0, 0)
  const [loaded, setLoaded] = useState<{ id: SkiId; grid: Grid }>()
  const id = planner.hill.id
  const hill = planner.winter?.hill
  if (loaded && loaded.id !== id) setLoaded(undefined)
  const grid = loaded?.id === id ? loaded.grid : undefined
  const requested = !!kind || contours || relief.on
  useEffect(() => {
    if (!requested || !hill || grid) return
    const timer = setTimeout(() => setLoaded({ id, grid: skiGrid(hill) }), 0)
    return () => clearTimeout(timer)
  }, [id, hill, grid, requested])
  const contour = useContours(grid, contours, palette)
  const filter = skiTerrainFilter(options)
  const key = kind && JSON.stringify([kind, filter, shadeMinutes, instant])
  const paint = useLiveAction(async (g: Grid) => ({
    png: analysisPng(g, options, place, new Date(instant)),
    extra: undefined,
  }))
  const analysis = usePicture(grid, key, 'ski', paint)
  const reliefGrid = useMemo(() => (grid && relief.on ? skiReliefGrid(grid) : undefined), [grid, relief.on])
  // The first picture is the clearest one this hill's cells can carry.
  const reliefState = relief.state ?? (reliefGrid && startRelief(reliefGrid.cellSizeMeters))
  const picture = useRelief(reliefGrid, (relief.on && reliefState) || null, 'ski-relief')
  const error =
    requested && planner.failed
      ? planner
      : contour.error
        ? contour
        : analysis.error
          ? analysis
          : picture.error
            ? picture
            : undefined
  const waiting =
    !error && ((contours && !contour.visible) || (!!kind && !analysis.ready) || (relief.on && !picture.ready))
  const entries = [
    ...(contour.visible
      ? [{ label: 'Elevation contours · metres', color: palette.contour, symbol: 'line' as const }]
      : []),
    ...(kind && analysis.ready ? terrainAnalysisLegend(kind, { filter }) : []),
    ...(relief.on ? picture.legend : []),
  ]
  return { ...settings, analysis, picture, reliefState, contour, entries, grid, error, waiting, id: planner.hill.id }
}
type State = ReturnType<typeof useSkiTerrain>

// The native source serializes GeoJSON on render. Keep unrelated UI updates
// from re-serializing the entire hill.
const ContourSource = memo(function ContourSource({ lines, layers }: Pick<State['contour'], 'lines' | 'layers'>) {
  if (!lines) return null
  return (
    <GeoJSONSource id={SKI_CONTOURS} data={lines}>
      {layers.map((layer) => (
        <Layer key={layer.id} {...layer} beforeId={CONTOURS_BELOW} />
      ))}
    </GeoJSONSource>
  )
})

export function SkiTerrainLayers({ state }: { state: State }) {
  const { contour, analysis, picture, options } = state
  return (
    <>
      {analysis.image && (
        <ImageSource id="ski-analysis" url={analysis.image.url} coordinates={analysis.image.subject.coordinates}>
          <Layer
            id="ski-analysis-fill"
            type="raster"
            beforeId="ski-boundary"
            layout={{ visibility: analysis.ready ? 'visible' : 'none' }}
            paint={{
              'raster-opacity': options.terrainOpacity,
              'raster-resampling': 'nearest',
              'raster-fade-duration': 0,
            }}
          />
        </ImageSource>
      )}
      <ReliefLayer name="ski-relief" picture={picture} opacity={options.terrainOpacity} beforeId="ski-boundary" />
      {contour.lines && <ContourSource lines={contour.lines} layers={contour.layers} />}
    </>
  )
}

function NumericChoice({
  label,
  value,
  choices,
  suffix,
  choose,
}: {
  label: string
  value: number
  choices: number[]
  suffix: string
  choose: (value: number) => void
}) {
  return (
    <Picker accessibilityLabel={label} selectedValue={value} onValueChange={choose}>
      {choices.map((n) => (
        <Picker.Item key={n} label={label + ' · ' + n + suffix} value={n} />
      ))}
    </Picker>
  )
}

const RELIEF = 'relief'
/** The terrain overlay's own slope and aspect are the avalanche ones: no second, unlike pair. */
const ALREADY_DRAWN = ['slope', 'aspect'] as const

const slopes = Array.from({ length: 19 }, (_, i) => i * 5)
const times = Array.from({ length: 24 }, (_, i) => i * 60)
export function SkiTerrainControls({ state, satellite }: { state: State; satellite: boolean }) {
  const { options: o, change, relief, changeRelief, reliefState, id, grid, error, waiting } = state
  const kind = o.terrainAnalysis
  const uses = terrainKindUses(kind)
  const labels = skiTerrainLabels(o)
  const band = skiDestinations[id].terrainBand
  const heights = Array.from(
    new Set([...(grid?.heights ?? []), band.minElevation, band.maxElevation, o.minElevation, o.maxElevation]),
  ).sort((a, b) => a - b)
  return (
    <FieldGroup.Section title="Terrain">
      {!satellite && (
        <Switch
          testID="ski-contours"
          label="Contour lines"
          value={o.contours}
          onValueChange={(contours) => change({ contours })}
        />
      )}
      <Picker
        accessibilityLabel="Terrain overlay"
        testID="ski-analysis"
        selectedValue={relief.on ? RELIEF : (kind ?? 'off')}
        onValueChange={(value: string) => {
          change({ terrainAnalysis: SKI_TERRAIN_KINDS.find((k) => k === value) ?? null })
          changeRelief({ on: value === RELIEF })
        }}
      >
        <Picker.Item value="off" label="Terrain overlay · Off" />
        {SKI_TERRAIN_KINDS.map((k) => (
          <Picker.Item key={k} value={k} label={k === 'custom' && kind !== 'custom' ? 'Custom filter' : labels[k]} />
        ))}
        <Picker.Item value={RELIEF} label="Ground relief" />
      </Picker>
      {(kind || relief.on) && (
        <NumericChoice
          label="Opacity"
          suffix="%"
          value={Math.round(o.terrainOpacity * 100)}
          choices={[20, 40, 60, 80, 100]}
          choose={(v) => change({ terrainOpacity: v / 100 })}
        />
      )}
      {relief.on && grid && reliefState && (
        <ReliefControls
          cell={grid.raster.cellSizeMeters}
          lowest={grid.lowest}
          highest={grid.highest}
          state={reliefState}
          change={(next) => changeRelief({ state: next })}
          without={ALREADY_DRAWN}
        />
      )}
      {uses.elevation && (
        <>
          <NumericChoice
            label="Lowest elevation"
            suffix=" m"
            value={o.minElevation}
            choices={heights.filter((v) => v < o.maxElevation)}
            choose={(minElevation) => change({ minElevation })}
          />
          <NumericChoice
            label="Highest elevation"
            suffix=" m"
            value={o.maxElevation}
            choices={heights.filter((v) => v > o.minElevation)}
            choose={(maxElevation) => change({ maxElevation })}
          />
        </>
      )}
      {uses.slope && (
        <>
          <NumericChoice
            label="Minimum slope"
            suffix="°"
            value={o.minSlope}
            choices={slopes.filter((v) => v < o.maxSlope)}
            choose={(minSlope) => change({ minSlope })}
          />
          <NumericChoice
            label="Maximum slope"
            suffix="°"
            value={o.maxSlope}
            choices={slopes.filter((v) => v > o.minSlope)}
            choose={(maxSlope) => change({ maxSlope })}
          />
        </>
      )}
      {uses.aspects && (
        <>
          <ListItem
            onPress={() => change({ aspects: o.aspects.length === ASPECT_SECTORS.length ? [] : [...ASPECT_SECTORS] })}
          >
            {o.aspects.length === ASPECT_SECTORS.length ? 'Clear aspects' : 'Select all aspects'}
          </ListItem>
          {ASPECT_SECTORS.map((s) => (
            <Switch
              key={s}
              label={'Facing ' + s}
              value={o.aspects.includes(s)}
              onValueChange={(on) =>
                change({ aspects: ASPECT_SECTORS.filter((v) => (v === s ? on : o.aspects.includes(v))) })
              }
            />
          ))}
        </>
      )}
      {uses.time && (
        <Picker
          accessibilityLabel="Sun and shade time"
          selectedValue={o.shadeMinutes ?? -1}
          onValueChange={(value: number) => change({ shadeMinutes: value < 0 ? null : value })}
        >
          <Picker.Item value={-1} label="Sun and shade · Now" />
          {times.map((m) => (
            <Picker.Item key={m} label={'Device time · ' + String(m / 60).padStart(2, '0') + ':00'} value={m} />
          ))}
        </Picker>
      )}
      {kind && (
        <ListItem onPress={() => change({ ...hillDefaults(id), contours: o.contours, terrainAnalysis: kind })}>
          Reset terrain filters
        </ListItem>
      )}
      {error && <ListItem onPress={error.retry}>Could not draw terrain. Try again</ListItem>}
      <FieldGroup.SectionFooter>
        <Text>
          {[
            waiting ? 'Preparing terrain…' : '',
            relief.on && grid ? groundNote(grid.raster.cellSizeMeters) : '',
            grid && (kind || relief.on || (!satellite && o.contours))
              ? 'Hill terrain · ' + grid.raster.cellSizeMeters + ' m grid.'
              : '',
            satellite ? 'Contours are available on the winter map.' : '',
            !satellite && o.contours ? 'Zoom in for finer contours and their heights.' : '',
            uses.elevation && showsHillBand(o, band) ? 'Elevation shows ' + band.label + '.' : '',
            uses.aspects && !o.aspects.length ? 'Choose at least one aspect to show the layer.' : '',
            kind === 'slope' ? 'Slopes below 27° are clear.' : '',
            kind === 'shade' ? 'Shadows show the ground alone.' : '',
            'Terrain shading cannot predict avalanches. Check the current forecast and get avalanche training.',
          ]
            .filter(Boolean)
            .join(' ')}
        </Text>
      </FieldGroup.SectionFooter>
    </FieldGroup.Section>
  )
}
