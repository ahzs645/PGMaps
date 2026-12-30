import { useEffect, useState } from 'react'
import { ExternalLink } from 'lucide-react'
import { zoneProvision } from '@/maps/bcassessment/bylaws/sources'

type Limits = typeof import('./zoneLimits')

/** What the zoning bylaw says about height where the selected building or zone is, with a link to the zone's section. */
export function ZoneRules({ code }: { code: string }) {
  const [limits, setLimits] = useState<Limits | null>(null)
  useEffect(() => {
    let live = true
    // The section link stands without the figure, so a failed download needs no message.
    import('./zoneLimits').then(
      (module) => live && setLimits(module),
      () => {},
    )
    return () => {
      live = false
    }
  }, [])
  const section = zoneProvision(code)
  const height = limits?.heightLimit(code)
  if (!section) return null
  return (
    <p className="city-zone-rules">
      {height && (
        <>
          {height.varies ? 'Usual height limit' : 'Height limit'} for a new main building in {code}:{' '}
          <strong>{height.metres} m</strong> (§ {height.clause}).
          {height.varies && ' It changes with the use or lot.'} Older buildings and site-specific rules can differ.{' '}
        </>
      )}
      <a href={section.url} target="_blank" rel="noreferrer">
        {section.label} <ExternalLink size={11} aria-hidden="true" className="inline" />
      </a>
    </p>
  )
}
