import { Badge } from '@/components/ui/badge'
import { ExternalLink } from '@/components/ui/text-button'
import type { ReactNode } from 'react'

export type ReferenceItem = {
  name: string
  url: string
  status: string
  use?: string
  caveat?: string
  links?: ReactNode
}

/** Outside references as one list: what it is, what it is good for and what it does not settle. */
export function ReferenceList({ title, items, empty }: { title: string; items: ReferenceItem[]; empty?: string }) {
  return (
    <section className="space-y-2">
      <h3 className="font-medium text-muted-foreground">{title}</h3>
      {!items.length && <p className="text-muted-foreground">{empty}</p>}
      <ul className="divide-y rounded-md border bg-card">
        {items.map((item) => (
          <li key={item.name} className="space-y-1 p-2 leading-5">
            <div className="flex flex-wrap items-center gap-2">
              <ExternalLink href={item.url}>{item.name}</ExternalLink>
              <Badge size="xs">{item.status}</Badge>
              {item.links}
            </div>
            {item.use && <p>{item.use}</p>}
            {item.caveat && <p className="text-muted-foreground">{item.caveat}</p>}
          </li>
        ))}
      </ul>
    </section>
  )
}
