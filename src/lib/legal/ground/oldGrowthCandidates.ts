/**
 * What the block's ground read offers the old growth release's questions about where the block is
 * and which order reaches it: the Mackenzie district and the Prince George TSA (the gates of the
 * Mugaha Marsh, Obo River and Fox and COFA rules), the 2004 provincial non-spatial old growth order's
 * listed unit and its printed emphasis, and which order set a legal OGMA on the block. Each is a
 * candidate the reviewer's **Use** turns into an answer; a layer that was not read offers nothing and
 * says so, and nothing mapped is offered as "nothing mapped", never as proof.
 *
 * The provincial order's Table 1 is read from its transcription (`non-spatial-old-growth-order.json`),
 * joined by DataBC's `LANDSCAPE_UNIT_PROVID` to the printed identifier, as the transcription's
 * `districtsRead` was. The printed emphasis is offered, never DataBC's current one, which may differ.
 *
 * DOM- and network-free.
 */
import order from '../../../../packages/legal-rules/rules/bc/provincial/non-spatial-old-growth-order.json'
import adminAreas from '../../../../packages/legal-rules/catalogue/admin-areas.json' with { type: 'json' }
import { SLIVER_HA, type GroundContextRead, type GroundFeature, type GroundRead } from './groundRecord'

export const OLD_GROWTH = 'bc.omineca.old-growth'
/** The Mackenzie Natural Resource District's code in the catalogue (`admin-areas.json`). */
export const MACKENZIE_DISTRICT = 'DMK'

export interface OldGrowthOffer {
  fact: string
  value: boolean | string
  basis: string
}

interface TableUnit {
  id: number
  name: string
  emphasis: string
  page: number
  districts?: string[]
}
const TABLE_1 = new Map((order.landscapeUnits.units as TableUnit[]).map((u) => [u.id, u]))
const DISTRICT_NAME = new Map(adminAreas.districts.map((d) => [d.code, d.name]))
const districtName = (code: string) => DISTRICT_NAME.get(code) ?? code

/**
 * The orders this release transcribes that set legal OGMAs, as DataBC's legal OGMA layer
 * (`RMP_OGMA_LEGAL_CURRENT_SVW`, read 28 November 2026) records their OGMAs: the landscape unit code
 * leading each OGMA's provincial id, the legalisation date the layer gives them, and the enabling
 * document the layer links. `choice` is the old growth release's `ogma-order` answer.
 */
export const OGMA_ORDERS: readonly {
  choice: string
  units: string[]
  layerDates: string[]
  document: string
}[] = [
  {
    choice: 'Dome or Slim landscape unit (2002 order)',
    units: ['PRG_DPG'],
    layerDates: ['2002-10-31'],
    document: 'A5916DA00F36408B8D08E80F0DDFD9C2',
  },
  {
    choice: 'Humbug landscape unit (2003 order)',
    units: ['PRG_DPG'],
    layerDates: ['2003-08-01'],
    document: '8E5EE5B64715482E85B99B13C44A5FE0',
  },
  {
    choice: 'Ancient Forest Trail (2009 order)',
    units: ['PRG_DPG'],
    layerDates: ['2009-03-12'],
    document: '57195814E2144CC0A095D69C1EE21ADB',
  },
  {
    choice: 'Mackenzie spatial order (2010)',
    units: ['PRG_JF', 'PRG_MG', 'PRG_MGK', 'PRG_MK', 'PRG_MM', 'PRG_MP', 'PRG_MT'],
    layerDates: ['2010-10-07'],
    document: '78ECDB999E7F4750AC55B56501611D55',
  },
  {
    choice: 'Robson Valley: East or West Kinbasket, Hugh Allan, Foster or Dawson (2005 order)',
    units: ['PRG_EastK', 'PRG_WestK', 'PRG_Hugh', 'PRG_Fos', 'PRG_Daw'],
    layerDates: ['2005-05-26'],
    document: 'DE93C9E2A8D6476A82800058CD7CBF48',
  },
  {
    choice:
      'Robson Valley: Crescent Spur, Lower Morkill/Cushing, Forgetmenot, Upper Morkill, North Trench or Goat (2006 order)',
    units: ['PRG_Cres', 'PRG_MorCus', 'PRG_Forg', 'PRG_UpMor', 'PRG_NorthT', 'PRG_Goat'],
    layerDates: ['2006-01-30'],
    document: '3189C7802D6544638A4A02F6DD71009E',
  },
  {
    choice: 'Robson Valley: Kiwa-Tete or Canoe (2006 order)',
    units: ['PRG_Kiwa', 'PRG_Can'],
    layerDates: ['2006-01-30'],
    document: '3670A86B8B014C0487E07B59BD3A53A0',
  },
]
export const ANOTHER_ORDER = 'Another order'
export const NO_OGMA = 'No legal OGMA'

