import { AnalysisFigureButton } from '@/components/AnalysisFigureButton'
import * as plots from '@/lib/plotExport'
import { renderDonutSvg } from '@pgmaps/geo-toolkit/visualizations'

type ShareItem<Id> = { id: Id; label: string; color: string; value: number | null }

/** Selectable shares of nonnegative quantities. Missing observations stay distinct from measured zeros. */
export function ShareDonut<Id extends string>({
  items,
  unit,
  format,
  selected,
  onChange,
}: {
  items: readonly ShareItem<Id>[]
  unit: string
  format: (value: number, digits?: number) => string
  selected: Id | null
  onChange: (id: Id | null) => void
}) {
  const index = items.findIndex((item) => item.id === selected)
  const { svg, total } = renderDonutSvg({
    counts: items.map((item) => item.value ?? 0),
    colors: items.map((item) => item.color),
    radius: 100,
    innerRatio: 0.72,
    centerStyle: 'transparent',
    showCount: false,
    shadow: false,
    emphasizedBand: index < 0 ? null : index,
  })
  const value = index >= 0 ? items[index].value : items.some((item) => item.value !== null) ? total : null
  const toggle = (id: Id) => onChange(id === selected ? null : id)
  return (
    <div className="flex min-h-0 flex-1 flex-wrap items-center justify-evenly gap-3 overflow-auto p-2 [container-type:size]">
      <div className="relative grid aspect-square w-[min(39cqw,92cqh)] place-items-center [@container(max-width:420px)_and_(min-height:335px)]:w-[min(63cqw,48cqh)]">
        <div
          aria-hidden
          className="absolute inset-0 [&_svg]:size-full [&_path]:cursor-pointer"
          onClick={(event) => {
            // GeoToolkit emits one path for each positive band, in input order.
            const paths = Array.from(event.currentTarget.querySelectorAll('path'))
            const band = items.filter((item) => (item.value ?? 0) > 0)[paths.indexOf(event.target as SVGPathElement)]
            if (band) toggle(band.id)
          }}
          dangerouslySetInnerHTML={{ __html: svg }}
        />
        {!total && <div className="absolute inset-0 rounded-full border-[min(5cqw,12cqh)] border-muted" />}
        <div className="pointer-events-none text-center">
          <strong className="block text-[clamp(0.9rem,4cqw,1.75rem)] tracking-tight">
            {value === null ? '—' : format(value)}
          </strong>
          <span className="text-xs text-muted-foreground">{unit}</span>
        </div>
      </div>
      <div className="min-w-[50%] [@container(max-width:420px)_and_(min-height:335px)]:w-full">
        {items.map((item) => (
          <button
            key={item.id}
            type="button"
            aria-pressed={selected === item.id}
            onClick={() => toggle(item.id)}
            className="grid w-full grid-cols-[1fr_auto_2rem] items-center gap-x-2 rounded-md px-1 py-2 text-start text-xs tabular-nums hover:bg-accent aria-pressed:bg-accent"
          >
            <span className="flex items-center gap-1.5">
              <span className="size-2.5 shrink-0 rounded-full" style={{ backgroundColor: item.color }} />
              {item.label}
            </span>
            <strong className="whitespace-nowrap">{item.value === null ? '—' : format(item.value) + ' ' + unit}</strong>
            <span className="text-right text-muted-foreground">
              {item.value === null || !total ? '—' : format((100 * item.value) / total, 0) + '%'}
            </span>
          </button>
        ))}
      </div>
      <AnalysisFigureButton
        build={() =>
          plots.categories(
            'Material shares',
            unit,
            items.map((i) => i.label),
            [{ name: unit || 'Share', values: items.map((i) => i.value) }],
          )
        }
      />
    </div>
  )
}
