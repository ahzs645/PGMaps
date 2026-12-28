import { Loader2, Route, Trash2 } from 'lucide-react'

import { Button } from '@/components/ui/button'
import { FORM_INPUT_CLASS, NullableNumberField, StyledSelect } from '@/components/ui/form-field'
import { InfoTip } from '@/components/ui/info-tip'

import { formatKm } from './measureFormat'
import { OptionRow } from './RoadViewOptions'
import {
  clearedWidthOf,
  MAX_ADDED_ROADS,
  MAX_CLEARED_WIDTH_METERS,
  MIN_CLEARED_WIDTH_METERS,
  roadLengthMeters,
  SCENE_ROAD_CLASS_IDS,
  SCENE_ROAD_CLASSES,
  type MappedRoads,
  type SceneRoad,
  type SceneRoadClass,
  type TenureRoad,
  type TenureRoads,
} from './sceneRoads'

const SELECT_CLASS =
  'h-7 w-full min-w-0 rounded-md border border-border bg-background px-1.5 text-2xs text-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring'

/** Candidates listed at once: the read's Forest Service Roads come first, then the longest permits. */
const TENURE_LISTED = 25

export type RoadOptionsRowsProps = {
  /** Keep the drawn stand off the Digital Road Atlas's roads (`scene.clearMappedRoads`). */
  clearMapped: boolean
  onClearMappedChange: (on: boolean) => void
  mapped: MappedRoads | null
  mappedPending: boolean
  /** The reviewer's roads (`scene.addedRoads`). */
  added: ReadonlyArray<SceneRoad>
  onAddedChange: (roads: SceneRoad[]) => void
  onAddTenure: (candidate: TenureRoad) => void
  /** Drawing a road on the plan (`drawMode === 'scene-road'`). */
  drawing: boolean
  onDrawChange: (drawing: boolean) => void
  tenure: TenureRoads | null
  tenurePending: boolean
  onFindTenure: () => void
  onRetry: () => void
}

function mappedStatus({ clearMapped, mapped, mappedPending }: RoadOptionsRowsProps): string | null {
  if (!clearMapped) return null
  if (mappedPending || !mapped) return 'Reading the road atlas round the scene…'
  if (mapped.status === 'error') return `The road atlas could not be read: ${mapped.error}`
  return `${mapped.roads.length.toLocaleString()} mapped road line${mapped.roads.length === 1 ? '' : 's'} kept clear${mapped.truncated ? ' (cut short: the scene is large, so some are missing)' : ''}.`
}

/**
 * The road view's roads in *View options*: whether the drawn stand is kept off the mapped roads, and the roads the
 * reviewer adds (drawn on the plan, or taken from the tenure road sections the read finds), each with its class and
 * right-of-way. A drawing only: none of it is a run input or in `sceneFingerprint` (`sceneRoads.ts`).
 */
