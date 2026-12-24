/** What a click or a search result opens, and the rows its card and hover show. DOM-free. */
import type { translations } from '../dev-trace/language'
import { outShare, OUT_SHARE, type Conditions, type Fire } from './conditions'
import type {
  Asset,
  DataCentre,
  DistributionLine,
  Line,
  Municipality,
  Outline,
  Plant,
  Position,
  Substation,
} from './data'
import { FIRE_COLOR, flowAt, FUELS, loading, SECTORS, slotLabel, type Bilingual } from './model'

export type Selection =
  | { type: 'line'; id: number; item: Line; at: Position }
  | { type: 'plant'; id: number; item: Plant; at: Position }
  | { type: 'substation'; id: number; item: Substation; at: Position }
  | { type: 'distribution'; id: number; item: DistributionLine; at: Position }
  | { type: 'asset'; id: number; item: Asset; at: Position }
  | { type: 'dataCentre'; id: number; item: DataCentre; at: Position }
  | { type: 'fire'; id: number; item: Fire; at: Position }
  | { type: 'field'; id: number; item: Outline & { owner: string; basin: string; km2: number }; at: Position }
export type SearchPick =
  | Exclude<Selection, { type: 'line' | 'distribution' | 'field' | 'fire' }>
  | {
      type: 'town'
      id: number
      item: Municipality
      at: Position
    }

type Words = ReturnType<typeof translations>
export interface Card {
  title: string
  subtitle: string
  color: string
  figure: string | null
  rows: Array<{ label: string; value: string }>
  /** Something the reader should know about this record's source. */
  note?: string
  link?: { href: string; label: string }
}

