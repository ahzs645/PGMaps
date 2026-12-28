/**
 * The page's Sources section: every source with its licence in full. The map's ⓘ carries only the
 * short names (`FLOODPLAIN_CREDIT`), so this is where each licence is named and linked at length.
 */
import { ExternalLink } from '@/components/ui/text-button'
import { FLOODPLAIN_SOURCES } from '@/lib/floodplain/stac'

export function FloodplainSources() {
  return (
    <div className="space-y-2 text-xs text-muted-foreground" data-testid="floodplain-sources">
      <ul className="space-y-2">
        {FLOODPLAIN_SOURCES.map((source) => (
          <li key={source.name} className="flex flex-col items-start gap-0.5">
            <ExternalLink href={source.href}>{source.title}</ExternalLink>
            <span>
              <ExternalLink href={source.licenceHref}>{source.licenceName}</ExternalLink>
              {source.note ? ` (${source.note})` : ''}
            </span>
          </li>
        ))}
      </ul>
      <p>
        Methods ported from flooded and drift (New Graph Environment, MIT). The map&apos;s ⓘ credits what it draws, the
        basemap included.
      </p>
    </div>
  )
}
