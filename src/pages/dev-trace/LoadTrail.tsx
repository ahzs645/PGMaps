import { useMemo, useState } from 'react'
import {
  ArrowLeft,
  Camera,
  CircleAlert,
  Clock3,
  FileText,
  PackageCheck,
  ReceiptText,
  Scale,
  ShoppingCart,
  Truck,
  Warehouse,
} from 'lucide-react'
import { WorkspacePointMap } from '@/components/map/WorkspacePointMap'
import { Button } from '@/components/ui/button'
import { RecordTimeline } from '@/components/ui/record-timeline'
import { ResizableSplit } from '@/components/ui/resizable-split'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { TilePane } from '@/components/ui/tiled-workspace'
import { journeyDetails, loadIds, kgCo2PerLitre, litresPer100km, type LoadId } from './journeys'
import { translations, useLanguage } from './language'

function describe(id: LoadId, lang: ReturnType<typeof useLanguage>['lang']) {
  const { t, num } = translations(lang)
  const trail = journeyDetails(id)
  const names = {
    paper: [
      t('Public market', 'Mercado público'),
      t('Cooperative A', 'Cooperativa A'),
      t('Paper mill', 'Fábrica de papel'),
    ],
    glass: [t('Restaurants', 'Restaurantes'), t('Cooperative B', 'Cooperativa B'), t('Glassworks', 'Fábrica de vidro')],
    cardboard: [t('Local shops', 'Comércio local'), t('Cooperative A', 'Cooperativa A')],
    plastic: [
      t('Supermarket', 'Supermercado'),
      t('Cooperative A', 'Cooperativa A'),
      t('Upcycling workshop', 'Oficina de reaproveitamento'),
    ],
  }[id]
  const modes = {
    cart: t('Handcart', 'Carrinho'),
    smallTruck: t('Small truck', 'Caminhão pequeno'),
    largeTruck: t('Large truck', 'Caminhão grande'),
  }
  const style = {
    recorded: { key: 'recorded', label: t('Recorded', 'Registrado'), color: '#087d71' },
    warning: { key: 'warning', label: t('Review', 'Revisar'), color: '#c15b0c' },
    pending: { key: 'pending', label: t('In transit', 'Em trânsito'), color: '#3265ca' },
  }
  const points = trail.places.map((point, index) => {
    const records = trail.steps.filter((step) => step.place === index)
    const group = records.some((s) => s.status === 'pending')
      ? 'pending'
      : records.some((s) => s.status || (s.kind === 'pickup' && !s.photo))
        ? 'warning'
        : 'recorded'
    return { ...point, id: String(index), sequence: index + 1, group, name: names[index], detail: style[group].label }
  })
  const groups = Object.values(style).filter((g) => points.some((point) => point.group === g.key))
  const connections = trail.routes.map((r, i) => ({
    group: points[i + 1].group,
    path: r.path,
    dashed: points[i + 1].group !== 'recorded',
  }))
  const distance = (km: number) => num(km, 2) + ' km'
  const replay = {
    id,
    label: t('Route replay', 'Reprodução da rota'),
    distanceKm: trail.km,
    formatDistance: distance,
    path: trail.routes.flatMap((leg) => leg.path),
  }
  return { trail, points, groups, connections, replay, names, modes, distance }
}

