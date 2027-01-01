import { localDayOf } from '@/lib/localDay'
import { SURVEYS } from '../../catalog/catalogData'
import { NAZKO, type Cloud } from '../../cloud'
import { isRevelstoke } from '../related/surveys'
import { publicPlot } from './site'

/** Date-only metadata. Validate the entire UTC calendar day, including leap years. */
export function validCaptureDate(date: string | null | undefined): date is string {
  if (!date || !/^(?!0000)\d{4}-\d{2}-\d{2}$/.test(date)) return false
  const utc = Date.parse(date + 'T00:00:00Z')
  return Number.isFinite(utc) && date <= localDayOf() && new Date(utc).toISOString().slice(0, 10) === date
}

/** Use the same survey date as the catalogue. Never infer a date from a local file's timestamp. */
export function surveyDateInfo(cloud: Cloud) {
  if (!publicPlot(cloud)) return null
  if (isRevelstoke(cloud.id)) return { date: SURVEYS[cloud.id].date, source: 'UTC point times' }
  if (cloud.id === NAZKO) return { date: SURVEYS.nazko.date, source: 'Irwin · dataset 3794' }
  return { date: SURVEYS.pg.date, source: 'LiDAR BC · 093G086' }
}

/** An offset compares reported calendar days only. It cannot establish alignment or a time of day. */
export function imageryOffset(image: string | null, survey: string | null) {
  if (!validCaptureDate(image) || !validCaptureDate(survey)) return null
  const days = (Date.parse(image) - Date.parse(survey)) / 86_400_000
  if (days === 0) return 'Same date as LiDAR'
  const count = Math.abs(days)
  return count + (count === 1 ? ' day ' : ' days ') + (days < 0 ? 'before' : 'after') + ' LiDAR'
}
