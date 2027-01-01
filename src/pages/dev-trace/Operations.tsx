import { ColumnHeader, EngineeringTable } from '@/components/ui/engineering-table'
import { TableFrame } from '@/components/ui/table-frame'
import { useState } from 'react'
import { Truck, Download, ChevronsRight, CheckCircle2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { ResizableSplit } from '@/components/ui/resizable-split'
import { FORM_INPUT_CLASS, FormField } from '@/components/ui/form-field'
import { StatGroup } from '@/components/ui/stat-group'
import { cn } from '@/lib/utils'
import { Slider } from '@/components/ui/slider'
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
        <Button variant="outline" size="sm" onClick={() => saveRoute(p, optimize)}>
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
  const [from, setFrom] = useState<string | null>(null)
  const value = quote.replace(',', '.')
  const cost = freight.replace(',', '.')
  const valid = [value, cost].every((s) => /^\d+(\.\d{1,2})?$/.test(s) && Number(s) <= 1e6)
  const gross = stock && valid ? Math.round(stock * Number(value) * 100) / 100 : null
  const net = gross !== null ? Math.round((gross - Number(cost)) * 100) / 100 : null
  // The price per kg the counteroffer needs, after its delivery cost, to beat the best eligible net.
  const toBeat =
    stock && best && /^\d+(\.\d{1,2})?$/.test(cost) ? Math.ceil(((best.net! + Number(cost)) / stock) * 100) / 100 : null
  const topPrice = Math.max(...buyers.map((b) => b.pricePerKg)) * 2
  function startFrom(id: string) {
    const buyer = buyers.find((b) => b.id === id)
    if (!buyer) return
    setFrom(id)
    setQuote(buyer.pricePerKg.toFixed(2))
    setFreight(buyer.deliveryCost.toFixed(2))
  }
  const offersCard = (
    <section className="tr-card flex min-h-0 flex-col">
      <div className="tr-heading">
        <h2>{t('Compare buyer offers', 'Comparar propostas')}</h2>
        <MaterialSelect
          value={choice}
          onChange={(m) => {
            choose(m)
            setQuote('')
            setFreight('')
            setFrom(null)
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
      <TableFrame bordered={false} className="tr-scroll min-h-0 flex-1">
        <EngineeringTable variant="text" selectedTone="primary">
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
              <tr key={b.id} onClick={() => startFrom(b.id)} aria-selected={from === b.id}>
                <td>
                  <button title={t('Use these terms in the counteroffer', 'Usar estes termos na contraproposta')}>
                    <b>{b.name}</b>
                  </button>
                  {b === best && (
                    <small className="tr-green">
                      <CheckCircle2 size={14} />
                      {t('Best net', 'Melhor valor')}
                    </small>
                  )}
                  {!b.eligible && (
                    <small>
                      {stock === null
                        ? t('No weight yet', 'Sem pesagem')
                        : t('Below minimum', 'Abaixo do mínimo') +
                          ' · ' +
                          weight(b.minimumKg - stock) +
                          t(' short', ' a menos')}
                    </small>
                  )}
                </td>
                <td>{price(b.pricePerKg)}</td>
                <td>
                  <span className="flex items-center gap-2">
                    {weight(b.minimumKg)}
                    {stock !== null && (
                      <span
                        className="h-1.5 w-12 overflow-hidden rounded-full bg-muted"
                        title={Math.min(100, Math.round((stock / b.minimumKg) * 100)) + '%'}
                      >
                        <span
                          className={'block h-full ' + (b.eligible ? 'bg-emerald-600' : 'bg-amber-500')}
                          style={{ width: Math.min(100, (stock / b.minimumKg) * 100) + '%' }}
                        />
                      </span>
                    )}
                  </span>
                </td>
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
          'Illustrative prices for one unsold lot. Only measured weights count. Select a buyer to start a counteroffer from its terms. A negative net means delivery costs exceed the offer.',
          'Preços fictícios para um lote ainda não vendido. Só pesagens entram no estoque. Escolha um comprador para simular a partir das condições dele. Um valor negativo indica que o frete supera a oferta.',
        )}
      </p>
    </section>
  )
  const counter = (
    <section className="tr-card tr-pad tr-stack">
      <h2>{t('Test a counteroffer', 'Simular contraproposta')}</h2>
      <div className="flex flex-wrap gap-1.5">
        {buyers.map((b) => (
          <Button
            key={b.id}
            size="sm"
            variant={from === b.id ? 'secondary' : 'outline'}
            onClick={() => startFrom(b.id)}
          >
            {b.name}
          </Button>
        ))}
      </div>
      <FormField label={t('Price (R$/kg)', 'Preço (R$/kg)')} labelClassName="font-medium text-foreground">
        <div className="flex items-center gap-3">
          <Slider
            min={0}
            max={topPrice}
            step={0.05}
            value={[/^\d+(\.\d{1,2})?$/.test(value) ? Number(value) : 0]}
            aria-label={t('Price (R$/kg)', 'Preço (R$/kg)')}
            onValueChange={([next]) => setQuote(next.toFixed(2))}
          />
          <input
            className={cn(FORM_INPUT_CLASS, 'w-24 shrink-0 tabular-nums')}
            inputMode="decimal"
            value={quote}
            placeholder="0.00"
            onChange={(e) => setQuote(e.target.value)}
          />
        </div>
      </FormField>
      <FormField label={t('Delivery (R$)', 'Frete (R$)')} labelClassName="font-medium text-foreground">
        <div className="flex items-center gap-3">
          <Slider
            min={0}
            max={500}
            step={5}
            value={[/^\d+(\.\d{1,2})?$/.test(cost) ? Number(cost) : 0]}
            aria-label={t('Delivery (R$)', 'Frete (R$)')}
            onValueChange={([next]) => setFreight(next.toFixed(2))}
          />
          <input
            className={cn(FORM_INPUT_CLASS, 'w-24 shrink-0 tabular-nums')}
            inputMode="decimal"
            value={freight}
            placeholder="0.00"
            onChange={(e) => setFreight(e.target.value)}
          />
        </div>
      </FormField>
      <div aria-live="polite">
        <StatGroup
          variant="tiles"
          size="sm"
          columns={2}
          items={[
            { label: t('Gross', 'Bruto'), value: gross === null ? '—' : price(gross) },
            {
              label: t('Net return', 'Valor líquido'),
              value: net === null ? '—' : price(net),
              tone: net === null ? 'muted' : net < 0 ? 'danger' : 'default',
            },
            {
              label: t('vs. best offer', 'vs. melhor oferta'),
              value: best && net !== null ? (net - best.net! > 0 ? '+' : '') + price(net - best.net!) : '—',
              tone: !best || net === null ? 'muted' : net - best.net! >= 0 ? 'success' : 'warning',
            },
            {
              label: t('Price to beat best', 'Preço para superar'),
              value: toBeat === null ? '—' : price(toBeat) + '/kg',
            },
          ]}
        />
      </div>
      {stock === null && (
        <p className="tr-muted">
          {t(
            'Record a weigh-in for this material to price a sale.',
            'Registre uma pesagem deste material para cotar a venda.',
          )}
        </p>
      )}
      {quote && freight && !valid && (
        <p role="alert" className="tr-error">
          {t(
            'Enter non-negative amounts with up to two decimal places.',
            'Use valores não negativos com até duas casas decimais.',
          )}
        </p>
      )}
    </section>
  )
  return (
    <div className="grid min-h-0 flex-1 gap-3 xl:grid-cols-[minmax(0,1fr)_24rem]">
      {offersCard}
      <div className="flex min-h-0 flex-col gap-3">{counter}</div>
    </div>
  )
}
