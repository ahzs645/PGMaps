import { memo, useMemo, useSyncExternalStore } from 'react'
import { Text, View } from 'react-native'
import { SymbolView, type SymbolViewProps } from 'expo-symbols'
import { Marker } from '@maplibre/maplibre-react-native'
import { markColour, markKinds, markNumber, OUTDOOR_ZOOM, type MarkKind } from '@/pages/dev-indoor-maps/campusMarks'
import { drawingColours } from '@/pages/dev-indoor-maps/presentation'
import { clearBoxes, onScreen, type LabelBox } from '@/pages/dev-indoor-maps/campusLabels'
import { mapScale, showsFrom } from '@/pages/dev-indoor-maps/roomLabels'
import type { CampusCamera } from './CampusLayers'
import type { FieldMark, Level, XY } from './model'

type SymbolName = SymbolViewProps['name']
const bike: SymbolName = { ios: 'bicycle', android: 'pedal_bike' }
/** Each kind's own icon, as `campusMarkIcons.ts` gives the web page's. */
export const MARK_ICONS: Record<MarkKind, SymbolName> = {
  'emergency-exit': { ios: 'door.left.hand.open', android: 'door_open' },
  aed: { ios: 'bolt.heart.fill', android: 'ecg_heart' },
  naloxone: { ios: 'pills.fill', android: 'pill' },
  'first-aid': { ios: 'cross.case.fill', android: 'medical_services' },
  'fire-extinguisher': { ios: 'flame.fill', android: 'fire_extinguisher' },
  'fire-alarm': { ios: 'bell.fill', android: 'notifications_active' },
  'emergency-phone': { ios: 'phone.fill', android: 'call' },
  'assembly-point': { ios: 'person.3.fill', android: 'groups' },
  'refuge-area': { ios: 'shield.fill', android: 'shield' },
  'evacuation-chair': { ios: 'figure.roll', android: 'accessible' },
  'bleeding-control': { ios: 'bandage.fill', android: 'healing' },
  eyewash: { ios: 'eye.fill', android: 'visibility' },
  information: { ios: 'info', android: 'info' },
  'bank-machine': { ios: 'banknote.fill', android: 'local_atm' },
  'pay-station': { ios: 'creditcard.fill', android: 'credit_card' },
  mailbox: { ios: 'envelope.fill', android: 'mail' },
  'service-window': { ios: 'person.fill', android: 'concierge' },
  food: { ios: 'cup.and.saucer.fill', android: 'local_cafe' },
  vending: { ios: 'takeoutbag.and.cup.and.straw.fill', android: 'local_drink' },
  water: { ios: 'waterbottle.fill', android: 'water_drop' },
  washroom: { ios: 'toilet.fill', android: 'wc' },
  lockers: { ios: 'lock.fill', android: 'lock' },
  directory: { ios: 'signpost.right.fill', android: 'signpost' },
  sign: { ios: 'signpost.right.fill', android: 'signpost' },
  'road-sign': { ios: 'exclamationmark.octagon.fill', android: 'report' },
  'accessible-parking': { ios: 'figure.roll', android: 'accessible' },
  'pregnancy-parking': { ios: 'figure.and.child.holdinghands', android: 'pregnant_woman' },
  'visitor-parking': { ios: 'car.fill', android: 'directions_car' },
  'car-charger': { ios: 'bolt.car.fill', android: 'ev_station' },
  'bike-rack': bike,
  'bike-shelter': bike,
  'bike-lockers': bike,
  'bike-repair': { ios: 'wrench.fill', android: 'build' },
  shower: { ios: 'shower.fill', android: 'shower' },
  'parking-lot': { ios: 'parkingsign', android: 'local_parking' },
  'campus-building': { ios: 'building.2.fill', android: 'apartment' },
  hydrant: { ios: 'flame.fill', android: 'fire_hydrant' },
  flagpole: { ios: 'flag.fill', android: 'flag' },
  'speed-bump': { ios: 'car.fill', android: 'speed' },
  path: { ios: 'figure.walk', android: 'route' },
  bridge: { ios: 'figure.walk', android: 'directions_walk' },
  garden: { ios: 'leaf.fill', android: 'local_florist' },
  'tree-farm': { ios: 'tree.fill', android: 'park' },
  'bus-stop': { ios: 'bus.fill', android: 'directions_bus' },
  ramp: { ios: 'figure.roll', android: 'accessible_forward' },
  'hearing-help': { ios: 'ear.fill', android: 'hearing' },
  'quiet-space': { ios: 'moon.fill', android: 'bedtime' },
  printer: { ios: 'printer.fill', android: 'print' },
  computers: { ios: 'desktopcomputer', android: 'computer' },
  'self-checkout': { ios: 'barcode.viewfinder', android: 'barcode_scanner' },
  collection: { ios: 'books.vertical.fill', android: 'library_books' },
  recycling: { ios: 'arrow.3.trianglepath', android: 'recycling' },
  'notice-board': { ios: 'note.text', android: 'sticky_note_2' },
  fireplace: { ios: 'fireplace.fill', android: 'fireplace' },
  artwork: { ios: 'paintpalette.fill', android: 'palette' },
}

