import { Check, CircleHelp, ShieldQuestion, TriangleAlert } from 'lucide-react'

import { Button } from '@/components/ui/button'
import { InlineAlert } from '@/components/ui/map-panels'

import { CAMP_STATUS_LABELS, CROWN_CAMPING_URL, type CampFinding } from './camping'
import { useCampCheck } from './useCampCheck'

const STATE_ICONS = {
  found: <TriangleAlert className="mt-0.5 size-3 shrink-0 text-warning" aria-label="Found" />,
  clear: <Check className="mt-0.5 size-3 shrink-0 text-muted-foreground" aria-label="Nothing found" />,
  failed: <CircleHelp className="mt-0.5 size-3 shrink-0 text-warning" aria-label="Not read" />,
} satisfies Record<CampFinding['state'], unknown>

/** What the public records say about a camp in the plan, asked for by the person (docs/outdoors-planner-layers.md). */
export function CampCheckPanel({ lng, lat }: { lng: number; lat: number }) {
  const { check, busy, run } = useCampCheck(lng, lat)
  return (
    <div className="mt-2 space-y-2">
      <Button type="button" variant="outline" size="xs" disabled={busy} onClick={() => void run()}>
        <ShieldQuestion className="size-3.5" />
        {busy ? 'Checking…' : check ? 'Check again' : 'Check camping here'}
      </Button>
      {check ? (
        <>
          <InlineAlert
            tone={check.status === 'campsites' || check.status === 'nothing-found' ? 'info' : 'warning'}
            title={CAMP_STATUS_LABELS[check.status]}
          >
            {check.headline}
          </InlineAlert>
          <ul className="space-y-1.5 text-2xs leading-4 text-muted-foreground">
            {check.findings.map((finding) => (
              <li key={finding.id} className="flex items-start gap-1.5">
                {STATE_ICONS[finding.state]}
                <span>
                  <span className="font-medium text-foreground">{finding.label}.</span> {finding.detail}{' '}
                  {finding.url ? (
                    <a href={finding.url} target="_blank" rel="noreferrer" className="underline underline-offset-2">
                      {finding.source}
                    </a>
                  ) : (
                    <span className="opacity-80">{finding.source}</span>
                  )}
                </span>
              </li>
            ))}
          </ul>
          <p className="text-2xs leading-4 text-muted-foreground">
            Read {new Date(check.readAt).toLocaleString()}. Leases, local bylaws and posted signs are not in these
            records.{' '}
            <a href={CROWN_CAMPING_URL} target="_blank" rel="noreferrer" className="underline underline-offset-2">
              Crown land recreation rules
            </a>
          </p>
        </>
      ) : (
        <p className="text-2xs leading-4 text-muted-foreground">
          Looks up closures, land ownership, parks and fire bans. It sends this spot, and nothing else from your plan,
          to the province’s map service.
        </p>
      )}
    </div>
  )
}
