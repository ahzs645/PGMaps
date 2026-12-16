import { ColumnHeader, EngineeringTable } from '@/components/ui/engineering-table'
import { TableFrame } from '@/components/ui/table-frame'
import { useState, useRef } from 'react'
import { Download, FileSpreadsheet, Printer, Upload, ExternalLink } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { ResizableSplit } from '@/components/ui/resizable-split'
import { downloadText } from '@/lib/download'
import { TraceMap } from './TraceMap'
import { WeightComparison } from './WeightComparison'
import { totals, publicCsv, ledgerCsv, sum, planned } from './model'
import { MaterialLabel, type Actions } from './shared'
import { useLanguage } from './language'

const fold = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()
function Credit() {
  const { t } = useLanguage()
  return (
    <p className="tr-muted">
      Prefeitura do Município de São Paulo · GeoSampa / SMUL / Geoinfo · SMSUB / SELIMP · SMDET ·{' '}
      <a href="https://creativecommons.org/licenses/by-sa/4.0/" rel="noreferrer" target="_blank">
        CC BY-SA 4.0
      </a>
      .{' '}
      {t(
        'Selected fields from the 2 Dec 2026 snapshot, WGS84. Site counts only. Operations, tonnage and participation are unknown.',
        'Campos selecionados da base de 2 dez. 2026, WGS84. Apenas contagens de locais. Operação, tonelagem e participação desconhecidas.',
      )}
    </p>
  )
}

export function Atlas({ p, geo, site: filter, setSite: setFilter }: Actions) {
  const { t } = useLanguage()
  const [query, setQuery] = useState('')
  const [id, setId] = useState('')
  const listRef = useRef<HTMLElement>(null)
  function select(value: string) {
    setId(value)
    listRef.current?.scrollTo({ top: 0 })
  }
  const matches = geo.filter(
    (f) =>
      (filter === 'all' || f.type === filter) &&
      fold([f.name, f.address, f.district, f.waste].join(' ')).includes(fold(query.trim())),
  )
  const active = matches.find((f) => f.id === id)
  const map = (
    <TraceMap title={'GeoSampa · ' + matches.length} project={p} facilities={matches} selected={id} onSelect={select} />
  )
  const list = (
    <section ref={listRef} className="tr-card tr-pane tr-catalogue">
      {active && (
        <div className="tr-stack tr-pad" aria-live="polite">
          <h2>{active.name}</h2>
          <span>{active.address}</span>
          <p>{active.hours}</p>
          <p>{active.waste}</p>
          <small>GeoSampa · {active.id}</small>
          <button className="tr-link" onClick={() => select('')}>
            {t('All results', 'Todos os resultados')}
          </button>
        </div>
      )}
      {!active &&
        matches.map((f) => (
          <button className="tr-item" key={f.id} onClick={() => select(f.id)}>
            <i style={{ background: f.type === 'cooperative' ? '#7252ca' : '#008973' }} />
            <span>
              <b>{f.name}</b>
              <small>{f.address}</small>
            </span>
          </button>
        ))}
      {!matches.length && <p className="tr-pad">{t('No matching sites.', 'Nenhum local encontrado.')}</p>}
    </section>
  )
  return (
    <>
      <section className="tr-card tr-heading">
        <SegmentedControl
          label={t('Facility type', 'Tipo de local')}
          value={filter}
          onChange={(v) => {
            setFilter(v)
            select('')
          }}
          fullWidth={false}
          options={[
            { value: 'all', label: t('All', 'Todos') },
            { value: 'cooperative', label: t('Cooperatives', 'Cooperativas') },
            { value: 'ecoponto', label: 'Ecopontos' },
          ]}
        />
        <input
          type="search"
          aria-label={t('Search facilities', 'Buscar locais')}
          value={query}
          placeholder={t('Name, address, material', 'Nome, endereço, material')}
          className="tr-input"
          onChange={(e) => {
            setQuery(e.target.value)
            select('')
          }}
        />
      </section>
      <ResizableSplit
        direction="row"
        splitQuery="(min-width: 1000px)"
        storageKey="trace-atlas-v1"
        className="tr-split"
        panes={[
          { id: 'trace-atlas', label: t('map', 'mapa'), size: 1.8, min: 420, content: map, stackedHeight: 440 },
          { id: 'trace-directory', label: t('sites', 'locais'), min: 260, content: list, stackedHeight: 440 },
        ]}
      />
      <Credit />
    </>
  )
}

