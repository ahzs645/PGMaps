import { useEffect, useState } from 'react'
import { ExternalLink } from '@/components/ui/text-button'
import { cn } from '@/lib/utils'
import { loadNationLogos, nationLogoPage, nationLogoUrl, type NationLogo as Logo } from '../nationLogos'
import type { NationRegistryEntry } from '../organizations/nations'

/** The Nation's logo as it publishes it, with whose it is. Nothing shows when none is held or PofBC is out of reach. */
export function NationLogo({ profile }: { profile: NationRegistryEntry }) {
  const [found, setFound] = useState<{ logo: Logo; notice: string } | null>(null)
  useEffect(() => {
    let current = true
    loadNationLogos().then(
      ({ notice, nations }) => {
        if (current) setFound(nations[profile.id] ? { logo: nations[profile.id], notice } : null)
      },
      () => undefined,
    )
    return () => {
      current = false
    }
  }, [profile.id])
  if (!found) return null
  return (
    <div className="flex items-center gap-3">
      <img
        src={nationLogoUrl(found.logo)}
        alt={found.logo.label}
        className={cn(
          'h-14 w-24 shrink-0 rounded-md border object-contain p-1.5',
          found.logo.ground === 'dark' ? 'bg-neutral-900' : 'bg-white',
        )}
        onError={() => setFound(null)}
      />
      <p className="min-w-0 text-muted-foreground">
        {found.notice} <ExternalLink href={nationLogoPage(profile)}>Where it comes from</ExternalLink>
      </p>
    </div>
  )
}
