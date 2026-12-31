import { useAtomSet, useAtomValue } from '@effect/atom-react'
import { type ReactNode, useEffect, useMemo, useRef, useState } from 'react'
import { ChevronLeft, Trash2, Upload } from 'lucide-react'
import { PersonInput } from '@/branding/PersonInput'
import { Button } from '@/components/ui/button'
import { InfoTip } from '@/components/ui/info-tip'
import { DisclosureRow } from '@/components/ui/disclosure'
import { crossingSelectionAtom, type InspectCrossing } from './state/crossingContext'
import { shortRoadNames } from './roadNames'
import { InlineAlert } from '@/components/ui/map-panels'
import { VirtualResultList } from '@/components/ui/virtual-result-list'
import { insetBox } from '@/components/ui/inset-box'
import { ToolSubsection } from '@/components/ui/tool-section'
import { cn } from '@/lib/utils'
import { Field, OptionalNumberField, roadFieldClass, RoadSelect } from './Controls'
import { RoadSection } from './SidebarParts'
import { ConstraintPolicyEditor } from './ConstraintPolicyEditor'
import { NaturalChannelPanel } from './NaturalChannelPanel'
import { FieldWidthsPanel } from './FieldWidthsPanel'
import { CrossingContextPanel } from './CrossingContextPanel'
import { formatStationLabel } from './roadStationing'
import { FishAccessPanel } from './FishAccessPanel'
import { streamReadPoint } from './fishAccess'
import { UpstreamHabitatPanel } from './UpstreamHabitatPanel'
import { crossingForCulvert } from './culverts/naturalChannel'
import type { ConstraintPolicy } from './constraints'
import { riparianArea } from './riparian'
import {
  assessmentFingerprint,
  effectiveClass,
  EMPTY_STREAM_ASSESSMENT,
  FISH_LABELS,
  RIPARIAN_CLASSES,
  RIPARIAN_RULES,
  RIPARIAN_WIDTHS,
  STREAM_STATUS_LABELS,
  streamStatus,
  suggestRiparianClass,
  WATERSHED_LABELS,
  WIDTH_BASIS_LABELS,
  type FishDetermination,
  type RiparianClass,
  type StreamAssessment,
  type WatershedDetermination,
  type WidthBasis,
} from './streamClass'
import type { ContextFeature, Coordinate, Crossing } from './types'
import type { RoadWorkspace } from './useRoadWorkspace'
import { ProvincialStreamsPanel, ProvincialStreamSourceView } from './ProvincialStreamsPanel'
import { localDayOf } from '@/lib/localDay'

type Filter = 'all' | 'unassessed' | 'no-fish' | 'no-width' | 'this-road' | 'needs-review'
const FILTERS: Record<Filter, string> = {
  all: 'All streams',
  unassessed: 'Unassessed',
  'no-fish': 'Missing fish determination',
  'no-width': 'Missing width',
  'this-road': 'Crossing the active road',
  'needs-review': 'Assessment needs review',
}

