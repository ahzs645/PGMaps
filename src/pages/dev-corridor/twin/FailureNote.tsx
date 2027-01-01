import { TriangleAlert } from 'lucide-react'
import { failsAt, failureWords } from './failure'
import { useTwin, type Live } from './store'

/** Says that this run takes the slope past the point where it slides, before that hour and for the rest of the run. */
export function FailureNote({ item }: { item: Live }) {
  const { site, time } = useTwin()
  const fails = failsAt(item.condition, item.series)
  if (fails === null) return null
  return (
    <div className="tw-fail">
      <TriangleAlert size={15} aria-hidden="true" />
      <p>
        <b>{failureWords(site, fails, time)}</b>
        {time < fails
          ? 'The factor of safety drops under 1 at that hour.'
          : 'The model reads on as if the ground had held. A later reading over 1 does not undo the slide.'}
      </p>
    </div>
  )
}