export function LoadTrail({ id, change, back }: { id: LoadId; change: (v: LoadId) => void; back: () => void }) {
  const { t, lang, date, num, weight } = useLanguage()
  const { trail, points, groups, connections, replay, names, modes, distance } = useMemo(
    () => describe(id, lang),
    [id, lang],
  )
  const [selection, select] = useState({ id, index: 0 })
  const selected = selection.id === id ? selection.index : 0
  const setSelected = (index: number) => select({ id, index })
  const active = trail.steps[selected] ?? trail.steps[0]
  const labels = {
    paper: t('Paper', 'Papel'),
    glass: t('Glass', 'Vidro'),
    cardboard: t('Cardboard', 'Papelão'),
    plastic: t('Plastic', 'Plástico'),
  }
  const stages = {
    pickup: t('Collected', 'Coleta'),
    weigh: t('Weigh-in', 'Pesagem'),
    sort: t('Sorted', 'Triagem'),
    invoice: t('Invoice', 'Nota fiscal'),
    delivery: t('Buyer receipt', 'Recebimento pelo comprador'),
  }
  const icons = {
    pickup: id === 'cardboard' ? ShoppingCart : Truck,
    weigh: Scale,
    sort: Warehouse,
    invoice: ReceiptText,
    delivery: PackageCheck,
  }
  const leg = active.place > 0 ? trail.routes[active.place - 1] : undefined
  const summaries = {
    paper: t(
      'Five records link the market to the mill. Compare the invoice with the final scale ticket.',
      'Cinco registros ligam o mercado à fábrica. Compare a nota fiscal com o último tíquete de pesagem.',
    ),
    glass: t(
      'No scale ticket at the cooperative. The buyer recorded ' +
        weight(Math.abs(trail.delta ?? 0)) +
        ' less than invoiced.',
      'Falta a pesagem da cooperativa. O comprador registrou ' +
        weight(Math.abs(trail.delta ?? 0)) +
        ' a menos que a nota.',
    ),
    cardboard: t(
      'The collector used a handcart. The cooperative weighed the load on arrival.',
      'O catador usou um carrinho. A cooperativa pesou o material na chegada.',
    ),
    plastic: t(
      'The buyer receipt is still expected. The dashed leg shows the planned delivery.',
      'O recebimento ainda está previsto. O trecho tracejado mostra a entrega planejada.',
    ),
  }
  const records = trail.steps.map((step, index) => {
    const missingPhoto = step.kind === 'pickup' && !step.photo
    const pending = step.status === 'pending'
    const warning = step.status === 'missing' || step.status === 'mismatch' || missingPhoto
    const Icon = pending ? Clock3 : warning ? CircleAlert : icons[step.kind]
    const detail = {
      pickup: missingPhoto
        ? t('No collection photo on file.', 'Sem foto da coleta.')
        : t('The first weight is an estimate from the pickup.', 'O primeiro peso é uma estimativa da coleta.'),
      weigh:
        step.status === 'missing'
          ? t(
              'Ask for the original ticket before reconciling the invoice.',
              'Solicite o tíquete original antes de conferir a nota.',
            )
          : t('The scale ticket records the incoming weight.', 'O tíquete registra o peso na entrada.'),
      sort: t('Only the separated material goes on the invoice.', 'Só o material separado entra na nota fiscal.'),
      invoice: t(
        'Compare this quantity with the buyer’s independent reading.',
        'Compare a quantidade com a pesagem do comprador.',
      ),
      delivery: pending
        ? t('Await confirmation from the buyer.', 'Aguarde a confirmação do comprador.')
        : t('Received minus invoiced', 'Recebido menos faturado') + ' · ' + weight(trail.delta),
    }
    return {
      id: String(index),
      title: stages[step.kind],
      icon: <Icon />,
      status: pending ? ('pending' as const) : warning ? ('warning' as const) : undefined,
      value: pending
        ? t('Pending', 'Pendente')
        : step.status === 'missing'
          ? t('Missing', 'Ausente')
          : weight(step.kg ?? null),
      meta: (
        <>
          {step.place + 1} · {names[step.place]}{' '}
          {step.day && (
            <>
              {' '}
              · {date(step.day)} · {step.time}
            </>
          )}
          <span className="flex flex-wrap gap-x-3">
            {step.ref && (
              <span className="inline-flex items-center gap-1">
                <FileText size={12} />
                {step.ref}
              </span>
            )}
            {step.photo && (
              <span className="inline-flex items-center gap-1">
                <Camera size={12} />
                {t('Sample photo reference', 'Referência de foto simulada')}
              </span>
            )}
            {missingPhoto && <span>{t('No photo', 'Sem foto')}</span>}
            {step.status === 'mismatch' && (
              <span className="font-semibold text-amber-700 dark:text-amber-400">
                {t('Weight mismatch', 'Divergência de peso')}
              </span>
            )}
          </span>
        </>
      ),
      detail: detail[step.kind],
    }
  })
  const map = (
    <TilePane
      title={t('Route replay', 'Reprodução da rota')}
      className="h-full"
      window={null}
      cornerKey="trace-journey-map"
    >
      {() => (
        <WorkspacePointMap
          sourceKey="trace-journey"
          title={t('Handover sites', 'Locais de transferência')}
          points={points}
          groups={groups}
          connections={connections}
          replay={replay}
          selected={String(active.place)}
          centerOnSelect={false}
          onSelect={(key) => setSelected(trail.steps.findIndex((s) => String(s.place) === key))}
        />
      )}
    </TilePane>
  )
  const list = (
    <section className="tr-card tr-pane p-3">
      <h2 className="mb-2 px-1 text-sm font-semibold">{t('Handover records', 'Registros de transferência')}</h2>
      <p className="mb-3 px-1 text-sm leading-5">{summaries[id]}</p>
      <RecordTimeline
        entries={records}
        label={t('Handover records', 'Registros de transferência')}
        selected={String(selected)}
        onSelect={(s) => setSelected(Number(s))}
      />
      {leg && (
        <p className="mt-2 border-t px-2 pt-3 text-xs text-muted-foreground">
          {t('Arrival at', 'Chegada a')} {names[active.place]} · {modes[leg.mode]} · {distance(leg.km)} ·{' '}
          {num(leg.litres, 2)} L
        </p>
      )}
    </section>
  )
  return (
    <>
      <section className="tr-card tr-heading">
        <div>
          <h2>{t('Follow a load', 'Acompanhar lote')} · Porto Alegre</h2>
          <small>
            {t('Simulated cases excluded from São Paulo totals.', 'Casos simulados fora dos totais de São Paulo.')}
          </small>
        </div>
        <SegmentedControl<LoadId>
          label={t('Sample load', 'Lote de exemplo')}
          className="max-sm:grid max-sm:w-full max-sm:grid-cols-2"
          value={id}
          options={loadIds.map((value) => ({ value, label: labels[value] }))}
          onChange={change}
        />
        <Button variant="outline" size="sm" onClick={back}>
          <ArrowLeft />
          {t('São Paulo register', 'Registros de São Paulo')}
        </Button>
      </section>
      <ResizableSplit
        direction="row"
        className="tr-split"
        storageKey="trace-load-v1"
        splitQuery="(min-width: 1000px)"
        panes={[
          { id: 'trace-road', label: t('map', 'mapa'), min: 370, size: 1.6, content: map, stackedHeight: 420 },
          {
            id: 'trace-timeline',
            label: t('records', 'registros'),
            min: 300,
            size: 1,
            content: list,
            stackedHeight: 'auto',
          },
        ]}
      />
      <section className="tr-card tr-pad">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <small>{t('Planned road distance', 'Distância viária prevista')}</small>
            <strong className="text-base">{distance(trail.km)}</strong>
          </div>
          <div>
            <small>{t('Transport', 'Transporte')}</small>
            <strong>{[...new Set(trail.routes.map((r) => modes[r.mode]))].join(' → ')}</strong>
          </div>
          <div>
            <small>{t('Estimated diesel', 'Diesel estimado')}</small>
            <strong className="text-base">{num(trail.litres, 2)} L</strong>
          </div>
          <div>
            <small>{t('Estimated transport CO₂', 'CO₂ estimado no trajeto')}</small>
            <strong className="text-base">{weight(Math.round(trail.co2 * 100) / 100)}</strong>
          </div>
          <details className="basis-full text-xs text-muted-foreground">
            <summary className="cursor-pointer">
              {t('Assumptions and route source', 'Premissas e fonte das rotas')}
            </summary>
            <p className="mt-2">
              {t(
                'Saved OSRM driving routes, including a proxy for the handcart. Replay illustrates the planned path, with no GPS tracking. Assumed diesel per 100 km for small and large trucks',
                'Rotas viárias do OSRM, inclusive uma aproximação para o carrinho. A reprodução ilustra o trajeto previsto, sem rastreamento por GPS. Consumo por 100 km para caminhões pequenos e grandes',
              )}{' '}
              · {litresPer100km.smallTruck} / {litresPer100km.largeTruck} L · {num(kgCo2PerLitre, 2)} kg CO₂/L ·{' '}
              {t('Handcart', 'Carrinho')} 0 L.{' '}
              {t('Illustrative factors for transport only.', 'Fatores ilustrativos apenas para transporte.')} ©{' '}
              <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">
                OpenStreetMap
              </a>
              .
            </p>
          </details>
        </div>
      </section>
    </>
  )
}
