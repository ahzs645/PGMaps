import { ringSlices } from '@/lib/chartMarks'
import { FigureMenu } from '@/components/FigureMenu'
import * as plots from '@/lib/plotExport'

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
  const { slices, total } = ringSlices(items.map((item) => item.value))
  const value = index >= 0 ? items[index].value : items.some((item) => item.value !== null) ? total : null
  const toggle = (id: Id) => onChange(id === selected ? null : id)
  return (
    <FigureMenu
      className="flex min-h-0 flex-1 flex-wrap items-center justify-evenly gap-3 overflow-auto p-2 [container-type:size]"
      build={() =>
        plots.categories(
          'Material shares',
          unit,
          items.map((i) => i.label),
          [{ name: unit || 'Share', values: items.map((i) => i.value), colors: items.map((i) => i.color) }],
          true,
        )
      }
    >
      <div className="relative grid aspect-square w-[min(39cqw,92cqh)] place-items-center [@container(max-width:420px)_and_(min-height:335px)]:w-[min(63cqw,48cqh)]">
        <svg aria-hidden="true" viewBox="-100 -100 200 200" className="absolute inset-0 size-full">
          {slices.map(({ index: i, d }) => (
            <path
              key={items[i].id}
              d={d}
              data-graphkit="slice"
              className="cursor-pointer"
              fill={items[i].color}
              opacity={index < 0 || index === i ? 1 : 0.4}
              onClick={() => toggle(items[i].id)}
            />
          ))}
        </svg>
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
    </FigureMenu>
  )
}
