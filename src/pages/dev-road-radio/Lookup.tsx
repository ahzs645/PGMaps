import { useState, useMemo } from 'react'
import { Button } from '@/components/ui/button'
import { FORM_INPUT_CLASS, FormField } from '@/components/ui/form-field'
import { TextButton } from '@/components/ui/text-button'
import type { Atlas, Point } from './model'
import { candidatesAt, type Shape } from './layerModel'

type Props = { atlas: Atlas; shapes: Shape[]; select: (id: string, point: Point) => void }
export function Lookup({ atlas, shapes, select }: Props) {
  const [point, setPoint] = useState<Point>()
  const [message, setMessage] = useState('')
  const matches = useMemo(() => (point ? candidatesAt(point, shapes) : []), [point, shapes])
  function locate() {
    if (!navigator.geolocation) {
      setMessage('Location unavailable. Enter coordinates.')
      return
    }
    setMessage('Waiting for device location…')
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => {
        setPoint([coords.longitude, coords.latitude])
        setMessage('Device accuracy about ' + Math.round(coords.accuracy) + ' m.')
      },
      () => setMessage('Location unavailable. Enter coordinates.'),
      { timeout: 10000 },
    )
  }
  return (
    <div className="space-y-2 border-y py-3">
      <strong>Check a location</strong>
      <p>
        Checks visible areas and road traces within 250 m. The search radius is for review only. Follow posted signs.
      </p>
      <form
        className="space-y-2"
        onSubmit={(event) => {
          event.preventDefault()
          const data = new FormData(event.currentTarget)
          setPoint([Number(data.get('longitude')), Number(data.get('latitude'))])
          setMessage('')
        }}
      >
        <div className="grid grid-cols-2 gap-2">
          {['Longitude', 'Latitude'].map((label, i) => (
            <FormField key={label} label={label} htmlFor={'lookup-' + i}>
              <input
                className={FORM_INPUT_CLASS}
                type="number"
                name={label.toLowerCase()}
                id={'lookup-' + i}
                required
                min={i ? 47 : -140}
                max={i ? 61 : -113}
                step="any"
                placeholder={i ? '53.917' : '-122.750'}
              />
            </FormField>
          ))}
        </div>
        <div className="flex items-center gap-3">
          <Button type="submit" size="sm" variant="outline">
            Look up
          </Button>
          <TextButton onClick={locate}>Use GPS once</TextButton>
        </div>
      </form>
      {message && <p role="status">{message}</p>}
      {point && (
        <>
          <p>
            {point.map((n) => n.toFixed(5)).join(', ')} · {matches.length} candidates
          </p>
          {!matches.length && (
            <p>Check the original maps. A gap does not establish that a road has no assigned channel.</p>
          )}
          {matches.map(({ mark, distance }) => (
            <div key={mark.id}>
              <TextButton onClick={() => select(mark.id, point)}>
                {mark.channel} · {mark.kind === 'zone' ? 'Area' : Math.round(distance) + ' m'} ·{' '}
                {atlas.sheets.get(mark.sheet)?.name} · {mark.status}
              </TextButton>
            </div>
          ))}
        </>
      )}
    </div>
  )
}
