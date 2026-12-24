/** A short list of what stood out on the snapshot's day. A row flies to it and opens its card. */
import { Flame, PowerOff } from 'lucide-react'
import { ResultRow } from '@/components/ui/result-list'
import { useLanguage } from '../dev-trace/language'
import type { Highlight } from './conditions'
import { shortName } from './model'

export function Highlights({ items, onPick }: { items: readonly Highlight[]; onPick: (item: Highlight) => void }) {
  const { t, num } = useLanguage()
  return (
    <ul className="divide-y rounded-md border">
      {items.map((item) => (
        <li key={`${item.type}-${item.id}`}>
          <ResultRow
            className="py-2"
            leading={
              item.type === 'plant' ? (
                <PowerOff className="mt-0.5 size-4 text-muted-foreground" aria-hidden="true" />
              ) : (
                <Flame className="mt-0.5 size-4 text-muted-foreground" aria-hidden="true" />
              )
            }
            title={item.type === 'plant' ? shortName(item.item.name) : item.name}
            subtitle={
              item.type === 'plant'
                ? t(`${num(item.out)} MW out of service`, `${num(item.out)} MW fora de serviço`)
                : t(`${num(item.count)} fire detections within 2 km`, `${num(item.count)} focos de fogo a até 2 km`)
            }
            trailing={item.type === 'plant' ? `${num(item.share * 100, 0)}%` : undefined}
            onClick={() => onPick(item)}
          />
        </li>
      ))}
    </ul>
  )
}
