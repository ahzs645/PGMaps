import { useState } from 'react'
import { BookOpen } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { useRead } from '@/lib/state/web/hooks'
import { subjectAtom } from '../state/classes'
import type { Row } from './schedule'

function Description({ row }: { row: Row }) {
  const { data, error, retry } = useRead(subjectAtom(row.section.course.split(' ')[0]))
  if (error)
    return (
      <p role="alert">
        Description unavailable.{' '}
        <Button size="xs" variant="outline" onClick={retry}>
          Retry
        </Button>
      </p>
    )
  if (!data) return <p role="status">Loading description…</p>
  const match = data.versions.find((c) => c.course === row.section.course && c.terms.includes(row.term))
  if (!match) return <p>No description for this course in this semester.</p>
  return (
    <div className="space-y-2 rounded-lg bg-muted p-3 text-sm">
      <p>{match.description}</p>
      <p className="text-xs text-muted-foreground">
        {match.level} ·{' '}
        <a className="underline" href="https://tools.unbc.ca/course-catalogue" target="_blank" rel="noreferrer">
          UNBC course catalogue
        </a>{' '}
        · {data.retrieved.slice(0, 10)}
      </p>
    </div>
  )
}

export function CourseDescription({ row }: { row: Row }) {
  const [open, setOpen] = useState(false)
  // The supplied catalogue begins in January 2022. Never substitute a modern description.
  if (row.term < '202201') return null
  return (
    <>
      <Button size="xs" variant="ghost" aria-expanded={open} onClick={() => setOpen(!open)}>
        <BookOpen /> {open ? 'Hide description' : 'Course description'}
      </Button>
      {open && (
        <div className="w-full text-sm">
          <Description row={row} />
        </div>
      )}
    </>
  )
}