/** Streams and their evidence. A stream row opens its assessment; its profile is one action inside it. */
export function StreamsPanel({
  workspace: w,
  onDraw,
  onImport,
  onInspectCrossing,
  onProfile,
}: {
  workspace: RoadWorkspace
  onDraw: () => void
  onInspectCrossing?: InspectCrossing
  onImport: () => void
  onProfile: (id: string) => void
}) {
  const { project, analysis, analyses } = w
  const streams = useMemo(() => project.context.filter((f) => f.kind === 'stream'), [project.context])
  const [filter, setFilter] = useState<Filter>('all')
  const pick = useAtomValue(crossingSelectionAtom)
  const select = useAtomSet(crossingSelectionAtom)
  const selection = pick?.opened === w.openedCount && pick.roadId === w.alignment.id ? pick : null
  const openId = selection?.featureId
  const [collapsedAt, setCollapsedAt] = useState<typeof selection>()
  const target = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!selection) return
    const frame = requestAnimationFrame(() => target.current?.scrollIntoView({ block: 'start' }))
    return () => cancelAnimationFrame(frame)
  }, [selection])
  const crossings = useMemo(() => {
    const counts = new Map<string, number>()
    for (const [id, result] of analyses)
      if (id !== project.designPlaceholderId)
        for (const crossing of result.crossings)
          if (crossing.kind === 'stream') counts.set(crossing.featureId, (counts.get(crossing.featureId) ?? 0) + 1)
    return counts
  }, [analyses, project.designPlaceholderId])
  const onActiveRoad = useMemo(() => new Set(analysis.crossings.map((c) => c.featureId)), [analysis.crossings])
  const status = (f: ContextFeature) => streamStatus(f.streamAssessment, f.geometry.coordinates)
  const matches = (f: ContextFeature) => {
    const a = f.streamAssessment
    if (filter === 'unassessed') return status(f) === 'unassessed'
    if (filter === 'no-fish') return !a || a.fish === 'unresolved'
    if (filter === 'no-width') return !a || a.channelWidthM === null
    if (filter === 'this-road') return onActiveRoad.has(f.id)
    if (filter === 'needs-review') return status(f) === 'needs-review'
    return true
  }
  const open = streams.find((f) => f.id === openId)
  const sites = useMemo(() => {
    if (!openId) return []
    const names = shortRoadNames(project.alignments.map((a) => a.name))
    return project.alignments.flatMap(({ id }, i) => {
      const road = analyses.get(id)
      if (!road || id === project.designPlaceholderId) return []
      return road.crossings
        .filter((c) => c.featureId === openId)
        .map((crossing) => ({
          crossing,
          roadId: id,
          road: names[i],
          station: formatStationLabel(crossing.chainage, road.stationing),
        }))
    })
  }, [analyses, openId, project.alignments, project.designPlaceholderId])
  const site = sites.find((s) => s.roadId === w.alignment.id && s.crossing.chainage === selection?.chainage)
  const choose = (crossing: Crossing, roadId: string) => {
    if (onInspectCrossing) onInspectCrossing(crossing, roadId, selection?.intent)
    else w.setStation(crossing.chainage)
  }
  const openStream = (featureId: string) => {
    const station = w.stationStore.get()
    const [nearest] = (project.designPlaceholderId ? [] : analysis.crossings)
      .filter((c) => c.featureId === featureId)
      .sort((a, b) => Math.abs(a.chainage - station) - Math.abs(b.chainage - station))
    if (nearest && onInspectCrossing) return onInspectCrossing(nearest, w.alignment.id, 'assess')
    if (nearest) w.setStation(nearest.chainage)
    select({ opened: w.openedCount, roadId: w.alignment.id, featureId, chainage: nearest?.chainage, intent: 'assess' })
  }
  const unassessed = streams.filter((f) => status(f) === 'unassessed').length
  const save = (id: string, patch: Partial<StreamAssessment>) =>
    w.update((x) => ({
      ...x,
      context: x.context.map((f) =>
        f.id === id ? { ...f, streamAssessment: { ...EMPTY_STREAM_ASSESSMENT, ...f.streamAssessment, ...patch } } : f,
      ),
    }))
  const visible = streams.filter(matches)
  const renderStream = (f: ContextFeature) => {
    const riparian = effectiveClass(f.streamAssessment)
    const width = f.streamAssessment?.channelWidthM
    const count = crossings.get(f.id) ?? 0
    return (
      <button
        key={f.id}
        className="block w-full rounded-md border px-2 py-1 text-left text-xs hover:bg-muted"
        data-stream-row={f.id}
        onClick={() => openStream(f.id)}
      >
        <span className="block truncate font-medium">{f.name}</span>
        <span className="block text-2xs leading-4 text-muted-foreground">
          {riparian ?? 'No class'} · {STREAM_STATUS_LABELS[status(f)].toLowerCase()}
          {width != null ? ` · ${width} m` : ''}
          {count ? ` · ${count} road crossing${count === 1 ? '' : 's'}` : ''}
        </span>
      </button>
    )
  }
  return (
    <RoadSection
      title="Streams"
      summary={streams.length ? `${streams.length}${unassessed ? ` · ${unassessed} unassessed` : ''}` : 'None'}
      open={collapsedAt !== selection}
      onOpenChange={(expanded) => setCollapsedAt(expanded ? undefined : selection)}
      help={
        <>
          Record what is known about each stream and the page suggests its B.C. riparian class from{' '}
          {RIPARIAN_RULES.citation}. A suggestion is a planning aid, not a determination. Width, fish status and
          watershed status need their own evidence.
        </>
      }
    >
      <div ref={target} className="space-y-2 scroll-mt-2">
        <ProvincialStreamsPanel workspace={w} inspecting={!!open} />
        {open ? (
          <StreamDetails
            key={open.id}
            compact={selection?.intent !== 'assess'}
            stream={open}
            crossings={crossings.get(open.id) ?? 0}
            fieldWidths={
              <FieldWidthsPanel
                stream={open}
                widths={project.provincialStreamData?.fieldWidths}
                incomplete={
                  project.provincialStreamData?.coverage === 'partial-query' &&
                  (project.provincialStreamData.sourceCounts.fdis === undefined ||
                    project.provincialStreamData.sourceCounts.pscis === undefined)
                }
                recordedWidthM={open.streamAssessment?.channelWidthM ?? null}
                onUse={(width) =>
                  width.widthM !== null &&
                  save(open.id, {
                    channelWidthM: width.widthM,
                    widthBasis: 'source',
                    ...(width.measuredOn ? { widthDate: width.measuredOn } : {}),
                  })
                }
              />
            }
            crossingEvidence={
              <CrossingEvidence
                stream={open}
                readSite={selection?.intent === 'read'}
                sites={sites}
                site={site}
                onChoose={choose}
                recordedWidthM={open.streamAssessment?.channelWidthM ?? null}
                onUseWidth={(channelWidthM) =>
                  save(open.id, { channelWidthM, widthBasis: 'estimate', widthDate: localDayOf() })
                }
              />
            }
            channelReading={
              <NaturalChannelPanel
                stream={open}
                crossings={site ? [site.crossing] : []}
                terrain={w.source}
                terrainMeta={project.terrain}
                recordedWidthM={open.streamAssessment?.channelWidthM ?? null}
                onUse={(channelWidthM) =>
                  save(open.id, { channelWidthM, widthBasis: 'estimate', widthDate: localDayOf() })
                }
                culvertsAt={(crossing) => {
                  for (const [alignmentId, result] of analyses) {
                    if (!result.crossings.includes(crossing)) continue
                    const culverts = project.alignments.find((a) => a.id === alignmentId)?.engineering?.culverts ?? []
                    return culverts.filter((c) => crossingForCulvert(c, result.crossings) === crossing)
                  }
                  return []
                }}
              />
            }
            onBack={() => select(null)}
            onProfile={() => onProfile(open.id)}
            onChange={(patch) => save(open.id, patch)}
            onPolicyChange={(riparianPolicy) =>
              w.update((x) => ({
                ...x,
                context: x.context.map((f) => (f.id === open.id ? { ...f, riparianPolicy } : f)),
              }))
            }
            onRemove={() => {
              select(null)
              w.update((x) => ({ ...x, context: x.context.filter((c) => c.id !== open.id) }))
            }}
          />
        ) : (
          <div className="space-y-2" data-testid="road-streams">
            <div className="grid grid-cols-2 gap-1">
              <Button variant="outline" size="sm" className="text-xs" aria-label="Draw stream" onClick={onDraw}>
                Draw stream
              </Button>
              <Button
                variant="outline"
                size="sm"
                className="text-xs"
                aria-label="Import streams / constraints"
                title="GeoJSON, a zipped shapefile, KML, KMZ or DXF. A file that is not stream data asks what its features are."
                onClick={onImport}
              >
                <Upload className="mr-1 size-3" />
                Import
              </Button>
            </div>
            {streams.length > 3 && (
              <RoadSelect
                ariaLabel="Filter streams"
                className={roadFieldClass}
                value={filter}
                onValueChange={(value) => setFilter(value as Filter)}
              >
                {Object.entries(FILTERS).map(([value, label]) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
              </RoadSelect>
            )}
            {visible.length > 50 ? (
              <VirtualResultList items={visible} getKey={(f) => f.id} estimateSize={52} label="Streams">
                {renderStream}
              </VirtualResultList>
            ) : (
              visible.map(renderStream)
            )}
          </div>
        )}
      </div>
    </RoadSection>
  )
}

type Site = { crossing: Crossing; roadId: string; road: string; station: string }

/** Both reads refer to the same place. Each still waits for its own button. */
function CrossingEvidence({
  stream,
  sites,
  readSite,
  site,
  onChoose,
  recordedWidthM,
  onUseWidth,
}: {
  stream: ContextFeature
  sites: readonly Site[]
  readSite: boolean
  site?: Site
  onChoose: (crossing: Crossing, roadId: string) => void
  recordedWidthM: number | null
  onUseWidth: (widthM: number) => void
}) {
  if (stream.geometry.type !== 'LineString') return null
  const line = stream.geometry.coordinates as Coordinate[]
  // An uncrossed stream uses its middle vertex (a two-vertex line, its segment's middle).
  const point = site?.crossing.coordinate ?? streamReadPoint(line)
  if (!point) return null
  const location = site?.station ?? 'Stream line'
  return (
    <div className={cn(insetBox(), 'space-y-2 text-2xs [overflow-wrap:anywhere]')}>
      {sites.length > 1 || (!site && sites.length > 0) ? (
        <RoadSelect
          ariaLabel="Crossing for stream evidence"
          className={roadFieldClass}
          value={site ? String(sites.indexOf(site)) : ''}
          onValueChange={(value) => {
            const next = sites[Number(value)]
            if (next) onChoose(next.crossing, next.roadId)
          }}
        >
          {!site && (
            <option value="" disabled>
              Choose a road crossing
            </option>
          )}
          {sites.map((s, i) => (
            <option key={i} value={String(i)}>
              {s.road} · {s.station}
            </option>
          ))}
        </RoadSelect>
      ) : site ? (
        <p className="font-medium">
          {site.road} · {site.station}
        </p>
      ) : (
        <p>No road crossing · Using the middle vertex</p>
      )}
      {!site && sites.length > 0 ? (
        <p className="text-warning">Choose a crossing to switch roads or stations.</p>
      ) : (
        <>
          <CrossingContextPanel stream={stream} point={point} station={site?.station} requested={readSite && !!site} />
          <FishAccessPanel
            stream={stream}
            point={point}
            location={location}
            recordedWidthM={recordedWidthM}
            onUseWidth={onUseWidth}
          />
          <UpstreamHabitatPanel stream={stream} point={point} />
        </>
      )}
    </div>
  )
}

function StreamDetails({
  compact,
  stream,
  crossings,
  fieldWidths,
  crossingEvidence,
  channelReading,
  onBack,
  onProfile,
  onChange,
  onPolicyChange,
  onRemove,
}: {
  stream: ContextFeature
  compact: boolean
  crossings: number
  /** Widths crews measured near this stream (`FieldWidthsPanel`). */
  fieldWidths?: ReactNode
  /** On-demand readings for the selected crossing. */
  crossingEvidence: ReactNode
  /** The candidate channel read from the terrain at this stream's crossings (`NaturalChannelPanel`). */
  channelReading?: ReactNode
  onBack: () => void
  onProfile: () => void
  onChange: (patch: Partial<StreamAssessment>) => void
  onPolicyChange: (policy: ConstraintPolicy) => void
  onRemove: () => void
}) {
  const assessment = stream.streamAssessment ?? EMPTY_STREAM_ASSESSMENT
  const suggestion = suggestRiparianClass(assessment)
  const status = streamStatus(stream.streamAssessment, stream.geometry.coordinates)
  // Empty follows the evidence, so the class on offer keeps up with what has been entered.
  const [choice, setChoice] = useState<RiparianClass | ''>('')
  // The review form opens from its button; the assessor, link and notes it holds are saved as typed.
  const [reviewing, setReviewing] = useState(false)
  const decision = choice || assessment.reviewedClass || suggestion.riparianClass || ''
  const shown = effectiveClass(stream.streamAssessment)
  const widths = shown ? RIPARIAN_WIDTHS[shown] : null
  const screening = riparianArea(stream)
  const importedDiffers =
    !!assessment.importedClass && !!shown && assessment.importedClass.replace('-', '') !== shown.replace('-', '')
  return (
    <div className="space-y-2 [container-type:inline-size]" data-testid="road-stream-details">
      <div className="flex items-center gap-1">
        <Button size="icon-2xs" variant="ghost" aria-label="Back to streams" onClick={onBack}>
          <ChevronLeft className="size-4" />
        </Button>
        <p className="min-w-0 flex-1 text-xs font-semibold [overflow-wrap:anywhere]">{stream.name}</p>
        <Button size="xs" variant="outline" onClick={onProfile}>
          View terrain profile
        </Button>
      </div>
      {crossingEvidence}
      <div className={cn(insetBox({ tone: 'muted' }), 'text-2xs')} data-testid="road-stream-suggestion">
        <div className="flex items-center gap-1 text-xs">
          <p className="min-w-0 flex-1">
            <span className="font-semibold">{shown ?? 'No class yet'}</span>
            <span className="text-muted-foreground">
              {' '}
              · {STREAM_STATUS_LABELS[status]}
              {crossings ? ` · ${crossings} road crossing${crossings === 1 ? '' : 's'}` : ''}
            </span>
          </p>
          <InfoTip label="About the riparian class">
            {suggestion.basis.length > 0 && <span className="mb-1 block">{suggestion.basis.join(' · ')}</span>}
            Section 47 sets minimum widths on each side, measured along the slope from the channel bank. The management
            zone extends to the outer edge of a wider active floodplain. Rules current to{' '}
            {RIPARIAN_RULES.consolidatedTo}.
          </InfoTip>
        </div>
        {widths && (
          <p>
            {widths.reserveM} m reserve + {widths.managementM} m management each side
          </p>
        )}
        {suggestion.alternatives && (
          <p>
            {suggestion.alternatives.ifFishOrWatershed} if fish-bearing or in a community watershed, otherwise{' '}
            {suggestion.alternatives.ifNeither}
          </p>
        )}
        {suggestion.outstanding.length > 0 && (
          <ul className="list-disc pl-4 text-muted-foreground marker:text-warning" aria-label="Outstanding checks">
            {suggestion.outstanding.map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
        )}
        {assessment.importedClass && (
          <p className={importedDiffers ? 'text-warning' : 'text-muted-foreground'}>
            Source file says {assessment.importedClass}
            {importedDiffers ? `, the rules give ${shown}` : ''}
          </p>
        )}
      </div>
      {status === 'needs-review' && (
        <InlineAlert tone="warning">
          The evidence or the reach changed after this was reviewed. Confirm the class again.
        </InlineAlert>
      )}
      <DisclosureRow
        key={compact ? 'inspect' : 'assess'}
        title="Stream assessment"
        summary={shown ?? 'Class unresolved'}
        defaultOpen={!compact}
      >
        <div className="grid grid-cols-2 gap-2 [@container(max-width:18rem)]:grid-cols-1">
          <OptionalNumberField
            label="Channel width (m)"
            value={assessment.channelWidthM}
            min={0.01}
            max={10000}
            step={0.1}
            placeholder="not measured"
            hint="Width of the channel between its banks, not the water's width on the day. Record how it was measured."
            onChange={(channelWidthM) => onChange({ channelWidthM })}
          />
          <Field label="Measured from">
            <RoadSelect
              ariaLabel="Measured from"
              className={roadFieldClass}
              value={assessment.widthBasis ?? ''}
              onValueChange={(value) => onChange({ widthBasis: (value || undefined) as WidthBasis | undefined })}
            >
              <option value="">Not recorded</option>
              {Object.entries(WIDTH_BASIS_LABELS).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </RoadSelect>
          </Field>
          <Field
            label="Fish stream"
            hint="Under the regulation a fish stream is a watercourse frequented by listed species with a gradient under 20%, unless an exception applies. A steeper slope alone does not establish fish absence, and no record of fish is not evidence of absence."
          >
            <RoadSelect
              ariaLabel="Fish stream"
              className={roadFieldClass}
              value={assessment.fish}
              onValueChange={(value) => onChange({ fish: value as FishDetermination })}
            >
              {Object.entries(FISH_LABELS).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </RoadSelect>
          </Field>
          <Field label="Community watershed">
            <RoadSelect
              ariaLabel="Community watershed"
              className={roadFieldClass}
              value={assessment.communityWatershed}
              onValueChange={(value) => onChange({ communityWatershed: value as WatershedDetermination })}
            >
              {Object.entries(WATERSHED_LABELS).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </RoadSelect>
          </Field>
          <OptionalNumberField
            label="1 km average width (m)"
            value={assessment.oneKmAverageWidthM ?? null}
            min={0.01}
            max={100000}
            step={1}
            placeholder="not measured"
            hint="The greater of stream or active flood plain width, averaged over 1 km. 100 m or more makes the stream S1-A."
            onChange={(oneKmAverageWidthM) => onChange({ oneKmAverageWidthM })}
          />
          {!reviewing && (
            <Button
              size="sm"
              variant="outline"
              className="self-end whitespace-normal px-1 text-xs"
              onClick={() => setReviewing(true)}
            >
              {assessment.reviewedClass ? 'Review again' : 'Record a review'}
            </Button>
          )}
        </div>
        {assessment.reviewedClass && assessment.assessedOn && (
          <p className="text-2xs text-muted-foreground">
            Reviewed as {assessment.reviewedClass} by {assessment.assessor} on {assessment.assessedOn}
          </p>
        )}
        {reviewing && (
          <div className={cn(insetBox(), 'space-y-2')} role="group" aria-label="Record a review">
            <h4 className="text-xs font-medium">Record a review</h4>
            <div className="grid grid-cols-2 gap-2">
              <Field label="Reviewed class">
                <RoadSelect
                  ariaLabel="Reviewed class"
                  className={roadFieldClass}
                  value={decision}
                  onValueChange={(value) => setChoice(value as RiparianClass | '')}
                >
                  <option value="">Choose</option>
                  {RIPARIAN_CLASSES.map((value) => (
                    <option key={value} value={value}>
                      {value}
                    </option>
                  ))}
                </RoadSelect>
              </Field>
              <Field label="Assessor">
                <PersonInput
                  className={roadFieldClass}
                  maxLength={200}
                  withDesignation
                  value={assessment.assessor ?? ''}
                  onValueChange={(assessor) => onChange({ assessor: assessor || undefined })}
                />
              </Field>
            </div>
            <Field label="Evidence link">
              <input
                className={roadFieldClass}
                type="url"
                maxLength={2000}
                placeholder="https://… field card or assessment"
                value={assessment.evidenceUrl ?? ''}
                onChange={(event) => onChange({ evidenceUrl: event.target.value || undefined })}
              />
            </Field>
            <Field label="Notes">
              <textarea
                className={roadFieldClass}
                rows={2}
                maxLength={2000}
                value={assessment.notes ?? ''}
                onChange={(event) => onChange({ notes: event.target.value || undefined })}
              />
            </Field>
            <div className="flex items-center gap-1">
              <Button
                size="sm"
                className="min-w-0 flex-1"
                disabled={!decision || !assessment.assessor?.trim()}
                onClick={() => {
                  onChange({
                    reviewedClass: decision as RiparianClass,
                    reviewedFingerprint: assessmentFingerprint(assessment, stream.geometry.coordinates),
                    reviewedRules: `${RIPARIAN_RULES.id}@${RIPARIAN_RULES.consolidatedTo}`,
                    assessedOn: localDayOf(),
                  })
                  setReviewing(false)
                }}
              >
                Record review
              </Button>
              {assessment.reviewedClass && (
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() =>
                    onChange({
                      reviewedClass: undefined,
                      reviewedFingerprint: undefined,
                      reviewedRules: undefined,
                      assessedOn: undefined,
                    })
                  }
                >
                  Clear
                </Button>
              )}
              <Button size="sm" variant="ghost" onClick={() => setReviewing(false)}>
                Close
              </Button>
            </div>
          </div>
        )}
      </DisclosureRow>
      <ProvincialStreamSourceView stream={stream} />
      {fieldWidths}
      {channelReading}
      <DisclosureRow
        title="Route treatment"
        summary={screening?.uncertain ? 'Unresolved' : undefined}
        defaultOpen={!compact}
      >
        {/* A hairline of its own: the subsection is this wrapper's first child, where it drops its rule. */}
        <div className="border-t border-border/60 pt-2.5" data-testid="stream-riparian-policy">
          <ToolSubsection
            title="Riparian map & route treatment"
            help={<>{screening?.note} These preliminary buffers are not surveyed legal boundaries.</>}
          >
            {screening && (
              <p className={cn('text-2xs', screening.uncertain ? 'text-warning' : 'text-muted-foreground')}>
                {screening.uncertain ? 'Unresolved · ' : ''}
                {screening.reserveM + screening.managementM} m horizontal screen from the{' '}
                {screening.channelHalfWidthM === null ? 'centreline' : 'estimated bank'} on each side.
              </p>
            )}
            <ConstraintPolicyEditor feature={stream} onChange={onPolicyChange} />
          </ToolSubsection>
        </div>
      </DisclosureRow>
      <div className="flex items-center gap-1 border-t border-border/60 pt-2">
        <Button
          size="sm"
          variant="ghost"
          className="flex-1 text-xs"
          aria-label={`Remove context ${stream.name}`}
          onClick={onRemove}
        >
          <Trash2 className="mr-1 size-3" />
          Remove stream
        </Button>
      </div>
    </div>
  )
}
