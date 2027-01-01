import { formatNumber, formatPercentValue } from '@/lib/format'

export const annual = (value: number) =>
  formatPercentValue(value, { minimumFractionDigits: 2, maximumFractionDigits: 2 })
export const temperature = (value: number) =>
  formatNumber(value, { minimumFractionDigits: 1, maximumFractionDigits: 1 }) + ' °C'
export const balance = (value: number) => formatNumber(value) + ' mm'
export const count = (value: number, name: string) => formatNumber(value) + ' ' + name + (value === 1 ? '' : 's')