export function Reports({ p }: Actions) {
  const { t, date, weight } = useLanguage()
  const rows = totals(p)
  const independent = p.stops.filter((s) => s.independent)
  const weighed = independent.filter((s) => p.batches.some((b) => b.stopId === s.id && b.received !== null))
  const days = p.batches
    .map((b) => b.date)
    .concat(p.date)
    .sort()
  return (
    <>
      <section className="tr-card tr-report">
        <div className="tr-heading">
          <div>
            <h2>{t('Municipal summary', 'Resumo municipal')}</h2>
            <small>
              Trace · DDC North · São Paulo · {date(days[0])} – {date(days[days.length - 1])} ·{' '}
              {t('Demo data', 'Dados simulados')}
            </small>
          </div>
          <div className="tr-inline tr-noprint">
            <Button variant="outline" onClick={() => window.print()}>
              <Printer />
              {t('Print / PDF', 'Imprimir / PDF')}
            </Button>
            <Button
              className="tr-action"
              onClick={() => downloadText(publicCsv(p), 'trace-summary-demo.csv', 'text/csv')}
            >
              <Download /> CSV
            </Button>
          </div>
        </div>
        <div className="tr-highlight">
          <div>
            <small>{t('Planned pickups', 'Coletas previstas')}</small>
            <b>{planned(p).length}</b>
          </div>
          <div>
            <small>{t('Measured', 'Pesado')}</small>
            <b>{rows.every((r) => r.received === null) ? '—' : weight(sum(rows.map((r) => r.received ?? 0)))}</b>
          </div>
          <div>
            <small>{t('Missing weights', 'Pesagens pendentes')}</small>
            <b>{sum(rows.map((r) => r.missing))}</b>
          </div>
          <div>
            <small>{t('Open reviews', 'Revisões abertas')}</small>
            <b>{sum(rows.map((r) => r.review))}</b>
          </div>
        </div>
        <WeightComparison batches={p.batches} />
        <TableFrame bordered={false} className="tr-scroll">
          <EngineeringTable variant="text">
            <thead>
              <tr>
                <ColumnHeader label="Material" />
                <ColumnHeader label={t('Planned', 'Previsto')} />
                <ColumnHeader label={t('Declared', 'Declarado')} />
                <ColumnHeader label={t('Measured', 'Pesado')} />
                <ColumnHeader label={t('Documented', 'Comprovados')} />
                <ColumnHeader label={t('Open reviews', 'Revisões')} />
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.material}>
                  <td>
                    <MaterialLabel value={r.material} />
                  </td>
                  <td>{weight(r.planned)}</td>
                  <td>{weight(r.declared)}</td>
                  <td>{weight(r.received)}</td>
                  <td>
                    {r.documented} / {r.batches}
                  </td>
                  <td>{r.review}</td>
                </tr>
              ))}
            </tbody>
          </EngineeringTable>
        </TableFrame>
        <p className="tr-participation">
          <strong>{t('Independent collectors', 'Catadores autônomos')}</strong> · {weighed.length} /{' '}
          {independent.length} {t('pickup requests weighed', 'pedidos de coleta com pesagem')}
        </p>
        <p className="tr-pad tr-muted">
          {t(
            'Planned pickups are separate from declared batches. Measured totals include available readings only. A dash means no reading. Documented batches have both weight and receipt reference. These figures do not establish final recycling or legal compliance.',
            'Coletas previstas e lotes declarados são separados. O total pesado soma apenas pesagens disponíveis. Um traço indica ausência de pesagem. Lotes comprovados têm peso e referência do comprovante. Esses dados não atestam reciclagem final nem conformidade legal.',
          )}
        </p>
      </section>
      <section className="tr-card tr-pad tr-stack tr-noprint">
        <h2>{t('Cooperative records', 'Registros da cooperativa')}</h2>
        <p>
          {t(
            'Keep these exports with the cooperative. They contain sites and references. Use the summary above for a municipal conversation.',
            'Guarde estes arquivos na cooperativa. Contêm locais e referências. Para a prefeitura, use o resumo acima.',
          )}
        </p>
        <div className="tr-inline">
          <Button variant="outline" onClick={() => downloadText(ledgerCsv(p), 'trace-ledger-demo.csv', 'text/csv')}>
            <FileSpreadsheet />
            {t('Batch ledger', 'Livro de lotes')} · CSV
          </Button>
          <Button
            variant="outline"
            onClick={() => downloadText(JSON.stringify(p, null, 2), 'trace-project-demo.json', 'application/json')}
          >
            <Download />
            {t('Trace project', 'Projeto Trace')} · JSON
          </Button>
        </div>
      </section>
    </>
  )
}

