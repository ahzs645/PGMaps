import {
  ArrowLeftRight,
  Magnet,
  Pencil,
  Plane,
  Redo2,
  Repeat,
  Route as RouteIcon,
  Square,
  Trash2,
  Undo2,
} from 'lucide-react'
import { formatDuration } from '@pgmaps/geo-toolkit/calculations/travel-time'
import { Button } from '@/components/ui/button'
import { InlineAlert, SidebarSection } from '@/components/ui/map-panels'
import { StatGroup } from '@/components/ui/stat-group'
import { StyledSelect } from '@/components/ui/styled-select'
import type { RouteProblem } from '@/lib/routeTools/edit'
import type { ElevationBackend } from '@/lib/routeTools/elevation'
import { ROUTE_ACTIVITIES, routeTravelTime, type RouteActivity } from '@/lib/routeTools/profile'
import { STRAIGHT_LEG_LABEL } from '@/lib/routeTools/snapping'
import { WEB_ELEVATION_BACKENDS } from '@/lib/routeTools/web/samplers'
import { cn } from '@/lib/utils'
import { RouteProfileChart } from './RouteProfileChart'
import type { RouteCursor, RouteProfileRead } from './useRouteProfile'

const metres = (value: number) =>
  value >= 1000 ? `${(value / 1000).toFixed(value >= 10000 ? 1 : 2)} km` : `${Math.round(value)} m`
const height = (value: number) => (Number.isFinite(value) ? `${Math.round(value)} m` : '—')

export interface RouteToolsPanelProps {
  name: string
  /** The route's length on the map, shown before its heights arrive. */
  lengthMetres: number
  read: RouteProfileRead
  activity: RouteActivity
  onActivity: (activity: RouteActivity) => void
  backend: Exclude<ElevationBackend, 'grid'>
  onBackend: (backend: Exclude<ElevationBackend, 'grid'>) => void
  cursor: RouteCursor
  color: string
  editing: boolean
  onToggleEditing: () => void
  extending: boolean
  onToggleExtending: () => void
  canUndo: boolean
  canRedo: boolean
  onUndo: () => void
  onRedo: () => void
  onReverse: () => void
  outAndBack: boolean
  onToggleOutAndBack: () => void
  snap: boolean
  onToggleSnap: () => void
  /** What snapping reaches right now, said plainly ("12 forest road sections and 2 plan routes"). */
  snapReach: string
  /** Metres of the route along mapped lines and straight, when snapping has lines to compare. */
  coverage: { onMetres: number; offMetres: number } | null
  selectedVertex: number | null
  onDeleteVertex: () => void
  problems: readonly RouteProblem[]
  flying: boolean
  onFly: () => void
}

/**
 * A plan route's elevation profile, distance, gain, loss and travel time, its vertex editor and its
 * fly-along. Every number comes from `src/lib/routeTools` (`docs/route-tools.md`); the chart is the
 * shared `TrailProfile`, whose scrub moves only the map's cursor.
 */
