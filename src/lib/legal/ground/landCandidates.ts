/**
 * What the block's ground read (*On this ground*, `ground/groundRead.ts`) offers the land status
 * review (`bc.land-status`): a candidate answer for what land the block is on (federal land from
 * ParcelMap BC's Federal parcels, the Canada Lands Survey's Indian reserves and national parks) and which area-based
 * licence holds it, and to the mining review (`bc.mineral-tenure`) whether a mineral title lies over
 * it, each with the mapped shares it rests on. A candidate is never an answer: the
 * reviewer's **Use** sets the fact. A layer that was not read offers nothing and says so; nothing
 * mapped is offered only as "nothing mapped", because ParcelMap BC's fabric and the licence layers
 * are records, not the title.
 *
 * DOM- and network-free.
 */
import {
  SLIVER_HA,
  type GroundContextRead,
  type GroundInstrumentRead,
  type GroundRead,
  type GroundSliver,
} from './groundRecord'

/** The sliver screen, shared with the ground read and its precedent (`ground/record.ts`). */
export { SLIVER_HA }

export const LAND_STATUS_INSTRUMENT = 'bc.land-status'
export const MINERAL_TENURE_INSTRUMENT = 'bc.mineral-tenure'

/** The land choices, as the pack words them. */
export const LAND = {
  crown: 'Crown land',
  private: 'Private land',
  both: 'Both Crown and private land',
  federal: 'Federal land, including an Indian reserve',
  treaty: 'Treaty settlement land',
} as const

/** The licence area choices, by the ground catalogue instrument that maps each. */
export const LICENCE_AREAS = [
  { instrument: 'tree-farm-licence', choice: 'A tree farm licence' },
  { instrument: 'community-forest', choice: 'A community forest agreement' },
  { instrument: 'woodlot-licence', choice: 'A woodlot licence' },
  { instrument: 'first-nations-woodland-licence', choice: 'A First Nations woodland licence' },
] as const
export const NO_LICENCE_AREA = 'None of these'

/**
 * A mapped share at or above this percentage of the footprint is read as the whole block. The
 * overlay clips in BC Albers, and a parcel or licence drawn to the block's own boundary measures a
 * few hundredths short of it; below this, the rest of the block is offered as other land.
 */
export const WHOLE_SHARE_PERCENT = 99.5

export interface LandOffer {
  fact: 'land' | 'licence-area' | 'mineral-title'
  value: string | boolean
  /** What the offer rests on, as the read holds it. */
  basis: string
}

export interface LandCandidates {
  readOn: string
  offers: LandOffer[]
  /** What the read could not settle, for the hint beside the question. */
  notes: string[]
}

/** Parcels whose legal land status the ParcelMap BC owner type does not settle. */
export const UNSETTLED_PARCELS = 'parcel-owner-unsettled'
/** The ground catalogue's parcels ParcelMap BC types Federal. */
export const FEDERAL_PARCELS = 'federal-land'

/** The catalogue names a parcel only by owner type and parcel class, never by its owner. */
const hasOwnerType = (f: { name: string }, type: string) => f.name === type || f.name.startsWith(`${type} · `)
/** Explain public bodies whose land is private land under the Forest Act. */
const privateOwnerNote = (r: { features: { name: string }[] }) =>
  [
    ...(r.features.some((f) => hasOwnerType(f, 'Crown Agency'))
      ? [
          'A Crown agency’s parcel is among them: the Forest Act’s Crown land does not include land an agent of the government owns, so it is private land here',
        ]
      : []),
    ...(r.features.some((f) => hasOwnerType(f, 'Local Government'))
      ? [
          'ParcelMap BC owner type: Local Government. This is private land under the Forest Act because it is not land owned by the government of British Columbia',
        ]
      : []),
  ]
    .map((note) => `. ${note}`)
    .join('')

const pct = (share: number) => `${share >= 10 ? share.toFixed(0) : share.toFixed(1)}%`
const shareOf = (read: { coveredHa: number }, footprintHa: number) =>
  footprintHa > 0 && read.coveredHa >= SLIVER_HA ? Math.min(100, (read.coveredHa / footprintHa) * 100) : 0
