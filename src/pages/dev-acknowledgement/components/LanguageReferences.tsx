import { DisclosureCard } from '@/components/ui/disclosure'
import { ExternalLink } from '@/components/ui/text-button'
import { localLanguageResources, pronunciationSources } from '../data'
import { ReferenceList } from './ReferenceList'

export function LanguageReferences() {
  return (
    <DisclosureCard title="Languages and pronunciation" summary={`${pronunciationSources.length} guides`}>
      <p className="leading-5 text-muted-foreground">
        A Nation’s own recording comes first. Audio is linked, not copied: reuse needs the Nation’s or FPCC’s
        permission.
      </p>
      <ReferenceList title="Pronunciation" items={pronunciationSources} />
      <ReferenceList
        title="Local resources"
        items={localLanguageResources.map((item) => ({
          ...item,
          links: (
            <>
              {item.audioUrl && <ExternalLink href={item.audioUrl}>Audio</ExternalLink>}
              {item.qrUrl && <ExternalLink href={item.qrUrl}>QR code</ExternalLink>}
            </>
          ),
        }))}
      />
    </DisclosureCard>
  )
}
