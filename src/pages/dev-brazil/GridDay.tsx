/** What was out of the ordinary on the grid that day: plants with much of them out, and lines with fire by them. */
import { useState } from 'react'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { ResultRow } from '@/components/ui/result-list'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { useLanguage } from '../dev-trace/language'
import { outTotal, type Conditions, type LineNearFire, type LineStretches, type PlantOut } from './conditions'
import type { Position } from './data'
import { FIRE_COLOR, FUELS, OUT_COLOR, shortName } from './model'
import type { Selection } from './selection'

const FIRST = 5
const MORE = 10

/** A line drawn straight from end to end, lit where fire was by it. */
function LineStrip({ along, current }: { along: LineStretches; current?: number }) {
  return (
    <span className="relative block h-2.5" aria-hidden="true">
      <span className="absolute inset-x-0 top-1/2 h-0.5 -translate-y-1/2 rounded-full bg-muted-foreground/40" />
      {along.stretches.map(({ from, to }, i) => (
        <span
          key={from}
          className="absolute inset-y-0 min-w-[3px] rounded-[1px]"
          style={{
            left: `${from * 100}%`,
            width: `${(to - from) * 100}%`,
            backgroundColor: FIRE_COLOR,
            opacity: current === undefined || current === i ? 1 : 0.35,
          }}
        />
      ))}
    </span>
  )
}

/** On a line's card: where along it the fires were, and buttons that take the map from one to the next. */
export function LineFires({ along, onGo }: { along: LineStretches; onGo: (at: Position) => void }) {
  const { t, num } = useLanguage()
  const [current, setCurrent] = useState<number>()
  const { stretches, km, start } = along
  const shown = current === undefined ? null : stretches[current]
  const go = (step: number) => {
    const next = current === undefined ? 0 : (current + step + stretches.length) % stretches.length
    setCurrent(next)
    onGo(stretches[next].at)
  }
  const total = stretches.reduce((sum, { count }) => sum + count, 0)
  const seen = (count: number) => `${num(count)} ${count === 1 ? t('detection', 'foco') : t('detections', 'focos')}`
  return (
    <div className="mt-3 border-t pt-3">
      <p className="text-xs font-medium">{t('Fire along the line', 'Fogo ao longo da linha')}</p>
      <div className="mt-2">
        <LineStrip along={along} current={current} />
      </div>
      <p className="mt-1 flex justify-between text-2xs tabular-nums text-muted-foreground">
        <span>{start === 'west' ? t('West end', 'Ponta oeste') : t('North end', 'Ponta norte')}</span>
        <span>{num(km, 0)} km</span>
      </p>
      <div className="mt-1 flex items-center gap-1">
        <p className="min-w-0 flex-1 text-xs text-muted-foreground" aria-live="polite">
          {shown
            ? `km ${num(shown.fromKm, 0)} ${t('to', 'a')} ${num(shown.toKm, 0)}, ${seen(shown.count)}`
            : `${seen(total)}, ${num(stretches.length)} ${stretches.length === 1 ? t('stretch', 'trecho') : t('stretches', 'trechos')}`}
        </p>
        <Button
          type="button"
          size="icon-xs"
          variant="outline"
          aria-label={t('Previous stretch', 'Trecho anterior')}
          onClick={() => go(-1)}
        >
          <ChevronLeft className="size-4" aria-hidden="true" />
        </Button>
        <Button
          type="button"
          size="icon-xs"
          variant="outline"
          aria-label={t('Next stretch', 'Próximo trecho')}
          onClick={() => go(1)}
        >
          <ChevronRight className="size-4" aria-hidden="true" />
        </Button>
      </div>
    </div>
  )
}

export function GridDay({
  conditions,
  plants,
  lines,
  selected,
  onPick,
}: {
  conditions: Conditions
  plants: readonly PlantOut[]
  lines: readonly LineNearFire[]
  selected: Selection | null
  onPick: (item: PlantOut | LineNearFire) => void
}) {
  const { t, num, date } = useLanguage()
  const [view, setView] = useState<'plants' | 'lines'>('plants')
  const [limit, setLimit] = useState(FIRST)
  const total = outTotal(conditions)
  const items = view === 'plants' ? plants : lines
  const gw = (mw: number) => num(mw / 1000, 1)
  return (
    <>
      <SegmentedControl
        label={t('What to list', 'O que listar')}
        value={view}
        options={[
          { value: 'plants', label: t('Plants out', 'Usinas fora') },
          { value: 'lines', label: t('Lines near fire', 'Linhas perto de fogo') },
        ]}
        onChange={(next) => {
          setView(next)
          setLimit(FIRST)
        }}
      />
      <p className="mt-2 text-xs text-muted-foreground">
        {view === 'plants'
          ? t(
              `${gw(total.out)} of ${gw(total.installed)} GW was out of service at 23:00 on ${date(conditions.plantDate)}. Plants with 25% or more out:`,
              `${gw(total.out)} de ${gw(total.installed)} GW estavam fora de serviço às 23h de ${date(conditions.plantDate)}. Usinas com 25% ou mais fora:`,
            )
          : t(
              `${num(conditions.lines.size)} lines had fire within 2 km on ${date(conditions.date)}. Each bar is the line from end to end.`,
              `${num(conditions.lines.size)} linhas tiveram fogo a até 2 km em ${date(conditions.date)}. Cada barra é a linha de ponta a ponta.`,
            )}
      </p>
      <ul className="mt-2 divide-y rounded-md border">
        {items.slice(0, limit).map((item) => (
          <li key={item.id}>
            <ResultRow
              className="py-2"
              selected={selected?.type === item.type && selected.id === item.id}
              title={item.type === 'plant' ? shortName(item.item.name) : item.name.replace(/^LT /, '')}
              trailing={
                item.type === 'plant' ? (
                  // One width, so the bars beside it all have the same length.
                  <span className="inline-block min-w-[4.75rem]">{num(item.out)} MW</span>
                ) : (
                  num(item.count)
                )
              }
              meta={
                item.type === 'plant' ? (
                  <>
                    <span className="flex h-1.5 overflow-hidden rounded-full bg-muted-foreground/25" aria-hidden="true">
                      <span style={{ width: `${item.share * 100}%`, backgroundColor: OUT_COLOR }} />
                    </span>
                    <span className="mt-1 block">
                      {num(item.share * 100, 0)}% {t('of', 'de')} {num(item.installed)} MW,{' '}
                      {t(...FUELS[item.item.fuel].label).toLowerCase()}
                    </span>
                  </>
                ) : (
                  <>
                    <LineStrip along={item.along} />
                    <span className="mt-0.5 block">
                      {num(item.along.km, 0)} km,{' '}
                      {item.count === 1
                        ? t('1 detection', '1 foco')
                        : t(`${num(item.count)} detections`, `${num(item.count)} focos`)}
                    </span>
                  </>
                )
              }
              onClick={() => onPick(item)}
            />
          </li>
        ))}
      </ul>
      {items.length > limit && (
        <Button type="button" size="xs" variant="ghost" className="mt-1" onClick={() => setLimit(limit + MORE)}>
          {t('Show more', 'Mostrar mais')} ({num(items.length - limit)})
        </Button>
      )}
    </>
  )
}