const ASSET_KINDS: Record<string, Bilingual> = {
  refinery: ['Refinery', 'Refinaria'],
  lng: ['LNG terminal', 'Terminal de GNL'],
  platform: ['Production platform', 'Plataforma de produção'],
  port: ['Port', 'Porto'],
  airport: ['International airport', 'Aeroporto internacional'],
  mine: ['Mine', 'Mina'],
  shipyard: ['Shipyard', 'Estaleiro'],
  vehicles: ['Vehicle plant', 'Montadora'],
  pulp: ['Pulp mill', 'Fábrica de celulose'],
  steel: ['Steel mill', 'Siderúrgica'],
  aluminium: ['Aluminium smelter', 'Fundição de alumínio'],
  chemicals: ['Chemical plant', 'Indústria química'],
  petrochemical: ['Petrochemical centre', 'Central petroquímica'],
  ethanol: ['Ethanol plant', 'Usina de etanol'],
}
const PHASES: readonly Bilingual[] = [
  ['Operating', 'Em operação'],
  ['Under construction', 'Em construção'],
  ['Licensed, not started', 'Obra não iniciada'],
]
/** INPE writes places in capitals. */
const titled = (name: string) =>
  name
    .toLowerCase()
    .replace(/(^|[\s'-])(?!(?:d[aeo]s?|e)\s)(\p{L})/gu, (_, before, letter) => before + letter.toUpperCase())
const UNITS: Record<string, Bilingual> = {
  'bbl/d': ['barrels a day', 'barris por dia'],
  'M m³/d': ['million m³ a day', 'milhões de m³ por dia'],
  'm³/d': ['m³ of ethanol a day', 'm³ de etanol por dia'],
}

export function cardFor(
  selection: Selection,
  { t, num, date }: Pick<Words, 't' | 'num' | 'date'>,
  power: { flow: Int16Array | null; slot: number; conditions?: Conditions | null; lines?: readonly Line[] | null },
): Card {
  const rows = (list: ReadonlyArray<readonly [string, string | null | undefined | false | 0]>) =>
    list.flatMap(([label, value]) => (value ? [{ label, value }] : []))
  const { conditions } = power
  const km = (value: number | null) => (value ? `${num(value, 1)} km` : null)
  switch (selection.type) {
    case 'line': {
      const { item } = selection
      const mw = flowAt(power.flow, item.row, power.slot)
      const share = loading(mw, item.mva)
      const fires = conditions?.lines.get(selection.id)
      return {
        title: item.name,
        subtitle: t('Transmission line', 'Linha de transmissão'),
        color: '#f1e991',
        figure: mw === null ? `${num(item.kv)} kV` : `${num(Math.abs(mw))} MW`,
        rows: rows([
          [t('Voltage', 'Tensão'), `${num(item.kv)} kV`],
          [t('Length', 'Extensão'), km(item.km)],
          [t('Rating', 'Capacidade'), item.mva && `${num(item.mva)} MVA`],
          [t('Loading', 'Carregamento'), share !== null && `${num(share * 100, 0)}%`],
          [t('Hour', 'Hora'), mw !== null && `${slotLabel(power.slot)}, ${t('scheduled', 'programado')}`],
          [t('Fire within 2 km', 'Fogo a até 2 km'), fires && `${num(fires.count)} ${t('detections', 'focos')}`],
        ]),
        note:
          mw === null && power.flow
            ? t('The day’s programme has no flow for this line.', 'A programação do dia não traz o fluxo desta linha.')
            : undefined,
      }
    }
    case 'plant': {
      const { item } = selection
      const fuel = FUELS[item.fuel]
      const day = conditions?.plants.get(item.id)
      const when = conditions && date(conditions.plantDate)
      const share = outShare(day)
      return {
        title: item.name,
        subtitle: t('Power plant', 'Usina'),
        color: fuel.color,
        figure: `${num(item.mw)} MW`,
        rows: rows([
          [t('Source', 'Fonte'), t(...fuel.label)],
          [t('Status', 'Situação'), t(...PHASES[item.phase])],
          [
            t('Out of service', 'Fora de serviço'),
            day?.out && `${num(day.out)} ${t('of', 'de')} ${num(day.installed!)} MW, ${num(share * 100, 0)}%`,
          ],
          [t('Reservoir', 'Reservatório'), day?.reservoir != null && `${day.reservoir}%`],
          [t('Where', 'Onde'), item.town ?? item.uf],
          [t('Owner', 'Dono'), item.owner],
          [t('Started', 'Início'), item.start && date(item.start)],
        ]),
        note:
          [
            share >= OUT_SHARE &&
              t(
                `ONS, 23:00 on ${when}. It gives no reason; it may be planned maintenance.`,
                `ONS, 23h de ${when}. O motivo não é informado; pode ser manutenção programada.`,
              ),
            day?.installed &&
              day.installed > item.mw * 1.5 &&
              t(
                'ONS counts the whole plant, with Paraguay’s half.',
                'O ONS conta a usina inteira, com a metade paraguaia.',
              ),
          ]
            .filter(Boolean)
            .join(' ') || undefined,
      }
    }
    case 'substation': {
      const { item } = selection
      return {
        title: item.name,
        subtitle: t('Substation', 'Subestação'),
        color: '#f5f1c4',
        figure: item.kv ? `${num(item.kv)} kV` : null,
        rows: rows([
          [t('Type', 'Tipo'), item.kind],
          [t('Transformers', 'Transformação'), item.mva && `${num(item.mva)} MVA`],
          [t('Where', 'Onde'), [item.town, item.uf].filter(Boolean).join(' - ')],
          [t('Operator', 'Operador'), item.owner],
        ]),
      }
    }
    case 'distribution': {
      const { item } = selection
      return {
        title: item.name
          ? t('Circuit ', 'Circuito ') + item.name
          : t('Distribution circuit', 'Circuito de distribuição'),
        subtitle: t('High-voltage distribution', 'Distribuição em alta tensão'),
        color: '#9fb4c8',
        figure: item.kv ? `${num(item.kv)} kV` : null,
        rows: rows([
          [t('Distributor', 'Distribuidora'), item.owner],
          [t('Length', 'Extensão'), km(item.km)],
        ]),
      }
    }
    case 'asset': {
      const { item } = selection
      const sector = SECTORS[item.sector]
      const unit = item.unit && (UNITS[item.unit] ? t(...UNITS[item.unit]) : item.unit)
      return {
        title: item.name,
        subtitle: t(...sector.label),
        color: sector.color,
        figure: item.value ? `${num(item.value)} ${unit}` : null,
        rows: rows([
          [
            t('Type', 'Tipo'),
            ASSET_KINDS[item.kind]
              ? t(...ASSET_KINDS[item.kind])
              : `${t('Power plant', 'Usina')}, ${t(...FUELS[item.kind as keyof typeof FUELS].label).toLowerCase()}`,
          ],
          [item.kind === 'platform' ? t('Field', 'Campo') : t('Where', 'Onde'), item.place],
          [t('Owner', 'Dono'), item.owner],
          [t('Source', 'Fonte dos dados'), item.source],
        ]),
        note:
          item.kind === 'platform'
            ? t(
                'In ANP’s register with its processing capacity. It may not be producing yet.',
                'No cadastro da ANP, com sua capacidade de processamento. Pode ainda não estar produzindo.',
              )
            : undefined,
        link: item.url ? { href: item.url, label: 'Wikidata' } : undefined,
      }
    }
    case 'dataCentre': {
      const { item } = selection
      return {
        title: item.name,
        subtitle: 'Data center',
        color: '#e8e8e8',
        figure: null,
        rows: rows([[t('Operator', 'Operador'), item.owner]]),
        note: t(
          'From OpenStreetMap, which maps only some of Brazil’s data centres and not their power.',
          'Do OpenStreetMap, que mapeia só parte dos data centers do país e não traz a potência.',
        ),
        link: { href: `https://www.openstreetmap.org/${item.osm}`, label: 'OpenStreetMap' },
      }
    }
    case 'fire': {
      const { item } = selection
      const at = (minutes: number) =>
        `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`
      const line = item.line === null ? null : power.lines?.[item.line]
      return {
        title: `${titled(item.town)}, ${titled(item.state)}`,
        subtitle: t('Fire seen by satellite', 'Fogo visto por satélite'),
        color: FIRE_COLOR,
        figure: `${num(item.count)} ${item.count === 1 ? t('detection', 'foco') : t('detections', 'focos')}`,
        rows: rows([
          [
            t('Seen', 'Visto'),
            at(item.first) +
              (item.last > item.first ? ` ${t('to', 'às')} ${at(item.last)}` : '') +
              (conditions ? `, ${date(conditions.date)}` : ''),
          ],
          [t('Nearest line', 'Linha mais próxima'), line && line.name],
          [t('Distance', 'Distância'), line && `${num(item.km!, 1)} km`],
          [t('Source', 'Fonte dos dados'), 'INPE'],
        ]),
        note: t(
          'The times are when satellites passed, not when the fire began. The place can be off by a kilometre or more.',
          'Os horários são os das passagens dos satélites, não os do início do fogo. O local pode variar em um quilômetro ou mais.',
        ),
      }
    }
    case 'field': {
      const { item } = selection
      return {
        title: item.name ?? '',
        subtitle: t('Offshore oil and gas field', 'Campo de petróleo e gás no mar'),
        color: SECTORS.oil.color,
        figure: `${num(item.km2)} km²`,
        rows: rows([
          [t('Operator', 'Operador'), item.owner],
          [t('Basin', 'Bacia'), item.basin],
          [t('Source', 'Fonte dos dados'), 'ANP'],
        ]),
      }
    }
  }
}
