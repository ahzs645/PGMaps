import { DisclosureCard } from '@/components/ui/disclosure'
import { acknowledgementTemplatePrompts } from '../data'

export function TemplatePrompts() {
  return (
    <DisclosureCard title="Make it your own">
      <dl className="space-y-3 leading-5">
        {acknowledgementTemplatePrompts.map((item) => (
          <div key={item.label}>
            <dt className="font-medium">{item.label}</dt>
            <dd className="text-muted-foreground">{item.prompt}</dd>
          </div>
        ))}
      </dl>
    </DisclosureCard>
  )
}
