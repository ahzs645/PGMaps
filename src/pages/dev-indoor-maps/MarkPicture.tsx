import { MarkIcon } from './campusMarkIcons'
import type { CampusMark } from './campusMarks'
import type { LogoSize } from './logoSizes'
import { useLogoUrl } from './state/logoPictures'

/** What stands for a mark: its logo, on white, or its kind's icon. */
export function MarkPicture({
  mark,
  size = 'lists',
  className = 'size-8 rounded border p-0.5',
}: {
  mark: Pick<CampusMark, 'kind' | 'logo'>
  size?: LogoSize
  /** For the logo. */
  className?: string
}) {
  const url = useLogoUrl()(mark.logo, size)
  return url ? (
    <img src={url} alt="" draggable={false} className={'bg-white object-contain ' + className} />
  ) : (
    <MarkIcon kind={mark.kind} />
  )
}
