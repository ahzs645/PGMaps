/** What was found out about a decision that is not a price: each with how sure it is and where it was read. */
import { useState } from 'react'
import { Badge } from '@/components/ui/badge'
import type { Certainty, TripFinding } from '@/lib/tripOptions/model'
import { ExternalLinks } from './shared'

export const SURE: Record<Certainty, { word: string; tone: 'success' | 'info' | 'warning' }> = {
  confirmed: { word: 'Confirmed', tone: 'success' },
  reported: { word: 'Reported', tone: 'info' },
  check: { word: 'To check', tone: 'warning' },
}
const ORDER: (Certainty | undefined)[] = ['check', 'confirmed', 'reported', undefined]

/** With `first`, that many and a button for the rest: what is still to check comes first. */
export function FindingList({ findings, first }: { findings: TripFinding[]; first?: number }) {
  const [all, setAll] = useState(false)
  const sorted = [...findings].sort((a, b) => ORDER.indexOf(a.sure) - ORDER.indexOf(b.sure))
  const shown = all || !first || findings.length <= first + 1 ? sorted : sorted.slice(0, first)
  const rest = sorted.length - shown.length
  return (
    <ul className="space-y-2.5 text-xs">
      {shown.map(({ text, sure, url }) => (
        <li key={text} className="space-y-1">
          {sure && <Badge tone={SURE[sure].tone}>{SURE[sure].word}</Badge>}
          <p className="leading-5">{text}</p>
          {url && <ExternalLinks links={[{ title: new URL(url).hostname.replace(/^www\./, ''), url }]} />}
        </li>
      ))}
      {rest > 0 && (
        <li>
          <button
            type="button"
            className="font-medium text-primary underline-offset-2 hover:underline"
            onClick={() => setAll(true)}
          >
            Show {rest} more
          </button>
        </li>
      )}
    </ul>
  )
}
