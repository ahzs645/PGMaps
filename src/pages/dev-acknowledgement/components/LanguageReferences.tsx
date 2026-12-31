import { DisclosureCard } from '@/components/ui/disclosure'
import { ExternalLink } from '@/components/ui/text-button'
import { localLanguageResources, pronunciationSources } from '../data'

/** Outside places to hear the names. Which of them suits a location is not on record yet, so each says what it covers. */
export function LanguageReferences() {
  const guides = [
    ...new Map([...pronunciationSources, ...localLanguageResources].map((item) => [item.url, item])).values(),
  ]
  return (
    <DisclosureCard title="Hearing and saying the names">
      <p className="leading-5 text-muted-foreground">
        A Nation’s own recording comes first: start from its website. Audio is linked here, never copied.
      </p>
      <ul className="space-y-1">
        {guides.map((item) => (
          <li key={item.url}>
            <ExternalLink href={item.url}>{item.name}</ExternalLink>
          </li>
        ))}
      </ul>
    </DisclosureCard>
  )
}