export function RouteToolsPanel(props: RouteToolsPanelProps) {
  const { read, activity, cursor } = props
  const { profile } = read
  // The chart needs two known heights (`evenElevations`).
  const charted = profile != null && profile.elevations.length - profile.missing >= 2
  const time = profile ? routeTravelTime(profile, activity) : null
  const activityInfo = ROUTE_ACTIVITIES.find((a) => a.id === activity)
  return (
    <SidebarSection title={`Route tools${props.name ? `: ${props.name}` : ''}`} className="route-tools">
      <div className="space-y-3" data-testid="route-tools">
        <StatGroup
          variant="tiles"
          size="sm"
          columns={4}
          aria-label="The route"
          items={[
            { label: 'Distance', value: metres(props.lengthMetres) },
            {
              label: 'Gain',
              value: profile ? `${Math.round(profile.gainMetres)} m` : '—',
              loading: !profile && read.loading,
            },
            {
              label: 'Loss',
              value: profile ? `${Math.round(profile.lossMetres)} m` : '—',
              loading: !profile && read.loading,
            },
            {
              label: 'Time',
              value: time ? formatDuration(time.hours) : '—',
              compact: true,
              loading: !profile && read.loading,
            },
          ]}
        />
        {charted ? (
          <div className={cn(read.loading && 'opacity-60')} data-testid="route-profile">
            <RouteProfileChart profile={profile} color={props.color} onScrub={cursor.set} />
            <p className="mt-1 text-2xs leading-4 text-muted-foreground">
              {height(profile.minMetres)} to {height(profile.maxMetres)}
              {profile.steepestGrade > 0 && ` · steepest stretch ${Math.round(profile.steepestGrade * 100)} %`}
              {profile.missing > 0 && ` · ${profile.missing} points without a height`}
            </p>
          </div>
        ) : read.error ? (
          <InlineAlert tone="warning">{read.error}</InlineAlert>
        ) : (
          <p className="text-2xs text-muted-foreground">{read.loading ? 'Reading heights along the route…' : ''}</p>
        )}
        <div className="grid grid-cols-2 gap-2">
          <StyledSelect
            value={activity}
            aria-label="Travel by"
            onChange={(event) => props.onActivity(event.target.value as RouteActivity)}
          >
            {ROUTE_ACTIVITIES.map((option) => (
              <option key={option.id} value={option.id}>
                {option.label}
              </option>
            ))}
          </StyledSelect>
          <StyledSelect
            value={props.backend}
            aria-label="Elevation source"
            onChange={(event) => props.onBackend(event.target.value as Exclude<ElevationBackend, 'grid'>)}
          >
            {WEB_ELEVATION_BACKENDS.map((option) => (
              <option key={option.id} value={option.id}>
                {option.label}
              </option>
            ))}
          </StyledSelect>
        </div>
        <p className="text-2xs leading-4 text-muted-foreground">
          Munter time: {activityInfo?.description}. No breaks, route finding or conditions. Gain and loss count changes
          over {profile?.hysteresisMetres ?? 3} m.{' '}
          {profile &&
            (profile.creditUrl ? (
              <a className="underline underline-offset-2" href={profile.creditUrl} target="_blank" rel="noreferrer">
                {profile.credit}
              </a>
            ) : (
              profile.credit
            ))}
        </p>

        <div className="flex flex-wrap gap-1.5" role="toolbar" aria-label="Edit the route">
          <Button
            type="button"
            size="xs"
            variant={props.editing ? 'default' : 'outline'}
            onClick={props.onToggleEditing}
          >
            <Pencil aria-hidden="true" />
            {props.editing ? 'Done' : 'Edit points'}
          </Button>
          <Button
            type="button"
            size="icon-xs"
            variant="outline"
            disabled={!props.canUndo}
            onClick={props.onUndo}
            aria-label="Undo"
          >
            <Undo2 aria-hidden="true" />
          </Button>
          <Button
            type="button"
            size="icon-xs"
            variant="outline"
            disabled={!props.canRedo}
            onClick={props.onRedo}
            aria-label="Redo"
          >
            <Redo2 aria-hidden="true" />
          </Button>
          <Button type="button" size="xs" variant="outline" onClick={props.onReverse}>
            <ArrowLeftRight aria-hidden="true" />
            Reverse
          </Button>
          <Button
            type="button"
            size="xs"
            variant={props.outAndBack ? 'default' : 'outline'}
            aria-pressed={props.outAndBack}
            onClick={props.onToggleOutAndBack}
          >
            <Repeat aria-hidden="true" />
            Out and back
          </Button>
          <Button type="button" size="xs" variant={props.flying ? 'default' : 'outline'} onClick={props.onFly}>
            {props.flying ? <Square aria-hidden="true" /> : <Plane aria-hidden="true" />}
            {props.flying ? 'Stop' : 'Fly along'}
          </Button>
        </div>

        {props.editing && (
          <div className="space-y-2 rounded-md border border-border p-2">
            <p className="text-2xs leading-4 text-muted-foreground">
              Drag a point to move it. Click the line to add a point. Click a point, then Delete, to remove it. Extend
              adds clicks after the last point. The bar on the map holds the editing buttons.
              {props.outAndBack && ' The way back follows the way out.'}
            </p>
            <p className="text-2xs leading-4 text-muted-foreground">
              {props.snap ? `Snaps to ${props.snapReach}.` : 'Snapping is off: points go where you click.'} A stretch
              off those lines is straight and marked {STRAIGHT_LEG_LABEL.toLowerCase()}. Routes are never drawn across
              open ground by terrain.
            </p>
          </div>
        )}

        {props.coverage && props.coverage.offMetres > 0 && (
          <p className="text-2xs leading-4 text-muted-foreground" data-testid="route-coverage">
            {metres(props.coverage.onMetres)} along mapped lines · {metres(props.coverage.offMetres)} straight (
            {STRAIGHT_LEG_LABEL.toLowerCase()}, dashed on the map)
          </p>
        )}
        {props.problems.map((problem) => (
          <InlineAlert key={problem.message} tone="warning">
            {problem.message}
          </InlineAlert>
        ))}
      </div>
    </SidebarSection>
  )
}