/**
 * The square metres a layer touches the block by when it touches it only by slivers: from the
 * read's `slivers` where it keeps them apart, else (a read made before) from a cover under the screen.
 */
const sliverM2 = (read: { coveredHa: number; features: unknown[]; slivers?: GroundSliver[] }) =>
  read.slivers
    ? read.features.length
      ? 0
      : read.slivers.reduce((m2, s) => m2 + s.overlapM2, 0)
    : read.coveredHa > 0 && read.coveredHa < SLIVER_HA
      ? Math.round(read.coveredHa * 10_000)
      : 0
const named = (r: { features: { id: string; name: string }[] }) =>
  r.features
    .slice(0, 3)
    .map((f) => f.id)
    .join(', ') + (r.features.length > 3 ? ` and ${r.features.length - 3} more` : '')

/** Layers whose records begun after a dated read's date leave the land then unmapped (`asOf`). */
const LAND_LAYERS_BEGUN = ['private', 'treaty-lands']

/** The ground catalogue that first read Local Government and First Nations parcels apart. */
export const PARCEL_OWNER_TYPES_CATALOGUE = '1.8.0'

/** Whether a catalogue version is earlier than `than` (dotted numbers). */
export function catalogueBefore(version: string, than: string): boolean {
  const a = version.split('.').map(Number)
  const b = than.split('.').map(Number)
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    const [x, y] = [a[i] ?? 0, b[i] ?? 0]
    if (!Number.isFinite(x)) return true
    if (x !== y) return x < y
  }
  return false
}

