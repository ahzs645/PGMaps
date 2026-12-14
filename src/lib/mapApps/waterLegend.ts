export const WATER_HAZARD_DOT_COLORS: Record<string, string> = {
  Low: '#22c55e',
  Moderate: '#f59e0b',
  High: '#dc2626',
  Unknown: '#6b7280',
  'Boil Water Notice': '#dc2626',
  'Water Quality Advisory': '#f97316',
}

export function facilityRating(record: Record<string, unknown>) {
  for (const key of ['current_hazard_rating', 'hazard_rating', 'hazardRating', 'hazard']) {
    const value = record[key]
    if (value != null && String(value).trim()) return String(value).trim()
  }
  return 'Unknown'
}
