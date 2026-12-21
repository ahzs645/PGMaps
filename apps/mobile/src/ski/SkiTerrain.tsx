import { memo, useEffect, useMemo, useState } from 'react'
import { FieldGroup, ListItem, Picker, Switch, Text } from '@expo/ui'
import { GeoJSONSource, ImageSource, Layer } from '@maplibre/maplibre-react-native'
import { File, Paths } from 'expo-file-system'
import { randomUUID } from 'expo-crypto'
import { terrainAnalysisLegend } from '@pgmaps/geo-toolkit/terrain/analysis'
import { ASPECT_SECTORS, terrainKindUses, type MapOptions } from '@/lib/mapOptions/mapOptions'
import {
  skiTerrainFilter,
  SKI_TERRAIN_KINDS,
  skiTerrainLabels,
  showsHillBand,
} from '@/pages/dev-ski-hills/terrainOptions'
import { WINTER } from '@/pages/dev-ski-hills/winterStyle'
import { skiDestinations, type SkiId } from '@/pages/dev-ski-hills/skiDestinations'
import { useLiveAction } from '../components/useLiveAction'
import { useMinuteClock } from '../weather/useForecast'
import type { useSkiPlanner } from './SkiPlanner'
import { hillContours, contourLayers, SKI_CONTOURS } from './contours'
import { analysisPng, hillOptions, skiGrid } from './terrain'

type Planner = ReturnType<typeof useSkiPlanner>
type Grid = ReturnType<typeof skiGrid>
type Image = { grid: Grid; url: string; key: string }
type Place = { lng: number; lat: number }

/** The native image source accepts a local file URL. Keep the latest image while
 * hidden, release temporary files on replacement, hill switch and close. */
function useImage(grid: Grid | undefined, key: string | null, draw: (grid: Grid) => Uint8Array) {
  const [image, setImage] = useState<Image>()
  const [failure, fail] = useState<string>()
  const [attempt, retry] = useState(0)
  // A hidden analysis can be reused on this hill, but must not pin the
  // previous hill's elevation array after a switch.
  if (image && image.grid !== grid) setImage(undefined)
  const current = image?.grid === grid ? image : undefined
  const ready = !!current && current.key === key
  useEffect(() => {
    if (!grid || key === null || ready) return
    const timer = setTimeout(() => {
      try {
        const bytes = draw(grid)
        const file = new File(Paths.cache, 'ski-' + randomUUID() + '.png')
        file.write(bytes)
        setImage({ grid, url: file.uri, key })
        fail(undefined)
      } catch {
        fail(key)
      }
    }, 80)
    return () => clearTimeout(timer)
  }, [grid, key, ready, draw, attempt])
  useEffect(
    () => () => {
      if (current) {
        const file = new File(current.url)
        try {
          if (file.exists) file.delete()
        } catch {
          // This URL lives only in the temporary cache. Cleanup can race OS eviction.
        }
      }
    },
    [current],
  )
  return {
    image: current,
    visible: ready,
    error: key !== null && key === failure,
    retry: () => {
      fail(undefined)
      retry(attempt + 1)
    },
  }
}

function useContours(grid: Grid | undefined, enabled: boolean) {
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
  const layers = useMemo(() => contourLayers(visible), [visible])
  return { lines, visible, layers, error: enabled && settled && !lines, retry: () => setResult(undefined) }
}

export function useHillOptions(id: SkiId) {
  const [settings, set] = useState<Partial<Record<SkiId, MapOptions>>>({})
  const options = useMemo(() => settings[id] ?? hillOptions(id), [id, settings])
  return {
    options,
    change: (patch: Partial<MapOptions>) => set((prev) => ({ ...prev, [id]: { ...(prev[id] ?? options), ...patch } })),
  }
}

