/**
 * The Air Quality Health Index as B.C.'s air-monitoring maps draw it: colours, categories and health messages
 * (`src/pages/dev-gov-air/NOTICE-AIR-MONITORING.md`). Shared by the air-quality dashboard and Live City.
 */
export const AQHI_COLORS = [
  '#00ccff',
  '#0099cc',
  '#006699',
  '#ffff00',
  '#ffcc00',
  '#ff9933',
  '#ff6666',
  '#ff0000',
  '#cc0000',
  '#990000',
  '#660000',
] as const
export const AQHI_MISSING = '#9b9b9b'

export interface AqhiCategory {
  id: 'low' | 'moderate' | 'high' | 'very-high'
  label: string
  range: string
  min: number
  color: string
  atRisk: string
  general: string
}

/** The health messages from the source's AQHI modal (Environment and Climate Change Canada). */
export const AQHI_CATEGORIES: AqhiCategory[] = [
  {
    id: 'low',
    label: 'Low',
    range: '1–3',
    min: 1,
    color: '#0099cc',
    atRisk: 'Enjoy your usual outdoor activities.',
    general: 'Ideal air quality for outdoor activities.',
  },
  {
    id: 'moderate',
    label: 'Moderate',
    range: '4–6',
    min: 4,
    color: '#ffcc00',
    atRisk: 'Consider reducing or rescheduling strenuous activities outdoors if you are experiencing symptoms.',
    general:
      'No need to modify your usual outdoor activities unless you experience symptoms such as coughing and throat irritation.',
  },
  {
    id: 'high',
    label: 'High',
    range: '7–10',
    min: 7,
    color: '#ff0000',
    atRisk: 'Reduce or reschedule strenuous activities outdoors. Children and the elderly should also take it easy.',
    general:
      'Consider reducing or rescheduling strenuous activities outdoors if you experience symptoms such as coughing and throat irritation.',
  },
  {
    id: 'very-high',
    label: 'Very high',
    range: 'Above 10',
    min: 11,
    color: '#660000',
    atRisk:
      'Avoid strenuous activities outdoors. Children and the elderly should also avoid outdoor physical exertion.',
    general:
      'Reduce or reschedule strenuous activities outdoors, especially if you experience symptoms such as coughing and throat irritation.',
  },
]

/** The AQHI index as the source draws it: rounded half up, 11 and above is `10+`. */
export function aqhiIndex(value: number | null | undefined): number | null {
  if (value == null || !Number.isFinite(value) || value < 0) return null
  return Math.min(11, Math.max(1, Math.floor(value + 0.5)))
}
export const aqhiColor = (value: number | null | undefined) => {
  const index = aqhiIndex(value)
  return index == null ? null : AQHI_COLORS[index - 1]
}
export const aqhiLabel = (index: number) => (index >= 11 ? '10+' : String(index))
export function aqhiCategory(value: number | null | undefined): AqhiCategory | null {
  const index = aqhiIndex(value)
  if (index == null) return null
  return [...AQHI_CATEGORIES].reverse().find((category) => index >= category.min) ?? null
}