const scaleAtZero = mapScale(0, 53.89)
const zoomOf = (scale: number) => Math.log2(scale / scaleAtZero)
/** Safety and services show indoors from here, as the washrooms do. Features wait for the rooms' names. */
const [INDOORS, FEATURES] = [zoomOf(showsFrom.amenity), zoomOf(showsFrom.room)]
const from = (mark: FieldMark) =>
  !mark.level ? OUTDOOR_ZOOM : markKinds[mark.kind].group === 'feature' ? FEATURES : INDOORS

const groups = ['safety', 'service', 'feature'] as const
const sizeOf = (own: boolean) => (own ? 32 : 24)
const nameOf = (mark: FieldMark, own: boolean) =>
  own || (markKinds[mark.kind].landmark && !mark.level) ? mark.name : undefined
/** The room a mark takes up with its name under it, a little over what it needs. */
function boxOf(mark: FieldMark, own: boolean, { x, y }: { x: number; y: number }): LabelBox {
  const size = sizeOf(own)
  const name = nameOf(mark, own)
  if (!name) return { x, y, width: size, height: size }
  const text = name.length * 6.5 + 10
  const under = text > 170 ? 34 : 20
  return { x, y: y + under / 2, width: Math.max(size, Math.min(170, text)), height: size + under }
}
/** The chosen place's name, which the map draws above it. */
const chosenName = ({ x, y }: { x: number; y: number }): LabelBox => ({ x, y: y - 16, width: 190, height: 56 })

/** A building's number, with the little it may stand aside (`spreadNumbers`). */
const numberBox = ({ x, y }: { x: number; y: number }): LabelBox => ({ x, y, width: 40, height: 32 })

/** The marks of the floor on show, or those outdoors. The one that is chosen shows from any distance.
 * None covers another: safety comes first, and the rest wait until the map is closer. */
export const MarkLayer = memo(function MarkLayer({
  marks,
  level,
  chosen,
  place,
  numbers,
  view,
  pick,
}: {
  marks: readonly FieldMark[]
  level?: Level
  chosen?: string
  /** The chosen room, whose name the marks keep clear of. */
  place?: XY
  /** The buildings whose numbers are on the map. */
  numbers?: readonly { at: XY }[]
  view: CampusCamera
  pick(id: string): void
}) {
  const here = useMemo(() => {
    const first = (mark: FieldMark) => (mark.id === chosen ? -1 : groups.indexOf(markKinds[mark.kind].group))
    return marks.filter((mark) => mark.level === level).sort((a, b) => first(a) - first(b))
  }, [marks, level, chosen])
  // As text, so the map draws them again only when another one comes or goes, not at every step of a zoom.
  const shown = useSyncExternalStore(view.subscribe, () => {
    const now = view.snapshot()
    const near = here.filter((mark) => mark.id === chosen || now.zoom >= from(mark))
    if (!near.length) return ''
    const spot = onScreen(now)
    const boxes = near.map((mark) => boxOf(mark, mark.id === chosen, spot(mark.place)))
    const taken = [...(place ? [chosenName(spot(place))] : []), ...(numbers ?? []).map(({ at }) => numberBox(spot(at)))]
    // The chosen mark comes first, whatever it covers.
    const own = near[0].id === chosen ? 1 : 0
    const clear = clearBoxes([...boxes.slice(0, own), ...taken, ...boxes.slice(own)])
    clear.splice(own, taken.length)
    return near.flatMap((mark, i) => (clear[i] ? [mark.id] : [])).join(' ')
  })
  const ids = new Set(shown.split(' '))
  return here
    .filter((mark) => ids.has(mark.id))
    .map((mark) => {
      const own = mark.id === chosen
      const size = sizeOf(own)
      const number = markNumber(mark)
      const name = nameOf(mark, own)
      return (
        <Marker
          key={mark.id + (own ? ' chosen' : '')}
          id={'mark-' + mark.id}
          lngLat={mark.place}
          // Its name hangs under it, and the icon stays on the spot.
          anchor="top"
          offset={[0, -size / 2]}
          accessible
          accessibilityRole="button"
          accessibilityLabel={mark.name}
          onPress={() => pick(mark.id)}
        >
          <View style={{ alignItems: 'center', gap: 2 }}>
            <View
              style={{
                width: size,
                height: size,
                borderRadius: size / 2,
                alignItems: 'center',
                justifyContent: 'center',
                backgroundColor: markColour(mark),
                borderColor: drawingColours.label,
                borderWidth: 2,
              }}
            >
              {number ? (
                <Text allowFontScaling={false} style={{ color: '#ffffff', fontSize: 11, fontWeight: '700' }}>
                  {number}
                </Text>
              ) : (
                <SymbolView name={MARK_ICONS[mark.kind]} size={own ? 18 : 13} tintColor="#ffffff" />
              )}
            </View>
            {name ? (
              <View
                style={{
                  backgroundColor: own ? drawingColours.selection : 'rgba(20,28,34,0.72)',
                  borderRadius: 6,
                  paddingHorizontal: 5,
                  paddingVertical: 1,
                  maxWidth: 170,
                }}
              >
                <Text
                  numberOfLines={2}
                  style={{ color: '#ffffff', fontSize: 11, fontWeight: '600', textAlign: 'center' }}
                >
                  {name}
                </Text>
              </View>
            ) : null}
          </View>
        </Marker>
      )
    })
})
