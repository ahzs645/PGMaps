import { FieldGroup, Switch, Text } from '@expo/ui'
import { createContext, useContext } from 'react'
import {
  PLACE_CHOICES,
  PRIVATE_COPY,
  SHARE_ALL,
  TRIM_METRES,
  isPrivate,
  trimmedRange,
  type SharePrivacy,
} from '@/lib/share/privacy'
import type { Survey } from '../field/survey'
import { Menu } from '../components/native/Menu'

/** The person's one choice of what their shares leave out (`state.sharePrivacy`), and how to change it. */
export const SharePrivacyContext = createContext<{ privacy: SharePrivacy; choose(next: SharePrivacy): void }>({
  privacy: SHARE_ALL,
  choose: () => {},
})
export const useSharePrivacy = () => useContext(SharePrivacyContext)

/**
 * The optional private copy, off by default, beside every place that shares a trip, a list or a track.
 * `lines` names what the trim covers there.
 */
export function SharePrivacySection({ id, lines }: { id: string; lines: string }) {
  const { privacy, choose } = useSharePrivacy()
  const on = isPrivate(privacy)
  return (
    <FieldGroup.Section title="Privacy">
      <Switch
        testID={id + '-private'}
        label="Private copy"
        value={on}
        onValueChange={(value) => choose(value ? PRIVATE_COPY : SHARE_ALL)}
      />
      {on ? (
        <Menu
          testID={id + '-private-places'}
          title="Places to share"
          options={PLACE_CHOICES.map((c) => c.label)}
          value={PLACE_CHOICES.findIndex((c) => c.value === privacy.places)}
          onChange={(i) => choose({ ...privacy, places: PLACE_CHOICES[i].value })}
        />
      ) : null}
      {on ? (
        <Switch
          testID={id + '-private-notes'}
          label="Leave out notes"
          value={privacy.hideNotes}
          onValueChange={(hideNotes) => choose({ ...privacy, hideNotes })}
        />
      ) : null}
      {on ? (
        <Switch
          testID={id + '-private-trim'}
          label={'Trim ' + TRIM_METRES + ' m off both ends of ' + lines}
          value={privacy.trimEnds}
          onValueChange={(trimEnds) => choose({ ...privacy, trimEnds })}
        />
      ) : null}
      <FieldGroup.SectionFooter>
        <Text>
          {on
            ? 'What you keep on this phone is unchanged. A line that ends at a hidden place is cut back too. Names are kept, so check them.'
            : 'Off: a share holds everything, exact places and notes included.'}
        </Text>
      </FieldGroup.SectionFooter>
    </FieldGroup.Section>
  )
}

/** A recorded track as it may be shared: whole fixes only, with their own times. */
export function privateTrack(track: Survey, privacy: SharePrivacy): Survey {
  if (track.kind !== 'track' || !isPrivate(privacy)) return track
  const shown = privacy.hideNotes ? { ...track, note: '' } : track
  if (!privacy.trimEnds) return shown
  const range = trimmedRange(track.points)
  if (!range) throw Error('This track is too short to share with its first and last ' + TRIM_METRES + ' m left out.')
  const fixes = track.fixes?.slice(...range)
  return {
    ...shown,
    points: track.points.slice(...range),
    fixes,
    // The start time would say how long the hidden part took.
    at: fixes?.[0]?.time ?? track.at,
  }
}
