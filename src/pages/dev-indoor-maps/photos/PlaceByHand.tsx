/**
 * Asks a person where a photo was taken, one photo after another, in the photo map's sidebar: on a phone, where the
 * photo workplace (`desk/PhotoDesk.tsx`) has no room.
 */
import { useId, type ReactNode } from 'react'
import { ArrowLeft, Check, HelpCircle } from 'lucide-react'
import { Button, buttonVariants } from '@/components/ui/button'
import { CopyButton } from '@/components/ui/copy-button'
import { SidebarSection } from '@/components/ui/map-panels'
import { TextButton } from '@/components/ui/text-button'
import { ToggleRow } from '@/components/ui/toggle-row'
import type { HandDraft, NamedPlace } from './handPlacing'
import { states, stateOf, type LibraryPhoto } from './library'
import { joinLink, serverAt } from './photoServer'
import { PlaceForm } from './PlaceForm'
import type { Answer } from './usePlacing'

const toTop = (row: HTMLElement | null) => row?.scrollIntoView({ block: 'nearest' })

export function PlaceByHand({
  photo,
  answer,
  url,
  left,
  areas,
  withAreas,
  othersToo,
  placed,
  busy,
  stepper,
  backTo,
  onBack,
  onAreas,
  onOthers,
  onDraft,
  onSave,
  onSkip,
  onCannot,
  onOpen,
}: {
  /** The photo asked about. None when every photo is done. */
  photo?: LibraryPhoto
  answer?: Answer
  url?: string
  /** Photos that wait. None when only this one is asked about. */
  left?: number
  /** Photos of which only the area is known. */
  areas: number
  withAreas: boolean
  /** Whether the other photos stay on the map. */
  othersToo: boolean
  /** What was placed since the page was opened. */
  placed: ReactNode
  busy: boolean
  stepper: ReactNode
  backTo: string
  onBack: () => void
  onAreas: (on: boolean) => void
  onOthers: (on: boolean) => void
  onDraft: (draft: HandDraft, named?: NamedPlace) => void
  onSave: () => void
  onSkip?: () => void
  /** Nobody can tell where it was taken, or that is taken back. */
  onCannot: () => void
  /** Opens the photo itself. */
  onOpen: () => void
}) {
  const form = useId()
  const single = left === undefined
  const unplaced = busy || !answer?.draft.at
  return (
    <>
      {/* The next photo is in view again after the buttons under the last. */}
      <span key={photo?.id} ref={toTop} />
      <SidebarSection className="space-y-2">
        <div className="flex items-center justify-between gap-2">
          <TextButton onClick={onBack} className="inline-flex items-center gap-1">
            <ArrowLeft className="size-4" /> {backTo}
          </TextButton>
          {/* On a phone the buttons under the form are below the screen while the map is in use. */}
          {photo && (
            <Button
              type="submit"
              form={form}
              size="xs"
              touchSize="default"
              className="ml-auto md:hidden"
              disabled={unplaced}
              aria-label={single ? 'Save' : 'Save and next'}
            >
              <Check /> Save
            </Button>
          )}
          {stepper}
        </div>
        {photo ? (
          <>
            {url ? (
              <button
                type="button"
                onClick={onOpen}
                aria-label="Open the photo"
                className="block w-full overflow-hidden rounded border focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <img src={url} alt={photo.title ?? photo.name} className="max-h-40 w-full object-contain md:max-h-72" />
              </button>
            ) : (
              <p className="text-xs text-muted-foreground">
                Its picture is not kept here. Add the photo file to see it.
              </p>
            )}
            <p className="text-xs text-muted-foreground">
              {[photo.name, photo.taken].filter(Boolean).join(' · ')}
              {stateOf(photo) === 'cannot' && ` · ${states.cannot}`}
            </p>
          </>
        ) : (
          <p className="text-sm">Every photo has a place, or was said to have none.</p>
        )}
      </SidebarSection>
      {photo && answer && (
        <PlaceForm
          id={form}
          photo={photo}
          answer={answer}
          busy={busy}
          goesOn={!single}
          onDraft={onDraft}
          onSave={onSave}
          lead={<ToggleRow label="Other photos on the map" active={othersToo} onClick={() => onOthers(!othersToo)} />}
        >
          <Button type="submit" size="sm" disabled={unplaced}>
            <Check /> {single ? 'Save' : 'Save and next'}
          </Button>
          {onSkip && (
            <Button type="button" size="sm" variant="outline" onClick={onSkip}>
              Skip
            </Button>
          )}
          <Button type="button" size="sm" variant="outline" disabled={busy} onClick={onCannot}>
            <HelpCircle /> {photo.cannotPlace ? 'It can be placed' : 'Cannot be placed'}
          </Button>
        </PlaceForm>
      )}
      {placed}
      {!single && (
        <SidebarSection className="space-y-2">
          {!!areas && (
            <ToggleRow
              label="Ask about the ones with only an area too"
              description={`${areas} photos`}
              active={withAreas}
              onClick={() => onAreas(!withAreas)}
            />
          )}
          {!!left && <AskSomeone />}
        </SidebarSection>
      )}
    </>
  )
}

/** On a server, a link that opens these photos for somebody who may know the places. */
export const AskSomeone = () =>
  serverAt && (
    <CopyButton
      text={joinLink(serverAt, true)}
      className={buttonVariants({ variant: 'outline', size: 'xs' })}
      title="Opens these photos for someone else on the same network, who may know the places"
    >
      Copy link for someone who may know them
    </CopyButton>
  )
