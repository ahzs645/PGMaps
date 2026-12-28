/**
 * The optional private copy (docs/library-and-sharing.md): one switch, off by default, with what it
 * leaves out under it. A page places it beside its share buttons; the choice is shared by all of them.
 */
import { EyeOff } from 'lucide-react'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { ToggleRow } from '@/components/ui/toggle-row'
import { useSharePrivacy } from '@/hooks/useSharePrivacy'
import { PLACE_CHOICES, PRIVATE_COPY, SHARE_ALL, TRIM_METRES, isPrivate } from '@/lib/share/privacy'

export function SharePrivacyControl({ lines = 'tracks' }: { lines?: string }) {
  const [privacy, setPrivacy] = useSharePrivacy()
  const on = isPrivate(privacy)
  return (
    <div className="space-y-2" data-testid="share-privacy">
      <ToggleRow
        active={on}
        onClick={() => setPrivacy(on ? SHARE_ALL : PRIVATE_COPY)}
        icon={EyeOff}
        label="Private copy"
        description={on ? 'Links and files leave out what you choose' : 'Off: links and files hold everything'}
      />
      {on && (
        <div className="space-y-2 px-1">
          <SegmentedControl
            label="Places to share"
            size="sm"
            value={privacy.places}
            onChange={(places) => setPrivacy({ ...privacy, places })}
            options={PLACE_CHOICES}
          />
          <label className="flex items-center gap-2 text-xs">
            <input
              type="checkbox"
              className="size-3.5 shrink-0 accent-primary"
              checked={privacy.hideNotes}
              onChange={(event) => setPrivacy({ ...privacy, hideNotes: event.target.checked })}
            />
            Leave out notes
          </label>
          <label className="flex items-center gap-2 text-xs">
            <input
              type="checkbox"
              className="size-3.5 shrink-0 accent-primary"
              checked={privacy.trimEnds}
              onChange={(event) => setPrivacy({ ...privacy, trimEnds: event.target.checked })}
            />
            Trim {TRIM_METRES} m off both ends of {lines}
          </label>
          <p className="text-2xs leading-4 text-muted-foreground">
            A line that ends at a hidden place is cut back too. Names are kept, so check them.
          </p>
        </div>
      )}
    </div>
  )
}