export function RoadOptionsRows(props: RoadOptionsRowsProps) {
  const { added, onAddedChange, tenure } = props
  const status = mappedStatus(props)
  const update = (id: string, change: Partial<SceneRoad>) =>
    onAddedChange(
      added.map((road) => {
        if (road.id !== id) return road
        const next = { ...road, ...change }
        if (change.clearedWidthMeters === undefined && 'clearedWidthMeters' in change) delete next.clearedWidthMeters
        return next
      }),
    )
  const addedSources = new Set(
    added.flatMap((road) => (road.source === 'tenure' && road.sourceId ? [road.sourceId] : [])),
  )
  const full = added.length >= MAX_ADDED_ROADS
  return (
    <div className="space-y-2" data-testid="road-view-roads">
      <OptionRow
        label="Mapped roads"
        info={
          <InfoTip label="About mapped roads">
            Keeps the drawn timber off the roads BC&apos;s Digital Road Atlas maps round the scene (highways, local and
            resource roads; not overgrown or decommissioned ones, trails or skid trails), each drawn as a running
            surface with a cleared right-of-way by its class: highway {SCENE_ROAD_CLASSES.highway.clearedMeters} m,
            local {SCENE_ROAD_CLASSES.local.clearedMeters} m, resource {SCENE_ROAD_CLASSES.resource.clearedMeters} m,
            spur {SCENE_ROAD_CLASSES.spur.clearedMeters} m. The widths are a screen, not a survey. Display only: the
            figures never change. Another renderer gets the same clearings but draws no road surface of its own.
          </InfoTip>
        }
      >
        <StyledSelect
          aria-label="Mapped roads"
          className={SELECT_CLASS}
          value={props.clearMapped ? 'on' : 'off'}
          onChange={(event) => props.onClearMappedChange(event.target.value === 'on')}
        >
          <option value="off">Timber over them</option>
          <option value="on">Keep them clear</option>
        </StyledSelect>
      </OptionRow>
      {status && (
        <p className="flex items-center gap-1 text-2xs text-muted-foreground" role="status">
          {props.mappedPending && <Loader2 className="size-3 animate-spin" aria-hidden="true" />}
          <span className="min-w-0">{status}</span>
          {props.mapped?.status === 'error' && (
            <Button type="button" variant="link" size="sm" className="h-auto p-0 text-2xs" onClick={props.onRetry}>
              Try again
            </Button>
          )}
        </p>
      )}

      <OptionRow
        label="Roads you add"
        stacked
        info={
          <InfoTip label="About roads you add">
            A Forest Service Road, a spur or any road the atlas lacks: draw it on the plan map, or take a Forest Service
            Road or road permit section from the province&apos;s tenure records (a record says a road was authorised,
            not that it was built). Each keeps the timber off its cleared width, which starts from its class. Kept with
            the scene; not the road to assess, and never in a figure.
          </InfoTip>
        }
      >
        <div className="space-y-1.5">
          {added.length > 0 && (
            <ul className="divide-y divide-border overflow-hidden rounded-md border border-border text-2xs">
              {added.map((road) => (
                <li key={road.id} className="space-y-1 px-2 py-1">
                  <div className="flex items-center gap-1">
                    <span className="min-w-0 flex-1 truncate" title={road.name}>
                      {road.name}
                    </span>
                    <span className="shrink-0 tabular-nums text-muted-foreground">
                      {formatKm(roadLengthMeters(road), 1)}
                    </span>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-2xs"
                      touchSize="default"
                      className="shrink-0 text-muted-foreground hover:text-destructive"
                      onClick={() => onAddedChange(added.filter((entry) => entry.id !== road.id))}
                      aria-label={`Remove ${road.name}`}
                      title="Put the timber back"
                    >
                      <Trash2 className="size-3" />
                    </Button>
                  </div>
                  <div className="grid grid-cols-[1fr_5.5rem] items-end gap-1.5">
                    <StyledSelect
                      aria-label={`Class of ${road.name}`}
                      className={SELECT_CLASS}
                      value={road.roadClass}
                      onChange={(event) => update(road.id, { roadClass: event.target.value as SceneRoadClass })}
                    >
                      {SCENE_ROAD_CLASS_IDS.map((id) => (
                        <option key={id} value={id}>
                          {SCENE_ROAD_CLASSES[id].label}
                        </option>
                      ))}
                    </StyledSelect>
                    <NullableNumberField
                      label="Cleared width"
                      hideLabel
                      aria-label={`Cleared width of ${road.name}`}
                      placeholder={String(clearedWidthOf({ roadClass: road.roadClass }))}
                      value={road.clearedWidthMeters ?? null}
                      min={MIN_CLEARED_WIDTH_METERS}
                      max={MAX_CLEARED_WIDTH_METERS}
                      step={2}
                      suffix="m"
                      clampOn="change"
                      updateOn="commit"
                      inputClassName={FORM_INPUT_CLASS}
                      unitClassName="text-2xs"
                      onValueChange={(value) => update(road.id, { clearedWidthMeters: value ?? undefined })}
                    />
                  </div>
                </li>
              ))}
            </ul>
          )}
          <div className="grid grid-cols-2 gap-1.5">
            <Button
              type="button"
              variant={props.drawing ? 'default' : 'outline'}
              size="sm"
              className="w-full text-2xs"
              aria-pressed={props.drawing}
              disabled={full && !props.drawing}
              onClick={() => props.onDrawChange(!props.drawing)}
              title="Trace a road on the plan map; the road view keeps the timber off it"
            >
              <Route className="size-3.5" aria-hidden="true" />
              {props.drawing ? 'Drawing on the plan…' : 'Draw a road'}
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="w-full text-2xs"
              disabled={props.tenurePending || !!tenure}
              onClick={props.onFindTenure}
              title="List the Forest Service Roads and road permits the province's tenure records map round the scene"
            >
              {props.tenurePending && <Loader2 className="size-3 animate-spin" aria-hidden="true" />}
              Find FSRs
            </Button>
          </div>
          {tenure?.status === 'error' && (
            <p className="text-2xs text-muted-foreground" role="status">
              The tenure roads could not be read: {tenure.error}{' '}
              <Button type="button" variant="link" size="sm" className="h-auto p-0 text-2xs" onClick={props.onRetry}>
                Try again
              </Button>
            </p>
          )}
          {tenure?.status === 'ready' &&
            (tenure.roads.length === 0 ? (
              <p className="text-2xs text-muted-foreground" role="status">
                No Forest Service Road or road permit section is mapped round the scene.
              </p>
            ) : (
              <ul
                className="max-h-40 divide-y divide-border overflow-y-auto overscroll-contain rounded-md border border-border text-2xs"
                aria-label="Tenure road sections found"
              >
                {tenure.roads.slice(0, TENURE_LISTED).map((candidate) => {
                  const taken = !!candidate.sourceId && addedSources.has(candidate.sourceId)
                  return (
                    <li key={candidate.id} className="flex items-center gap-1 py-0.5 pl-2 pr-0.5">
                      <span className="min-w-0 flex-1 truncate" title={candidate.name}>
                        {candidate.name}
                        {candidate.status && candidate.status !== 'ACTIVE' ? (
                          <span className="text-muted-foreground"> · {candidate.status.toLowerCase()}</span>
                        ) : null}
                      </span>
                      <span className="shrink-0 tabular-nums text-muted-foreground">
                        {formatKm(roadLengthMeters(candidate), 1)}
                      </span>
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        className="shrink-0 px-1.5 text-2xs"
                        disabled={taken || full}
                        onClick={() => props.onAddTenure(candidate)}
                      >
                        {taken ? 'Added' : 'Add'}
                      </Button>
                    </li>
                  )
                })}
              </ul>
            ))}
          {tenure?.status === 'ready' && (tenure.roads.length > TENURE_LISTED || tenure.truncated) && (
            <p className="text-2xs text-muted-foreground">
              {tenure.roads.length > TENURE_LISTED
                ? `The ${TENURE_LISTED} longest of ${tenure.roads.length} sections, Forest Service Roads first.`
                : ''}
              {tenure.truncated ? ' The read was cut short: the scene is large.' : ''}
            </p>
          )}
        </div>
      </OptionRow>
    </div>
  )
}