export function Sources({ go, open }: Actions) {
  const { t } = useLanguage()
  return (
    <div className="tr-stack">
      <section className="tr-card tr-pad tr-stack">
        <h2>{t('São Paulo public facilities', 'Equipamentos públicos de São Paulo')}</h2>
        <p>
          {t(
            'The public atlas contains 24 cooperative sites and 128 Ecopontos. No trips are inferred between them.',
            'O atlas público contém 24 locais de cooperativas e 128 Ecopontos. Não se inferem viagens entre eles.',
          )}
        </p>
        <Credit />
        <div className="tr-inline">
          <Button variant="outline" onClick={() => go('atlas')}>
            {t('Open atlas', 'Abrir atlas')}
          </Button>
          <a href="https://geosampa.prefeitura.sp.gov.br/" target="_blank" rel="noreferrer">
            GeoSampa <ExternalLink size={14} />
          </a>
          <a href="https://carto.com/attributions" target="_blank" rel="noreferrer">
            CARTO
          </a>
          <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">
            © OpenStreetMap · ODbL
          </a>
        </div>
      </section>
      <section className="tr-card tr-pad tr-stack">
        <h2>{t('Cooperative and manifest data', 'Dados da cooperativa e manifestos')}</h2>
        <p>
          {t(
            'Horizonte, collector roles, stops, offers, receipts and manifests are fictional. Import a Trace-format CSV to see how one movement can appear in a state system (SIGOR) and the federal system (SINIR). No government connection or filing takes place.',
            'Horizonte, perfis de coleta, locais de retirada, ofertas, comprovantes e manifestos são fictícios. Importe um CSV no formato Trace para ver um transporte registrado no sistema estadual (SIGOR) e no federal (SINIR). Não há conexão nem envio ao governo.',
          )}
        </p>
        <div className="tr-inline">
          <Button
            variant="outline"
            onClick={() => {
              go('evidence')
              open({ kind: 'import' })
            }}
          >
            <Upload />
            {t('Try an import', 'Testar importação')}
          </Button>
          <a href="https://sinir.gov.br/sistemas/mtr/" target="_blank" rel="noreferrer">
            SINIR · MTR <ExternalLink size={14} />
          </a>
        </div>
      </section>
      <section className="tr-card tr-pad tr-stack">
        <h2>{t('A proposed pilot with DDC North', 'Uma proposta de piloto com a DDC North')}</h2>
        <p>
          {t(
            'The cooperative chooses what to record and share. Local partners validate terminology, workflows and document rules. DDC North can map an authorized export, test duplicate handling and build a reporting view for the municipality.',
            'A cooperativa escolhe o que registrar e compartilhar. Parceiros locais validam a linguagem, os processos e as regras documentais. A DDC North pode mapear dados autorizados, testar duplicidades e criar relatórios para o município.',
          )}
        </p>
        <p>
          {t(
            'Start with one cooperative and one material. Compare time spent entering data, missing receipts and net offers per kilogram before expanding.',
            'Começar com uma cooperativa e um material. Comparar o tempo de registro, os comprovantes ausentes e as ofertas líquidas por quilo antes de ampliar.',
          )}
        </p>
      </section>
    </div>
  )
}
