import { useState } from 'react'
import { ChevronDown, ChevronUp, RotateCcw, Satellite, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { InfoTip } from '@/components/ui/info-tip'
import { InlineAlert, MapGradientLegendItem } from '@/components/ui/map-panels'
import { RoadSelect } from '../Controls'
import {
  SENTINEL_FIRST_YEAR,
  SENTINEL_HIGH_SUN_DEG,
  SENTINEL_RECENT_DAYS,
  SENTINEL_MIN_ZOOM,
} from '@/lib/sentinel2/limits'
import { NDVI_STOPS, SENTINEL_INDICES, type SentinelIndex } from './indices'
import { Sentinel2AreaSeries, type AreaDrawing } from './Sentinel2AreaSeries'
import {
  isChangeMode,
  isLowSun,
  modeIndex,
  type RatedScene,
  type Sentinel2State,
  type SentinelMode,
  type SentinelSun,
} from './useSentinel2'

const percent = (share: number) => `${Math.round(share * 100)}%`
const km = (value: number) => value.toFixed(value < 10 ? 1 : 0)
const gradient = (stops: typeof NDVI_STOPS) => {
  const [low, high] = [stops[0][0], stops[stops.length - 1][0]]
  return stops.map(([value, [r, g, b]]) => `rgb(${r} ${g} ${b}) ${((value - low) / (high - low)) * 100}%`)
}

function sceneValues(scene: RatedScene) {
  const cloud = scene.cloudPercent === null ? 'cloud ?' : `cloud ${Math.round(scene.cloudPercent)}%`
  const clear =
    scene.rating === undefined
      ? 'rating…'
      : scene.rating === null
        ? 'unread'
        : `clear ${percent(scene.rating.clear)}${scene.rating.coverage < 0.995 ? ` · covers ${percent(scene.rating.coverage)}` : ''}`
  const sun =
    scene.sunElevation === null ? null : `sun ${Math.round(scene.sunElevation)}°${isLowSun(scene) ? ' low' : ''}`
  return sun ? `${sun} · ${cloud} · ${clear}` : `${cloud} · ${clear}`
}

const SUN_OPTIONS: { value: SentinelSun; label: string }[] = [
  { value: 'high', label: `Sun ${SENTINEL_HIGH_SUN_DEG}° or more (truer colour)` },
  { value: 'any', label: 'Any sun height' },
]

const sceneOption = (scene: RatedScene) => ({ value: scene.id, label: `${scene.date} · ${sceneValues(scene)}` })

const INDEX_IDS = Object.keys(SENTINEL_INDICES) as SentinelIndex[]
const MODE_OPTIONS: { value: SentinelMode; label: string }[] = [
  { value: 'true-colour', label: 'True colour' },
  ...INDEX_IDS.map((id) => ({ value: id, label: SENTINEL_INDICES[id].label })),
  ...INDEX_IDS.map((id) => ({ value: `${id}-change` as SentinelMode, label: SENTINEL_INDICES[id].changeLabel })),
]

/**
 * The Sentinel-2 layer's card on the plan: the scene list, display mode and, for a change view, the
 * two scenes and the interval a clearing appeared in. Values here; explanations behind the InfoTips.
 */
export function Sentinel2Panel({
  state,
  paused,
  onClose,
  drawing,
}: {
  state: Sentinel2State
  paused: boolean
  onClose: () => void
  /** The plan's area sketch, for the area series. */
  drawing: AreaDrawing
}) {
  const [folded, setFolded] = useState(false)
  const thisYear = new Date().getFullYear()
  const years = Array.from({ length: thisYear - SENTINEL_FIRST_YEAR + 1 }, (_, i) => thisYear - i)
  const pickable = state.pickable
  const index = modeIndex(state.mode)
  const spec = index ? SENTINEL_INDICES[index] : null
  const comparing = isChangeMode(state.mode)
  // The lowest sun among the scenes on the map, rounded, when it is under the high-sun limit.
  const shownIds = comparing ? [state.pair.before, state.pair.after] : [state.sceneId]
  const lowSunShown = [...state.scenes, ...pickable]
    .filter((scene) => shownIds.includes(scene.id) && isLowSun(scene))
    .map((scene) => Math.round(scene.sunElevation!))
    .sort((x, y) => x - y)[0]
  return (
    <section
      className={`${state.area || drawing.active ? 'w-80' : 'w-64'} max-w-full overflow-y-auto overscroll-none rounded-md border bg-background/95 p-2 text-xs shadow-sm`}
      style={{ maxHeight: 'inherit' }}
      aria-label="Sentinel-2 imagery"
      data-testid="road-sentinel2-panel"
      data-map-export-ignore
    >
      <div className="flex items-center gap-1">
        <Satellite className="size-3.5 shrink-0" aria-hidden="true" />
        <h3 className="min-w-0 flex-1 truncate font-semibold">Sentinel-2</h3>
        <InfoTip label="About Sentinel-2 imagery" bubbleClassName="max-w-72">
          Copernicus Sentinel-2 level-2A scenes from Element 84&apos;s Earth Search, read from the AWS archive. Pixels
          are 10 m, so a 4–6 m road shows only where its cleared corridor is wide enough. The imagery is evidence for
          review: it is never a constraint, never feeds a route search and is not proof of a road. &ldquo;Clear&rdquo;
          is the share of the area read (the view with a margin round it, stated below the list) whose scene
          classification sees ground (not cloud, shadow or snow). The imagery follows the map as it moves: the last
          picture stays where it belongs until the next one is ready.
        </InfoTip>
        <Button
          size="icon-2xs"
          variant="ghost"
          aria-label={folded ? 'Show Sentinel-2 settings' : 'Fold Sentinel-2 settings'}
          aria-expanded={!folded}
          onClick={() => setFolded(!folded)}
        >
          {folded ? <ChevronDown className="size-3" /> : <ChevronUp className="size-3" />}
        </Button>
        <Button size="icon-2xs" variant="ghost" aria-label="Hide Sentinel-2 imagery" onClick={onClose}>
          <X className="size-3" />
        </Button>
      </div>
      {!folded && (
        <div className="mt-2 space-y-2">
          <div className="grid grid-cols-2 gap-1">
            <RoadSelect
              ariaLabel="Sentinel-2 display"
              value={state.mode}
              onValueChange={(value) => state.setMode(value as SentinelMode)}
              options={MODE_OPTIONS}
            />
            <RoadSelect
              ariaLabel="Sentinel-2 scenes from"
              value={String(state.range)}
              onValueChange={(value) => state.setRange(value === 'recent' ? 'recent' : Number(value))}
              options={[
                { value: 'recent', label: `Last ${SENTINEL_RECENT_DAYS / 365} years` },
                ...years.map((year) => ({ value: String(year), label: `${year} Jun–Sep` })),
              ]}
            />
            <div className="col-span-2 flex items-center gap-1">
              <div className="min-w-0 flex-1">
                <RoadSelect
                  ariaLabel="Sentinel-2 sun height"
                  value={state.sun}
                  onValueChange={(value) => state.setSun(value === 'any' ? 'any' : 'high')}
                  options={SUN_OPTIONS}
                />
              </div>
              <InfoTip label="About the sun height" bubbleClassName="max-w-72">
                With the sun under {SENTINEL_HIGH_SUN_DEG}° (at Prince George, about mid-October to late February),
                slopes facing away from it are lit only by the sky, which is blue, so they read blue in true colour, and
                ESA&apos;s atmospheric correction is at its least reliable. Sun {SENTINEL_HIGH_SUN_DEG}° or more lists
                only higher-sun scenes, reaching back past the winter; any sun height lists every scene, with low-sun
                ones marked.
              </InfoTip>
            </div>
          </div>
          {paused && <InlineAlert>Zoom in to level {SENTINEL_MIN_ZOOM} to load Sentinel-2 for this view.</InlineAlert>}
          {state.failure && (
            <InlineAlert tone="error">
              <span>{state.failure.message}</span>
              {state.failure.retry && (
                <Button size="2xs" variant="outline" className="mt-1 w-full" onClick={state.retry}>
                  <RotateCcw className="size-3" />
                  Retry
                </Button>
              )}
            </InlineAlert>
          )}
          {state.searching && <InlineAlert loading>Searching scenes…</InlineAlert>}
          {comparing
            ? pickable.length >= 2 && (
                <div className="space-y-1">
                  <div>
                    <span className="text-muted-foreground">Earlier scene</span>
                    <RoadSelect
                      ariaLabel="Earlier Sentinel-2 scene"
                      value={state.pair.before ?? ''}
                      placeholder="Pick a scene"
                      onValueChange={(before) => state.setPair((pair) => ({ ...pair, before }))}
                      options={pickable.map(sceneOption)}
                    />
                  </div>
                  <div>
                    <span className="text-muted-foreground">Later scene</span>
                    <RoadSelect
                      ariaLabel="Later Sentinel-2 scene"
                      value={state.pair.after ?? ''}
                      placeholder="Pick a scene"
                      onValueChange={(after) => state.setPair((pair) => ({ ...pair, after }))}
                      options={pickable.map(sceneOption)}
                    />
                  </div>
                </div>
              )
            : state.scenes.length > 0 && (
                <ul className="max-h-44 space-y-0.5 overflow-y-auto" aria-label="Sentinel-2 scenes">
                  {state.scenes.map((scene) => (
                    <li key={scene.id}>
                      <button
                        type="button"
                        className={`flex w-full items-baseline justify-between gap-2 rounded-md px-1.5 py-1 text-left hover:bg-accent ${state.sceneId === scene.id ? 'bg-accent font-medium text-accent-foreground' : ''}`}
                        aria-pressed={state.sceneId === scene.id}
                        data-scene-id={scene.id}
                        onClick={() => state.setSceneId(scene.id)}
                      >
                        <span className="shrink-0 tabular-nums">{scene.date}</span>
                        <span className="min-w-0 text-right text-2xs text-muted-foreground">{sceneValues(scene)}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
          {lowSunShown && (
            <InlineAlert>
              Low sun ({lowSunShown}°): slopes facing away from the sun are lit only by the sky and read blue, and
              colours and indices there are unreliable. Choose Sun {SENTINEL_HIGH_SUN_DEG}° or more for a truer picture.
            </InlineAlert>
          )}
          {state.imageLoading && <InlineAlert loading>Reading imagery…</InlineAlert>}
          {spec && !comparing && state.image && (
            <div className="flex items-start gap-1">
              <MapGradientLegendItem
                className="flex-1"
                aria-label={`${spec.label} colours`}
                colors={gradient(spec.stops)}
                minLabel={`${spec.label} ≤ ${spec.stops[0][0]}`}
                maxLabel={`${spec.stops[spec.stops.length - 1][0]}+`}
                labelClassName="text-2xs"
              />
              <InfoTip label={`About ${spec.label}`} bubbleClassName="max-w-72">
                {spec.about} Cloud, shadow, snow and no-data pixels are left clear.
              </InfoTip>
            </div>
          )}
          {spec && comparing && state.image && state.change && (
            <>
              <MapGradientLegendItem
                aria-label={`${spec.changeLabel} colours`}
                colors={gradient(spec.changeStops)}
                minLabel="Loss"
                maxLabel="Gain"
                labelClassName="text-2xs"
              />
              <p data-testid="road-sentinel2-change">
                {state.change.changedHa > 0 ? (
                  <>
                    {spec.changed} on {state.change.changedHa.toFixed(1)} ha: {state.change.label} (Sentinel-2)
                  </>
                ) : (
                  <>{spec.unchanged}</>
                )}
                <InfoTip
                  label={`About the ${spec.changeLabel}`}
                  className="ml-1 align-middle"
                  bubbleClassName="max-w-72"
                >
                  {spec.about} A pixel counts when its {spec.label} fell by {spec.drop} or more between the two scenes,
                  where both see clear ground ({percent(state.change.comparedShare)} of the area read). The area read is
                  the view with a margin round it, so it is larger than the map shows. It means the ground changed some
                  time in that interval, not that a road was built or is drivable, and a spur cannot be told apart from
                  its block&apos;s own clearing. A bracket over November–April is marked as a snow gap.
                </InfoTip>
              </p>
            </>
          )}
          <Sentinel2AreaSeries
            area={state.area}
            series={state.series}
            drawing={drawing}
            selectedSceneId={comparing ? state.pair.after : state.sceneId}
            onClear={() => state.setArea(null)}
          />
          {state.image && (
            <p className="text-2xs text-muted-foreground" data-testid="road-sentinel2-area-read">
              Figures cover the area read: {km(state.image.areaKm[0])} × {km(state.image.areaKm[1])} km
            </p>
          )}
          {state.credit && <p className="text-2xs text-muted-foreground">{state.credit}</p>}
        </div>
      )}
    </section>
  )
}
