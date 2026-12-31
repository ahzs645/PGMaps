import { useState } from 'react'
import { FileInput } from 'lucide-react'
import { FormField, FORM_INPUT_CLASS, SelectField } from '@/components/ui/form-field'
import { fspCatalogued, useFspTexts } from '@/components/legal/useFspTexts'
import { fspPageUrl, fspRevisionName, fspUnitLabel, parseFspText, type FspText } from '@/lib/legal/fspText'
import { FSP_CLAIMS } from '@/lib/legal/ground/fspSignals'
import type { FspStatement } from '../acquire/record'
import { EvidencePanel } from './EvidencePanel'
import { datedRevisions } from './history'

/** A temporary document reader. Browsing an amendment never identifies the governing plan
 * or adds an approval to the event. Only the reviewer's references belong in the case. */
export function HistoricalFsp({
  statement,
  date,
  provision,
}: {
  statement?: FspStatement
  date: string
  provision: string
}) {
  const stated = statement && statement.statedOn <= date ? statement : undefined
  const [id, setId] = useState(stated?.id ?? '')
  const [local, setLocal] = useState<FspText>()
  const [error, setError] = useState('')
  const [amendment, setAmendment] = useState(stated?.amendment ?? '')
  const archived = useFspTexts(local ? [] : [id])[id]
  const text = local ?? (typeof archived === 'object' ? archived : undefined)
  const dated = text ? datedRevisions(text, date) : []
  const chosen = dated.find((r) => String(r.amendment) === amendment)
  const objective = FSP_CLAIMS.find((c) => c.provision.test(provision))
  const matches =
    chosen?.text === 'catalogued' && objective
      ? chosen.provisions.filter(
          (p) =>
            p.kind === 'result-or-strategy' &&
            p.implements?.source === 'bc.fppr' &&
            p.implements.provision === objective.implements,
        )
      : []
  return (
    <section className="space-y-2 rounded-lg bg-muted p-3">
      <p className="font-semibold">Compare a candidate FSP</p>
      <p>
        {stated
          ? `Recorded FSP ${stated.id} · amendment ${stated.amendment ?? 'unknown'}.`
          : 'No FSP statement dated by this event.'}{' '}
        Check the agreement, FDU, term, replacements and signed decision. A mapped overlap cannot select a plan.
      </p>
      <FormField label="FSP number">
        <input
          className={FORM_INPUT_CLASS}
          inputMode="numeric"
          maxLength={12}
          value={id}
          onChange={(e) => {
            setId(e.target.value.replace(/\D/g, ''))
            setAmendment('')
            setLocal(undefined)
            setError('')
          }}
          placeholder="Enter a plan number"
        />
      </FormField>
      <label className="flex cursor-pointer items-center gap-2 font-medium text-info hover:underline">
        <FileInput className="size-4" />
        Read local FSP JSON
        <input
          className="sr-only"
          type="file"
          accept=".json"
          aria-label="Read local FSP JSON"
          onChange={async (e) => {
            const file = e.target.files?.[0]
            if (!file) return
            e.target.value = ''
            setError('')
            setAmendment('')
            setLocal(undefined)
            setId('')
            try {
              if (file.size > 5000000) throw Error()
              const input = parseFspText(JSON.parse(await file.text()))
              setLocal(input)
              setId(input.fspId)
            } catch {
              setError('Choose one pgmaps-fsp-text/v1 JSON file under 5 MB.')
            }
          }}
        />
      </label>
      {error && (
        <p role="alert" className="text-warning-foreground">
          {error}
        </p>
      )}
      {id && !text && (
        <p>
          {!fspCatalogued(id) || typeof archived === 'string'
            ? 'No built-in text available. Open an archived plan file.'
            : 'Reading document…'}
        </p>
      )}
      {text && (
        <>
          <p className="break-words">
            {local ? 'Local file' : 'Library'} · {text.title}
          </p>
          <p>
            Only revisions with a recorded start or decision and no later recorded date than {date} are shown. Confirm
            any gaps, expiry and supersession.
          </p>
          {dated.length ? (
            <SelectField label="Candidate amendment" value={chosen ? amendment : ''} onValueChange={setAmendment}>
              <option value="">Choose a revision…</option>
              {dated.map((r) => (
                <option key={r.amendment} value={String(r.amendment)}>
                  {String(fspRevisionName(r))} · {r.text === 'catalogued' ? 'selected text' : 'dates only'}
                </option>
              ))}
            </SelectField>
          ) : (
            <p>No revision can be dated to this event.</p>
          )}
          {chosen && (
            <>
              <p>{chosen.dates.map((d) => d.kind + ' ' + d.value).join(' · ')}</p>
              {matches.length && chosen.text === 'catalogued' ? (
                <div className="space-y-2">
                  <p>{objective?.objective} · check the plan’s unit numbers</p>
                  {matches.map((p) => (
                    <EvidencePanel
                      key={String(p.id)}
                      title={
                        <>
                          {String(p.id)} ·{' '}
                          {p.fdus === 'all' ? 'All units' : p.fdus.map((n) => String(fspUnitLabel(text, n))).join(', ')}
                        </>
                      }
                    >
                      <p className="my-2">{p.quotes.map((q) => '“' + String(q) + '”').join(' … ')}</p>
                      <a
                        href={fspPageUrl(p.document ?? chosen.document, p.page)}
                        target="_blank"
                        rel="noreferrer"
                        className="text-info underline"
                      >
                        Source PDF · p. {p.page}
                      </a>
                    </EvidencePanel>
                  ))}
                </div>
              ) : (
                <p>No matching strategy transcribed for this revision. Obtain the original text.</p>
              )}
            </>
          )}
        </>
      )}
      <p className="text-muted-foreground">
        Local preview only. Record the verified section, page and source in the claim. Check whether the strategy adopts
        the ordinary rule.
      </p>
    </section>
  )
}
