/**
 * The day told in scenes: which half-hours each runs through, what it lights and what it says. Lines are named, not
 * numbered, and every figure is worked out from the snapshot; a scene whose claim a new day no longer bears out is left
 * out. DOM-free.
 */
import type { translations } from '../dev-trace/language'
import type { Day, Fuel, Line } from './data'
import { flowAt, GENERATION, slotLabel, totalMw } from './model'

type Words = ReturnType<typeof translations>
export type Bounds = [[west: number, south: number], [east: number, north: number]]
/** A line by its register name, and whether power along its drawn direction (1) or against it (-1) counts as positive. */
type Leg = readonly [name: string, sign: 1 | -1]

export interface Scene {
  id: string
  from: number
  to: number
  stepMs: number
  /** The lines lit, by their place in the list; none lights the whole grid. */
  lines: number[]
  /** The plants shown, of 30 MW and more. */
  fuel: Fuel | null
  bounds: Bounds | null
  say: (words: Words) => { title: string; text: string }
  meters: ReadonlyArray<{ key: string; label: (words: Words) => string; mw: (slot: number) => number }>
}

export const STORY_MIN_MW = 30

/** Goiás to Tocantins, positive northwards. */
const SPINE: Leg[] = [
  ['LT 500 kV Serra da Mesa - Gurupi, C1', 1],
  ['LT 500 kV Serra da Mesa - Gurupi, C2', 1],
  ['LT 500 kV Peixe 2 - Serra da Mesa 2, C1', -1],
]
const BELO_MONTE: Leg[] = [
  ['LT 500 kV BELO MONTE / XINGU C 1 PA', 1],
  ['LT 500 kV BELO MONTE / XINGU C 3 PA', 1],
  ['LT 500 kV BELO MONTE / XINGU C 4 PA', 1],
  ['LT 500 kV BELO MONTE / XINGU C 5 PA', 1],
]
const XINGU_RIO: Leg[] = [
  ['LT 800 kV CC Xingu - Terminal Rio, C1', 1],
  ['LT 800 kV CC Xingu - Terminal Rio, C2', 1],
]
/** Every line over the border with a flow, positive towards Rio. */
const SAO_PAULO_RIO: Leg[] = [
  ['LT 230 kV Nilo Peçanha - Santa Cabeça, C1', -1],
  ['LT 500 kV Baixada Fluminense - Cachoeira Paulista, C1', -1],
  ['LT 500 kV Cachoeira Paulista - Resende, C1', 1],
  ['LT 500 kV Angra - Cachoeira Paulista, C1', -1],
  ['LT 500 kV Nova Iguaçu - Taubaté, C1', -1],
  ['LT 500 kV Terminal Rio - Cachoeira Paulista, C1', -1],
  ['LT 500 kV Fernão Dias - Terminal Rio, C1', 1],
]

