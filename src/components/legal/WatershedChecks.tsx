import { useState } from 'react'
import { encodeFindingsReport, FINDINGS_REPORT_FORMAT } from '@ahzs645/legalkit/rules'
import { Button } from '@/components/ui/button'
import { FORM_INPUT_CLASS } from '@/components/ui/form-field'
import { ProvisionLink } from './ProvisionPreview'
import { downloadText } from '@/lib/download'
import { watershedEntries } from '@/lib/legal/ground/watershedKit'
import type { GroundRead } from '@/lib/legal/ground/groundRecord'
import type { WatershedReview } from '@/lib/legal/ground/watershedReview'
import { worksheetAnswers, type PlanInputs } from '@/lib/legal/ground/watershedPlans'

function Worksheet({
  row,
  date,
  value,
  change,
}: {
  row: WatershedReview
  date: string
  value: PlanInputs
  change: (v: PlanInputs) => void
}) {
  const field = (key: keyof PlanInputs, label: string, type = 'text') => (
    <label className="block space-y-1">
      <span>{label}</span>
      <input
        className={FORM_INPUT_CLASS}
        type={type}
        maxLength={160}
        min={type === 'number' ? 0 : undefined}
        max={type === 'date' ? date : type === 'number' ? 100 : undefined}
        step={type === 'number' ? 'any' : undefined}
        value={value[key] ?? ''}
        onChange={(e) => change({ ...value, [key]: e.target.value })}
      />
    </label>
  )
  const answers = worksheetAnswers(row, value)
  return (
    <details className="rounded-md border p-2">
      <summary className="cursor-pointer font-medium">Check documented figures · {date}</summary>
      <div className="mt-2 space-y-2">
        <p>
          Use the applicable plan and professional records. These entries stay in this view and the watershed download
          only.
        </p>
        {field('reference', 'Verified plan and assessment reference')}
        {row.documentedEca && field('eca', 'Assessed cumulative ECA (%) · ' + row.documentedEca.scope, 'number')}
        {row.gate?.checks.includes('key-unit') && (
          <>
            {field('keyUnit', 'Confirmed Appendix H key unit outside F-5-001')}
            {field('eca', 'Assessed ECA for that reporting unit (%)', 'number')}
          </>
        )}
        {row.gate?.checks.includes('community') && (
          <>
            {value.assessment !== 'absent' && field('assessment', 'Last relevant community assessment', 'date')}
            <label className="flex gap-2">
              <input
                type="checkbox"
                checked={value.assessment === 'absent'}
                onChange={(e) => change({ ...value, assessment: e.target.checked ? 'absent' : '' })}
              />
              Confirmed no assessment
            </label>
          </>
        )}
        {row.gate?.checks.includes('annual') &&
          field('riparian', 'Total riparian disturbance including existing crossings (%)', 'number')}
        {row.gate?.checks.includes('annual') && field('monitor', 'Latest annual ECA monitoring record', 'date')}
        <div aria-live="polite" className="font-medium">
          {answers.map((t) => (
            <p key={t}>{t}</p>
          ))}
        </div>
      </div>
    </details>
  )
}

interface Props {
  rows: WatershedReview[]
  read: GroundRead
  date: string
  subject: string
}
export function WatershedChecks(props: Props) {
  if (!props.rows.length) return null
  // Discard working inputs whenever a read, its footprint, or the source screen changes.
  const { read, date, rows } = props
  return (
    <Checks key={JSON.stringify([read.block, read.schedule, read.footprint, read.readOn, date, rows])} {...props} />
  )
}
function Checks({ rows, read, date, subject }: Props) {
  const [inputs, setInputs] = useState<Record<number, PlanInputs>>({})
  const [error, setError] = useState('')
  function save() {
    try {
      const entries = watershedEntries(rows, read, date, subject, inputs)
      const report = encodeFindingsReport({
        format: FINDINGS_REPORT_FORMAT,
        producer: 'pgmaps',
        title: 'Watershed screening references',
        entries,
      })
      downloadText(report, 'watershed.findings.json', 'application/json')
      setError('')
    } catch {
      setError('Could not write the watershed report. Check the recorded references and report size.')
    }
  }
  return (
    <div className="space-y-2 text-xs">
      {rows.map((row, i) => (
        <div key={i} className="space-y-1.5 border-t pt-2">
          <p className="font-medium">{row.title}</p>
          {row.limits.length > 0 && <p className="font-medium">ECA · {row.limits.join(' · ')}</p>}
          <ul className="list-disc space-y-1 pl-4">
            {row.reminders.map((text) => (
              <li key={text}>{text}</li>
            ))}
          </ul>
          <div className="flex flex-wrap gap-3">
            {row.citation ? (
              <ProvisionLink citation={row.citation}>Read {row.citation.provision}</ProvisionLink>
            ) : (
              <a className="underline" href={row.url} target="_blank" rel="noreferrer">
                {row.gate?.state === 'check-source' ? 'Check BCTS plan publications' : 'Open source'}
              </a>
            )}
            {row.links?.map((link) => (
              <a key={link.url} className="underline" href={link.url} target="_blank" rel="noreferrer">
                {link.label}
              </a>
            ))}
          </div>
          {row.documentedEca || row.gate?.checks.length ? (
            <Worksheet
              row={row}
              date={date}
              value={inputs[i] ?? {}}
              change={(v) => setInputs((old) => ({ ...old, [i]: v }))}
            />
          ) : null}
        </div>
      ))}
      <Button size="sm" type="button" variant="outline" onClick={save}>
        Download watershed references · LegalKit
      </Button>
      {error && <p role="alert">{error}</p>}
    </div>
  )
}