const pct = (share: number) => `${share >= 10 ? share.toFixed(0) : share.toFixed(1)}%`
const onBlock = (features: GroundFeature[]) => features.filter((f) => f.overlapHa >= SLIVER_HA)
const unitList = (features: GroundFeature[]) => features.map((f) => `${f.name} (${pct(f.sharePercent)})`).join(', ')
const provid = (f: GroundFeature) => Number(f.identifiers.find((i) => i.label === 'Provincial id')?.value ?? NaN)
const detail = (f: GroundFeature, label: string) =>
  f.details.find((d) => d.startsWith(`${label}: `))?.slice(label.length + 2)

/** The order an OGMA record names: by its unit and the layer's date, else by its enabling document. */
export function ogmaOrderOf(f: GroundFeature): { choice: string; note?: string } {
  const unit = (f.identifiers.find((i) => i.label === 'OGMA')?.value ?? f.id).replace(/_\d+[A-Za-z]?$/, '')
  const date = (f.effective ?? detail(f, 'Legalised under FRPA') ?? '').slice(0, 10)
  const document = (detail(f, 'Link') ?? '').match(/\/download\/([0-9A-F]{32})\b/i)?.[1]?.toUpperCase()
  const byUnit = OGMA_ORDERS.find((o) => o.units.includes(unit) && o.layerDates.includes(date))
  if (byUnit) return { choice: byUnit.choice }
  const byDocument = document ? OGMA_ORDERS.find((o) => o.document === document) : undefined
  if (byDocument)
    return {
      choice: byDocument.choice,
      note: `${f.id}'s legalisation date${date ? ` (${date})` : ''} is not the one the layer gives that order's other OGMAs; its enabling document is that order's.`,
    }
  return { choice: ANOTHER_ORDER }
}