/** The candidates a current ground read offers; `null` when there is no read to offer from. */
export function landCandidates(read: GroundRead | undefined): LandCandidates | null {
  if (!read) return null
  const instrument = (id: string): GroundInstrumentRead | undefined => read.instruments.find((r) => r.instrument === id)
  const context = (id: string): GroundContextRead | undefined => read.context?.find((r) => r.layer === id)
  const offers: LandOffer[] = []
  const notes: string[] = []

  // What land: private parcels, federal land (parcels ParcelMap BC types Federal, Indian reserves
  // and national parks) and treaty land, each a share of the footprint. A parcel ParcelMap BC types
  // Crown Agency or Local Government is in `private-land` under the Forest Act's definition.
  // First Nations ownership alone does not settle legal land status and is held with the
  // Unclassified and Mixed Ownership parcels; reserve and treaty coverage still takes precedence.
  const parcels = instrument('private-land')
  const unsettled = instrument(UNSETTLED_PARCELS)
  const federal = instrument(FEDERAL_PARCELS)
  const reserves = context('indian-reserves')
  const parks = context('national-parks')
  const treaty = context('treaty-lands')
  const before = (what: string) => ` (this read was made before ${what} were read; read the ground again)`
  const unread = [
    catalogueBefore(read.catalogue, PARCEL_OWNER_TYPES_CATALOGUE)
      ? 'the current parcel owner types (this read used an earlier ground catalogue; read the ground again for Local Government and First Nations parcels)'
      : null,
    !parcels || parcels.status === 'failed' ? 'private parcels' : null,
    !unsettled || unsettled.status === 'failed'
      ? `parcels with unresolved legal land status${unsettled ? '' : before('they')}`
      : null,
    !federal || federal.status === 'failed'
      ? `federal parcels${federal || !read.context ? '' : before('federal parcels')}`
      : null,
    !reserves || reserves.status === 'failed' ? 'Indian reserves' : null,
    !parks || parks.status === 'failed'
      ? `national parks${parks || !read.context ? '' : before('national parks')}`
      : null,
    !treaty || treaty.status === 'failed' ? 'treaty lands' : null,
  ].filter((x): x is string => Boolean(x))
  // A dated read leaves off a parcel or treaty land that began after its date, and the parcels it
  // replaced are not held, so what land was there then is not mapped: no land is offered over that gap.
  const begunSince = (read.asOf?.layers ?? []).filter((l) => LAND_LAYERS_BEGUN.includes(l.layer) && l.later.length > 0)
  if (unread.length) {
    notes.push(
      `Not read: ${unread.join(', ')}${read.context ? '' : ' (this read was made before reserves and treaty lands were read; read the ground again)'}. No land is offered until they are.`,
    )
  } else if (begunSince.length) {
    notes.push(
      `Read for ${read.asOf!.date}: ${begunSince.map((l) => `${l.layer === 'private' ? 'parcels' : 'treaty land'} ${l.later.join(', ')}`).join('; ')} began after that date, and what was there before ${begunSince.length === 1 && begunSince[0].later.length === 1 ? 'it' : 'them'} is not held, so the land then is not mapped. Check the title history (the land title office) for the date. No land is offered.`,
    )
  } else {
    const privateShare = shareOf(parcels!, read.footprintHa)
    const unsettledShare = shareOf(unsettled!, read.footprintHa)
    const treatyShare = shareOf(treaty!, read.footprintHa)
    // Federal land three ways: a reserve parcel may also be a Federal parcel, so the shares are never added.
    const federalKinds = [
      {
        read: federal!,
        what: 'Federal parcels cover',
        basis: `Federal parcels cover the block (ParcelMap BC: ${named(federal!)})`,
      },
      {
        read: reserves!,
        what: 'Indian reserve land covers',
        basis: `Indian reserve ${named(reserves!)} covers the block`,
      },
      { read: parks!, what: 'A national park covers', basis: `National park ${named(parks!)} covers the block` },
    ].map((k) => ({ ...k, share: shareOf(k.read, read.footprintHa) }))
    const wholeFederal = federalKinds.find((k) => k.share >= WHOLE_SHARE_PERCENT)
    const partFederal = federalKinds.filter((k) => k.share > 0)
    const slivers = [
      [parcels!, 'Private parcels'],
      [unsettled!, 'A parcel with unresolved legal land status'],
      [federal!, 'A federal parcel'],
      [reserves!, 'Indian reserve land'],
      [parks!, 'A national park'],
      [treaty!, 'Treaty land'],
    ] as const
    for (const [r, what] of slivers)
      if (sliverM2(r))
        notes.push(
          `${what} touches the block by only ${sliverM2(r)} m², read as the two boundaries meeting rather than land of that kind in the block; check the survey plan.`,
        )
    const truncated = [parcels!, unsettled!, federal!, reserves!, parks!, treaty!].some((r) => r.status === 'truncated')
    if (truncated)
      notes.push(
        'A land-status layer holds more records here than were kept. No land is offered until those records are read in full.',
      )
    else if (partFederal.length && treatyShare > 0)
      notes.push(
        `Federal and treaty land are both mapped on the block (${partFederal.map((k) => `${k.what} ${pct(k.share)}`).join('; ')}; treaty land covers ${pct(treatyShare)}). These records do not settle one land status for the whole block; check the treaty, reserve and title records or review each part separately. No land is offered.`,
      )
    else if (wholeFederal) offers.push({ fact: 'land', value: LAND.federal, basis: wholeFederal.basis })
    else if (treatyShare >= WHOLE_SHARE_PERCENT)
      offers.push({ fact: 'land', value: LAND.treaty, basis: `Treaty land ${named(treaty!)} covers the block` })
    else if (partFederal.length || treatyShare > 0)
      notes.push(
        `${[
          ...partFederal.map((k) => `${k.what} ${pct(k.share)}`),
          ...(treatyShare > 0 ? [`Treaty land covers ${pct(treatyShare)}`] : []),
        ].join(
          '; ',
        )} of the block: these packs do not assess it, so review the rest as its own block or answer for the part assessed.`,
      )
    else if (unsettledShare > 0) {
      const firstNations = unsettled!.features.filter((f) => hasOwnerType(f, 'First Nations'))
      notes.push(
        firstNations.length
          ? `ParcelMap BC records ${named({ features: firstNations })} as First Nations ownership. That owner type alone does not distinguish treaty settlement land, an Indian reserve or fee-simple land owned by a First Nation. Neither reserve nor treaty land is mapped on the block; the title decides whether this is private land. Parcels with unresolved legal land status cover ${pct(unsettledShare)} of the block${firstNations.length < unsettled!.features.length ? ', including Unclassified or Mixed Ownership parcels' : ''}; no land is offered.`
          : `ParcelMap BC gives ${named(unsettled!)} no single owner type (Unclassified or Mixed Ownership), and it covers ${pct(unsettledShare)} of the block: its title decides whether that is Crown or private land, so no land is offered.`,
      )
    } else if (privateShare >= WHOLE_SHARE_PERCENT)
      offers.push({
        fact: 'land',
        value: LAND.private,
        basis: `Private parcels cover the block (ParcelMap BC: ${named(parcels!)})${privateOwnerNote(parcels!)}`,
      })
    else if (privateShare > 0)
      offers.push({
        fact: 'land',
        value: LAND.both,
        basis: `Private parcels cover ${pct(privateShare)} of the block (ParcelMap BC: ${named(parcels!)}); the rest holds no private parcel${privateOwnerNote(parcels!)}`,
      })
    else
      offers.push({
        fact: 'land',
        value: LAND.crown,
        basis:
          'No private or federal parcel, Indian reserve, national park or treaty land is mapped on the block. ParcelMap BC is a record, not the title: a parcel missing from it is still private land',
      })
  }

  // Which area-based licence: the one covering most of the block.
  const licences = LICENCE_AREAS.map((l) => ({ ...l, read: instrument(l.instrument) }))
  const licenceUnread = licences.filter((l) => !l.read || l.read.status === 'failed')
  if (licenceUnread.length) {
    notes.push(
      `Not read: ${licenceUnread.map((l) => l.choice.replace(/^An? /, '')).join(', ')}. No licence area is offered.`,
    )
  } else if (licences.some((l) => l.read?.status === 'truncated')) {
    notes.push('The licence records for this footprint are incomplete. No licence area is offered.')
  } else {
    const mapped = licences
      .map((l) => ({ ...l, share: shareOf(l.read!, read.footprintHa) }))
      .filter((l) => l.share > 0)
      .sort((a, b) => b.share - a.share)
    for (const l of licences)
      if (sliverM2(l.read!))
        notes.push(
          `${l.choice.replace(/^An? /, '')} touches the block by only ${sliverM2(l.read!)} m², read as the licence boundary meeting the block's.`,
        )
    if (!mapped.length)
      offers.push({
        fact: 'licence-area',
        value: NO_LICENCE_AREA,
        basis:
          'No tree farm licence, community forest, woodlot or First Nations woodland licence is mapped on the block',
      })
    else {
      const top = mapped[0]
      offers.push({
        fact: 'licence-area',
        value: top.choice,
        basis: `${top.read!.features[0]?.id ?? top.choice} covers ${pct(top.share)} of the block`,
      })
      if (top.share < WHOLE_SHARE_PERCENT || mapped.length > 1)
        notes.push(
          `Licence areas cover only part of the block (${mapped.map((m) => `${m.choice.replace(/^An? /, '')} ${pct(m.share)}`).join(', ')}): answer for the part harvested under it.`,
        )
    }
  }
  // A mineral or placer title over the block (the block only: its roads are not in the footprint).
  const tenure = instrument('mineral-placer-tenure')
  if (!tenure || tenure.status === 'failed')
    notes.push('Not read: mineral and placer tenures. No mineral title is offered.')
  else if (tenure.status === 'truncated')
    notes.push('The mineral and placer tenure records for this footprint are incomplete. No mineral title is offered.')
  else if (shareOf(tenure, read.footprintHa) > 0)
    offers.push({
      fact: 'mineral-title',
      value: true,
      basis: `${named(tenure)} ${tenure.features.length === 1 ? 'lies' : 'lie'} over ${pct(shareOf(tenure, read.footprintHa))} of the block`,
    })
  else {
    if (sliverM2(tenure))
      notes.push(
        `A mineral tenure touches the block by only ${sliverM2(tenure)} m², read as the two boundaries meeting.`,
      )
    offers.push({
      fact: 'mineral-title',
      value: false,
      basis: 'No mineral or placer tenure is mapped on the block; its roads were not read',
    })
  }
  return { readOn: read.readOn, offers, notes }
}
