/** Why nobody can say where a photo was taken, for one that was said to have no place. */
import { HelpCircle } from 'lucide-react'
import { states, stateOf, whyNoPlace, type LibraryPhoto } from './library'

export const NoPlaceReason = ({ photo }: { photo: LibraryPhoto }) =>
  stateOf(photo) === 'cannot' && (
    <p className="flex gap-2 text-sm">
      <HelpCircle className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
      <span>
        <span className="font-medium">{states.cannot}.</span> {whyNoPlace(photo)}
      </span>
    </p>
  )