/** The candidates a current read offers the old growth release, with what it could not settle by fact. */
export function oldGrowthCandidates(read: GroundRead): { offers: OldGrowthOffer[]; notes: Record<string, string[]> } {
  const offers: OldGrowthOffer[] = []
  const notes: Record<string, string[]> = {}
  const note = (fact: string, text: string) => (notes[fact] ??= []).push(text)
  const instrument = (id: string) => read.instruments.find((r) => r.instrument === id)
  const units: GroundContextRead | undefined = read.context?.find((c) => c.layer === 'landscape-units')

  // The landscape unit: the Mackenzie district, and the provincial order's Table 1.
  const unitFacts = ['mackenzie-district', 'nsog-listed', 'nsog-emphasis']
  if (!units || units.status === 'failed')
    for (const fact of unitFacts)
      note(
        fact,
        `Not read: landscape units${units ? '' : ' (this read was made before they were read; read the ground again)'}. Nothing is offered until they are.`,
      )
  else {
    const mapped = onBlock(units.features)
    if (units.status === 'truncated')
      for (const fact of unitFacts) note(fact, 'The layer holds more records here than were kept.')
    if (!mapped.length)
      for (const fact of unitFacts)
        note(fact, 'No landscape unit is mapped on the block, so nothing is offered: check the unit on the map.')
    else {
      districtOffer(mapped)
      provincialOffers(mapped)
    }
  }

  function districtOffer(mapped: GroundFeature[]) {
    const rows = mapped.map((f) => ({ f, districts: TABLE_1.get(provid(f))?.districts }))
    const inside = rows.filter((r) => r.districts?.length === 1 && r.districts[0] === MACKENZIE_DISTRICT)
    const unsure = rows.filter((r) => !r.districts?.length || (r.districts.length > 1 && r.districts.includes('DMK')))
    if (inside.length)
      offers.push({
        fact: 'mackenzie-district',
        value: true,
        basis: `The block lies in ${unitList(inside.map((r) => r.f))}, a landscape unit inside the ${districtName(MACKENZIE_DISTRICT)}`,
      })
    else if (unsure.length)
      note(
        'mackenzie-district',
        `${unitList(unsure.map((r) => r.f))}: ${unsure.some((r) => r.districts?.length) ? 'the unit spans the Mackenzie district and another' : 'the order’s Table 1 places no district for the unit'}, so nothing is offered: check the district on the map.`,
      )
    else
      offers.push({
        fact: 'mackenzie-district',
        value: false,
        basis: `The block lies in ${rows
          .map((r) => `${r.f.name} (${r.districts!.map(districtName).join(', ')})`)
          .join(', ')}, outside the ${districtName(MACKENZIE_DISTRICT)}`,
      })
  }

  function provincialOffers(mapped: GroundFeature[]) {
    const listed = mapped.flatMap((f) => {
      const row = TABLE_1.get(provid(f))
      return row ? [{ f, row }] : []
    })
    const rowText = ({ f, row }: (typeof listed)[number]) =>
      `${f.name} (${pct(f.sharePercent)}; Table 1 id ${row.id}, ${row.emphasis} emphasis, page ${row.page})`
    if (!listed.length) {
      offers.push({
        fact: 'nsog-listed',
        value: false,
        basis: `The block lies in ${unitList(mapped)}, none of them in the order's Appendix 1, Table 1 by its provincial id`,
      })
      note('nsog-emphasis', 'No unit on the block is in Table 1, so no emphasis is offered.')
      return
    }
    offers.push({
      fact: 'nsog-listed',
      value: true,
      basis: `The block lies in ${listed.map(rowText).join(', ')}`,
    })
    if (listed.length < mapped.length)
      note(
        'nsog-listed',
        `Part of the block lies in ${unitList(mapped.filter((f) => !listed.some((l) => l.f === f)))}, which Table 1 does not list.`,
      )
    const emphases = [...new Set(listed.map((l) => l.row.emphasis))]
    if (emphases.length === 1)
      offers.push({
        fact: 'nsog-emphasis',
        value: emphases[0],
        basis: `Table 1 prints ${emphases[0]} for ${listed.map((l) => l.f.name).join(', ')}`,
      })
    else
      note(
        'nsog-emphasis',
        `The block's units carry different emphases in Table 1 (${listed.map((l) => `${l.f.name}: ${l.row.emphasis}`).join(', ')}): answer for the unit the harvest is in. Nothing is offered.`,
      )
    for (const { f, row } of listed) {
      const current = detail(f, 'Biodiversity emphasis')
      if (current && !current.toLowerCase().startsWith(row.emphasis.toLowerCase()))
        note(
          'nsog-emphasis',
          `DataBC's layer now gives ${f.name} "${current}"; the order's printed ${row.emphasis} is what it set.`,
        )
    }
  }

  // The Prince George TSA, from the 2004 order's own extent polygons.
  const tsa = instrument('pg-biodiversity')
  if (!tsa || tsa.status === 'failed')
    note('pg-tsa', 'Not read: the Prince George TSA order’s extent. Nothing is offered until it is.')
  else {
    const on = onBlock(tsa.features)
    offers.push({
      fact: 'pg-tsa',
      value: on.length > 0,
      basis: on.length
        ? `The 2004 order's extent covers ${pct(Math.min(100, (tsa.coveredHa / Math.max(read.footprintHa, 1e-9)) * 100))} of the block`
        : `No part of the 2004 order's extent is mapped on the block`,
    })
  }

  // A legal OGMA and the order that set it.
  const ogma = instrument('ogma')
  if (!ogma || ogma.status === 'failed')
    note('ogma-order', 'Not read: legal old growth management areas. Nothing is offered until they are.')
  else {
    const on = onBlock(ogma.features)
    if (ogma.status === 'truncated') note('ogma-order', 'The layer holds more records here than were kept.')
    if (!on.length)
      offers.push({
        fact: 'ogma-order',
        value: NO_OGMA,
        basis: 'No legal OGMA is mapped on the block; its road was not read',
      })
    else {
      const matched = on.map((f) => ({ f, ...ogmaOrderOf(f) }))
      for (const m of matched) if (m.note) note('ogma-order', m.note)
      const choices = [...new Set(matched.map((m) => m.choice))]
      const list = (ms: typeof matched) => ms.map((m) => `${m.f.id} (${pct(m.f.sharePercent)})`).join(', ')
      if (choices.length === 1)
        offers.push({
          fact: 'ogma-order',
          value: choices[0],
          basis:
            choices[0] === ANOTHER_ORDER
              ? `${list(matched)} ${matched.length === 1 ? 'is' : 'are'} on the block, by an enabling document this release does not transcribe`
              : `${list(matched)} ${matched.length === 1 ? 'is' : 'are'} on the block, recorded under that order by unit, date and enabling document`,
        })
      else
        note(
          'ogma-order',
          `OGMAs of ${choices.length} orders are on the block (${choices
            .map((c) => `${c}: ${list(matched.filter((m) => m.choice === c))}`)
            .join('; ')}): answer for each in turn. Nothing is offered.`,
        )
    }
  }
  return { offers, notes }
}
