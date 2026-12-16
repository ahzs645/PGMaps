import { ColumnHeader, EngineeringTable } from '@/components/ui/engineering-table'
import { TableFrame } from '@/components/ui/table-frame'
import { useState } from 'react'
import { Truck, Download, ChevronsRight, CheckCircle2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { ResizableSplit } from '@/components/ui/resizable-split'
import { FormField } from '@/components/ui/form-field'
import { downloadText } from '@/lib/download'
import { clock, csv, plan, offers } from './model'
import { useLanguage } from './language'
import { MaterialSelect, type Actions } from './shared'
import { TraceMap } from './TraceMap'

export function saveRoute(p: Actions['p'], optimize: boolean) {
  const { routes, unserved } = plan(p, optimize)
  downloadText(
    csv([
      [
        'scope',
        'vehicle',
        'sequence',
        'site',
        'estimated_kg',
        'capacity_kg',
        'tour_km',
        'estimated_arrival',
        'estimated_return',
      ],
      ...routes.flatMap((r) =>
        r.stops.map((s, i) => [
          'TRACE_DEMO',
          r.vehicle.name,
          i + 1,
          s.name,
          s.estimatedKg,
          r.vehicle.capacityKg,
          r.km.toFixed(2),
          clock(r.arrivals[i]),
          clock(r.minutes),
        ]),
      ),
      ...unserved.map((s) => ['TRACE_DEMO', 'UNASSIGNED', null, s.name, s.estimatedKg, null, null, null, null]),
    ]),
    'trace-routes-demo.csv',
    'text/csv',
  )
}

export function Routes({ p, open, update, optimize, opt }: Actions) {
  const { t, num, price, weight } = useLanguage()
  const { routes, unserved, km, baseline, cost } = plan(p, optimize)
  const map = (
    <TraceMap
      title={t('Vehicle routes', 'Rotas dos veículos')}
      project={p}
      mode="routes"
      optimize={optimize}
      onSelect={(id) => open({ kind: 'pickup', stop: p.stops.find((s) => s.id === id)! })}
      actions={
        <SegmentedControl
          label={t('Stop order', 'Ordem')}
          value={optimize ? 'short' : 'base'}
          options={[
            { value: 'base', label: t('List order', 'Lista') },
            { value: 'short', label: t('Shorter tour', 'Mais curta') },
          ]}
          onChange={(v) => opt(v === 'short')}
        />
      }
    />
  )
  const list = (
    <section className="tr-card tr-pane">
      <div className="tr-heading">
        <h2>{t('Fleet capacity', 'Capacidade da frota')}</h2>
      </div>
      {p.vehicles.map((v, i) => {
        const route = routes.find((r) => r.vehicle === v)
        return (
          <div className="tr-vehicle" key={v.id}>
            <div className="tr-inline">
              <Truck color={v.color} size={19} />
              <label>
                <input
                  type="checkbox"
                  checked={v.enabled}
                  onChange={() =>
                    update({ ...p, vehicles: p.vehicles.map((x) => (x === v ? { ...x, enabled: !x.enabled } : x)) })
                  }
                />{' '}
                {t('Vehicle', 'Veículo')} {i + 1}
              </label>
              <strong>{weight(v.capacityKg)}</strong>
            </div>
            <input
              disabled={!v.enabled}
              type="range"
              min={100}
              max={2000}
              step={50}
              value={v.capacityKg}
              aria-label={t('Capacity', 'Capacidade') + ' ' + (i + 1)}
              onChange={(e) =>
                update({ ...p, vehicles: p.vehicles.map((x) => (x === v ? { ...x, capacityKg: +e.target.value } : x)) })
              }
            />
            {route && (
              <>
                <small>
                  {weight(route.load)} · {num(route.km, 1)} km · 08:00 → {clock(route.minutes)}
                </small>
                {route.stops.map((s, i) => (
                  <button key={s.id} className="tr-step" onClick={() => open({ kind: 'pickup', stop: s })}>
                    <b style={{ color: v.color }}>{i + 1}</b>
                    <time>{clock(route.arrivals[i])}</time>
                    {s.name}
                    <span>{weight(s.estimatedKg)}</span>
                  </button>
                ))}
              </>
            )}
          </div>
        )
      })}
    </section>
  )
  return (
    <>
      <section className="tr-card tr-heading">
        <div>
          <h2>{t('Same pickups, same loads', 'Mesmas coletas e cargas')}</h2>
          <small>{t('List order vs. chosen tour', 'Ordem da lista e rota selecionada')}</small>
        </div>
        <div className="tr-inline tr-numbers">
          {num(baseline, 1)} km <ChevronsRight /> <b>{num(km, 1)} km</b>
        </div>
        <div>
          {price(cost)}
          <small>{t('Estimated cost', 'Custo estimado')}</small>
        </div>
        <Button variant="outline" onClick={() => saveRoute(p, optimize)}>
          <Download /> CSV
        </Button>
      </section>
      {unserved.length > 0 && (
        <div className="tr-alert" role="status">
          <b>
            {t('Unassigned', 'Sem veículo')} ({unserved.length})
          </b>{' '}
          · {unserved.map((s) => s.name).join(', ')}
        </div>
      )}
      <ResizableSplit
        direction="row"
        splitQuery="(min-width: 1000px)"
        className="tr-split"
        storageKey="trace-routes-v1"
        panes={[
          { id: 'trace-plan', label: t('map', 'mapa'), content: map, min: 450, size: 1.75, stackedHeight: 450 },
          { id: 'trace-fleet', label: t('vehicles', 'veículos'), content: list, min: 300, stackedHeight: 'auto' },
        ]}
      />
      <p className="tr-muted">
        {t(
          'Planning estimates only. Vehicles leave at 08:00 and return to the cooperative. Times show estimated arrivals. The model uses straight-line distance × 1.25, 24 km/h, service time and R$ 3.80/km. It compares list order with nearest neighbour for each fixed load. No street navigation or traffic.',
          'Estimativas para planejamento. Saída às 08:00 e retorno à cooperativa. Horários de chegada estimados. O modelo usa distância em linha reta × 1,25, 24 km/h, tempo de atendimento e R$ 3,80/km. Compara a ordem da lista com o vizinho mais próximo por carga. Sem navegação viária ou trânsito.',
        )}
      </p>
    </>
  )
}

export function Market({ p, choice, choose }: Actions) {
  const { t, price, weight } = useLanguage()
  const buyers = offers(p, choice)
  const best = buyers.find((b) => b.eligible)
  const stock = buyers[0].stock
  const [quote, setQuote] = useState('')
  const [freight, setFreight] = useState('')
  const value = quote.replace(',', '.')
  const cost = freight.replace(',', '.')
  const valid = [value, cost].every((s) => /^\d+(\.\d{1,2})?$/.test(s) && Number(s) <= 1e6)
  const net = stock && valid ? Math.round((stock * Number(value) - Number(cost)) * 100) / 100 : null
  return (
    <>
      <section className="tr-card">
        <div className="tr-heading">
          <h2>{t('Compare buyer offers', 'Comparar propostas')}</h2>
          <MaterialSelect
            value={choice}
            onChange={(m) => {
              choose(m)
              setQuote('')
              setFreight('')
            }}
          />
        </div>
        <div className="tr-highlight">
          <div>
            <small>{t('Weighed stock', 'Estoque pesado')}</small>
            <b>{weight(stock)}</b>
          </div>
          <div>
            <small>{t('Highest eligible net', 'Maior valor líquido elegível')}</small>
            <b>{best ? price(best.net!) : '—'}</b>
          </div>
          <div>
            <small>{t('Buyer', 'Comprador')}</small>
            <b>{best?.name ?? t('No eligible offer', 'Nenhuma proposta elegível')}</b>
          </div>
        </div>
        <TableFrame bordered={false} className="tr-scroll">
          <EngineeringTable variant="text">
            <thead>
              <tr>
                <ColumnHeader label={t('Buyer', 'Comprador')} />
                <ColumnHeader label="R$ / kg" />
                <ColumnHeader label={t('Minimum', 'Mínimo')} />
                <ColumnHeader label={t('Gross', 'Bruto')} />
                <ColumnHeader label={t('Delivery', 'Frete')} />
                <ColumnHeader label={t('Net', 'Líquido')} />
                <ColumnHeader label={t('Payment', 'Pagamento')} />
              </tr>
            </thead>
            <tbody>
              {buyers.map((b) => (
                <tr key={b.id}>
                  <td>
                    <b>{b.name}</b>
                    {b === best && (
                      <small className="tr-green">
                        <CheckCircle2 size={14} />
                        {t('Best net', 'Melhor valor')}
                      </small>
                    )}
                    {!b.eligible && (
                      <small>
                        {stock === null ? t('No weight yet', 'Sem pesagem') : t('Below minimum', 'Abaixo do mínimo')}
                      </small>
                    )}
                  </td>
                  <td>{price(b.pricePerKg)}</td>
                  <td>{weight(b.minimumKg)}</td>
                  <td>{b.eligible ? price(b.gross!) : '—'}</td>
                  <td>{price(b.deliveryCost)}</td>
                  <td>
                    <b>{b.eligible ? price(b.net!) : '—'}</b>
                  </td>
                  <td>
                    {b.paymentDays} {t('days', 'dias')}
                  </td>
                </tr>
              ))}
            </tbody>
          </EngineeringTable>
        </TableFrame>
        <p className="tr-pad tr-muted">
          {t(
            'Illustrative prices for one unsold lot. Only measured weights count. Confirm grade, evidence and buyer terms before selling. A negative net means delivery costs exceed the offer.',
            'Preços fictícios para um lote ainda não vendido. Só pesagens entram no estoque. Confirme a qualidade, os documentos e as condições antes da venda. Um valor negativo indica que o frete supera a oferta.',
          )}
        </p>
      </section>
      <section className="tr-card tr-pad tr-stack">
        <h2>{t('Test a counteroffer', 'Simular contraproposta')}</h2>
        <div className="tr-inline">
          <FormField label={t('Price (R$/kg)', 'Preço (R$/kg)')}>
            <input
              className="tr-input"
              inputMode="decimal"
              value={quote}
              placeholder="0.00"
              onChange={(e) => setQuote(e.target.value)}
            />
          </FormField>
          <FormField label={t('Delivery (R$)', 'Frete (R$)')}>
            <input
              className="tr-input"
              inputMode="decimal"
              value={freight}
              placeholder="0.00"
              onChange={(e) => setFreight(e.target.value)}
            />
          </FormField>
          <div aria-live="polite">
            <small>{t('Net return', 'Valor líquido')}</small>
            <strong>{net === null ? '—' : price(net)}</strong>
            {best && net !== null && (
              <small>
                {price(net - best.net!)} {t('vs. best offer', 'vs. melhor oferta')}
              </small>
            )}
          </div>
        </div>
        {quote && freight && !valid && (
          <p role="alert">
            {t(
              'Enter non-negative amounts with up to two decimal places.',
              'Use valores não negativos com até duas casas decimais.',
            )}
          </p>
        )}
      </section>
    </>
  )
}
