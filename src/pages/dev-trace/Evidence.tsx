import { StyledSelect } from '@/components/ui/styled-select'
import { ColumnHeader, EngineeringTable } from '@/components/ui/engineering-table'
import { TableFrame } from '@/components/ui/table-frame'
import { useState, type FormEvent } from 'react'
import { ChevronRight, Upload, Download } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { DialogShell } from '@/components/ui/dialog-shell'
import { FORM_INPUT_CLASS, FormField } from '@/components/ui/form-field'
import { Badge, type BadgeTone } from '@/components/ui/badge'
import { InsetBox } from '@/components/ui/inset-box'
import { StatGroup } from '@/components/ui/stat-group'
import { cn } from '@/lib/utils'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { downloadText } from '@/lib/download'
import { useLanguage } from './language'
import {
  documented,
  review,
  record,
  measured,
  kg,
  difference,
  manifestExample,
  importManifests,
  type Material,
  type Batch,
} from './model'
import { MaterialLabel, MaterialSelect, type Actions, type Dialog } from './shared'

export function Evidence({ p, open, scope, setScope }: Actions) {
  const { t, weight, num, date } = useLanguage()
  const rows = p.batches.filter((b) => scope === 'all' || review(b) === (scope === 'open'))
  return (
    <section className="tr-card tr-fill">
      <div className="tr-heading">
        <h2>
          {t('Manifest register', 'Registro de manifestos')} · {rows.length}
        </h2>
        <div className="tr-inline">
          <SegmentedControl
            label="Status"
            value={scope}
            onChange={setScope}
            options={[
              { value: 'all', label: t('All', 'Todos') },
              { value: 'open', label: t('Review', 'Revisar') },
              { value: 'done', label: t('Reviewed', 'Conferidos') },
            ]}
          />
          <Button variant="outline" size="sm" onClick={() => open({ kind: 'import' })}>
            <Upload />
            {t('Import CSV', 'Importar CSV')}
          </Button>
        </div>
      </div>
      <p className="tr-pad tr-muted">
        {t(
          'Compare a waste transport manifest (MTR) with a scale reading. A dash means the weight is unknown. All documents here are simulated.',
          'Compare o Manifesto de Transporte de Resíduos (MTR) com a pesagem. O traço indica um peso desconhecido. Todos os documentos são simulados.',
        )}
      </p>
      <TableFrame bordered={false} className="tr-scroll">
        <EngineeringTable variant="text">
          <thead>
            <tr>
              <ColumnHeader label={t('Origin', 'Origem')} />
              <ColumnHeader label="MTR" />
              <ColumnHeader label="Material" />
              <ColumnHeader label={t('Declared', 'Declarado')} />
              <ColumnHeader label={t('Received', 'Recebido')} />
              <ColumnHeader label={t('Difference', 'Diferença')} />
              <ColumnHeader label={t('Review', 'Revisão')} />
              <ColumnHeader label={t('Action', 'Ação')} />
            </tr>
          </thead>
          <tbody>
            {rows.map((b) => {
              const delta = difference(b)
              return (
                <tr key={b.id} onClick={() => open({ kind: 'batch', batch: b })}>
                  <td>
                    <button>{b.source}</button>
                    <small>{date(b.date)}</small>
                  </td>
                  <td>
                    {b.manifest}
                    <small>{b.systems.map((name) => (name === 'TRACE' ? 'Trace' : name)).join(' + ')}</small>
                  </td>
                  <td>
                    <MaterialLabel value={b.material} />
                  </td>
                  <td>
                    {num(b.declared.value)} {b.declared.unit}
                  </td>
                  <td>{weight(measured(b))}</td>
                  <td>
                    {delta !== null && delta > 0 ? '+' : ''}
                    {weight(delta)}
                  </td>
                  <td>
                    <StatusBadge batch={b} />
                  </td>
                  <td>
                    <ChevronRight size={16} />
                  </td>
                </tr>
              )
            })}
          </tbody>
        </EngineeringTable>
      </TableFrame>
      {!rows.length && <p className="tr-pad">{t('No records in this view.', 'Nenhum registro nesta lista.')}</p>}
    </section>
  )
}