export type RouteEditBarProps = Pick<
  RouteToolsPanelProps,
  | 'canUndo'
  | 'canRedo'
  | 'onUndo'
  | 'onRedo'
  | 'extending'
  | 'onToggleExtending'
  | 'snap'
  | 'onToggleSnap'
  | 'snapReach'
  | 'selectedVertex'
  | 'onDeleteVertex'
  | 'onToggleEditing'
>

/**
 * The editing buttons, floating over the map while a route is edited, so they stay in reach on a
 * phone, where a touch on the map lowers the sheet. It sits above the sheet's visible part.
 */
export function RouteEditBar(props: RouteEditBarProps) {
  return (
    <div
      role="toolbar"
      aria-label="Route editing"
      data-testid="route-edit-bar"
      className="absolute inset-x-2 z-20 mx-auto flex w-fit max-w-full flex-wrap items-center justify-center gap-1 rounded-md border border-border bg-card/95 px-1.5 py-1 shadow-lg backdrop-blur"
      style={{ bottom: 'calc(var(--map-mobile-sheet-visible-height, 0px) + 1rem)' }}
    >
      <Button
        type="button"
        size="icon-xs"
        variant="ghost"
        disabled={!props.canUndo}
        onClick={props.onUndo}
        aria-label="Undo"
      >
        <Undo2 aria-hidden="true" />
      </Button>
      <Button
        type="button"
        size="icon-xs"
        variant="ghost"
        disabled={!props.canRedo}
        onClick={props.onRedo}
        aria-label="Redo"
      >
        <Redo2 aria-hidden="true" />
      </Button>
      <Button
        type="button"
        size="icon-xs"
        variant="ghost"
        disabled={props.selectedVertex == null}
        onClick={props.onDeleteVertex}
        aria-label="Delete point"
        title="Delete the chosen point"
      >
        <Trash2 aria-hidden="true" />
      </Button>
      <Button
        type="button"
        size="xs"
        variant={props.extending ? 'default' : 'ghost'}
        aria-pressed={props.extending}
        onClick={props.onToggleExtending}
      >
        <RouteIcon aria-hidden="true" />
        Extend
      </Button>
      <Button
        type="button"
        size="xs"
        variant={props.snap ? 'default' : 'ghost'}
        aria-pressed={props.snap}
        title={props.snap ? `Snaps to ${props.snapReach}` : 'Snapping is off'}
        onClick={props.onToggleSnap}
      >
        <Magnet aria-hidden="true" />
        Snap
      </Button>
      <Button type="button" size="xs" variant="outline" onClick={props.onToggleEditing}>
        Done
      </Button>
    </div>
  )
}
