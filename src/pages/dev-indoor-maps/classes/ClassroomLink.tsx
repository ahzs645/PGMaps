import { CalendarDays } from 'lucide-react'
import { Link, useLocation } from 'react-router-dom'
import { Button } from '@/components/ui/button'
import { INDOOR_CLASSES_PATH } from '../path'
import classrooms from './classrooms.json'

/** The map knows just the reviewed room numbers. Opening a room doesn't fetch a timetable. */
export function ClassroomLink({ number }: { number: string }) {
  const { state } = useLocation()
  if (!Object.hasOwn(classrooms, number)) return null
  const params = new URLSearchParams({ room: number })
  if (typeof state?.scheduleTerm === 'string' && /^20\d\d0[135]$/.test(state.scheduleTerm)) {
    params.set('term', state.scheduleTerm)
  }
  return (
    <Button size="sm" variant="outline" asChild>
      <Link to={INDOOR_CLASSES_PATH + '?' + params}>
        <CalendarDays /> Classes in {number}
      </Link>
    </Button>
  )
}
