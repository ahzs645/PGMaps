import { ExternalLink } from '@/components/ui/text-button'
import type { NationGuidance as Guidance, NationRegistryEntry } from '../organizations/nations'

const KIND: Record<Guidance['kind'], string> = {
  suggested_wording: 'Wording it suggests',
  guidance: 'Its guidance',
  request_process: 'Asking for a welcome or cultural support',
  published_wording: 'Wording it has published',
}

/** The Nation's own words about acknowledging its territory, quoted exactly and never edited into a draft. */
export function NationGuidance({ profile }: { profile: NationRegistryEntry }) {
  const groups = new Map<string, Guidance[]>()
  for (const item of profile.guidance ?? []) {
    const key = `${item.kind} ${item.url}`
    groups.set(key, [...(groups.get(key) ?? []), item])
  }
  if (!groups.size) return null
  return (
    <ul className="space-y-2">
      {[...groups].map(([key, items]) => (
        <li key={key} className="space-y-1">
          <p className="text-xs font-medium">{KIND[items[0].kind]}</p>
          {items.map((item) => (
            <blockquote key={item.quote} className="break-words border-l-2 border-border pl-3 text-xs leading-5">
              “{item.quote}”
            </blockquote>
          ))}
          <ExternalLink href={items[0].url}>Read it in full</ExternalLink>
        </li>
      ))}
    </ul>
  )
}

export function NationWebsite({ profile }: { profile: NationRegistryEntry }) {
  return profile.website ? <ExternalLink href={profile.website}>{profile.canonical} website</ExternalLink> : null
}