/** The scenes this day bears out, in the order of its hours. */
export function dayScenes(day: Day, lines: readonly Line[], flow: Int16Array): Scene[] {
  const places = new Map(lines.map(({ name }, id) => [name, id]))
  const find = (legs: readonly Leg[]) => legs.flatMap(([name]) => places.get(name) ?? [])
  /** MW over all the legs; not a number when one is missing, so nothing is claimed from part of a border. */
  const sum = (legs: readonly Leg[]) => (slot: number) =>
    legs.reduce((total, [name, sign]) => {
      const mw = flowAt(flow, lines[places.get(name) ?? -1]?.row ?? -1, slot)
      return mw === null ? NaN : total + sign * mw
    }, 0)
  const spine = sum(SPINE)
  const beloMonte = sum(BELO_MONTE)
  const xinguRio = sum(XINGU_RIO)
  const fromSaoPaulo = sum(SAO_PAULO_RIO)
  const { hydro, solar: farms, rooftop } = day.generation
  const sun = (slot: number) => farms[slot] + rooftop[slot]
  const share = (slot: number) => sun(slot) / totalMw(day, slot)
  const noon = farms.reduce((best, _, slot) => (share(slot) > share(best) ? slot : best), 0)
  const cost = day.marginalCost

  const gw = (words: Words, mw: number) => `${words.num(Math.abs(mw) / 1000, 1)} GW`
  const meter = (key: string, en: string, pt: string, mw: (slot: number) => number) => ({
    key,
    label: ({ t }: Words) => t(en, pt),
    mw: (slot: number) => Math.max(0, mw(slot)),
  })
  const north = meter('north', 'Northwards', 'Para o norte', spine)
  const south = meter('south', 'Southwards', 'Para o sul', (slot) => -spine(slot))
  const sunMeter = meter('sun', 'Solar', 'Solar', sun)
  const damMeter = {
    key: 'hydro',
    label: ({ t }: Words) => t(...GENERATION.hydro.label),
    mw: (slot: number) => hydro[slot],
  }

  const scenes: Array<Scene & { holds: boolean }> = [
    {
      id: 'north',
      holds: spine(10) > 500,
      from: 4,
      to: 10,
      stepMs: 420,
      lines: find(SPINE),
      fuel: null,
      bounds: [[-53, -16.5], [-44, -8]], // prettier-ignore
      meters: [north, south],
      say: (words) => ({
        title: words.t('Before dawn, power runs north', 'Antes do amanhecer, a energia vai para o norte'),
        text: words.t(
          `At ${slotLabel(10)} three lines carry ${gw(words, spine(10))} from Goiás up to Tocantins. Remember them: they come back.`,
          `Às ${slotLabel(10)}, três linhas levam ${gw(words, spine(10))} de Goiás ao Tocantins. Guarde-as: elas voltam.`,
        ),
      }),
    },
    {
      id: 'sun',
      holds: share(noon) > 0.45 && rooftop[noon] > farms[noon],
      from: 10,
      to: noon,
      stepMs: 420,
      lines: [],
      fuel: 'solar',
      bounds: null,
      meters: [sunMeter, damMeter],
      say: (words) => ({
        title: words.t('The sun takes over', 'O sol assume'),
        text: words.t(
          `By ${slotLabel(noon)} solar is ${words.num(share(noon) * 100, 0)}% of supply. Most of it is on rooftops, which the map cannot place.`,
          `Às ${slotLabel(noon)}, o sol responde por ${words.num(share(noon) * 100, 0)}% da oferta. A maior parte está em telhados, que o mapa não localiza.`,
        ),
      }),
    },
    {
      id: 'sunset',
      holds: hydro[35] - hydro[29] > 15000 && sun(29) - sun(35) > 25000 && cost[35] > cost[29] + 50,
      from: 29,
      to: 35,
      stepMs: 650,
      lines: [],
      fuel: 'hydro',
      bounds: null,
      meters: [sunMeter, damMeter],
      say: (words) => ({
        title: words.t('Sunset: the dams step in', 'Pôr do sol: as hidrelétricas entram'),
        text: words.t(
          `In three hours solar drops ${gw(words, sun(29) - sun(35))} and hydro adds ${gw(words, hydro[35] - hydro[29])}. The Southeast’s marginal cost goes from ${words.price(cost[29])} to ${words.price(cost[35])}/MWh.`,
          `Em três horas o sol perde ${gw(words, sun(29) - sun(35))} e as hidrelétricas somam ${gw(words, hydro[35] - hydro[29])}. O custo marginal do Sudeste vai de ${words.price(cost[29])} a ${words.price(cost[35])}/MWh.`,
        ),
      }),
    },
    {
      id: 'amazon',
      holds: beloMonte(28) < 100 && beloMonte(39) > 4000 && xinguRio(39) - xinguRio(38) > 2000,
      from: 28,
      to: 39,
      stepMs: 420,
      lines: [...find(BELO_MONTE), ...find(XINGU_RIO)],
      fuel: 'hydro',
      bounds: [[-55, -24], [-41, -1.5]], // prettier-ignore
      meters: [
        meter('belo-monte', 'Belo Monte', 'Belo Monte', beloMonte),
        meter('xingu-rio', 'Xingu to Rio', 'Xingu ao Rio', xinguRio),
      ],
      say: (words) => ({
        title: words.t('Belo Monte wakes for the evening', 'Belo Monte acorda para a noite'),
        text: words.t(
          `Idle at ${slotLabel(28)}, the dam’s lines carry ${gw(words, beloMonte(39))} by ${slotLabel(39)}. The 800 kV pair to Rio jumps from ${gw(words, xinguRio(38))} to ${gw(words, xinguRio(39))} in one step.`,
          `Paradas às ${slotLabel(28)}, as linhas da usina levam ${gw(words, beloMonte(39))} às ${slotLabel(39)}. O par de 800 kV até o Rio salta de ${gw(words, xinguRio(38))} para ${gw(words, xinguRio(39))} de uma vez.`,
        ),
      }),
    },
    {
      id: 'rio',
      holds: fromSaoPaulo(38) > 1500 && fromSaoPaulo(39) < 300 && xinguRio(39) - xinguRio(38) > 2000,
      from: 37,
      to: 39,
      stepMs: 1600,
      lines: [...find(SAO_PAULO_RIO), ...find(XINGU_RIO)],
      fuel: null,
      bounds: [[-46.8, -23.6], [-42.8, -21.6]], // prettier-ignore
      meters: [
        meter('sao-paulo', 'From São Paulo', 'De São Paulo', fromSaoPaulo),
        meter('xingu', 'From the Xingu', 'Do Xingu', xinguRio),
      ],
      say: (words) => ({
        title: words.t('Rio changes supplier in half an hour', 'O Rio troca de fornecedor em meia hora'),
        text: words.t(
          `As the Xingu’s power lands, what São Paulo sends Rio falls from ${gw(words, fromSaoPaulo(38))} to about nothing. Watch the lines between them go thin.`,
          `Quando a energia do Xingu chega, o que São Paulo manda ao Rio cai de ${gw(words, fromSaoPaulo(38))} para quase nada. Veja as linhas entre eles afinarem.`,
        ),
      }),
    },
    {
      id: 'south',
      holds: spine(43) < -500,
      from: 39,
      to: 43,
      stepMs: 650,
      lines: find(SPINE),
      fuel: null,
      bounds: [[-53, -16.5], [-44, -8]], // prettier-ignore
      meters: [north, south],
      say: (words) => ({
        title: words.t('The same lines, the other way', 'As mesmas linhas, no sentido contrário'),
        text: words.t(
          `At ${slotLabel(43)} the three lines from the first scene bring ${gw(words, spine(43))} south. Before dawn they turn round again.`,
          `Às ${slotLabel(43)}, as três linhas da primeira cena trazem ${gw(words, spine(43))} para o sul. Antes do amanhecer, invertem de novo.`,
        ),
      }),
    },
  ]
  return scenes.filter(({ holds }) => holds).map(({ holds: _, ...scene }) => scene)
}
