import { changes, priorities, diameterSources, type StemAssessment } from './assessment'

type Legend = [string, string][]
export interface StemTheme {
  title: string
  legend: Legend
  colour: (s: StemAssessment) => string
}
const missing: [string, string] = ['Unavailable', '#94a3b8']
const diameter: Legend = [
  ['< 10', '#d1e5f0'],
  ['10 to < 20', '#92c5de'],
  ['20 to < 30', '#4393c3'],
  ['30 to < 40', '#2166ac'],
  ['40+', '#053061'],
]
const hd: Legend = [
  ['< 60', '#4575b4'],
  ['60 to < 80', '#91bfdb'],
  ['80 to < 100', '#fee090'],
  ['100+', '#d95f0e'],
]
const difference: Legend = [
  ['< −10', '#2166ac'],
  ['−10 to < −2', '#67a9cf'],
  ['−2 to < 2', '#f7f7f7'],
  ['2 to < 10', '#ef8a62'],
  ['10+', '#b2182b'],
]
const geometry = ['#bfdbfe', '#60a5fa', '#4f46e5', '#7e22ce']
const bands = (limits: number[]): Legend =>
  geometry.map((c, i) => [
    i === 0 ? '< ' + limits[0] : i === limits.length ? limits[i - 1] + '+' : limits[i - 1] + ' to < ' + limits[i],
    c,
  ])
function scale(
  title: string,
  read: (s: StemAssessment) => number | null,
  limits: number[],
  legend = bands(limits),
): StemTheme {
  return {
    title,
    legend: [...legend, missing],
    colour: (s) => {
      const value = read(s)
      if (value === null) return missing[1]
      const index = limits.findIndex((v) => value < v)
      return legend[index === -1 ? limits.length : index][1]
    },
  }
}
function categories<T extends string>(
  title: string,
  read: (s: StemAssessment) => T,
  labels: Record<T, string>,
  colours: Record<T, string>,
): StemTheme {
  return {
    title,
    legend: (Object.keys(labels) as T[]).map((k) => [labels[k], colours[k]]),
    colour: (s) => colours[read(s)],
  }
}
export const stemThemes: Record<string, StemTheme> = {
  stemDelta: scale('Alternative − Jucker · cm', (s) => s.delta, [-10, -2, 2, 10], difference),
  stemGlobal: scale('Jucker DBH · cm', (s) => s.global, [10, 20, 30, 40], diameter),
  stemAlternative: scale('Alternative DBH · cm', (s) => s.alternative, [10, 20, 30, 40], diameter),
  stemSource: categories('DBH evidence', (s) => s.basis, diameterSources, {
    entered: '#166534',
    section: '#0f766e',
    species: '#7e22ce',
    crown: '#0369a1',
    missing: missing[1],
  }),
  stemHeight: scale('BC height only · cm', (s) => s.heightOnly, [10, 20, 30, 40], diameter),
  stemHD: scale('Jucker H/D', (s) => s.globalHD, [60, 80, 100], hd),
  stemNewHD: scale('Alternative H/D', (s) => s.alternativeHD, [60, 80, 100], hd),
  stemChange: categories('H/D change at 100', (s) => s.change, changes, {
    added: '#d95f0e',
    removed: '#0284c7',
    both: '#7e22ce',
    neither: '#d8e2ed',
    unknown: missing[1],
  }),
  stemSupport: scale(
    'Returns at 1.15–1.45 m',
    (s) => s.fit?.nearBreast ?? null,
    [1, 3, 12],
    [
      ['None', '#e2e8f0'],
      ['1–2', '#93c5fd'],
      ['3–11', '#2563eb'],
      ['12+ · check shape', '#5b21b6'],
    ],
  ),
  stemDirect: scale('Fitted section DBH · cm', (s) => s.direct, [10, 20, 30, 40], diameter),
  stemLean: scale('Lower lean · degrees', (s) => s.lean, [2, 5, 10]),
  stemSweep: scale('Lower sweep · cm', (s) => s.sweep, [2, 5, 10]),
  stemCurve: scale('Midpoint curvature · 1/m', (s) => s.curvature, [0.005, 0.01, 0.03]),
  stemInspection: categories('Inspection priorities', (s) => s.priority, priorities, {
    observedTarget: '#9f1239',
    observed: '#e11d48',
    lean: '#7e22ce',
    ratio: '#ea580c',
    verify: '#0284c7',
    clear: '#d8e2ed',
    unknown: missing[1],
  }),
}
export const stemPairs: Record<string, { title: string; maps: [string, string] }> = {
  stemDiameters: { title: 'Compare DBH side by side', maps: ['stemGlobal', 'stemAlternative'] },
  stemRatios: { title: 'Compare H/D side by side', maps: ['stemHD', 'stemNewHD'] },
}
