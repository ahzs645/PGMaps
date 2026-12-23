import { useState } from 'react'
import { ConfirmRemoveButton } from '@/components/ui/confirm-remove'
import { FileButton } from '@/components/ui/file-button'
import { InfoTip } from '@/components/ui/info-tip'
import { insetBox } from '@/components/ui/inset-box'
import { InlineAlert } from '@/components/ui/map-panels'
import { ExternalLink } from '@/components/ui/text-button'
import { ToggleRow } from '@/components/ui/toggle-row'
import { formatNumber } from '@/lib/format'
import { cn } from '@/lib/utils'
import type { ConsultationAreas } from '../consultationAreas'
import { CONSULTATION_MAP_URL, sourceMeta } from '../data'
import type { SourceKey, SourceLookupState } from '../types'

/** The row's state in a word, then what the source found: "Loaded · 3 matches". */
function lookupText({ status, matches }: SourceLookupState, enabled: boolean) {
  if (status === 'skipped') return 'Manual · needs a file you have'
  if (!enabled) return 'Off'
  if (status === 'loading') return 'Checking…'
  if (status === 'error') return 'Issue · could not be read'
  if (status !== 'success') return 'Ready'
  return `Loaded · ${matches.length ? `${matches.length} ${matches.length === 1 ? 'match' : 'matches'}` : 'nothing here'}`
}

export function SourceLayersPanel({
  sourceLookups,
  enabledSources,
  onToggle,
  consultation,
  onAddConsultation,
  onRemoveConsultation,
}: {
  sourceLookups: Record<SourceKey, SourceLookupState>
  enabledSources: Record<SourceKey, boolean>
  onToggle: (source: SourceKey) => void
  consultation: ConsultationAreas | null
  onAddConsultation: (file: File) => Promise<void>
  onRemoveConsultation: () => void
}) {
  const [fileError, setFileError] = useState('')
  const context = enabledSources.nativeLand
    ? sourceLookups.nativeLand.matches.filter((match) => match.label !== 'Native Land territory overlap')
    : []
  return (
    <section className="space-y-2 rounded-md border bg-card p-3" aria-labelledby="ack-sources">
      <h2 id="ack-sources" className="text-sm font-semibold">
        Sources
      </h2>
      {(Object.keys(sourceMeta) as SourceKey[]).map((source) => {
        const lookup = sourceLookups[source]
        const manual = source === 'cad' && !consultation
        const { label, description } = sourceMeta[source]
        return (
          <div key={source} className="flex items-center gap-1">
            <ToggleRow
              tone="teal"
              active={enabledSources[source] && !manual}
              label={label}
              description={lookupText(manual ? { ...lookup, status: 'skipped' } : lookup, enabledSources[source])}
              disabled={manual}
              onClick={() => onToggle(source)}
            />
            <InfoTip label={`About ${label}`}>{description}</InfoTip>
          </div>
        )
      })}
      <div className={cn(insetBox({ tone: 'muted' }), 'space-y-2 text-xs leading-5')}>
        {consultation ? (
          <div className="flex items-start justify-between gap-2">
            <p className="min-w-0 break-words">
              {consultation.fileName}: {formatNumber(consultation.cells.length)} areas, kept in this browser only.
            </p>
            <ConfirmRemoveButton
              label="Remove consultation areas"
              question="Remove this file from the builder?"
              detail="Your own copy is not touched."
              onConfirm={onRemoveConsultation}
            />
          </div>
        ) : (
          <p className="text-muted-foreground">
            The Province shares consultation areas as a map and report, not as data to republish. If you have a grid of
            report results, add it here: it is read in this browser and never uploaded.
          </p>
        )}
        {fileError && <InlineAlert tone="error">{fileError}</InlineAlert>}
        <div className="flex flex-wrap items-center gap-3">
          <FileButton
            label="Consultation areas file"
            accept=".geojson,.json,application/geo+json,application/json"
            size="xs"
            className="touch:min-h-10"
            onFiles={([file]) => {
              setFileError('')
              onAddConsultation(file).catch((error: unknown) =>
                setFileError(error instanceof Error ? error.message : 'This file could not be read.'),
              )
            }}
          >
            {consultation ? 'Replace file' : 'Add consultation areas'}
          </FileButton>
          <ExternalLink href={CONSULTATION_MAP_URL}>B.C. consultation map</ExternalLink>
        </div>
      </div>
      {context.length > 0 && (
        <div className={cn(insetBox({ tone: 'muted' }), 'text-xs leading-5')}>
          <p className="font-medium">Language and treaty context</p>
          <p className="text-muted-foreground">These names are not added to Nation selections.</p>
          {context.map((match) => (
            <p key={`${match.label}:${match.name}`}>
              {match.label.replace('Native Land ', '')}: {match.name}
            </p>
          ))}
        </div>
      )}
    </section>
  )
}
