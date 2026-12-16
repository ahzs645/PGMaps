import { useState } from 'react'
import { ShareBars } from '@/components/ui/share-bars'
import { StyledSelect } from '@/components/ui/styled-select'
import { evidenceSummary, groupedEvidence, type Batch, type Grouping, type Material } from './model'
import { useLanguage } from './language'

const series = [{ color: '#4774d1' }, { color: '#078675' }]

export function WeightComparison({ batches }: { batches: Batch[] }) {
  const { t, date, weight, material } = useLanguage()
  const [grouping, group] = useState<Grouping>('material')
  const [selected, select] = useState<string | null>(null)
  const rows = groupedEvidence(batches, grouping)
  const active = rows.find((r) => r.key === selected)
  const summary = active ?? evidenceSummary(batches)
  const label = (key: string) => {
    if (grouping === 'material') return material(key as Material)
    if (grouping === 'week') return t('Week of ', 'Semana de ') + date(key)
    return grouping === 'day' ? date(key) : key
  }
  const title = t('Declared and measured weights', 'Pesos declarados e medidos')
  const names = [t('Declared', 'Declarado'), t('Measured', 'Pesado')]
  const paired = summary.batches - summary.missing
  return (
    <section
      aria-label={title}
      className="tr-noprint grid gap-5 border-y p-4 md:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]"
    >
      <div className="min-w-0">
        <div className="tr-inline justify-between">
          <h3 className="text-sm font-semibold">{title}</h3>
          <StyledSelect
            className="tr-input"
            aria-label={t('Group weights by', 'Agrupar pesos por')}
            value={grouping}
            onChange={(e) => {
              group(e.target.value as Grouping)
              select(null)
            }}
          >
            <option value="material">Material</option>
            <option value="day">{t('Day', 'Dia')}</option>
            <option value="week">{t('Week', 'Semana')}</option>
            <option value="month">{t('Month', 'Mês')}</option>
            <option value="year">{t('Year', 'Ano')}</option>
          </StyledSelect>
        </div>
        <div className="tr-inline my-2 text-xs text-muted-foreground">
          {series.map(({ color }, i) => (
            <span key={i} className="inline-flex items-center gap-1">
              <span aria-hidden className="h-2 w-4 rounded-sm" style={{ backgroundColor: color }} />
              {names[i]}
            </span>
          ))}
        </div>
        <div className="-mx-1 max-h-64 overflow-y-auto px-1">
          <ShareBars
            className="text-xs"
            series={series}
            items={rows.map((r) => ({
              key: r.key,
              label: label(r.key),
              values: [r.declared, r.received],
              display: (
                <>
                  {names.map((name, i) => (
                    <span key={name}>
                      {i === 1 && ' · '}
                      <span className="sr-only">{name} </span>
                      {weight(i === 0 ? r.declared : r.received)}
                    </span>
                  ))}
                </>
              ),
            }))}
            layout="stacked"
            max={Math.max(1, ...rows.map((r) => Math.max(r.declared, r.received ?? 0)))}
            onSelect={select}
            selectedKey={active?.key}
          />
        </div>
      </div>
      <div className="rounded-md bg-muted/50 p-4" aria-live="polite">
        <div className="tr-inline justify-between">
          <h3 className="text-sm font-semibold">
            {active ? label(active.key) : t('All records', 'Todos os registros')}
          </h3>
          {active && (
            <button className="tr-link underline" onClick={() => select(null)}>
              {t('Show all', 'Ver todos')}
            </button>
          )}
        </div>
        <dl className="my-3 space-y-2 tabular-nums">
          {[
            [t('Declared, awaiting weigh-in', 'Declarado, aguardando pesagem'), weight(summary.pendingKg)],
            [t('Measured minus declared', 'Pesado menos declarado'), weight(summary.delta)],
            [t('With weight and receipt', 'Com peso e comprovante'), summary.documented + ' / ' + summary.batches],
          ].map(([text, value]) => (
            <div key={text} className="flex justify-between gap-2">
              <dt>{text}</dt>
              <dd className="whitespace-nowrap font-semibold">{value}</dd>
            </div>
          ))}
        </dl>
        <p className="tr-muted">
          {t(
            'Only records with both weights count toward the difference. A dash means the reading is missing.',
            'Só registros com os dois pesos entram na diferença. O traço indica que falta a pesagem.',
          )}
        </p>
        <p className="tr-muted mt-2">
          {t('Compared', 'Comparados')} · {paired} / {summary.batches}
        </p>
      </div>
    </section>
  )
}
