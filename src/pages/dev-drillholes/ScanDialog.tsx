import { useEffect, useRef, useState } from 'react'
import { ChevronLeft, ChevronRight, FolderOpen, Plus, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { DialogShell } from '@/components/ui/dialog-shell'
import { FileButton } from '@/components/ui/file-button'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { csvValue } from '@/lib/csv'
import { downloadText } from '@/lib/download'
import { packHoles, type HoleToPack } from '@/lib/drillholes/publicWells'
import { draftToPack, joinPages, rowsProblem } from '@/lib/drillholes/scanned'
import { localDayOf } from '@/lib/localDay'
import { cn } from '@/lib/utils'
import { parseLatLon, parseUtm } from '../dev-forestry/viewCoordinates'
import { openScan, type Scan } from './readScan'

/** One log's pages, not a whole report: each may take a few seconds. */
const MOST_PAGES = 40
const PAGE_WIDTH = 1200
const INPUT = 'w-full rounded-md border bg-background px-2 py-1 text-sm'

interface Row {
  key: number
  from: string
  to: string
  text: string
  doubt: string
}

interface Fields {
  name: string
  place: string
  elevation: string
  azimuth: string
  dip: string
}

const NO_FIELDS: Fields = { name: '', place: '', elevation: '', azimuth: '', dip: '' }

/** "53.9, -122.7", or a UTM zone, easting and northing: "10 516000 5974000". */
function placeOf(text: string) {
  const [zone, easting, northing, ...more] = text.trim().split(/[\s,]+/)
  return !more.length && northing && /^\d{1,2}[NU]?$/i.test(zone) && easting.length >= 6
    ? parseUtm({ zone: parseInt(zone, 10), easting, northing })
    : parseLatLon(text)
}

const numberIn = (text: string) => (text.trim() === '' ? null : Number(text))

/** Reads typed logs from a PDF or a photo into rows beside the page, to correct and open as holes. */
export default function ScanDialog({
  onOpen,
  onClose,
}: {
  onOpen: (bytes: Uint8Array, holes: number) => void
  onClose: () => void
}) {
  const [scan, setScan] = useState<Scan | null>(null)
  const [shown, setShown] = useState(1)
  const [range, setRange] = useState({ first: '1', last: '1' })
  const [reading, setReading] = useState<string | null>(null)
  const [problem, setProblem] = useState<string | null>(null)
  const [rows, setRows] = useState<Row[]>([])
  const [fields, setFields] = useState(NO_FIELDS)
  const [units, setUnits] = useState<'m' | 'ft'>('m')
  const [holes, setHoles] = useState<HoleToPack[]>([])
  const key = useRef(0)
  /** The newest file or read; an older one still going is dropped. */
  const turn = useRef(0)
  useEffect(() => () => scan?.close(), [scan])
  useEffect(
    () => () => {
      turn.current = -1
    },
    [],
  )

  const open = async (file: File) => {
    const mine = ++turn.current
    setReading('Opening…')
    setProblem(null)
    try {
      const next = await openScan(file)
      if (turn.current !== mine) return next.close()
      setScan(next)
      setShown(1)
      setRange({ first: '1', last: '1' })
      setRows([])
    } catch {
      if (turn.current === mine) setProblem('This file could not be opened. Use a PDF, JPEG or PNG.')
    }
    if (turn.current === mine) setReading(null)
  }

  const read = async () => {
    if (!scan) return
    const [first, last] = [Number(range.first), Number(range.last)]
    if (![first, last].every(Number.isInteger) || first < 1 || last < first || last > scan.pages)
      return setProblem(`Give pages from 1 to ${scan.pages}.`)
    if (last - first >= MOST_PAGES) return setProblem(`Read at most ${MOST_PAGES} pages at a time: one hole’s log.`)
    const mine = ++turn.current
    setProblem(null)
    try {
      const pages = []
      for (let page = first; page <= last; page++) {
        setReading(`Reading page ${page}…`)
        pages.push(await scan.read(page))
        if (turn.current !== mine) return
      }
      const found = joinPages(pages.map((page) => page.rows))
      setRows(
        found.map(({ from, to, text, doubt }) => ({
          key: ++key.current,
          from: String(from),
          to: String(to),
          text,
          doubt,
        })),
      )
      setUnits(pages.find((page) => page.units)?.units ?? 'm')
      setFields({ ...NO_FIELDS, name: pages.find((page) => page.hole)?.hole ?? '' })
      setShown(first)
      if (!found.length)
        setProblem('No typed depths were found on these pages. Handwriting cannot be read; you can type the rows in.')
    } catch {
      if (turn.current === mine) setProblem('These pages could not be read.')
    }
    if (turn.current === mine) setReading(null)
  }

  const change = (at: number, part: Partial<Row>) =>
    setRows(rows.map((row) => (row.key === at ? { ...row, ...part, doubt: '' } : row)))

  const add = () => {
    const typed = rows.map(({ from, to, text }) => ({
      from: from.trim() ? Number(from) : NaN,
      to: to.trim() ? Number(to) : NaN,
      text,
    }))
    const wrong = rowsProblem(typed)
    if (wrong) return setProblem(wrong)
    if (!fields.name.trim()) return setProblem('Give the hole a name.')
    if (holes.some(({ name }) => name === fields.name.trim())) return setProblem('A hole with this name was added.')
    const place = placeOf(fields.place)
    if (!place.ok) return setProblem(place.error)
    const [elevation, azimuth, dip] = [fields.elevation, fields.azimuth, fields.dip].map(numberIn)
    if ([elevation, azimuth, dip].some((value) => Number.isNaN(value)))
      return setProblem('Elevation, azimuth and dip are numbers, or left empty.')
    const name = fields.name.trim()
    setHoles([
      ...holes,
      draftToPack({ name, lon: place.lng, lat: place.lat, elevation, azimuth, dip, units, rows: typed }),
    ])
    setRows([])
    setFields(NO_FIELDS)
    setProblem(null)
  }

  const save = () =>
    downloadText(
      [
        ['hole', 'lat', 'lon', 'elev_m', 'azimuth', 'dip', 'from_m', 'to_m', 'rock'],
        ...holes.flatMap((hole) =>
          hole.log.map(({ from, to, unit }) => [
            hole.name,
            hole.lat,
            hole.lon,
            hole.elevation ?? '',
            hole.azimuth ?? '',
            hole.dip ?? '',
            from,
            to,
            unit,
          ]),
        ),
      ]
        .map((row) => row.map(csvValue).join(','))
        .join('\n') + '\n',
      'scanned-logs.csv',
      'text/csv',
    )

  const field = (name: keyof Fields, label: string, hint = '') => (
    <label className="block text-xs">
      <span className="text-muted-foreground">{label}</span>
      <input
        className={INPUT}
        value={fields[name]}
        placeholder={hint}
        onChange={(event) => setFields({ ...fields, [name]: event.target.value })}
      />
    </label>
  )
  const page = (name: 'first' | 'last', label: string) => (
    <input
      aria-label={label}
      inputMode="numeric"
      className={cn(INPUT, 'w-14 text-center tabular-nums')}
      value={range[name]}
      onChange={(event) => setRange({ ...range, [name]: event.target.value })}
    />
  )

  return (
    <DialogShell
      title="Read a scanned log"
      subtitle="Typed or printed logs, one hole at a time. The file stays on this device."
      size="xl"
      expandable
      onClose={onClose}
      footer={
        <div className="flex w-full flex-wrap items-center justify-between gap-2">
          <p className="text-xs text-muted-foreground">
            {holes.length ? `Added: ${holes.map(({ name }) => name).join(', ')}` : 'No holes added yet.'}
          </p>
          <div className="flex gap-2">
            <Button size="sm" variant="outline" disabled={!holes.length} onClick={save}>
              Download CSV
            </Button>
            <Button
              size="sm"
              disabled={!holes.length}
              onClick={() => onOpen(packHoles('Scanned logs', holes, localDayOf(new Date())), holes.length)}
            >
              Open {holes.length === 1 ? '1 hole' : `${holes.length} holes`}
            </Button>
          </div>
        </div>
      }
    >
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <FileButton
          label="Scanned log"
          accept=".pdf,application/pdf,image/jpeg,image/png"
          size="sm"
          onFiles={([file]) => file && void open(file)}
        >
          <FolderOpen className="mr-1 size-4" aria-hidden />
          Choose a file
        </FileButton>
        {scan && (
          <>
            <span>Pages</span>
            {page('first', 'First page')}
            <span>to</span>
            {page('last', 'Last page')}
            <span className="text-muted-foreground">of {scan.pages}</span>
            <Button size="sm" disabled={reading !== null} onClick={() => void read()}>
              Read
            </Button>
          </>
        )}
        {reading && <span role="status">{reading}</span>}
      </div>
      {problem && (
        <p role="alert" className="mt-2 text-sm text-danger">
          {problem}
        </p>
      )}
      {scan && (
        <div className="mt-3 grid gap-4 lg:grid-cols-2">
          <PageView scan={scan} page={shown} onPage={setShown} />
          <div className="min-w-0 space-y-3">
            <div className="grid grid-cols-3 gap-2">
              {field('name', 'Hole')}
              <div className="col-span-2">{field('place', 'Location', '53.9, -122.7 or 10 516000 5974000')}</div>
              {field('elevation', 'Elevation, m', 'from the ground')}
              {field('azimuth', 'Azimuth, °')}
              {field('dip', 'Dip, °', '-90')}
            </div>
            <SegmentedControl
              label="Units of the depths"
              size="sm"
              value={units}
              onChange={setUnits}
              options={[
                { value: 'm', label: 'Metres' },
                { value: 'ft', label: 'Feet' },
              ]}
            />
            <ul className="space-y-1" aria-label="Rows read">
              {rows.map((row) => (
                <li key={row.key}>
                  <div className="flex gap-1">
                    {(['from', 'to'] as const).map((end) => (
                      <input
                        key={end}
                        aria-label={end === 'from' ? 'From' : 'To'}
                        inputMode="decimal"
                        className={cn(INPUT, 'w-20 shrink-0 text-right tabular-nums', row.doubt && 'border-warning')}
                        value={row[end]}
                        onChange={(event) => change(row.key, { [end]: event.target.value })}
                      />
                    ))}
                    <input
                      aria-label="Rock"
                      className={INPUT}
                      value={row.text}
                      onChange={(event) => change(row.key, { text: event.target.value })}
                    />
                    <Button
                      size="icon"
                      variant="ghost"
                      aria-label="Remove row"
                      onClick={() => setRows(rows.filter(({ key: other }) => other !== row.key))}
                    >
                      <X className="size-4" aria-hidden />
                    </Button>
                  </div>
                  {row.doubt && <p className="text-xs text-warning">Check: {row.doubt}</p>}
                </li>
              ))}
            </ul>
            <div className="flex justify-between gap-2">
              <Button
                size="sm"
                variant="ghost"
                onClick={() =>
                  setRows([...rows, { key: ++key.current, from: rows.at(-1)?.to ?? '0', to: '', text: '', doubt: '' }])
                }
              >
                <Plus className="mr-1 size-4" aria-hidden />
                Row
              </Button>
              <Button size="sm" variant="outline" disabled={!rows.length} onClick={add}>
                Add this hole
              </Button>
            </div>
            <p className="text-xs text-muted-foreground">
              Check every row against the page. Reports from before about 1990 often give positions in NAD27, which is
              up to 200 m from the NAD83 used here.
            </p>
          </div>
        </div>
      )}
    </DialogShell>
  )
}

function PageView({ scan, page, onPage }: { scan: Scan; page: number; onPage: (page: number) => void }) {
  const frame = useRef<HTMLDivElement>(null)
  useEffect(() => {
    let left = false
    scan
      .draw(page, PAGE_WIDTH)
      .then((canvas) => {
        if (left) return
        canvas.className = 'w-full'
        canvas.setAttribute('role', 'img')
        canvas.setAttribute('aria-label', `Page ${page}`)
        frame.current?.replaceChildren(canvas)
      })
      .catch(() => {
        // Closed while drawing, or a page the reader cannot draw: the rows can still be typed.
        if (!left) frame.current?.replaceChildren()
      })
    return () => {
      left = true
    }
  }, [scan, page])
  return (
    <div className="min-w-0">
      <div className="mb-1 flex items-center justify-center gap-1 text-sm">
        <Button
          size="icon"
          variant="ghost"
          aria-label="Page before"
          disabled={page <= 1}
          onClick={() => onPage(page - 1)}
        >
          <ChevronLeft className="size-4" aria-hidden />
        </Button>
        <span className="tabular-nums">Page {page}</span>
        <Button
          size="icon"
          variant="ghost"
          aria-label="Next page"
          disabled={page >= scan.pages}
          onClick={() => onPage(page + 1)}
        >
          <ChevronRight className="size-4" aria-hidden />
        </Button>
      </div>
      <div ref={frame} className="max-h-[60vh] overflow-auto rounded-lg border bg-white" />
    </div>
  )
}
