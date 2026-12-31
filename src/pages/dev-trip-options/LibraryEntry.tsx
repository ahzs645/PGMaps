/** The way into everything there is to read about the trip, with how much there is of it. */
import { BookOpen } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { SidebarSection } from '@/components/ui/map-panels'
import { tripGuides } from '@/lib/tripOptions/library'
import type { TripOptions } from '@/lib/tripOptions/model'
import { tripDecisions } from '@/lib/tripOptions/resolve'
import { plural } from './shared'

export function LibraryEntry({ trip, onOpen }: { trip: TripOptions; onOpen: () => void }) {
  const [guides, compared, decisions] = [tripGuides(trip).length, trip.comparisons.length, tripDecisions(trip).length]
  if (!guides && !compared && !decisions) return null
  const holds = [
    guides && plural(guides, 'guide'),
    compared && plural(compared, 'comparison'),
    decisions && `${plural(decisions, 'decision')} with every option, settled ones too`,
  ]
  return (
    <SidebarSection title="Guides and options" subtitle={`${holds.filter(Boolean).join(', ')}.`}>
      <Button size="sm" variant="outline" onClick={onOpen}>
        <BookOpen aria-hidden /> See everything
      </Button>
    </SidebarSection>
  )
}