const LABEL_CLASS = 'font-medium text-foreground'
const SECTION_CLASS = 'mb-1 text-2xs font-semibold uppercase tracking-wider text-muted-foreground'

/** Where a record stands: incomplete, a weight to check, reviewed or matched. */
export function StatusBadge({ batch }: { batch: Batch }) {
  const { t } = useLanguage()
  const delta = difference(batch)
  const [tone, label]: [BadgeTone, string] = !documented(batch)
    ? ['neutral', t('Incomplete', 'Incompleto')]
    : review(batch)
      ? ['warning', t('Check weight', 'Ver peso')]
      : delta
        ? ['info', t('Reviewed', 'Conferido')]
        : ['success', t('Matched', 'Confere')]
  return (
    <Badge tone={tone} size="sm" pill>
      {label}
    </Badge>
  )
}

function parseWeight(raw: string) {
  const value = raw.trim().replace(',', '.')
  return /^\d+(\.\d{1,3})?$/.test(value) && Number(value) <= 1000000 ? Number(value) : null
}

type FormProps = Actions & { close: () => void; dialog: Dialog; notify: (message: string) => void }
export function TraceDialog({ dialog, initial, p, update, close, choose, go, notify }: FormProps) {
  const { t, weight, date } = useLanguage()
  const stop = dialog.kind === 'pickup' ? dialog.stop : undefined
  const batch = dialog.kind === 'batch' ? dialog.batch : undefined
  const [material, setMaterial] = useState<Material>(stop?.material ?? batch?.material ?? 'plastic')
  const [received, setReceived] = useState(batch?.received ? String(kg(batch.received)) : '')
  const [declared, setDeclared] = useState(String(stop?.estimatedKg ?? ''))
  const [independent, setIndependent] = useState(true)
  const locations = [...initial.stops].sort((a, b) => a.neighborhood.localeCompare(b.neighborhood, 'pt-BR'))
  const [place, setPlace] = useState(locations[0].id)
  const [text, setText] = useState(manifestExample)
  const [receipt, setReceipt] = useState(batch?.receiptRef ?? '')
  const [notes, setNotes] = useState(batch?.notes ?? '')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const reading = parseWeight(received)
  const amount = batch ? kg(batch.declared) : parseWeight(declared)
  const delta = reading !== null && amount !== null ? reading - amount : null
  // The record as it would be saved, so the status badge follows the form.
  const draft: Batch | null =
    stop || batch
      ? {
          id: batch?.id ?? 'draft',
          material,
          stopId: stop?.id ?? batch?.stopId ?? null,
          source: stop?.name ?? batch!.source,
          date: batch?.date ?? p.date,
          declared: batch?.declared ?? { unit: 'kg', value: amount ?? 0 },
          manifest: batch?.manifest ?? '',
          systems: batch?.systems ?? ['TRACE'],
          received: reading === null ? null : { unit: 'kg', value: reading },
          receiptRef: receipt.trim() || null,
          cdf: batch?.cdf ?? null,
          notes,
        }
      : null
  const title = {
    new: t('New pickup', 'Nova coleta'),
    pickup: t('Record a weigh-in', 'Registrar pesagem'),
    batch: t('Review evidence', 'Conferir comprovantes'),
    reset: t('Reset the demo?', 'Reiniciar demonstração?'),
    import: t('Import manifests', 'Importar manifestos'),
  }[dialog.kind]
  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const form = new FormData(e.currentTarget)
    const field = (name: string) => String(form.get(name) ?? '').trim()
    const invalid = t(
      'Enter a weight from 0 to 1,000,000 kg with up to three decimal places.',
      'Informe o peso de 0 a 1.000.000 kg com até três casas decimais.',
    )
    if (dialog.kind === 'new') {
      const location = locations.find((s) => s.id === place)!
      if (!field('name')) return setError(t('Enter a site name.', 'Informe o local.'))
      if (!amount)
        return setError(t('Enter a positive estimate in kilograms.', 'Informe um peso estimado positivo em quilos.'))
      if (p.stops.length >= 250) return setError(t('Pickup limit reached.', 'Limite de coletas atingido.'))
      const newStop = {
        ...location,
        selected: true,
        name: field('name'),
        kind: independent ? 'Independent' : 'Cooperative',
        independent,
        id: 'p' + (p.stops.length + 1),
        estimatedKg: amount,
        material,
      }
      update({ ...p, stops: [newStop, ...p.stops] })
      go('pickups')
      notify(t('Pickup added to the plan.', 'Coleta incluída no plano.'))
    } else if (dialog.kind === 'import') {
      try {
        const result = importManifests(p, text)
        update(result.project)
        notify(
          result.added +
            t(' added · ', ' novos · ') +
            result.duplicates +
            t(' duplicates matched', ' duplicados conciliados'),
        )
      } catch (err) {
        return setError(
          err instanceof Error && err.message === 'conflict'
            ? t(
                'Same manifest, different declaration. Check the source. No changes saved.',
                'Mesmo manifesto com dados divergentes. Confira a origem. Nada foi salvo.',
              )
            : t(
                'Check the template, dates, units and row limits. No changes saved.',
                'Confira o modelo, as datas, as unidades e os limites. Nada foi salvo.',
              ),
        )
      }
    } else if (dialog.kind === 'reset') {
      update(initial)
      choose('paper')
      go('overview')
      notify(t('Demo restored.', 'Demonstração restaurada.'))
    } else {
      if (amount === null || (reading === null && (!batch || received.trim()))) return setError(invalid)
      if (stop && p.batches.length >= 500) return setError(t('Batch limit reached.', 'Limite de lotes atingido.'))
      const ref = field('receipt')
      if (ref && p.batches.some((b) => b.id !== batch?.id && b.receiptRef === ref))
        return setError(t('This receipt already belongs to another batch.', 'Outro lote já usa este comprovante.'))
      const base = batch ?? {
        id: 'weigh-' + stop!.id,
        material,
        stopId: stop!.id,
        source: stop!.name,
        date: p.date,
        declared: { unit: 'kg' as const, value: amount },
        manifest: 'LOCAL-' + stop!.id.toUpperCase(),
        systems: ['TRACE'],
      }
      const next: Batch = {
        ...base,
        received: reading === null ? null : { unit: 'kg', value: reading },
        receiptRef: ref || null,
        cdf: field('cdf') || null,
        notes: field('notes'),
      }
      update(record(p, next))
      choose(material)
      go('evidence')
      notify(
        t(
          'Saved locally. Buyer offers now use the updated weight.',
          'Salvo no dispositivo. As ofertas já usam o novo peso.',
        ),
      )
    }
    close()
  }
  return (
    <DialogShell
      size="md"
      className="tr-theme tr-modal"
      title={title}
      eyebrow={t('Trace · Demo data', 'Trace · Dados simulados')}
      closeLabel={t('Close', 'Fechar')}
      onClose={close}
      footer={
        <div className="tr-actions">
          <Button variant="outline" onClick={close}>
            {t('Cancel', 'Cancelar')}
          </Button>
          <Button className="tr-action" type="submit" form="tr-record" disabled={busy}>
            {dialog.kind === 'reset'
              ? t('Reset demo', 'Reiniciar')
              : dialog.kind === 'import'
                ? t('Merge records', 'Unificar registros')
                : dialog.kind === 'new'
                  ? t('Add pickup', 'Adicionar coleta')
                  : t('Save record', 'Salvar registro')}
          </Button>
        </div>
      }
    >
      <form className="tr-stack" id="tr-record" onSubmit={submit}>
        {dialog.kind === 'new' && (
          <>
            <FormField label={t('Pickup site or alias', 'Local ou apelido')}>
              <input
                required
                className="tr-input"
                name="name"
                maxLength={80}
                placeholder={t('e.g. Local bakery', 'Ex. Padaria do bairro')}
              />
            </FormField>
            <FormField
              label={t('District', 'Bairro')}
              description={t(
                'Uses a sample meeting point in this district. No home address required.',
                'Usa um ponto de encontro de exemplo. Não é preciso informar o endereço residencial.',
              )}
            >
              <StyledSelect value={place} onValueChange={setPlace} className="tr-input">
                {locations.map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.neighborhood}
                  </option>
                ))}
              </StyledSelect>
            </FormField>
            <SegmentedControl
              label={t('Collector', 'Coleta')}
              value={independent ? 'independent' : 'team'}
              options={[
                { value: 'independent', label: t('Independent collector', 'Catador autônomo') },
                { value: 'team', label: t('Co-op team', 'Equipe da cooperativa') },
              ]}
              onChange={(value) => setIndependent(value === 'independent')}
            />
            <FormField label="Material">
              <MaterialSelect value={material} onChange={setMaterial} />
            </FormField>
            <FormField label={t('Estimated weight (kg)', 'Peso estimado (kg)')}>
              <input
                required
                inputMode="decimal"
                className="tr-input"
                value={declared}
                onChange={(e) => setDeclared(e.target.value)}
              />
            </FormField>
          </>
        )}
        {(stop || batch) && (
          <>
            <InsetBox padding="lg" className="space-y-3">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-foreground">{stop?.name ?? batch?.source}</p>
                  <p className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-muted-foreground">
                    <MaterialLabel value={material} />
                    <span aria-hidden="true">·</span>
                    <span>{stop ? stop.neighborhood : batch?.manifest}</span>
                    {batch && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span>{batch.systems.map((name) => (name === 'TRACE' ? 'Trace' : name)).join(' + ')}</span>
                      </>
                    )}
                    <span aria-hidden="true">·</span>
                    <span>{date(batch?.date ?? p.date)}</span>
                  </p>
                </div>
                {draft && <StatusBadge batch={draft} />}
              </div>
              <StatGroup
                variant="tiles"
                size="sm"
                columns={3}
                aria-label={t('Weights', 'Pesos')}
                items={[
                  { label: t('Declared', 'Declarado'), value: weight(amount) },
                  { label: t('Received', 'Recebido'), value: weight(reading) },
                  {
                    label: t('Difference', 'Diferença'),
                    value: delta === null ? '—' : (delta > 0 ? '+' : '') + weight(delta),
                    tone: delta === null ? 'muted' : delta === 0 ? 'success' : 'warning',
                  },
                ]}
              />
            </InsetBox>
            <fieldset className="space-y-3">
              <legend className={SECTION_CLASS}>{t('Scale reading', 'Pesagem')}</legend>
              <div className={cn('grid gap-3', stop && 'workspace-sm:grid-cols-2')}>
                {stop && (
                  <FormField
                    label={t('Declared weight (kg)', 'Peso declarado (kg)')}
                    labelClassName={LABEL_CLASS}
                    description={t(
                      'Confirm the estimate. No MTR will be issued.',
                      'Confirme a estimativa. Nenhum MTR será emitido.',
                    )}
                  >
                    <input
                      className={FORM_INPUT_CLASS}
                      required
                      value={declared}
                      inputMode="decimal"
                      onChange={(e) => setDeclared(e.target.value)}
                    />
                  </FormField>
                )}
                <FormField
                  label={t('Received weight (kg)', 'Peso recebido (kg)')}
                  labelClassName={LABEL_CLASS}
                  description={t(
                    'Zero is a measurement. Blank stays unknown.',
                    'Zero é uma medida. Em branco fica desconhecido.',
                  )}
                >
                  <div className="flex max-w-md gap-2">
                    <input
                      required={!!stop}
                      inputMode="decimal"
                      className={FORM_INPUT_CLASS}
                      placeholder="kg"
                      value={received}
                      autoFocus
                      onChange={(e) => setReceived(e.target.value)}
                    />
                    {amount !== null && (
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        className="h-auto shrink-0 self-stretch"
                        onClick={() => setReceived(String(amount))}
                      >
                        {t('Same as declared', 'Igual ao declarado')}
                      </Button>
                    )}
                  </div>
                </FormField>
              </div>
            </fieldset>
            <fieldset className="space-y-3">
              <legend className={SECTION_CLASS}>{t('Documents', 'Documentos')}</legend>
              <div className="grid gap-3 workspace-sm:grid-cols-2">
                <FormField label={t('Receipt reference', 'Nº do comprovante')} labelClassName={LABEL_CLASS}>
                  <input
                    name="receipt"
                    maxLength={80}
                    className={FORM_INPUT_CLASS}
                    placeholder="DEMO-R-012"
                    value={receipt}
                    onChange={(e) => setReceipt(e.target.value)}
                  />
                </FormField>
                <FormField
                  label={t('Destination certificate (CDF)', 'Certificado de destinação (CDF)')}
                  labelClassName={LABEL_CLASS}
                  hint={t('If applicable', 'Se aplicável')}
                >
                  <input name="cdf" maxLength={80} className={FORM_INPUT_CLASS} defaultValue={batch?.cdf ?? ''} />
                </FormField>
              </div>
            </fieldset>
            <fieldset className="space-y-3">
              <legend className={SECTION_CLASS}>{t('Review', 'Conferência')}</legend>
              <FormField
                label={t('Review note', 'Nota de conferência')}
                labelClassName={LABEL_CLASS}
                description={
                  delta
                    ? t(
                        'The weights differ. Explain the review to close the alert. Both weights stay visible.',
                        'Os pesos divergem. Registre a análise para encerrar o alerta. Os dois pesos ficam visíveis.',
                      )
                    : t('Optional when the weights match.', 'Opcional quando os pesos conferem.')
                }
              >
                <textarea
                  name="notes"
                  rows={2}
                  className={cn(FORM_INPUT_CLASS, 'resize-y')}
                  maxLength={300}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                />
              </FormField>
            </fieldset>
          </>
        )}
        {dialog.kind === 'import' && (
          <>
            <p>
              {t(
                'Try three sample rows. The same SP identifier links two declarations of one movement. Only matching facts are merged.',
                'Teste três linhas. O mesmo identificador SP liga duas declarações de um transporte. Só dados coincidentes são unificados.',
              )}
            </p>
            <p className="tr-muted">
              {t(
                'Trace demo template · up to 250 rows, kg or t, decimal point. Use fictional data only.',
                'Modelo de demonstração Trace · até 250 linhas, kg ou t, ponto decimal. Use somente dados fictícios.',
              )}
            </p>
            <textarea
              aria-label="CSV"
              className="tr-input"
              rows={7}
              value={text}
              onChange={(e) => setText(e.target.value)}
              maxLength={100000}
            />
            <input
              type="file"
              accept=".csv,text/csv"
              aria-label={t('Load CSV', 'Abrir CSV')}
              onChange={async (e) => {
                const file = e.target.files?.[0]
                if (!file) return
                setBusy(true)
                try {
                  if (file.size > 100000) throw Error()
                  setText(await file.text())
                  setError('')
                } catch {
                  setError(t('Choose a CSV under 100 KB.', 'Escolha um CSV de até 100 KB.'))
                } finally {
                  setBusy(false)
                }
              }}
            />
            <button
              type="button"
              className="tr-link"
              onClick={() => downloadText(manifestExample, 'trace-mtr-demo.csv', 'text/csv')}
            >
              <Download />
              {t('Download sample', 'Baixar exemplo')}
            </button>
          </>
        )}
        {dialog.kind === 'reset' && (
          <p>
            {t(
              'Replace all edits on this device with the original sample project. Export any records you want to keep first.',
              'Substitua as alterações neste dispositivo pelo exemplo original. Antes, exporte os registros que quiser guardar.',
            )}
          </p>
        )}
        {error && (
          <p role="alert" className="tr-error">
            {error}
          </p>
        )}
      </form>
    </DialogShell>
  )
}
