import type { ReactNode } from 'react'
import { Info } from 'lucide-react'
export * from './names'

export function renderCanueDisplayLabel(label: string): ReactNode {
  return label.split(/\b(PM2\.5|NO2|SO2|CO2|O3|NH3|m3|cm2)\b/gi).map((part, index) => {
    const normalized = part.toLowerCase()
    if (normalized === 'pm2.5')
      return (
        <span key={index}>
          PM<sub>2.5</sub>
        </span>
      )
    if (normalized === 'no2')
      return (
        <span key={index}>
          NO<sub>2</sub>
        </span>
      )
    if (normalized === 'so2')
      return (
        <span key={index}>
          SO<sub>2</sub>
        </span>
      )
    if (normalized === 'co2')
      return (
        <span key={index}>
          CO<sub>2</sub>
        </span>
      )
    if (normalized === 'o3')
      return (
        <span key={index}>
          O<sub>3</sub>
        </span>
      )
    if (normalized === 'nh3')
      return (
        <span key={index}>
          NH<sub>3</sub>
        </span>
      )
    if (normalized === 'm3')
      return (
        <span key={index}>
          m<sup>3</sup>
        </span>
      )
    if (normalized === 'cm2')
      return (
        <span key={index}>
          cm<sup>2</sup>
        </span>
      )
    return part
  })
}

export function CanueHelpIcon({ label, help }: { label: string; help: string | null | undefined }) {
  if (!help) return null
  return (
    <span
      className="inline-flex h-4 w-4 items-center justify-center rounded-full text-muted-foreground hover:text-foreground"
      title={help}
      aria-label={`${label} help: ${help}`}
    >
      <Info className="h-3.5 w-3.5" />
    </span>
  )
}
