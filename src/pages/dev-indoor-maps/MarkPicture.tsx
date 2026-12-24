import { MarkIcon } from './campusMarkIcons'
import type { CampusMark } from './campusMarks'
import { logoUrl } from './placeLogos'

/** What stands for a mark: its logo, on white, or its kind's icon. */
export function MarkPicture({
  mark,
  className = 'size-8 rounded border p-0.5',
}: {
  mark: Pick<CampusMark, 'kind' | 'logo'>
  /** For the logo. */
  className?: string
}) {
  const url = logoUrl(mark.logo, true)
  return url ? (
    <img src={url} alt="" draggable={false} className={'bg-white object-contain ' + className} />
  ) : (
    <MarkIcon kind={mark.kind} />
  )
}
