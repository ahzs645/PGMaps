// How the explorer's map colours wells. Each mode gives every well one colour and the legend
// the classes it used; the map reads the colour from the feature, so a mode change is one
// data update. Keep this file free of DOM access.

import { cleanText, isHorizontal, valueCounts } from '@/lib/bcer/data'
import type { BcerWell } from '@/lib/bcer/types'

export type ColorMode = 'orientation' | 'production' | 'firstProd' | 'operator' | 'formation'

export const COLOR_MODE_OPTIONS: Array<{ value: ColorMode; label: string }> = [
  { value: 'orientation', label: 'Horizontal / vertical' },
  { value: 'production', label: '3-yr gas production' },
  { value: 'firstProd', label: 'First production decade' },
  { value: 'operator', label: 'Operator (top 8)' },
  { value: 'formation', label: 'Formation (top 8)' },
]

export interface ColorClass {
  label: string
  color: string
}

export interface WellColoring {
  classes: ColorClass[]
  colorOf: (well: BcerWell) => string
}

const OTHER = '#94a3b8'
const CATEGORICAL = ['#2563eb', '#f97316', '#16a34a', '#dc2626', '#9333ea', '#0891b2', '#ca8a04', '#db2777']

const PRODUCTION: Array<{ below: number; label: string; color: string }> = [
  { below: 5_000, label: 'Under 5,000', color: '#fde68a' },
  { below: 15_000, label: '5,000 – 15,000', color: '#fbbf24' },
  { below: 35_000, label: '15,000 – 35,000', color: '#f97316' },
  { below: 75_000, label: '35,000 – 75,000', color: '#dc2626' },
  { below: Infinity, label: '75,000 and over', color: '#7f1d1d' },
]

const DECADES: Array<{ before: number; label: string; color: string }> = [
  { before: 1980, label: 'Before 1980', color: '#c7d2fe' },
  { before: 1990, label: '1980s', color: '#a5b4fc' },
  { before: 2000, label: '1990s', color: '#818cf8' },
  { before: 2010, label: '2000s', color: '#6366f1' },
  { before: 2020, label: '2010s', color: '#4338ca' },
  { before: Infinity, label: '2020s', color: '#1e1b4b' },
]

function topCategories(wells: readonly BcerWell[], value: (well: BcerWell) => string | null): WellColoring {
  const top = valueCounts(wells.map(value)).slice(0, CATEGORICAL.length)
  const colors = new Map(top.map((item, index) => [item.value, CATEGORICAL[index]]))
  return {
    classes: [
      ...top.map((item, index) => ({ label: item.value, color: CATEGORICAL[index] })),
      { label: 'Other', color: OTHER },
    ],
    colorOf: (well) => colors.get(cleanText(value(well))) ?? OTHER,
  }
}

/** Colours for the wells now shown; categorical modes rank the shown wells, not the whole set. */
export function wellColoring(mode: ColorMode, wells: readonly BcerWell[]): WellColoring {
  switch (mode) {
    case 'production':
      return {
        classes: [{ label: 'No production', color: OTHER }, ...PRODUCTION],
        colorOf: (well) =>
          well.gasProd3Yr > 0
            ? (PRODUCTION.find((item) => well.gasProd3Yr < item.below) ?? PRODUCTION[PRODUCTION.length - 1]).color
            : OTHER,
      }
    case 'firstProd':
      return {
        classes: [...DECADES, { label: 'Not produced', color: OTHER }],
        colorOf: (well) => {
          if (!well.firstProdMon) return OTHER
          const year = Math.floor(well.firstProdMon / 100)
          return (DECADES.find((item) => year < item.before) ?? DECADES[DECADES.length - 1]).color
        },
      }
    case 'operator':
      return topCategories(wells, (well) => well.operator)
    case 'formation':
      return topCategories(wells, (well) => well.formDesc)
    default:
      return {
        classes: [
          { label: 'Horizontal', color: '#f97316' },
          { label: 'Vertical', color: '#2563eb' },
        ],
        colorOf: (well) => (isHorizontal(well.orientation) ? '#f97316' : '#2563eb'),
      }
  }
}
