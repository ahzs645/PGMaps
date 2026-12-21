import { useMemo, useState } from 'react'
import { Button } from '@/components/ui/button'
import { StyledSelect } from '@/components/ui/styled-select'
import { FORM_INPUT_CLASS } from '@pgmaps/geo-toolkit/ui/form-field'
import { downloadText } from '@/lib/download'
import {
  DRAINAGE_CLASSES,
  EMPTY_STREAM_ASSESSMENT,
  FISH_LABELS,
  WATERSHED_LABELS,
  RIPARIAN_CLASSES,
  type StreamAssessment,
} from '../../lib/watershed/streamClass'
import { reachClass, type StreamReach } from '../../lib/watershed/reachClass'
import { riparianPlan, RIPARIAN_KEY, type ReachFeature } from '../../lib/watershed/riparianPlan'

type Edit = (id: string, change: { streamAssessment?: StreamAssessment; streamReach?: StreamReach }) => void

function ReachEditor({ feature: f, onEdit }: { feature: ReachFeature; onEdit: Edit }) {
  const a = f.streamAssessment ?? EMPTY_STREAM_ASSESSMENT
  const r = f.streamReach
  const assessment = (patch: Partial<StreamAssessment>) => onEdit(f.id, { streamAssessment: { ...a, ...patch } })
  const reach = (patch: Partial<StreamReach>) => onEdit(f.id, { streamReach: { ...r, ...patch } })
  return (
    <div className="grid gap-2 rounded-md border p-2">
      <div className="grid grid-cols-2 gap-1">
        {(['streamId', 'reachId'] as const).map((k) => (
          <label key={k}>
            {k === 'streamId' ? 'Stream ID' : 'Reach ID'}
            <input
              className={FORM_INPUT_CLASS}
              maxLength={64}
              defaultValue={r?.[k]}
              onBlur={(e) => {
                const v = e.target.value.trim() || undefined
                if (v !== r?.[k]) reach({ [k]: v })
              }}
            />
          </label>
        ))}
      </div>
      <label>
        Source class
        <StyledSelect
          disabled={r?.reserveM != null}
          value={a.importedClass ?? ''}
          onChange={(e) => assessment({ importedClass: e.target.value || undefined })}
        >
          <option value="">No source class</option>
          {Array.from(
            new Set(['S1', ...RIPARIAN_CLASSES, ...DRAINAGE_CLASSES, ...(a.importedClass ? [a.importedClass] : [])]),
          ).map((c) => (
            <option key={c}>{c}</option>
          ))}
        </StyledSelect>
      </label>
      <label>
        Channel width (m)
        <input
          type="number"
          className={FORM_INPUT_CLASS}
          min="0.001"
          max="100000"
          step="any"
          defaultValue={a.channelWidthM ?? ''}
          onBlur={(e) => {
            const v = e.target.valueAsNumber
            if (!e.target.validity.valid) {
              e.target.value = String(a.channelWidthM ?? '')
              return
            }
            const width = Number.isFinite(v) ? v : null
            if (width !== a.channelWidthM)
              assessment({ channelWidthM: width, widthBasis: width ? 'estimate' : undefined, widthDate: undefined })
          }}
        />
      </label>
      <label>
        Fish status
        <StyledSelect value={a.fish} onChange={(e) => assessment({ fish: e.target.value as StreamAssessment['fish'] })}>
          {Object.entries(FISH_LABELS).map(([k, label]) => (
            <option key={k} value={k}>
              {label}
            </option>
          ))}
        </StyledSelect>
      </label>
      <label>
        Community watershed
        <StyledSelect
          value={a.communityWatershed}
          onChange={(e) => assessment({ communityWatershed: e.target.value as StreamAssessment['communityWatershed'] })}
        >
          {Object.entries(WATERSHED_LABELS).map(([k, label]) => (
            <option key={k} value={k}>
              {label}
            </option>
          ))}
        </StyledSelect>
      </label>
      <label>
        <input
          type="checkbox"
          checked={!!r?.fishSensitive}
          onChange={(e) => reach({ fishSensitive: e.target.checked })}
        />{' '}
        Mapped fish sensitive zone
      </label>
      {r?.classificationMethod && <p>Method · {r.classificationMethod}</p>}
      {r?.confidence && <p>Confidence · {r.confidence}</p>}
      {r?.gradientPercent != null && <p>Gradient {r.gradientPercent}%</p>}
      {r?.geometrySource && <p>{r.geometrySource}</p>}
      {r?.strategy && <p>{r.strategy}</p>}
      {r?.streamOrder && <p>Stream order {r.streamOrder}</p>}
    </div>
  )
}

export function ReachRegister({ features, onEdit }: { features: readonly ReachFeature[]; onEdit: Edit }) {
  const rows = useMemo(
    () =>
      features
        .filter((f) => f.kind === 'stream' && f.geometry.type === 'LineString')
        .map((f) => ({ f, ...reachClass(f) })),
    [features],
  )
  const [selected, select] = useState<string>()
  if (!rows.length) return null
  return (
    <details className="my-2 rounded-md border p-2 text-xs" data-testid="reach-register">
      <summary className="cursor-pointer font-medium">Riparian classes · {rows.length} reaches</summary>
      <p className="my-2 text-muted-foreground">
        Reserve (RRZ) and management (RMZ) widths in metres per side. Dotted zones use horizontal distances from the
        centreline. Confirm banks, slope and field evidence before layout.
      </p>
      <div className="grid grid-cols-[1fr_3rem_3rem] border-b py-1 text-right font-medium">
        <span className="text-left">Reach · class</span>
        <span>RRZ</span>
        <span>RMZ</span>
      </div>
      {(['S1–S4', 'S5–S6', 'drainage', 'unknown'] as const).map((group) => {
        const members = rows.filter((row) => row.group === group)
        if (!members.length) return null
        const key = RIPARIAN_KEY[group]
        return (
          <div key={group}>
            <div className="flex items-center gap-2 bg-muted px-1 py-1.5 font-medium">
              <span
                className="w-6 border-t-2"
                style={{ borderColor: key.color, borderStyle: key.shape === 'line' ? 'solid' : 'dashed' }}
              />
              {key.label} · {members.length}
            </div>
            {members.map(({ f, code, widths, basis, widthBasis, flags }) => (
              <div key={f.id} className="border-b py-1.5">
                <button
                  className="grid w-full grid-cols-[1fr_3rem_3rem] text-right tabular-nums hover:underline"
                  aria-expanded={selected === f.id}
                  onClick={() => select(selected === f.id ? undefined : f.id)}
                >
                  <span className="break-words text-left">
                    {f.name} · <strong>{code ?? '?'}</strong>
                  </span>
                  <span>{widths?.reserveM ?? '—'}</span>
                  <span>{widths?.managementM ?? '—'}</span>
                </button>
                <div className="text-muted-foreground">{[basis, widthBasis, ...flags].filter(Boolean).join(' · ')}</div>
                {selected === f.id && <ReachEditor feature={f} onEdit={onEdit} />}
              </div>
            ))}
          </div>
        )
      })}
      <p className="my-2">
        Select a reach to edit evidence. Entered widths are estimates. A question mark marks a provisional class or
        missing evidence.
      </p>
      <Button
        size="sm"
        variant="outline"
        onClick={() =>
          downloadText(JSON.stringify(riparianPlan(features)), 'riparian-plan.geojson', 'application/geo+json')
        }
      >
        Export riparian layers
      </Button>
    </details>
  )
}