export function useSkiTerrain(
  planner: Planner,
  settings: ReturnType<typeof useHillOptions>,
  place: Place,
  satellite: boolean,
) {
  const { options } = settings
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
  const id = planner.pack.id
  const hill = planner.winter?.hill
  if (loaded && loaded.id !== id) setLoaded(undefined)
  const grid = loaded?.id === id ? loaded.grid : undefined
  const requested = !!kind || contours
  useEffect(() => {
    if (!requested || !hill || grid) return
    const timer = setTimeout(() => setLoaded({ id, grid: skiGrid(hill) }), 0)
    return () => clearTimeout(timer)
  }, [id, hill, grid, requested])
  const contour = useContours(grid, contours)
  const filter = skiTerrainFilter(options)
  const key = kind && JSON.stringify([kind, filter, shadeMinutes, instant])
  const paint = useLiveAction((g: Grid) => analysisPng(g, options, place, new Date(instant)))
  const analysis = useImage(grid, key, paint)
  const error =
    (kind || contours) && planner.failed ? planner : contour.error ? contour : analysis.error ? analysis : undefined
  const waiting = !error && ((contours && !contour.visible) || (!!kind && !analysis.visible))
  const entries = [
    ...(contour.visible ? [{ label: 'Elevation contours · metres', color: WINTER.contour }] : []),
    ...(kind && analysis.visible ? terrainAnalysisLegend(kind, { filter }) : []),
  ]
  return { ...settings, analysis, contour, entries, grid, error, waiting, id: planner.pack.id }
}
type State = ReturnType<typeof useSkiTerrain>

// The native source serializes GeoJSON on render. Keep unrelated UI updates
// from re-serializing the entire hill.
const ContourSource = memo(function ContourSource({ lines, layers }: Pick<State['contour'], 'lines' | 'layers'>) {
  if (!lines) return null
  return (
    <GeoJSONSource id={SKI_CONTOURS} data={lines}>
      {layers.map((layer) => (
        <Layer key={layer.id} {...layer} beforeId="ski-road" />
      ))}
    </GeoJSONSource>
  )
})

export function SkiTerrainLayers({ state }: { state: State }) {
  const { contour, analysis, options } = state
  return (
    <>
      {analysis.image && (
        <ImageSource id="ski-analysis" url={analysis.image.url} coordinates={analysis.image.grid.coordinates}>
          <Layer
            id="ski-analysis-fill"
            type="raster"
            beforeId="ski-boundary"
            layout={{ visibility: analysis.visible ? 'visible' : 'none' }}
            paint={{
              'raster-opacity': options.terrainOpacity,
              'raster-resampling': 'nearest',
              'raster-fade-duration': 0,
            }}
          />
        </ImageSource>
      )}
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

const slopes = Array.from({ length: 19 }, (_, i) => i * 5)
const times = Array.from({ length: 24 }, (_, i) => i * 60)
export function SkiTerrainControls({ state, satellite }: { state: State; satellite: boolean }) {
  const { options: o, change, id, grid, error, waiting } = state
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
        selectedValue={kind ?? 'off'}
        onValueChange={(value: string) =>
          change({ terrainAnalysis: SKI_TERRAIN_KINDS.find((k) => k === value) ?? null })
        }
      >
        <Picker.Item value="off" label="Terrain overlay · Off" />
        {SKI_TERRAIN_KINDS.map((k) => (
          <Picker.Item key={k} value={k} label={k === 'custom' && kind !== 'custom' ? 'Custom filter' : labels[k]} />
        ))}
      </Picker>
      {kind && (
        <NumericChoice
          label="Opacity"
          suffix="%"
          value={Math.round(o.terrainOpacity * 100)}
          choices={[20, 40, 60, 80, 100]}
          choose={(v) => change({ terrainOpacity: v / 100 })}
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
        <ListItem onPress={() => change({ ...hillOptions(id), contours: o.contours, terrainAnalysis: kind })}>
          Reset terrain filters
        </ListItem>
      )}
      {error && <ListItem onPress={error.retry}>Could not draw terrain. Try again</ListItem>}
      <FieldGroup.SectionFooter>
        <Text>
          {[
            waiting ? 'Preparing terrain…' : '',
            grid && (kind || (!satellite && o.contours))
              ? 'Bundled hill terrain · ' + grid.raster.cellSizeMeters + ' m grid.'
              : '',
            satellite ? 'Contours are available on the winter map.' : '',
            !satellite && o.contours ? 'Zoom in for finer contours. Height labels use the map’s online fonts.' : '',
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
